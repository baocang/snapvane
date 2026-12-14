#!/usr/bin/env node
// Run after npm run build. No display, microphone, or system audio is captured.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve, join } from 'node:path';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { WEBM, Input, BufferSource } from 'mediabunny';

const ext = resolve(process.env.SNAPVANE_DIST || 'dist');
const tmp = await mkdtemp(join(tmpdir(), 'snapvane-recorder-'));
let context;

function fakeDevices() {
  if (!localStorage.getItem('language')) localStorage.setItem('language', 'en');
  const tracks = window.testTracks = [];
  const tone = hz => {
    const context = new AudioContext();
    const osc = context.createOscillator();
    const dest = context.createMediaStreamDestination();
    osc.frequency.value = hz;
    osc.connect(dest);
    osc.start();
    const [audio] = dest.stream.getAudioTracks();
    tracks.push(audio);
    return audio;
  };
  navigator.mediaDevices.getUserMedia = async () => {
    if (window.denyMic) throw new DOMException('Denied', 'NotAllowedError');
    return new MediaStream([tone(440)]);
  };
  navigator.mediaDevices.getDisplayMedia = async options => {
    if (!navigator.userActivation.isActive) throw new DOMException('No user activation', 'InvalidStateError');
    if (window.denySharing) throw new DOMException('Denied', 'NotAllowedError');
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    const ctx = canvas.getContext('2d');
    const stream = canvas.captureStream(24);
    const [track] = stream.getVideoTracks();
    const settings = track.getSettings();
    track.getSettings = () => ({ ...settings, displaySurface: 'browser' });
    tracks.push(track);
    const tick = () => {
      ctx.fillStyle = '#1941ad';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = 'white';
      ctx.font = '36px system-ui';
      ctx.fillText('Snapvane · ' + Math.round(performance.now()), 140, 190);
    };
    tick();
    const clock = setInterval(() => track.readyState === 'live' ? tick() : clearInterval(clock), 40);
    if (options.audio) stream.addTrack(tone(880));
    return stream;
  };
}

async function inspectVideo(page, name, withAudio) {
  const download = page.waitForEvent('download');
  await page.click('#download');
  const path = join(tmp, name);
  await (await download).saveAs(path);
  const bytes = await readFile(path);
  assert.ok(bytes.length > 500);
  const video = new Input({ formats: [WEBM], source: new BufferSource(bytes) });
  try {
    const track = await video.getPrimaryVideoTrack();
    assert.equal(await track.getDisplayWidth(), 640);
    assert.equal(await track.getDisplayHeight(), 360);
    assert.equal((await video.getAudioTracks()).length, Number(withAudio));
    const duration = await video.getDurationFromMetadata();
    assert.ok(Number.isFinite(duration) && duration > 0);
    console.log(name, bytes.length + ' bytes', duration + ' s', withAudio ? 'audio' : 'silent');
    return duration;
  } finally {
    video.dispose();
  }
}

try {
  context = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, viewport: { width: 1280, height: 800 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  });
  const errors = [];
  context.on('weberror', error => errors.push(error.error().message));
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const page = context.pages()[0];
  page.setDefaultTimeout(8000);
  page.on('console', line => {
    if (line.type() === 'error') console.error(line.text());
  });
  await page.addInitScript(fakeDevices);
  const url = worker.url().replace(/\/background\.js$/, '/recorder.html');
  assert.ok(url.startsWith('chrome-extension://'));
  await page.goto(url + '?mic=1&audio=1&countdown=0');
  await page.waitForSelector('#start');
  assert.ok(await page.isChecked('#mic'));
  assert.ok(await page.isChecked('#audio'));
  assert.ok(!await page.isChecked('#countdown'));
  const snap = async name => {
    if (process.env.SNAPVANE_RECORDER_IMAGES) {
      await page.screenshot({ path: join(process.env.SNAPVANE_RECORDER_IMAGES, name + '.png') });
    }
  };
  await snap('setup');
  await page.click('#start');
  await page.waitForSelector('#pause');
  await page.waitForTimeout(1000);
  await page.click('#mute');
  assert.equal(await page.getAttribute('#mute', 'aria-pressed'), 'true');
  await page.click('#mute');
  await snap('recording');

  const other = await context.newPage();
  other.setDefaultTimeout(5000);
  await other.addInitScript(fakeDevices);
  await other.goto(url);
  await other.click('#start');
  await other.waitForSelector('#message.warning');
  assert.match(await other.textContent('#message'), /already open/);
  assert.equal(await other.evaluate(() => window.testTracks.length), 0);
  await other.goto(worker.url().replace(/\/background\.js$/, '/popup.html'));
  await other.click('#pause');
  await page.waitForFunction(() => document.querySelector('#state').textContent === 'Paused');
  const elapsed = await page.textContent('#timer');
  await page.waitForTimeout(1100);
  assert.equal(await page.textContent('#timer'), elapsed);
  await other.click('#pause');
  await page.waitForFunction(() => document.querySelector('#state').textContent === 'Recording');
  await page.bringToFront();
  await page.waitForTimeout(1100);
  await other.click('#stop');
  await page.waitForSelector('#player');
  await page.waitForFunction(() => document.querySelector('#player').readyState >= 2);
  assert.ok(await page.evaluate(() => window.testTracks.every(track => track.readyState === 'ended')));
  assert.ok(!await page.isVisible('#message.warning'), await page.textContent('#message'));
  assert.equal(await worker.evaluate(async () => !!(await chrome.storage.session.get('record')).record), false);
  const original = page.url();
  assert.match(original, /\?id=/);
  const duration = await inspectVideo(page, 'original.webm', true);
  assert.ok(duration > 1.1);
  await page.click('#trim');
  await page.locator('#from').fill('0.3');
  await page.locator('#end-time').fill('00:01.00');
  await page.keyboard.press('Enter');
  assert.equal(await page.inputValue('#to'), '1');
  await snap('trim');
  await page.click('#play-selection');
  await page.waitForFunction(() => {
    const player = document.querySelector('#player');
    return player.paused && player.currentTime >= 1;
  });
  await page.click('#save-trim');
  await page.waitForSelector('#trim');
  assert.notEqual(page.url(), original);
  assert.ok(!await page.isVisible('#message.warning'), await page.textContent('#message'));
  const clipped = await inspectVideo(page, 'clip.webm', true);
  assert.ok(Math.abs(clipped - .7) < .18);
  await page.goto(original);
  await page.waitForFunction(() => document.querySelector('#player').readyState >= 2);
  assert.ok(Math.abs(await page.evaluate(() => document.querySelector('#player').duration) - duration) < .16);
  console.log('PASS lock, popup commands, pause, mic toggle, local WebM, clip export and library playback');

  await page.goto(url);
  await page.click('#start');
  await page.waitForSelector('#cancel');
  await page.click('#cancel');
  await page.waitForSelector('#start');
  assert.ok(await page.evaluate(() => window.testTracks.every(track => track.readyState === 'ended')));
  await page.evaluate(() => { window.denySharing = true; });
  await page.click('#start');
  await page.waitForSelector('#message.warning');
  assert.match(await page.textContent('#message'), /canceled or blocked/);
  await page.evaluate(() => { window.denySharing = false; window.denyMic = true; });
  await page.check('#mic');
  await page.click('#start');
  await page.waitForFunction(() => document.querySelector('#message').textContent.includes('Microphone unavailable'));
  assert.ok(await page.evaluate(() => window.testTracks.every(track => track.readyState === 'ended')));
  await page.uncheck('#mic');
  await page.uncheck('#countdown');
  await page.click('#start');
  await page.waitForSelector('#pause');
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.testTracks.at(-1).dispatchEvent(new Event('ended')));
  await page.waitForSelector('#player');
  await inspectVideo(page, 'silent.webm', false);
  assert.ok(!await page.isVisible('#confirm-download'));
  await page.goto(url + '?mic=0&audio=0&countdown=0');
  await page.evaluate(() => {
    // Simulate a failed write after the metadata was queued.
    const add = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function (...args) {
      if (this.name === 'media') throw new DOMException('Storage full', 'QuotaExceededError');
      return add.apply(this, args);
    };
  });
  const verifyProtection = async expected => {
    assert.equal(await page.isDisabled('#trim'), expected);
    assert.equal(await page.isDisabled('#new'), expected);
    assert.equal(await page.evaluate(() => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    }), expected);
  };
  await page.click('#start');
  await page.waitForSelector('#pause');
  await page.waitForTimeout(1100);
  await page.click('#stop');
  await page.waitForSelector('#message.warning');
  await verifyProtection(true);
  assert.ok(!await page.isVisible('#confirm-download'));
  // The download request can be canceled even after the click handler runs.
  await page.locator('#download').evaluate(link => {
    link.addEventListener('click', event => event.preventDefault(), { once: true });
  });
  await page.click('#download');
  await page.waitForSelector('#confirm-download');
  await verifyProtection(true);
  await inspectVideo(page, 'recovered.webm', false);
  await verifyProtection(true);
  await page.click('#confirm-download');
  await verifyProtection(false);
  assert.ok(!await page.isVisible('#confirm-download'));
  await page.click('#trim');
  await page.locator('#from').fill('0.2');
  await page.click('#save-trim');
  await page.waitForSelector('#cut', { state: 'hidden' });
  await verifyProtection(true);
  assert.ok(!await page.isVisible('#confirm-download'));
  await inspectVideo(page, 'recovered-clip.webm', false);
  await page.click('#confirm-download');
  await verifyProtection(false);
  console.log('PASS failed library writes protect recordings and clips until explicit confirmation, even after a canceled download');
  await page.goto(url);
  await page.evaluate(() => { localStorage.setItem('language', 'zh'); });
  await page.setViewportSize({ width: 375, height: 667 });
  await page.reload();
  await page.waitForSelector('#start');
  assert.equal(await page.textContent('#title'), '录制屏幕');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  await snap('setup-zh');
  assert.deepEqual(errors, []);
  console.log('PASS countdown cancel, denied screen and mic, track cleanup, browser stop, silent WebM');
} finally {
  await context?.close();
  await rm(tmp, { recursive: true, force: true });
}
