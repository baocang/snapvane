import {
  CircleDot, Download, FolderOpen, Mic, MicOff, Pause, Play,
  Scissors, ShieldCheck, Square, Timer, Video, Volume2, VolumeX,
} from 'lucide';
import { getItem, saveItem } from './db.js';
import { t, icon, timecode, humanSize } from './ui.js';
import { createFilmstrip } from './recorder/filmstrip.js';
import { Session } from './recorder/session.js';
import { convertVideo } from './recorder/convert.js';
import { videoDownload } from './recorder/download.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const player = $('player');
const filmstrip = createFilmstrip($('filmstrip'), player);
const title = t('Screen recorder', '屏幕录制');
const cancel = t('Cancel', '取消');
const preview = t('Preview clip', '预览片段');
const startText = t('Choose source and record', '选择来源并录制');
const trimText = t('Save as new clip', '另存为新片段');
let tabId, session, media, objectURL, exporting;
let timer, unsaved = false, saving = false, playingSelection = false;

function label(id, shape, text) {
  $(id).innerHTML = icon(shape, 17) + '<span></span>';
  $(id).lastElementChild.textContent = text;
}

function message(text = '', warning = false) {
  $('message').textContent = text;
  $('message').classList.toggle('warning', warning);
  $('message').hidden = !text;
}

function setup() {
  document.title = 'Snapvane · ' + title;
  $('heading').textContent = title;
  $('title').textContent = t('Record your screen', '录制屏幕');
  $('intro').textContent = t(
    'Choose a Chrome tab, a window, or your entire screen in the next step.',
    '下一步可选择 Chrome 标签页、窗口或整个屏幕。'
  );
  for (const id of ['mic', 'audio', 'countdown']) {
    const enabled = params.has(id)
      ? params.get(id) === (id === 'countdown' ? '3' : '1')
      : (localStorage.getItem(id) ?? String(id === 'countdown')) === 'true';
    $(id).checked = enabled;
    $(id).onchange = () => localStorage.setItem(id, String($(id).checked));
  }
  const options = [
    [Mic, t('Microphone', '麦克风')],
    [Volume2, t('Shared audio', '共享音频'), t('Enable audio in the picker if available.', '如选择器中有音频选项，请一并勾选。')],
    [Timer, t('3-second countdown', '倒计时 3 秒')],
  ];
  document.querySelectorAll('.option-label').forEach((node, index) => {
    const [glyph, text, hint] = options[index];
    node.innerHTML = icon(glyph) + '<span>' + text + '</span>' + (hint ? '<small>' + hint + '</small>' : '');
  });
  label('start', CircleDot, startText);
  label('privacy', ShieldCheck, t('Saved locally on this device', '仅保存在本机'));
  label('library', FolderOpen, t('Library', '本地图库'));
  label('new', Video, t('New recording', '重新录制'));
  $('confirm-download').textContent = t('I saved a copy', '我已保存副本');
  label('trim', Scissors, t('Trim', '剪辑'));
  label('play-selection', Play, preview);
  $('save-trim').textContent = trimText;
  $('cancel-trim').textContent = cancel;
  $('cancel').textContent = cancel;
  $('from').ariaLabel = t('Clip start', '片段开始时间');
  $('to').ariaLabel = t('Clip end', '片段结束时间');
  $('start-label').textContent = t('In', '起点');
  $('end-label').textContent = t('Out', '终点');
  $('start-time').title = $('end-time').title = t('Enter a timecode or seconds', '可输入时间码或秒数');
  label('stop', Square, t('Stop', '停止'));
  $('recording').hidden = true;
  $('setup').hidden = $('illustration').hidden = false;
  $('live').hidden = $('live-badge').hidden = $('count').hidden = true;
  $('live').srcObject = null;
  $('start').disabled = $('options').disabled = false;
  $('studio').hidden = false;
}

function sendState(state, remaining) {
  return chrome.runtime.sendMessage({ type: 'record-state', state, elapsed: session.elapsed, remaining }).catch(() => {});
}

function updateDevices() {
  if (!session || !['recording', 'paused'].includes(session.state)) return;
  const mic = session.micTrack;
  const enabled = mic?.enabled && mic.readyState === 'live';
  $('mute').hidden = !mic || mic.readyState !== 'live';
  $('mute').setAttribute('aria-pressed', String(!enabled));
  $('mute').ariaLabel = $('mute').title = enabled ? t('Mute microphone', '麦克风静音') : t('Unmute microphone', '打开麦克风');
  $('mute').innerHTML = icon(enabled ? Mic : MicOff, 18);
  $('devices').innerHTML = '<span>' + icon(enabled ? Mic : MicOff, 16)
    + (enabled ? t('Mic on', '麦克风开') : t('Mic off', '麦克风关')) + '</span>'
    + '<span>' + icon(session.hasSharedAudio ? Volume2 : VolumeX, 16)
    + (session.hasSharedAudio ? t('Shared audio on', '共享音频开') : t('Shared audio off', '共享音频关')) + '</span>';
}

function updateState(state, detail) {
  if (state === 'microphone') {
    $('start').textContent = t('Allow microphone access…', '请允许使用麦克风…');
    return;
  }
  $('setup').hidden = true;
  $('recording').hidden = false;
  const waiting = state === 'countdown';
  const finishing = state === 'finishing';
  const paused = state === 'paused';
  const active = !waiting && !finishing;
  $('cancel').hidden = !waiting;
  $('count').hidden = !waiting;
  $('timer').hidden = $('devices').hidden = $('pause').hidden = $('stop').hidden = !active;
  $('mute').hidden = true;
  $('state').classList.toggle('waiting', state !== 'recording');
  $('live-badge').classList.toggle('waiting', paused);
  $('state').textContent = {
    recording: t('Recording', '录制中'), paused: t('Paused', '已暂停'),
    countdown: t('Starting soon', '即将开始录制'), finishing: t('Saving recording…', '正在保存录制…'),
  }[state];
  // Only a different tab is safe to mirror. Avoid an infinite preview on screens and windows.
  const showLive = active && (Number.isInteger(session.options.sourceId) || session.video?.getSettings().displaySurface === 'browser');
  $('live').hidden = $('live-badge').hidden = !showLive;
  $('illustration').hidden = waiting || showLive;
  $('live').srcObject = showLive ? session.streams[0] : null;
  $('live-badge').textContent = $('state').textContent;
  if (waiting) {
    sendState('countdown', detail);
    $('count').textContent = detail;
    $('tips').textContent = t('Switch to the content you want to record.', '请切换到要录制的内容。');
    document.title = detail + ' · Snapvane';
    return;
  }
  clearInterval(timer);
  if (finishing) {
    sendState('idle');
    $('tips').textContent = t('Keep this tab open while the video is saved.', '请保持此标签页打开，等待视频保存完成。');
    document.title = 'Snapvane · ' + title;
    return;
  }
  updateDevices();
  $('tips').textContent = t(
    'Keep this tab open. You can also control recording from the Snapvane extension.',
    '请保持此标签页打开。也可以通过 Snapvane 扩展控制录制。'
  );
  if (session.options.audio && !session.hasSharedAudio) {
    message(t('Chrome didn’t share audio for this source.', 'Chrome 未提供此来源的共享音频。'), true);
  }
  label('pause', paused ? Play : Pause, paused ? t('Resume', '继续') : t('Pause', '暂停'));
  const tick = () => {
    const clock = timecode(session.elapsed);
    $('timer').textContent = clock;
    document.title = (paused ? 'Ⅱ ' : '● ') + clock + ' · Snapvane';
  };
  tick();
  if (!paused) timer = setInterval(tick, 250);
  sendState(state);
}

function explain(error, state, direct) {
  if (state === 'microphone') return t(
    'Microphone unavailable. Allow access in Chrome and your system settings, or turn off the microphone and try again.',
    '麦克风不可用。请在 Chrome 和系统设置中允许使用麦克风，或关闭麦克风后重试。'
  );
  if (direct && state === 'selecting') return t(
    'Chrome couldn’t capture this tab. Open Snapvane on a regular web page and choose Record current tab again.',
    'Chrome 无法录制此标签页。请在普通网页中打开 Snapvane，重新点击“录制当前标签页”。'
  );
  if (error.name === 'NotAllowedError' || error.name === 'AbortError') return t(
    'Sharing canceled or blocked. Choose a source and allow screen recording in system settings.',
    '共享已取消或被阻止。请选择来源，并在系统设置中允许录屏。'
  );
  if (error.name === 'EncodingError') return t('No video frames were captured. Try recording a longer clip.', '未捕获视频帧。请尝试录制更长的片段。');
  return t('Recording unavailable. Check screen permissions or try a different source.', '无法录制。请检查屏幕录制权限或更换来源。');
}

async function record(sourceId) {
  if ($('start').disabled || session || saving) return;
  $('start').disabled = $('options').disabled = true;
  $('start').textContent = t('Waiting for a source…', '等待选择来源…');
  message();
  try {
    await navigator.locks.request('snapvane-recorder', { ifAvailable: true }, async lock => {
      if (!lock) {
        message(t('A recording is already open. Finish it before starting another.', '已有录制任务。请先结束当前任务。'), true);
        return;
      }
      session = new Session({
        sourceId, recorderId: tabId,
        mic: $('mic').checked, audio: $('audio').checked, countdown: $('countdown').checked ? 3 : 0,
      }, updateState, updateDevices);
      const result = await session.run();
      const { failed, ...video } = result;
      let warning = failed ? t('Recording was interrupted. Check the saved footage.', '录制意外中断，请检查已保存的内容。') : '';
      try {
        Object.assign(video, await convertVideo(video.blob));
      } catch {
        warning = t('The original stream was kept. Seeking may be limited.', '已保留原始视频，可能无法正常拖动进度条。');
      }
      const now = new Date();
      const name = t('Recording ', '录屏 ') + new Date(now.getTime() - now.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 19).replace('T', ' ').replaceAll(':', '-');
      await save({ ...video, kind: 'video', name }, warning);
    });
  } catch (error) {
    if (session?.canceled.signal.aborted) message(t('Recording canceled.', '录制已取消。'));
    else message(explain(error, session?.state, Number.isInteger(sourceId)), true);
  } finally {
    clearInterval(timer);
    const closeCanceledTab = Number.isInteger(sourceId) && session?.canceled.signal.aborted;
    if (session && session.state !== 'finishing') await sendState('idle');
    session = null;
    if (closeCanceledTab) {
      window.close();
      return;
    }
    if (!media) {
      const settings = ['mic', 'audio', 'countdown'].map(id => $(id).checked);
      setup();
      ['mic', 'audio', 'countdown'].forEach((id, i) => { $(id).checked = settings[i]; });
      if (Number.isInteger(sourceId) && $('message').classList.contains('warning')) {
        await chrome.tabs.update(tabId, {active:true}).catch(() => {});
      }
    }
  }
}

async function save(video, warning = '') {
  saving = true;
  let item;
  try {
    item = await saveItem(video);
    unsaved = false;
  } catch {
    item = video;
    unsaved = true;
    warning = t(
      'Couldn’t save to the library. Keep this tab open and download a copy before trimming or leaving.',
      '无法保存到本地图库。请保持此标签页打开，下载并保存副本后再剪辑或离开。'
    );
  } finally {
    saving = false;
  }
  review(item);
  message(warning || t('Saved to your local library.', '已保存至本地图库。'), !!warning);
}

function review(item) {
  filmstrip.clear();
  media = item;
  if (objectURL) URL.revokeObjectURL(objectURL);
  objectURL = URL.createObjectURL(item.blob);
  $('studio').hidden = true;
  $('review').hidden = $('download').hidden = $('download-mp4').hidden = $('new').hidden = false;
  $('cut').hidden = true;
  downloadLabels(false);
  $('trim').hidden = !(item.duration > 0.25);
  $('confirm-download').hidden = true;
  $('trim').disabled = $('new').disabled = unsaved;
  $('name').textContent = item.name;
  document.title = item.name + ' · Snapvane';
  $('heading').textContent = t('Video preview', '视频预览');
  $('download').download = item.name + '.webm';
  $('download').href = player.src = objectURL;
  $('metadata').textContent = [
    item.width + ' × ' + item.height, item.duration < 1 ? trimTime(item.duration) : timecode(item.duration),
    humanSize(item.blob.size), 'WebM',
  ].join('  ·  ');
  if (item.id) history.replaceState(null, '', 'recorder.html?id=' + encodeURIComponent(item.id));
}

function downloadLabels(selection) {
  const button = $('download-mp4');
  if (button.dataset.selection === String(selection)) return;
  button.dataset.selection = String(selection);
  label('download', Download, selection ? t('Original WebM', '原始 WebM') : t('Download WebM', '下载 WebM'));
  label('download-mp4', Download, selection ? t('Download MP4 clip', '下载 MP4 片段') : t('Download MP4', '下载 MP4'));
}

function showTrim() {
  player.pause();
  player.currentTime = 0;
  $('cut').hidden = false;
  $('trim').hidden = true;
  $('from').max = $('to').max = Math.floor(media.duration * 100) / 100;
  $('from').value = '0';
  $('to').value = $('to').max;
  updateTrim();
  void filmstrip.show(objectURL, media.duration);
  $('from').focus();
  $('cut').scrollIntoView({ block: 'nearest' });
}

function trimTime(seconds) {
  const centiseconds = Math.round(seconds * 100);
  return timecode(centiseconds / 100) + '.' + String(centiseconds % 100).padStart(2, '0');
}

function updateTrim(input) {
  stopPlayingSelection();
  player.pause();
  const from = $('from'), to = $('to');
  if (input === from) from.value = Math.min(+from.value, +to.value - .2);
  if (input === to) to.value = Math.max(+to.value, +from.value + .2);
  const start = +from.value, end = +to.value;
  from.ariaValueText = trimTime(start);
  to.ariaValueText = trimTime(end);
  $('start-time').value = trimTime(start);
  $('end-time').value = trimTime(end);
  $('length').textContent = trimTime(end - start);
  $('rail').style.setProperty('--in', start / +to.max * 100 + '%');
  $('rail').style.setProperty('--out', (1 - end / +to.max) * 100 + '%');
  $('save-trim').disabled = !start && end === +to.max;
  downloadLabels(!$('save-trim').disabled);
  if (input) player.currentTime = input === from ? start : Math.max(start, end - .04);
}

function commitTime(field, range) {
  const raw = field.value.trim();
  if (!/^(?:\d+:){0,2}\d+(?:[.]\d+)?$/.test(raw)) {
    field.value = trimTime(+range.value);
    return;
  }
  const seconds = raw.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  range.value = seconds;
  updateTrim(range);
}

function stopPlayingSelection() {
  if (!playingSelection) return;
  playingSelection = false;
  label('play-selection', Play, preview);
}

async function previewClip() {
  if (!player.paused) {
    player.pause();
    return;
  }
  playingSelection = true;
  player.currentTime = +$('from').value;
  label('play-selection', Pause, t('Pause', '暂停'));
  try {
    await player.play();
    const check = () => {
      if (!playingSelection) return;
      if (player.currentTime >= +$('to').value) player.pause();
      else requestAnimationFrame(check);
    };
    check();
  } catch {
    stopPlayingSelection();
    message(t('This video could not be played. Try downloading the file.', '无法播放此视频，请尝试下载文件。'), true);
  }
}

async function saveTrim() {
  if (exporting || saving) return;
  player.pause();
  const trim = { start: +$('from').value, end: +$('to').value };
  exporting = new AbortController();
  const { signal } = exporting;
  const actions = ['from', 'to', 'start-time', 'end-time', 'new', 'save-trim', 'play-selection', 'download-mp4'];
  actions.forEach(id => { $(id).disabled = true; });
  $('save-trim').textContent = t('Saving…', '正在保存…');
  try {
    const clip = await convertVideo(media.blob, {
      trim, signal, onProgress: progress => {
        $('save-trim').textContent = t('Saving ', '正在保存 ') + Math.round(progress * 100) + '%';
      },
    });
    $('cancel-trim').disabled = true;
    const { name, width, height } = media;
    await save({ ...clip, kind: 'video', name: name + t(' - clip', ' - 剪辑'), width, height });
  } catch {
    if (!signal.aborted) message(t(
      'Couldn’t create this clip. Your original video is unchanged. Try a different range.',
      '无法生成片段。原视频未更改，请尝试其他时间范围。'
    ), true);
  } finally {
    exporting = null;
    actions.forEach(id => { $(id).disabled = id === 'new' && unsaved; });
    $('cancel-trim').disabled = false;
    $('save-trim').textContent = trimText;
  }
}

$('start').onclick = () => record();
$('cancel').onclick = $('stop').onclick = () => session?.finish();
$('pause').onclick = () => session?.state === 'paused' ? session.resume() : session?.pause();
$('mute').onclick = () => {
  if (!session?.micTrack) return;
  session.micTrack.enabled = !session.micTrack.enabled;
  updateDevices();
};
$('new').onclick = () => { location.href = 'recorder.html'; };
$('download-mp4').onclick = () => {
  if (!media || saving || exporting) return;
  player.pause();
  const trim = !$('cut').hidden && !$('save-trim').disabled
    ? { start: +$('from').value, end: +$('to').value }
    : undefined;
  videoDownload(media, {trim, onFullDownload: downloadRequested});
};
// A download click cannot tell us whether Chrome wrote the file. Keep the
// only in-memory copy protected until the user verifies it outside this tab.
function downloadRequested() {
  if (!unsaved) return;
  message(t(
    'This video isn’t in your library. Check that the full file is saved before confirming. If the download failed, try again.',
    '此视频未保存到图库。请检查文件是否已完整下载，再确认已保存副本。若下载失败，请重试。'
  ), true);
  $('confirm-download').hidden = false;
}
$('download').onclick = downloadRequested;
$('confirm-download').onclick = () => {
  if (!unsaved || saving) return;
  unsaved = false;
  $('confirm-download').hidden = true;
  $('trim').disabled = $('new').disabled = false;
  message(t('Keep your downloaded copy. This video isn’t in the library.', '此视频未保存到图库，请妥善保管下载的副本。'));
};
$('trim').onclick = showTrim;
$('from').oninput = $('to').oninput = event => updateTrim(event.target);
for (const [field, range] of [[$('start-time'), $('from')], [$('end-time'), $('to')]]) {
  field.onfocus = () => field.select();
  field.onchange = () => commitTime(field, range);
  field.onkeydown = event => {
    if (event.key === 'Escape') field.value = trimTime(+range.value);
    if (['Escape', 'Enter'].includes(event.key)) field.blur();
  };
}
$('play-selection').onclick = previewClip;
$('cancel-trim').onclick = () => {
  if (exporting) {
    exporting.abort();
    return;
  }
  player.pause();
  filmstrip.clear();
  $('cut').hidden = true;
  downloadLabels(false);
  $('trim').hidden = false;
  $('trim').focus();
};
$('save-trim').onclick = saveTrim;
player.onpause = stopPlayingSelection;
player.onerror = () => {
  if (!unsaved) message(t('Preview unavailable. Try downloading the original video.', '无法预览，请尝试下载原始视频。'), true);
};

window.addEventListener('beforeunload', event => {
  if (session || saving || unsaved || exporting) {
    event.preventDefault();
    event.returnValue = true;
  }
});
window.addEventListener('pagehide', () => session?.releaseDevices());
chrome.runtime.onMessage.addListener((request, sender, respond) => {
  if (!session || !Number.isInteger(tabId) || request?.tabId !== tabId || request.type !== 'record-command'
      || sender.id !== chrome.runtime.id) return;
  if (request.command === 'stop') session.finish();
  else if (request.command === 'pause') session.pause();
  else if (request.command === 'resume') session.resume();
  else return;
  respond({ ok: true, state: session.state, elapsed: session.elapsed });
});

async function init() {
  setup();
  tabId = (await chrome.tabs.getCurrent())?.id;
  if (location.hash.startsWith('#current-')) {
    $('start').disabled = true;
    const options = await chrome.runtime.sendMessage({type:'claim-recording'}).catch(() => null);
    history.replaceState(null, '', 'recorder.html');
    $('start').disabled = false;
    if (!Number.isInteger(options?.sourceId)) {
      message(t('This request expired. Start again from the tab you want to record.',
        '录制请求已过期。请从要录制的标签页重新开始。'), true);
      return;
    }
    for (const id of ['mic','audio','countdown']) $(id).checked = options[id];
    return record(options.sourceId);
  }
  const id = params.get('id');
  if (!id) return;
  $('studio').hidden = true;
  message(t('Opening video…', '正在打开视频…'));
  const item = await getItem(id).catch(() => undefined);
  if (item?.kind === 'video' && item.blob) {
    message();
    review(item);
  } else {
    $('new').hidden = false;
    message(t('Video unavailable. Open your library to find another recording.', '无法打开此视频。请到本地图库中选择其他录制。'), true);
  }
}

init();
