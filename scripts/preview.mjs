#!/usr/bin/env node
import {chromium} from 'playwright'
import {access, mkdir, readFile} from 'node:fs/promises'
import {resolve, parse} from 'node:path'
import {fileURLToPath} from 'node:url'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'

process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const check = process.argv.includes('--check')
const ext = resolve('dist')
const site = 'https://snapvane.invalid/try'
const fixture = await readFile('tests/sample.html', 'utf8')
await access(resolve(ext,'manifest.json'))
const downloads=resolve('artifacts/review-downloads')
const profile=resolve('artifacts/review-profile')
if (!check) await mkdir(downloads,{recursive:true})
const context = await chromium.launchPersistentContext(check?'':profile, {
  channel:'chromium', headless:check, viewport:check?{width:1280,height:800}:null, acceptDownloads:true,
  args:['--disable-extensions-except='+ext,'--load-extension='+ext,'--window-size=1320,900'],
})
try {
  // Serve only our fictional walk from memory. The demonstration has no host or port to expose.
  await context.route('https://snapvane.invalid/**',route=>route.fulfill({
    status:200,contentType:'text/html; charset=utf-8',body:fixture
  }))
  const worker=context.serviceWorkers().find(w=>w.url().endsWith('/background.js')) ||
    await context.waitForEvent('serviceworker',{predicate:w=>w.url().endsWith('/background.js'),timeout:10000})
  const id=new URL(worker.url()).hostname
  const version=await worker.evaluate(async ()=>{
    const manifest=chrome.runtime.getManifest()
    if (!chrome.tabCapture?.getMediaStreamId || !await chrome.permissions.contains({permissions:['tabCapture']})) {
      throw new Error('Snapvane is missing the current-tab recording permission')
    }
    return manifest.version
  })
  console.log('Snapvane',version,'active in preview with tabCapture granted')
  const sample=context.pages()[0] || await context.newPage()
  const track = page => {
    page.on('download', async file=>{
      const {name,ext}=parse(file.suggestedFilename())
      const destination=resolve(downloads,name+'-'+randomUUID().slice(0,6)+ext)
      try { await file.saveAs(destination); console.log('Saved',destination) }
      catch (error) { console.error('Download failed',error.message) }
    })
  }
  context.on('page',track)
  context.pages().forEach(track)
  await sample.goto(site)
  await sample.bringToFront()
  const client=await context.browser().newBrowserCDPSession()
  const targets=await client.send('Target.getTargets',{filter:[{type:'tab'}]})
  const tab=targets.targetInfos.find(t=>t.url===site) || targets.targetInfos[0]
  await client.send('Extensions.triggerAction',{id,targetId:tab.targetId})
  console.log('Snapvane is running in a separate Chrome for Testing profile.')
  if (check) {
    await sample.waitForTimeout(500)
    const targets=await client.send('Target.getTargets')
    if (!targets.targetInfos.some(t=>t.url==='chrome-extension://'+id+'/popup.html')) throw Error('Popup unavailable')
    console.log('PASS preview launcher loads the sample site and extension popup')
  } else {
    console.log('The sample page is local. Click the puzzle icon in Chrome to reopen Snapvane.')
    console.log('Review downloads are saved in',downloads)
    console.log('Close this Chrome for Testing window to leave the preview.')
    const closed=once(context,'close')
    const onPageClosed = () => setTimeout(()=>{if(!context.pages().length) void context.close().catch(()=>{})},500)
    context.pages().forEach(p=>p.once('close',onPageClosed))
    context.on('page',p=>p.once('close',onPageClosed))
    await closed
  }
} finally {
  await context.close().catch(()=>{})
}
