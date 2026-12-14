#!/usr/bin/env node
// Smoke-test Chrome's real tab capture. Run after npm run build.
// Only the randomly named test tab in this fresh, headless profile is eligible.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {resolve} from 'node:path'
import {readFile} from 'node:fs/promises'
import {chromium} from 'playwright'
import {BufferSource, Input, WEBM} from 'mediabunny'

const ext = resolve('dist')
const title = 'Snapvane Test Pattern ' + randomUUID()
const fixture = 'https://snapvane.invalid/test-pattern'
const context = await chromium.launchPersistentContext('', {
  headless:true, channel:'chromium', viewport:{width:960, height:640},
  args:[
    '--disable-extensions-except=' + ext, '--load-extension=' + ext,
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--auto-select-tab-capture-source-by-title=' + title
  ]
})
context.setDefaultTimeout(10000)
const errors = []
context.on('weberror', event => errors.push(event.error().message))
try {
  await context.route(/^https?:/, route => route.request().url() === fixture
    ? route.fulfill({contentType:'text/html', body:`<!DOCTYPE html>
        <title>${title}</title>
        <style>
          body { margin:0; background:#1234e0 }
          div { width:10vw; height:12vh; position:absolute; top:85vh; background:white;
                animation:slide .7s linear alternate infinite }
          @keyframes slide { from { left:0 } to { left:90vw } }
        </style><div></div>`})
    : route.abort())
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const source = context.pages()[0]
  await source.goto(fixture)
  assert.equal(await source.title(),title)
  const recorder = await context.newPage()
  const url = new URL('/recorder.html?mic=0&audio=0&countdown=0',worker.url())
  assert.equal(url.protocol,'chrome-extension:')
  await recorder.goto(url.href)
  await recorder.waitForSelector('#start')
  assert.equal(context.pages().length,2)
  for (const id of ['mic','audio','countdown']) assert.equal(await recorder.isChecked('#'+id),false)
  await recorder.click('#start')
  await recorder.waitForSelector('#pause:visible, #message.warning:visible')
  assert.equal(await recorder.isVisible('#message.warning'),false,await recorder.textContent('#message'))
  await recorder.waitForFunction(() => document.querySelector('#live').readyState >= 2)
  const stream = await recorder.locator('#live').evaluate(video => {
    const track = video.srcObject.getVideoTracks()[0]
    return {...track.getSettings(), audio:video.srcObject.getAudioTracks().length}
  })
  assert.equal(stream.displaySurface,'browser')
  assert.equal(stream.audio,0)
  console.log('PASS native Chrome tab stream',stream.width+'×'+stream.height,'no audio')
  await recorder.waitForTimeout(1200)
  await recorder.click('#pause')
  const elapsed = await recorder.textContent('#timer')
  await source.evaluate(() => { document.body.style.background = '#ee391e' })
  await recorder.waitForTimeout(1100)
  assert.equal(await recorder.textContent('#timer'),elapsed)
  await recorder.click('#pause')
  await recorder.waitForTimeout(1250)
  await recorder.click('#stop')
  await recorder.waitForSelector('#player')
  await recorder.waitForFunction(() => document.querySelector('#player').readyState >= 2)
  assert.match(recorder.url(),/recorder\.html\?id=/)
  assert.equal(await recorder.isVisible('#message.warning'),false,await recorder.textContent('#message'))
  const pending = recorder.waitForEvent('download')
  await recorder.click('#download')
  const download = await pending
  assert.match(download.suggestedFilename(),/\.webm$/)
  const bytes = await readFile(await download.path())
  const file = new Input({formats:[WEBM], source:new BufferSource(bytes)})
  try {
    const video = await file.getPrimaryVideoTrack()
    const duration = await file.getDurationFromMetadata()
    const codec = await video.getCodec()
    assert.match(codec,/^vp[89]$/)
    assert.equal(await video.getDisplayWidth(),stream.width)
    assert.equal(await video.getDisplayHeight(),stream.height)
    assert.equal((await file.getAudioTracks()).length,0)
    assert.ok(duration > 1.6 && duration < 3.4,'unexpected duration '+duration)
    console.log('PASS downloaded WebM',codec,bytes.length+' bytes',duration+' s')
  } finally {
    file.dispose()
  }
  // Decode the exported footage, verifying that both test colors survived.
  const frames = await recorder.locator('#player').evaluate(async video => {
    const ctx = document.createElement('canvas').getContext('2d')
    const sample = async time => {
      await new Promise((resolve,reject) => {
        const timeout = setTimeout(() => reject(new Error('Seek timed out')),5000)
        video.addEventListener('seeked',() => { clearTimeout(timeout); resolve() },{once:true})
        video.currentTime = time
      })
      ctx.drawImage(video,0,0,8,8)
      return [...ctx.getImageData(4,4,1,1).data].slice(0,3)
    }
    return [await sample(.35),await sample(video.duration-.4)]
  })
  const [blue,red] = frames
  assert.ok(blue[2] > 180 && blue[0] < 80 && red[0] > 180 && red[2] < 80,JSON.stringify(frames))
  assert.deepEqual(errors,[])
  console.log('PASS paused timer, resume, local save, decoded blue and red frames',JSON.stringify(frames))
} finally {
  await context.close()
}
