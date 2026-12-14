// No capture or device permissions are requested until the user starts a session.
export class Session {
  constructor(options, onState, onDevices) {
    this.options = options;
    this.onState = onState;
    this.onDevices = onDevices;
    this.state = 'selecting';
    this.streams = [];
    this.savedTime = 0;
    this.canceled = new AbortController();
  }

  get elapsed() {
    const active = this.state === 'recording' ? performance.now() - this.startedAt : 0;
    return (this.savedTime + active) / 1000;
  }

  setState(state, detail) {
    this.state = state;
    this.onState(state, detail);
  }

  pause() {
    if (this.state !== 'recording' || this.recorder.state !== 'recording') return;
    this.recorder.pause();
    this.savedTime += performance.now() - this.startedAt;
    this.setState('paused');
  }

  resume() {
    if (this.state !== 'paused' || this.recorder.state !== 'paused') return;
    this.recorder.resume();
    this.startedAt = performance.now();
    this.setState('recording');
  }

  finish() {
    if (this.state === 'finishing') return;
    if (this.recorder) {
      const elapsed = this.elapsed;
      if (this.recorder.state !== 'inactive') this.recorder.stop();
      this.savedTime = elapsed * 1000;
      this.setState('finishing');
    } else {
      this.canceled.abort();
    }
    this.releaseDevices();
  }

  releaseDevices() {
    for (const stream of this.streams) {
      for (const track of stream.getTracks()) track.stop();
    }
    if (this.context && this.context.state !== 'closed') {
      this.context.close().catch(() => {});
    }
  }

  async captureSource() {
    const { mic, audio, sourceId } = this.options;
    if (Number.isInteger(sourceId)) {
      const id = await chrome.tabCapture.getMediaStreamId({ targetTabId: sourceId });
      const tab = { chromeMediaSource: 'tab', chromeMediaSourceId: id };
      return navigator.mediaDevices.getUserMedia({
        video: { mandatory: { ...tab, maxFrameRate: 30 } },
        audio: audio ? { mandatory: tab } : false,
      });
    }
    // When another permission prompt is needed, keep this tab in front.
    const controller = mic && window.CaptureController ? new CaptureController() : null;
    controller?.setFocusBehavior?.('no-focus-change');
    return navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30, max: 30 } },
      audio,
      selfBrowserSurface: 'exclude',
      systemAudio: audio ? 'include' : 'exclude',
      ...(controller && { controller }),
    });
  }

  async microphone() {
    const {sourceId, recorderId} = this.options;
    let restore = false;
    if (Number.isInteger(sourceId)) {
      const permission = await navigator.permissions.query({name:'microphone'}).catch(() => null);
      if (!permission || permission.state === 'prompt') {
        const source = await chrome.tabs.get(sourceId);
        restore = source.active;
        await chrome.tabs.update(recorderId, {active:true});
      }
    }
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
        video: false,
      });
    } finally {
      if (restore && (await chrome.tabs.get(recorderId).catch(() => null))?.active) {
        await chrome.tabs.update(sourceId, {active:true}).catch(() => {});
      }
    }
  }

  async getStreams() {
    const { mic, audio, sourceId } = this.options;
    const display = await this.captureSource();
    this.streams.push(display);
    const [video] = display.getVideoTracks();
    this.video = video;
    if (!video || video.readyState !== 'live') throw new DOMException('No video', 'NotReadableError');
    video.addEventListener('ended', () => this.finish(), { once: true });
    // Display capture may stop delivering frames while the screen is still.
    // Ask for regular refreshes so a silent recording keeps its final seconds.
    // The chooser forbids min constraints. They are allowed on the chosen track.
    if (!mic && !audio) {
      await video.applyConstraints({ frameRate: { min: 5, ideal: 30, max: 30 } }).catch(() => {});
      this.canceled.signal.throwIfAborted();
    }
    const tracks = audio ? display.getAudioTracks() : [];
    this.hasSharedAudio = tracks.length > 0;
    // Capturing a tab's audio diverts normal playback. Restore that track only,
    // keeping the microphone out of the speakers even when mixing both.
    if (this.hasSharedAudio && Number.isInteger(sourceId)) {
      const context = this.context = new AudioContext();
      this.monitor = context.createMediaStreamSource(new MediaStream([tracks[0]]));
      this.monitor.connect(context.destination);
      await context.resume();
      this.canceled.signal.throwIfAborted();
    }
    tracks[0]?.addEventListener('ended', () => {
      this.hasSharedAudio = false;
      this.onDevices();
    }, { once: true });
    if (mic) {
      this.setState('microphone');
      const microphone = await this.microphone();
      this.streams.push(microphone);
      this.canceled.signal.throwIfAborted();
      [this.micTrack] = microphone.getAudioTracks();
      if (!this.micTrack) throw new DOMException('No microphone', 'NotFoundError');
      this.micTrack.addEventListener('ended', this.onDevices, { once: true });
      tracks.push(this.micTrack);
    }

    // MediaRecorder records one audio track. Mix without monitoring the mic
    // through the speakers, so no local feedback or double playback is created.
    let audioTrack = tracks[0];
    if (tracks.length > 1) {
      const context = this.context ??= new AudioContext();
      const mix = context.createMediaStreamDestination();
      for (const track of tracks) {
        const source = context.createMediaStreamSource(new MediaStream([track]));
        const gain = context.createGain();
        gain.gain.value = 0.65;
        source.connect(gain).connect(mix);
      }
      this.streams.push(mix.stream);
      await context.resume();
      [audioTrack] = mix.stream.getAudioTracks();
    }
    return new MediaStream(audioTrack ? [video, audioTrack] : [video]);
  }

  async run() {
    try {
      const stream = await this.getStreams();
      const { signal } = this.canceled;
      signal.throwIfAborted();
      if (this.options.countdown) {
        const end = performance.now() + this.options.countdown * 1000;
        let shown;
        while (performance.now() < end) {
          const left = Math.ceil((end - performance.now()) / 1000);
          if (shown !== left) this.setState('countdown', left);
          shown = left;
          await new Promise((resolve) => setTimeout(resolve, Math.min(150, end - performance.now())));
          signal.throwIfAborted();
        }
      }
      const audio = stream.getAudioTracks().length > 0;
      const mimeType = ['vp8', 'vp9'].map(video =>
        'video/webm;codecs=' + video + (audio ? ',opus' : '')
      ).find(type => MediaRecorder.isTypeSupported(type)) || 'video/webm';
      const { width, height } = this.video.getSettings();
      const bitrate = Math.max(2500000, Math.min(16000000, Math.round(width * height * 2.8) || 5000000));
      const recorder = this.recorder = new MediaRecorder(stream, {
        mimeType, videoBitsPerSecond: bitrate, audioBitsPerSecond: 128000,
      });
      const chunks = [];
      let failed = false;
      recorder.ondataavailable = ({ data }) => {
        if (data.size > 0) chunks.push(data);
      };
      const stopped = new Promise(resolve => { recorder.onstop = resolve; });
      recorder.onerror = () => { failed = true; };
      recorder.start(1000);
      this.startedAt = performance.now();
      this.setState('recording');
      await stopped;
      this.finish();
      if (!chunks.length) throw new DOMException('Empty recording', 'EncodingError');
      const blob = new Blob(chunks, { type: 'video/webm' });
      return { blob, width, height, duration: this.elapsed, failed };
    } finally {
      this.releaseDevices();
    }
  }
}
