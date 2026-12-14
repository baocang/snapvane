#!/usr/bin/env node
// Synthetic high-DPI recording, including IndexedDB round-trip and original WebM verification.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import {Input, MP4, WEBM, BufferSource} from 'mediabunny'

const ext=resolve(process.env.SNAPVANE_DIST || 'dist')
const c=await chromium.launchPersistentContext('',{channel:'chromium',executablePath:process.env.SNAPVANE_TEST_CHROME||undefined,headless:true,viewport:{width:1280,height:800},args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--host-resolver-rules=MAP * ~NOTFOUND','--disable-audio-output']})
c.setDefaultTimeout(15000)
try {
  const sw=c.serviceWorkers()[0]||await c.waitForEvent('serviceworker')
  const page=c.pages()[0]
  const root=sw.url().replace(/background\.js$/,'')
  await page.addInitScript(()=>{
    navigator.mediaDevices.getUserMedia=()=>{throw Error('Unexpected device')}
    navigator.mediaDevices.getDisplayMedia=async()=>{
      const canvas=document.createElement('canvas')
      canvas.width=5120
      canvas.height=2160
      const ctx=canvas.getContext('2d',{alpha:false})
      const stream=canvas.captureStream(5)
      const timer=setInterval(()=>{
        if (stream.getVideoTracks()[0].readyState!=='live')return clearInterval(timer)
        ctx.fillStyle='#1234da'
        ctx.fillRect(0,0,5120,2160)
        ctx.fillStyle='#f83928'
        ctx.fillRect(Math.round(performance.now())%4940,0,180,180)
      },190)
      const audio=new AudioContext()
      const osc=audio.createOscillator()
      const bus=audio.createMediaStreamDestination()
      const gain=audio.createGain()
      gain.gain.value=.01
      osc.connect(gain).connect(bus)
      osc.start()
      await audio.resume()
      stream.addTrack(bus.stream.getAudioTracks()[0])
      return stream
    }
  })
  await page.goto(root+'recorder.html?countdown=0&audio=1&mic=0')
  await page.click('#start')
  await page.waitForSelector('#pause')
  await page.waitForTimeout(1500)
  await page.click('#stop')
  await page.waitForSelector('#download-mp4')
  await page.reload()
  await page.waitForSelector('#download-mp4')
  const grab=async selector=>{
    const done=page.waitForEvent('download')
    const error=page.waitForSelector('#export-warning:visible').then(async()=>{throw Error(await page.innerText('#export-warning'))})
    await page.click(selector)
    const item=await Promise.race([done,error])
    return readFile(await item.path())
  }
  const webm=await grab('#download')
  const input=new Input({formats:[WEBM],source:new BufferSource(webm)})
  const original=await input.getPrimaryVideoTrack()
  const length=await input.getDurationFromMetadata()
  assert.deepEqual([await original.getDisplayWidth(),await original.getDisplayHeight()],[5120,2160])
  input.dispose()
  const bytes=await grab('#download-mp4')
  const mp4=new Input({formats:[MP4],source:new BufferSource(bytes)})
  const out=await mp4.getPrimaryVideoTrack()
  const w=await out.getDisplayWidth(), h=await out.getDisplayHeight()
  assert.equal(await out.getCodec(),'avc')
  assert.equal(await (await mp4.getPrimaryAudioTrack()).getCodec(),'aac')
  assert.ok(w>=1280 && w<=5120 && Math.abs(w/h-64/27)<.003)
  assert.ok(Math.abs((await mp4.getDurationFromMetadata())-length)<.2)
  mp4.dispose()
  assert.ok((await grab('#download')).equals(webm))
  console.log('PASS 5120×2160 WebM reloaded from IndexedDB exports H.264 + AAC '+w+'×'+h+' without source changes')
}finally{await c.close()}
