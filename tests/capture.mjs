#!/usr/bin/env node
// Isolated engine tests. The disposable fixture has host access because Playwright
// cannot grant activeTab by clicking Chrome's own toolbar in headless sessions.
import assert from 'node:assert/strict'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {build} from 'esbuild'
import {chromium} from 'playwright'
import sharp from 'sharp'

const folder = await mkdtemp(join(tmpdir(), 'snapvane-capture-'))
const manifest = {
  manifest_version:3, name:'Snapvane capture tests', version:'1.0',
  permissions:['scripting','activeTab'], host_permissions:['<all_urls>'],
  background:{service_worker:'worker.js',type:'module'}
}
let context
try {
  await writeFile(join(folder, 'manifest.json'), JSON.stringify(manifest))
  await build({stdin:{contents:`
    import {capture} from './src/capture.js'
    globalThis.run = async (mode, cancelAfter) => {
      const [tab] = await chrome.tabs.query({active:true, currentWindow:true})
      globalThis.progress = []
      const abort = new AbortController()
      globalThis.cancel = () => abort.abort()
      try {
        const result = await capture(tab, mode, {
          lang:'en', signal:abort.signal, onProgress(n,total) {
            progress.push([n,total])
            if (n === cancelAfter) abort.abort()
          }
        })
        const {blob,...details} = result
        const bytes = new Uint8Array(await blob.arrayBuffer())
        const png = btoa(Array.from(bytes, code => String.fromCharCode(code)).join(''))
        return {...details,png,progress}
      } catch (error) { return {error:error.name, message:error.message,progress} }
    }
  `,resolveDir:process.cwd()}, bundle:true,format:'esm',target:'chrome120',minify:true,outfile:join(folder,'worker.js')})
  context = await chromium.launchPersistentContext('', {
    headless:true,channel:'chromium',viewport:{width:800,height:600},deviceScaleFactor:2,
    args:['--force-device-scale-factor=2','--disable-extensions-except='+folder,'--load-extension='+folder]
  })
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker')
  const page = context.pages()[0]
  const run = (mode, cancelAfter) => worker.evaluate(args => globalThis.run(...args), [mode,cancelAfter])
  const render = async (result, w,h, scaled = false) => {
    assert.equal(result.error, undefined, result.message)
    assert.deepEqual([result.width,result.height,result.scaled],[w,h,scaled])
    const {data,info} = await sharp(Buffer.from(result.png,'base64')).removeAlpha().raw().toBuffer({resolveWithObject:true})
    assert.deepEqual([info.width,info.height],[w,h])
    return (x,y) => {
      const i = (y*w+x)*3
      return data.subarray(i,i+3).toString('hex')
    }
  }
  const fixture = (body) => '<!DOCTYPE html><style>html{scroll-behavior:smooth}body{margin:0}*{box-sizing:border-box}</style>'+body
  await context.route('https://snapvane.invalid/**', route => route.fulfill({
    contentType:'text/html', headers:{'Content-Security-Policy':"script-src 'none'; require-trusted-types-for 'script'"},
    body:fixture(`<div style="position:sticky;top:0;height:64px;background:#112233"></div>
      <div style="height:612px;background:#ff0000"></div>
      <div style="height:612px;background:#00ff00"></div>
      <div style="height:612px;background:#0000ff"></div>
      <div style="position:fixed;bottom:0;height:28px;width:100%;background:#ff00ff"></div>`)
  }))
  await page.goto('https://snapvane.invalid/document')
  await page.evaluate(() => scrollTo({top:270,behavior:'instant'}))
  const snapshot = () => page.evaluate(() => [scrollX,scrollY,document.documentElement.outerHTML])
  const before = await snapshot()
  const visible = await render(await run('visible'),1600,1200)
  assert.equal(visible(200,20),'112233')
  assert.equal(visible(200,1180),'ff00ff')
  console.log('PASS visible PNG, 2x scale')
  const area = run('area')
  await page.waitForFunction(() => document.querySelector(':modal') || document.activeElement.shadowRoot || document.activeElement.tagName === 'DIV')
  await page.mouse.move(384,259)
  await page.mouse.down()
  await page.mouse.move(84,109,{steps:5})
  await page.mouse.up()
  const selected = await render(await area,600,300)
  assert.equal(selected(0,0),'ff0000')
  assert.equal(selected(599,299),'ff0000')
  assert.deepEqual(await snapshot(),before)
  console.log('PASS reverse drag, clean crop, overlay removed')
  const image = await run('full')
  const full = await render(image,1600,3800)
  assert.deepEqual(image.progress,[[0,4],[1,4],[2,4],[3,4],[4,4]])
  for(let y=0; y<3800; y++) {
    const expected = y<128?'112233':y<1352?'ff0000':y<2576?'00ff00':y<3744?'0000ff':'ff00ff'
    assert.equal(full(200,y),expected,'Unexpected seam at '+y)
  }
  assert.deepEqual(await snapshot(),before)
  console.log('PASS every scanline, sticky header, fixed footer, partial final tile, restore')
  const cancelled = await run('full',1)
  assert.equal(cancelled.error,'AbortError')
  assert.deepEqual(await snapshot(),before)
  console.log('PASS mid-scroll abort and restore')
  const esc = run('area')
  await page.waitForFunction(() => document.activeElement.tagName === 'DIV')
  await page.keyboard.press('Escape')
  assert.equal((await esc).error,'AbortError')
  assert.deepEqual(await snapshot(),before)
  console.log('PASS Escape and overlay removal')
  const cancelArea = run('area')
  await page.waitForFunction(() => document.activeElement.tagName === 'DIV')
  await worker.evaluate(() => globalThis.cancel())
  assert.equal((await cancelArea).error,'AbortError')
  assert.deepEqual(await snapshot(),before)
  console.log('PASS external cancel removes pending area overlay')
  const switchTab = run('full')
  await worker.evaluate(async () => {
    const start = performance.now()
    while (globalThis.progress?.at(-1)?.[0] !== 1) {
      if (performance.now() - start > 5000) throw new Error('No first full-page tile within five seconds')
      await new Promise(r=>setTimeout(r,40))
    }
  })
  const other = await context.newPage()
  assert.equal((await switchTab).error,'AbortError')
  await other.close()
  await page.bringToFront()
  assert.deepEqual(await snapshot(),before)
  console.log('PASS active tab change cancels capture and restores original page')
  await context.route('https://snapvane.invalid/plain', route => route.fulfill({contentType:'text/html',body:fixture('')}))
  await page.goto('https://snapvane.invalid/plain')
  await page.setContent(fixture(`
    <div id="pane" style="margin:30px auto;overflow:auto;width:600px;height:464px">
      <div style="height:500px;background:#88aabb"></div>
      <div style="height:542px;background:#ffaa00"></div>
    </div>`))
  await page.evaluate(() => { document.querySelector('#pane').scrollTop=110 })
  const nested = await render(await run('full'),1200,2084)
  assert.equal(nested(0,999),'88aabb')
  assert.equal(nested(1199,1000),'ffaa00')
  assert.equal(await page.evaluate(() => document.querySelector('#pane').scrollTop),110)
  console.log('PASS nested scroller capture and restore')
  await page.setContent(fixture(`
    <style>html{overflow:hidden}body{height:100vh;overflow:auto}</style>
    <div style="height:650px;background:#123456"></div>
    <div style="height:460px;background:#567abc"></div>`))
  const body = await render(await run('full'),1600,2220)
  assert.equal(body(800,1299),'123456')
  assert.equal(body(800,1300),'567abc')
  console.log('PASS body scroll container with clipped root')
  await page.setContent(fixture(`
    <div style="width:1367px;height:761px;background:linear-gradient(to right,#112233 970px,#abc123 970px)"></div>`))
  const wide = await render(await run('full'),2734,1522)
  assert.equal(wide(1939,1521),'112233')
  assert.equal(wide(1940,1521),'abc123')
  console.log('PASS horizontal and vertical stitching')
  await page.setViewportSize({width:500,height:5000})
  await page.setContent(fixture('<div style="background:#123456;height:20000px"></div>'))
  const tall = await render(await run('full'),800,32000,true)
  assert.equal(tall(799,31999),'123456')
  console.log('PASS very tall page scaled proportionally, last pixel preserved')
  await page.setViewportSize({width:800,height:600})
  await context.route('https://snapvane.invalid/strict', route => route.fulfill({
    contentType:'text/html', headers:{'Content-Security-Policy':"default-src 'none'; style-src 'nonce-ok'; require-trusted-types-for 'script'"},
    body:'<!DOCTYPE html><style nonce="ok">body{margin:0;background:#aaccee;height:1330px}</style>'
  }))
  await page.goto('https://snapvane.invalid/strict')
  const strict = run('area')
  await page.waitForFunction(() => document.activeElement.tagName === 'DIV')
  await page.mouse.move(6,6)
  await page.mouse.down()
  await page.mouse.move(56,66,{steps:2})
  await page.mouse.up()
  const clean = await render(await strict,100,120)
  assert.equal(clean(0,0),'aaccee')
  console.log('PASS area overlay on a strict Content Security Policy page')
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true})
    await chrome.tabs.setZoom(tab.id,1.25)
  })
  await page.waitForTimeout(350)
  const zoom = await run('full')
  const zoomPixel = await render(zoom,1600,3325)
  assert.equal(zoomPixel(1599,3324),'aaccee')
  console.log('PASS full-page capture at 125% browser zoom')
} finally {
  await context?.close()
  await rm(folder,{recursive:true,force:true})
}
