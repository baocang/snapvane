#!/usr/bin/env node
// Real MediaRecorder, WebCodecs and browser downloads. Only the source is synthetic.
import assert from 'node:assert/strict'
import {mkdir, readFile, writeFile} from 'node:fs/promises'
import {join, resolve} from 'node:path'
import {chromium} from 'playwright'
import {BufferSource, Input, MP4, WEBM} from 'mediabunny'

const ext = resolve(process.env.SNAPVANE_DIST || 'dist')
const images = process.env.SNAPVANE_MP4_IMAGES
if (images) await mkdir(images, {recursive:true})

function fixture() {
  localStorage.setItem('language', 'en')
  navigator.mediaDevices.getUserMedia = () => { throw Error('Unexpected device access') }
  navigator.mediaDevices.getDisplayMedia = async ({audio}) => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 360
    const ctx = canvas.getContext('2d')
    const stream = canvas.captureStream(24)
    const started = performance.now()
    const draw = () => {
      const t = Math.min(1,(performance.now()-started)/1800)
      const sky = ctx.createLinearGradient(0,0,0,270)
      sky.addColorStop(0,'rgb('+(23+214*t)+', 74, '+(200-90*t)+')')
      sky.addColorStop(1,'#ffdac0')
      ctx.fillStyle = sky
      ctx.fillRect(0,0,640,360)
      ctx.fillStyle = '#ffebb3'
      ctx.beginPath()
      ctx.arc(456,95+t*90,49,0,2*Math.PI)
      ctx.fill()
      for (const [index,color] of ['#6594ea','#335dcf','#102a74'].entries()) {
        ctx.fillStyle = color
        const y = 200+index*48
        const shift = Math.sin(2*Math.PI*t+index)*62
        ctx.beginPath()
        ctx.moveTo(0,y)
        ctx.bezierCurveTo(215+shift,y-175,324+shift,y+135,640,y-42)
        ctx.lineTo(640,360)
        ctx.lineTo(0,360)
        ctx.fill()
      }
      ctx.fillStyle = '#fff'
      ctx.font = '600 28px system-ui'
      ctx.fillText('Westlight',48,89)
      ctx.font = '16px system-ui'
      ctx.fillText('The coastal walk',49,115)
    }
    draw()
    const timer = setInterval(() => {
      if (stream.getVideoTracks()[0].readyState === 'ended') clearInterval(timer)
      else draw()
    },40)
    if (audio) {
      const context = new AudioContext()
      const tone = context.createOscillator()
      const gain = context.createGain()
      gain.gain.value = .05
      const output = context.createMediaStreamDestination()
      tone.connect(gain).connect(output)
      tone.start()
      await context.resume()
      stream.addTrack(output.stream.getAudioTracks()[0])
    }
    return stream
  }
}

async function download(page, selector, suffix) {
  const [file] = await Promise.all([page.waitForEvent('download'), page.click(selector)])
  assert.ok(file.suggestedFilename().endsWith(suffix),file.suggestedFilename())
  const bytes = await readFile(await file.path())
  assert.ok(bytes.length>500,'Empty recording')
  return bytes
}

async function inspect(page, selector, audio, expectedDuration) {
  const bytes = await download(page, selector, '.mp4')
  assert.equal(bytes.toString('ascii',4,8),'ftyp')
  const file = new Input({formats:[MP4],source:new BufferSource(bytes)})
  let duration
  try {
    const track = await file.getPrimaryVideoTrack()
    assert.equal(await track.getCodec(),'avc')
    assert.deepEqual([await track.getDisplayWidth(),await track.getDisplayHeight()],[640,360])
    assert.equal((await file.getAudioTracks()).length,Number(audio))
    if (audio) assert.equal(await (await file.getPrimaryAudioTrack()).getCodec(),'aac')
    duration = await file.getDurationFromMetadata()
    assert.ok(Math.abs(duration-expectedDuration)<.2, 'Unexpected duration '+duration+' vs '+expectedDuration)
  } finally { file.dispose() }

  // Decode the exported file, not the original video element or its WebM source.
  const {colors,peak} = await page.evaluate(async ({base64,audio}) => {
    const bytes = Uint8Array.from(atob(base64),char => char.charCodeAt(0))
    const url = URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}))
    const video = document.createElement('video')
    video.muted = true
    const wait = type => new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(Error(type+' timed out')),5000)
      video.addEventListener(type,() => { clearTimeout(timer); resolve() },{once:true})
    })
    try {
      const loaded = wait('loadeddata')
      video.src = url
      await loaded
      const colors = []
      const ctx = document.createElement('canvas').getContext('2d')
      for (const fraction of [.15,.8]) {
        const sought = wait('seeked')
        video.currentTime = video.duration*fraction
        await sought
        ctx.drawImage(video,0,0,160,90)
        colors.push([...ctx.getImageData(4,4,1,1).data].slice(0,3))
      }
      let peak = 0
      if (audio) {
        const decoded = await new OfflineAudioContext(1,48000,48000).decodeAudioData(bytes.buffer)
        for (const sample of decoded.getChannelData(0)) peak = Math.max(peak,Math.abs(sample))
      }
      return {colors,peak}
    } finally { URL.revokeObjectURL(url) }
  },{base64:bytes.toString('base64'),audio})
  assert.ok(colors[0][2] > 145 && colors[1][0] > colors[0][0]+42,JSON.stringify(colors))
  if (audio) assert.ok(peak>.005,'Silent AAC track')
  console.log('PASS',selector,'MP4 H.264 640×360',duration.toFixed(3)+'s',audio?'AAC peak '+peak.toFixed(4):'silent','decoded frames',JSON.stringify(colors))
  return bytes
}

const context = await chromium.launchPersistentContext('',{
  headless:true,channel:'chromium',viewport:{width:1280,height:800},
  executablePath:process.env.SNAPVANE_TEST_CHROME || undefined,
  args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--host-resolver-rules=MAP * ~NOTFOUND']
})
context.setDefaultTimeout(15000)
const errors = []
context.on('weberror',event => errors.push(event.error().message))
const page = context.pages()[0]
try {
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const root = worker.url().replace(/background\.js$/,'')
  assert.ok(root.startsWith('chrome-extension://'))
  await page.addInitScript(fixture)
  const ready = async () => {
    await page.waitForSelector('#download-mp4')
    await page.waitForFunction(() => document.querySelector('#player').readyState>=2)
    assert.match(page.url(),/recorder\.html\?id=/)
    return page.evaluate(() => document.querySelector('#player').duration)
  }
  const record = async audio => {
    await page.goto(root+'recorder.html?mic=0&countdown=0&audio='+Number(audio))
    await page.click('#start')
    await page.waitForSelector('#pause')
    await page.waitForTimeout(2030)
    await page.click('#stop')
    return ready()
  }
  const snap = async name => {
    if (images) await page.screenshot({path:join(images,name+'.png')})
  }
  const duration = await record(true)
  const original = page.url()
  await snap('review')
  const webm = await download(page,'#download','.webm')
  const input = new Input({formats:[WEBM],source:new BufferSource(webm)})
  try { assert.equal(await input.getFormat(),WEBM) } finally { input.dispose() }
  const mp4 = await inspect(page,'#download-mp4',true,duration)
  if (images) await writeFile(join(images,'sample.mp4'),mp4)
  const canceled = []
  const onDownload = file => canceled.push(file.suggestedFilename())
  page.on('download',onDownload)
  await page.evaluate(() => {
    document.querySelector('#download-mp4').click()
    document.querySelector('#cancel-mp4').click()
  })
  assert.equal(await page.locator('#video-export').count(),0)
  await page.waitForTimeout(300)
  page.off('download',onDownload)
  assert.deepEqual(canceled,[])
  // Simulate failure to launch the encoder. Recovery must still return the
  // exact saved file, including its original audio.
  await page.evaluate(() => {
    const NativeWorker = window.Worker
    window.Worker = class { constructor(){throw Error('No encoder')} }
    try { document.querySelector('#download-mp4').click() }
    finally { window.Worker = NativeWorker }
  })
  await page.waitForSelector('#export-warning:visible')
  assert.ok((await download(page,'#library-webm','.webm')).equals(webm))
  console.log('PASS canceled conversion starts no download, failed conversion offers original WebM')
  await page.click('#trim')
  await page.locator('#from').fill('0.3')
  await page.locator('#to').fill('1.7')
  await inspect(page,'#download-mp4',true,1.4)
  assert.equal(page.url(),original)
  for (const width of [375,610,611,681,795,796,966,1280]) {
    await page.setViewportSize({width,height:800})
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)
    assert.equal(overflow,0,'Overflow at width '+width)
  }
  console.log('PASS selected interval exports directly, preview fits at 375–1280 px')
  await page.click('#save-trim')
  await page.waitForURL(url=>url.href!==original)
  await ready()
  await inspect(page,'#download-mp4',true,1.4)
  console.log('PASS saved clip has its own MP4 download and duration')
  await page.goto(root+'library.html')
  const tile = page.locator('article').last()
  await tile.locator('.download').click()
  await page.waitForSelector('#library-mp4')
  await snap('library')
  await inspect(page,'#library-mp4',true,duration)
  await page.reload()
  await tile.locator('.download').click()
  const copy = await download(page,'#library-webm','.webm')
  assert.ok(copy.equals(webm),'Library source changed during MP4 export')
  assert.equal(await page.locator('article').count(),2)
  console.log('PASS library MP4 export preserves byte-identical original WebM and item count')
  const silent = await record(false)
  await inspect(page,'#download-mp4',false,silent)
  assert.deepEqual(errors,[])
} catch (error) {
  console.error(await page.locator('body').innerText(),errors)
  throw error
} finally { await context.close() }
