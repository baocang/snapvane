#!/usr/bin/env node
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {resolve} from 'node:path'
import {chromium} from 'playwright'
import sharp from 'sharp'
import {toolbar} from './toolbar.mjs'

const ext=resolve(process.env.SNAPVANE_DIST || 'dist')
const captureAssets=process.env.STORE_ASSETS === '1'
const width=1280, height=800
const locale=process.env.TEST_LOCALE || 'en'
const zh = locale === 'zh_CN'
const dir='store/screenshots/'+locale
const sample = await readFile('tests/sample.html','utf8')
const site = 'https://fixture.invalid/fieldnotes'
const context=await chromium.launchPersistentContext('',{
  channel:'chromium',headless:true,viewport:{width,height},deviceScaleFactor:1,
  args:['--disable-extensions-except='+ext,'--load-extension='+ext,
    '--host-resolver-rules=MAP * ~NOTFOUND','--auto-select-tab-capture-source-by-title=Westlight Fieldnotes']
})
context.setDefaultTimeout(9000)
const errors=[]
context.on('weberror',e=>errors.push(e.error().message))
async function save(data, name, store=false) {
  if (!captureAssets) return
  const target=store?dir:'artifacts/qa'
  await mkdir(target,{recursive:true})
  const image = sharp(data)
  if (store) {
    const info=await image.metadata()
    assert.deepEqual([info.width,info.height],[1280,800])
  }
  await image.removeAlpha().png({compressionLevel:9}).toFile(target+'/'+name+'.png')
}
async function drag(page, x, y, dx, dy) {
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x+dx,y+dy,{steps:12})
  await page.mouse.up()
}
async function downloaded(page, selector) {
  const pending=page.waitForEvent('download')
  await page.click(selector)
  const file=await pending
  return await readFile(await file.path())
}
async function waitLibrary(page,n) {
  await page.waitForFunction(n=>document.querySelectorAll('#results article').length===n,n)
}
try {
  await context.route(/^https?:/, r=>r.request().url()===site?
    r.fulfill({contentType:'text/html',body:sample}):r.abort())
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const id = new URL(worker.url()).hostname
  const root='chrome-extension://'+id+'/'
  const browser=await context.browser().newBrowserCDPSession()
  const page=context.pages()[0]
  const m=await worker.evaluate(()=>chrome.runtime.getManifest())
  assert.deepEqual(m.permissions.sort(),['activeTab','scripting','storage','tabCapture'])
  assert.ok(!m.host_permissions && !m.content_scripts)
  await page.goto(root+'popup.html')
  await page.waitForSelector('#shot-full')
  if ((await page.locator('html').getAttribute('lang')) !== (zh?'zh-CN':'en')) {
    await page.click('#language')
    await page.waitForSelector('html[lang="'+(zh?'zh-CN':'en')+'"] #shot-area')
  }
  await page.waitForTimeout(200)
  assert.equal(await page.evaluate(()=>document.body.scrollWidth),374)
  await page.goto(site)
  await page.waitForTimeout(250)
  const original = await page.screenshot()
  const pageHeight = await page.evaluate(()=>document.documentElement.scrollHeight)
  const action = async () => {
    await page.bringToFront()
    return await toolbar(browser,id,page)
  }
  const getEditor = async () => {
    const editor = await context.waitForEvent('page')
    await editor.waitForURL(root+'editor.html?id=*')
    await editor.waitForSelector('#sheet')
    await editor.waitForTimeout(130)
    return editor
  }
  const delay=await action()
  await delay.evaluate('document.getElementById("delay").value="3"')
  await delay.click('#shot-visible')
  await page.waitForTimeout(200)
  const cancel=await action()
  assert.ok(await cancel.evaluate('!!document.querySelector("#alert button")'))
  await cancel.click('#alert button')
  await page.waitForTimeout(1200)
  assert.equal(await worker.evaluate(()=>chrome.action.getBadgeText({})), '')
  await cancel.evaluate('window.close()').catch(()=>{})
  await page.waitForTimeout(120)
  console.log('PASS delayed capture popup cancellation and cleared badge')
  const first=await action()
  const popup=Buffer.from((await first.send('Page.captureScreenshot')).data,'base64')
  await save(popup,locale+'-popup')
  const editorLoaded=getEditor()
  await first.click('#shot-visible')
  const editor=await editorLoaded
  assert.equal(await editor.innerText('#dimensions'),'1280 × 800 px')
  const unedited=await downloaded(editor,'#download')
  const raw=async input=>sharp(input).removeAlpha().raw().toBuffer()
  const actual=await raw(unedited)
  const expected=await raw(original)
  assert.ok(actual.equals(expected),'visible screenshot differs from original')
  console.log('PASS toolbar grants activeTab, exact visible screenshot and original PNG download')
  const bounds=await editor.locator('#sheet').boundingBox()
  const x=px=>bounds.x+bounds.width*px/width
  const y=py=>bounds.y+bounds.height*py/height
  const mark = async (tool,ax,ay,bx,by) => {
    await editor.click('[data-tool="'+tool+'"]')
    await drag(editor,x(ax),y(ay),x(bx)-x(ax),y(by)-y(ay))
  }
  await mark('box',927,604,1148,706)
  await mark('arrow',817,148,970,193)
  await editor.click('[data-tool="text"]')
  await editor.mouse.click(x(671),y(122))
  await editor.locator('#text-entry').fill(zh?'观景点':'Lookout')
  await editor.keyboard.press('Enter')
  await editor.click('[data-tool="arrow"]')
  await editor.mouse.move(25,30)
  await editor.waitForTimeout(200)
  await save(await editor.screenshot(),'01-editor',true)
  await editor.click('#save')
  await editor.waitForSelector('#notice a')
  const annotated=await downloaded(editor,'#download')
  assert.ok(!(await raw(annotated)).equals(expected))
  await editor.close()
  console.log('PASS editor tool changes export, save copy and return')
  const selection = await action()
  await selection.click('#shot-area')
  await page.waitForFunction(()=>document.activeElement.tagName==='DIV')
  await page.mouse.move(541,126)
  await page.mouse.down()
  await page.mouse.move(1220,550,{steps:14})
  await page.waitForTimeout(120)
  await save(await page.screenshot(),'02-selection',true)
  const selectedLoaded=getEditor()
  await page.mouse.up()
  const selected=await selectedLoaded
  assert.equal(await selected.textContent('#dimensions'),'679 × 424 px')
  const pixels = await raw(await downloaded(selected,'#download'))
  assert.ok(pixels.equals(await sharp(original).extract({left:541,top:126,width:679,height:424}).removeAlpha().raw().toBuffer()))
  console.log('PASS toolbar area selection and exact 679 × 424 PNG crop')
  await selected.close()
  await page.bringToFront()
  await page.evaluate(()=>window.scrollTo({top:310,behavior:'instant'}))
  const entire=await action()
  const longLoaded=getEditor()
  await entire.click('#shot-full')
  const long=await longLoaded
  assert.equal(await long.textContent('#dimensions'),width+' × '+pageHeight+' px')
  assert.equal(await page.evaluate(()=>scrollY),310)
  const fullPng=await downloaded(long,'#download')
  const meta=await sharp(fullPng).metadata()
  assert.equal(meta.height,pageHeight)
  console.log('PASS full page',meta.width+' × '+meta.height,'PNG and scroll restoration')
  await save(fullPng,locale+'-full-page')
  await long.close()

  await page.bringToFront()
  await page.evaluate(()=>window.scrollTo({top:0,behavior:'instant'}))
  const setup=await action()
  await setup.click('#record')
  await setup.click('#countdown')
  await page.waitForTimeout(200)
  await save(Buffer.from((await setup.send('Page.captureScreenshot')).data,'base64'),locale+'-record-popup')
  const newRecorder=context.waitForEvent('page')
  await setup.click('#recorder')
  const recorder=await newRecorder
  await recorder.waitForSelector('#start')
  assert.ok(!await recorder.isChecked('#countdown'))
  assert.ok(!await recorder.isChecked('#mic'))
  await save(await recorder.screenshot(),'03-recorder',true)
  await recorder.click('#start')
  await recorder.waitForSelector('#pause')
  await page.waitForTimeout(750)
  await page.evaluate(()=>document.querySelector('#route').scrollIntoView())
  await page.waitForTimeout(1450)
  await page.evaluate(()=>document.querySelector('#light').scrollIntoView())
  await page.waitForTimeout(1400)
  await recorder.click('#stop')
  await recorder.waitForSelector('#player')
  await recorder.waitForFunction(()=>document.getElementById('player').readyState>=2)
  if(captureAssets) {
    await writeFile('artifacts/qa/'+locale+'-native.webm',await downloaded(recorder,'#download'))
    const mp4 = await downloaded(recorder,'#download-mp4')
    assert.equal(mp4.toString('ascii',4,8),'ftyp')
    await writeFile('artifacts/qa/'+locale+'-native.mp4',mp4)
  }
  await recorder.click('#trim')
  await recorder.fill('#from','0.45')
  await recorder.fill('#to',String(+(await recorder.getAttribute('#to','max'))-.4))
  await recorder.waitForSelector('#filmstrip:visible')
  await recorder.click('#rail',{position:{x:65,y:18}})
  await recorder.waitForFunction(()=>!document.querySelector('#player').seeking)
  await recorder.locator('#player').evaluate(async video=>{await video.play()})
  await recorder.waitForFunction(()=>document.querySelector('#player').currentTime>=Math.min(1.85,document.querySelector('#player').duration*.65))
  await recorder.locator('#player').evaluate(video=>video.pause())
  await recorder.mouse.move(20,80)
  await recorder.waitForTimeout(600)
  await save(await recorder.screenshot(),'04-trim',true)
  console.log('PASS toolbar to native tab recording, preview and trim timeline')
  await recorder.goto(root+'library.html')
  const lib=recorder
  await waitLibrary(lib,5)
  const rename=async(index,name)=>{
    await lib.locator('.rename').nth(index).click()
    await lib.fill('#name',name)
    await lib.click('#confirm')
    await lib.waitForFunction(({index,name})=>document.querySelectorAll('.title')[index]?.textContent===name,{index,name})
  }
  const names=zh?['西岸步道 · 录屏','海岸漫步 · 长图','灯塔与日落','观景点 · 标注','西岸岬角']:['Coastal walk · Screen recording','Full trail guide','Lighthouse at sunset','Lookout · Notes','Westlight Headland']
  for (const [i,name] of names.entries()) await rename(i,name)
  await lib.evaluate(()=>window.scrollTo(0,0))
  await lib.mouse.move(10,90)
  await lib.waitForFunction(()=>[...document.querySelectorAll('.thumb img')].every(img=>img.complete && img.naturalWidth))
  await lib.waitForTimeout(250)
  await save(await lib.screenshot(),'05-library',true)
  await lib.click('[data-kind="video"]')
  await waitLibrary(lib,1)
  await lib.click('.download')
  const libraryVideo=await downloaded(lib,'#library-webm')
  assert.ok(libraryVideo.length>5000)
  await lib.click('[data-kind="image"]')
  await waitLibrary(lib,4)
  await lib.fill('#query',names[2])
  await waitLibrary(lib,1)
  await lib.click('.remove')
  await lib.click('#cancel')
  await waitLibrary(lib,1)
  await lib.click('.remove')
  await lib.click('#confirm')
  await waitLibrary(lib,0)
  await lib.reload()
  await waitLibrary(lib,4)
  await lib.click('#open')
  const importedLoaded=getEditor()
  await lib.setInputFiles('#file',{name:'Sample <photo>.png',mimeType:'image/png',buffer:annotated})
  const imported=await importedLoaded
  assert.equal(await imported.textContent('#filename'),'Sample -photo-')
  await imported.close()
  await waitLibrary(lib,5)
  await lib.setViewportSize({width:375,height:667})
  assert.ok(await lib.evaluate(()=>document.documentElement.scrollWidth <= innerWidth))
  await lib.click('#privacy')
  assert.ok((await lib.textContent('#details')).includes('Snapvane'))
  await lib.click('#close')
  console.log('PASS library previews, search, filters, video download, rename, delete/cancel, persistence, import and narrow layout')
  await lib.goto('chrome://extensions/')
  const diagnostics=await lib.evaluate(async id=>{
    const data=await chrome.developerPrivate.getExtensionInfo(id)
    return [data.installWarnings,data.manifestErrors,data.runtimeErrors]
  },id)
  assert.deepEqual(diagnostics,[[],[],[]])
  assert.deepEqual(errors,[])
  console.log('PASS Chrome extension diagnostics clean · '+locale+' · '+context.browser().version())
} finally { await context.close() }
