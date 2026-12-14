#!/usr/bin/env node
// Exercise the installed extension through its toolbar, without media mocks,
// picker automation or a microphone. Both tabs come from in-memory fixtures.
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {setTimeout as wait} from 'node:timers/promises'
import {chromium} from 'playwright'
import {BufferSource, Input, MP4, WEBM} from 'mediabunny'
import {toolbar} from './toolbar.mjs'

const ext = resolve(process.env.SNAPVANE_DIST || 'dist')
const host = 'https://direct-tab.invalid/'
const context = await chromium.launchPersistentContext('', {
  // Chrome's mute flag also silences tab capture. Disable the output device
  // instead and analyze the waveform offline in this disposable profile.
  headless:true, ignoreDefaultArgs:['--mute-audio'], channel:'chromium', viewport:{width:960, height:640},
  executablePath:process.env.SNAPVANE_TEST_CHROME || undefined,
  args:['--disable-extensions-except='+ext,'--load-extension='+ext,
    '--disable-audio-output','--host-resolver-rules=MAP * ~NOTFOUND']
})
context.setDefaultTimeout(10000)
const errors = []
context.on('weberror', e => errors.push(e.error().message))

// Give Chrome a trusted input event on the extension button, just as for a user click.
async function pressRecord(popup) {
  const point = await popup.evaluate(`(() => {
    const button = document.querySelector('#record-tab')
    if (!button?.checkVisibility() || button.disabled) return null
    const rect = button.getBoundingClientRect()
    return {x:rect.x + rect.width/2,y:rect.y + rect.height/2}
  })()`)
  assert.ok(point,'Current-tab record button is unavailable')
  for (const type of ['mousePressed','mouseReleased']) {
    await popup.send('Input.dispatchMouseEvent',{type,...point,button:'left',clickCount:1})
  }
}

async function checkFile(recorder, sound, mp4=false) {
  await recorder.waitForSelector('#player:visible, #message.warning:visible')
  assert.ok(!await recorder.isVisible('#message.warning'),await recorder.textContent('#message'))
  await recorder.waitForFunction(()=>document.getElementById('player').readyState >= 2)
  assert.match(recorder.url(),/recorder\.html\?id=/)
  await recorder.bringToFront()
  const pending = recorder.waitForEvent('download')
  await recorder.click(mp4 ? '#download-mp4' : '#download')
  const download = await pending
  assert.ok(download.suggestedFilename().endsWith(mp4 ? '.mp4' : '.webm'))
  const bytes = await readFile(await download.path())
  const file = new Input({formats:[mp4 ? MP4 : WEBM],source:new BufferSource(bytes)})
  try {
    const video = await file.getPrimaryVideoTrack()
    assert.ok(video, 'No video in export')
    const duration = await file.getDurationFromMetadata()
    assert.ok(duration > 0.6 && Number.isFinite(duration),'Bad duration '+duration)
    assert.equal((await file.getAudioTracks()).length,sound ? 1 : 0)
    const width = await video.getDisplayWidth(), height = await video.getDisplayHeight()
    assert.deepEqual([width,height],[960,640])
    if (mp4) {
      assert.equal(await video.getCodec(),'avc')
      if (sound) assert.equal(await (await file.getPrimaryAudioTrack()).getCodec(),'aac')
    }
    console.log('PASS downloaded',width+'×'+height,mp4?'MP4':'WebM',duration+'s',sound?'with tab audio':'silent')
  } finally { file.dispose() }
  // Decode the actual download rather than the live stream or the editor canvas.
  const {frames,amplitude} = await recorder.evaluate(async ({base64,sound,mp4})=>{
    const data = Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
    const video = document.createElement('video')
    video.muted = true
    const url = URL.createObjectURL(new Blob([data],{type:mp4?'video/mp4':'video/webm'}))
    const ctx = document.createElement('canvas').getContext('2d')
    const once = type=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Media event timed out: '+type)),5000)
      video.addEventListener(type,()=>{clearTimeout(timer); resolve()},{once:true})
    })
    try {
      const loaded=once('loadeddata')
      video.src=url
      await loaded
      const frames=[]
      for (const position of [.2,.85]) {
        const seek=once('seeked')
        video.currentTime=video.duration*position
        await seek
        ctx.drawImage(video,0,0,8,8)
        frames.push([...ctx.getImageData(4,4,1,1).data].slice(0,3))
      }
      let amplitude = 0
      if (sound) {
        const audio = new OfflineAudioContext(1,48000,48000)
        const decoded = await audio.decodeAudioData(data.buffer)
        for (const v of decoded.getChannelData(0)) amplitude=Math.max(amplitude,Math.abs(v))
      }
      return {frames,amplitude}
    } finally {URL.revokeObjectURL(url)}
  },{base64:bytes.toString('base64'),sound,mp4})
  assert.ok(frames[0][2]>180 && frames[0][0]<80,JSON.stringify(frames))
  if (sound) {
    assert.ok(amplitude>.0001,'Tab audio stream was silent')
    console.log('PASS produced non-silent synthetic tab audio, decoded peak',amplitude.toFixed(4))
  } else {
    assert.ok(frames[1][0]>180 && frames[1][1]<100 && frames[1][2]<80,JSON.stringify(frames))
    console.log('PASS downloaded blue and red source frames while green decoy was active',JSON.stringify(frames))
  }
}

try {
  await context.route(/^https?:/,route=>{
    const url = route.request().url()
    if (![host+'source',host+'decoy'].includes(url)) return route.abort()
    return route.fulfill({contentType:'text/html',body:`<!doctype html>
      <title>${url}</title>
      <style>
        body{background:${url.endsWith('source')?'#1234e0':'#14e654'};margin:0}
        div{position:fixed;top:88%;width:10vw;height:10vh;background:white;animation:slide .6s alternate linear infinite}
        @keyframes slide{from{left:0}to{left:90vw}}
      </style><div></div>`})
  })
  const browser = await context.browser().newBrowserCDPSession()
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const id = new URL(worker.url()).hostname
  const source = context.pages()[0]
  const decoy = await context.newPage()
  await source.goto(host+'source')
  await decoy.goto(host+'decoy')
  const active = () => worker.evaluate(async()=> (await chrome.tabs.query({active:true,currentWindow:true}))[0].id)
  const captured = () => worker.evaluate(async()=> (await chrome.tabCapture.getCapturedTabs()).filter(t=>t.status==='active').map(t=>t.tabId))
  await decoy.bringToFront()
  const decoyId = await active()
  await source.bringToFront()
  const sourceId = await active()
  assert.notEqual(sourceId,decoyId)
  const recordState = async expected => {
    for(let i=0;i<100;i++){
      const state=await worker.evaluate(async()=> (await chrome.storage.session.get('record')).record?.state)
      if (state===expected) return
      await wait(50)
    }
    throw Error('No expected recording state: '+(expected||'idle'))
  }
  const open = async (audio,countdown,cancel=false)=>{
    await source.bringToFront()
    const action=await toolbar(browser,id,source)
    await action.click('#record')
    for (const [input,value] of Object.entries({mic:false,audio,countdown})) {
      if (await action.evaluate('document.getElementById("'+input+'").checked')!==value) await action.click('#'+input)
    }
    const start=Date.now()
    const [recorder]=await Promise.all([context.waitForEvent('page'),pressRecord(action)])
    await recorder.waitForURL('chrome-extension://'+id+'/recorder.html*')
    if (cancel){
      await recordState('countdown')
      const controls=await toolbar(browser,id,source)
      assert.ok(await controls.evaluate('document.getElementById("stop").checkVisibility() && !document.getElementById("pause").checkVisibility()'))
      await controls.click('#stop')
      await recordState(undefined)
      assert.deepEqual(await captured(),[])
      if (!recorder.isClosed()) await recorder.waitForEvent('close',{timeout:3000})
      console.log('PASS toolbar cancellation during countdown releases the captured tab')
      return
    }
    await recorder.waitForSelector('#pause:visible, #message.warning:visible')
    assert.ok(!await recorder.isVisible('#message.warning'),await recorder.textContent('#message'))
    if(countdown) assert.ok(Date.now()-start>=2750,'Countdown skipped')
    await recordState('recording')
    assert.equal(await active(),sourceId,'Recorder took focus from selected tab')
    assert.deepEqual(await captured(),[sourceId])
    console.log('PASS direct toolbar start, original tab stays active, no source picker'+(countdown?', countdown honored':''))
    return recorder
  }

  const silent=await open(false,false)
  await wait(1050)
  await decoy.bringToFront()
  const controls=await toolbar(browser,id,decoy)
  assert.ok(await controls.evaluate('document.querySelector("#pause").checkVisibility()'))
  await controls.click('#pause')
  await recordState('paused')
  const elapsed=await silent.textContent('#timer')
  await source.evaluate(()=>{document.body.style.background='#ec341d'})
  await wait(1100)
  assert.equal(await silent.textContent('#timer'),elapsed)
  await controls.click('#pause')
  await recordState('recording')
  await wait(1250)
  assert.equal(await active(),decoyId)
  assert.deepEqual(await captured(),[sourceId])
  await controls.click('#stop')
  await checkFile(silent,false)
  await checkFile(silent,false,true)
  assert.deepEqual(await captured(),[])
  await silent.close()
  console.log('PASS pause, resume and stop from a different tab, capture released')

  await open(false,true,true)
  await source.bringToFront()
  await source.evaluate(async()=>{
    document.body.style.background='#1234e0'
    const audio=window.testAudio=new AudioContext()
    const osc=audio.createOscillator()
    const gain=audio.createGain()
    osc.frequency.value=24
    gain.gain.value=.0012
    osc.connect(gain).connect(audio.destination)
    osc.start()
    await audio.resume()
  })
  const withAudio=await open(true,true)
  await wait(1550)
  const monitor=await worker.evaluate(async()=>{
    const {record}=await chrome.storage.session.get('record')
    const tab=await chrome.tabs.get(record.tabId)
    return tab.audible && !tab.mutedInfo.muted
  })
  assert.ok(monitor,'The tab recording monitor was silent')
  console.log('PASS Chrome reports the recorder is playing tab audio')
  await source.close()
  await checkFile(withAudio,true)
  await checkFile(withAudio,true,true)
  assert.deepEqual(await captured(),[])
  assert.deepEqual(errors,[])
  console.log('PASS automatic save and cleanup when recorded tab closes')
} finally {
  await context.close()
}
