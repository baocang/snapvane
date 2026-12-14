#!/usr/bin/env node
// Standalone MV3 editor checks use Chromium's disposable profile and synthetic pixels only.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, copyFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import sharp from 'sharp';

const folder = await mkdtemp(join(tmpdir(), 'snapvane-editor-'));
let context;
try {
  await mkdir(join(folder, 'icons'));
  await sharp('src/icons/mark.svg').resize(48).png().toFile(join(folder, 'icons', '48.png'));
  await writeFile(join(folder, 'manifest.json'), JSON.stringify({
    manifest_version: 3, name: 'Snapvane editor tests', version: '1.0',
    background: { service_worker: 'test.js', type: 'module' }
  }));
  await build({ stdin: { contents: "import * as db from './src/db.js'; globalThis.db = db;", resolveDir: process.cwd() },
    bundle: true, format: 'esm', target: 'chrome120', outfile: join(folder, 'test.js') });
  await build({ entryPoints: ['src/editor.js'], bundle: true, format: 'esm', target: 'chrome120', outdir: folder });
  for (const file of ['base.css', 'editor.css', 'editor.html']) await copyFile('src/' + file, join(folder, file));
  context = await chromium.launchPersistentContext('', {
    headless: true, channel: 'chromium', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2,
    args: ['--disable-extensions-except=' + folder, '--load-extension=' + folder]
  });
  const worker = context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
  const url = worker.url().replace('test.js', 'editor.html?id=');
  const errors = [];
  function watch(page) {
    page.setDefaultTimeout(4500);
    page.on('pageerror', e => { console.error(e); errors.push(e.message); });
    return page;
  }
  const page = watch(await context.newPage());
  const create = (width, height) => worker.evaluate(async ([width, height]) => {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fafbfc';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#213652';
    ctx.fillRect(42, 40, 280, 26);
    ctx.fillStyle = '#bac8db';
    for (let y = 84; y < height; y += 28) ctx.fillRect(42, y, width * .65, 10);
    const blob = await canvas.convertToBlob();
    return (await db.saveItem({ name: 'Release notes', width, height, blob, kind: 'image' })).id;
  }, [width, height]);
  await page.goto(url + await create(900, 540));
  await page.waitForSelector('#sheet');
  const click = selector => page.locator(selector).click();
  const tool = name => click('[data-tool="' + name + '"]');
  const box = await page.locator('#sheet').boundingBox();
  assert.equal(box.width, 900);
  const drag = async (x, y, tx, ty) => {
    await page.mouse.move(box.x + x, box.y + y);
    await page.mouse.down();
    await page.mouse.move(box.x + tx, box.y + ty, { steps: 6 });
    await page.mouse.up();
  };
  await drag(430, 144, 338, 55);
  await tool('box');
  await drag(31, 30, 330, 73);
  await tool('pen');
  await drag(420, 120, 500, 220);
  await tool('marker');
  await drag(44, 90, 360, 90);
  await tool('number');
  await page.mouse.click(box.x + 400, box.y + 205);
  await tool('text');
  await page.mouse.click(box.x + 500, box.y + 168);
  await page.keyboard.insertText('Review ✓');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('确认');
  await page.keyboard.press('Enter');
  await tool('select');
  await page.mouse.dblclick(box.x + 514, box.y + 180);
  assert.equal(await page.locator('#text-entry').inputValue(), 'Review ✓\n确认');
  await click('[data-color="#315bef"]');
  await click('[data-weight="2"]');
  assert.equal(await page.locator('#text-entry').evaluate(el => getComputedStyle(el).color), 'rgb(49, 91, 239)');
  assert.equal(await page.locator('#text-entry').evaluate(el => getComputedStyle(el).fontSize), '36px');
  await click('#finish-text');
  await tool('redact');
  await drag(82, 210, 160, 252);
  await tool('select');
  await drag(110, 229, 190, 229);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+z');
  await click('#redo');
  await click('#undo');
  await tool('arrow');
  if (process.env.EDITOR_PREVIEW) await page.screenshot({ path: process.env.EDITOR_PREVIEW, scale: 'css' });
  await tool('crop');
  await drag(20, 20, 720, 420);
  await click('#apply-crop');
  assert.equal(await page.locator('#dimensions').innerText(), '700 × 400 px');
  await click('#undo');
  assert.equal(await page.locator('#dimensions').innerText(), '900 × 540 px');
  await click('#redo');
  await click('#save');
  await page.getByText('Copy saved to your library', { exact: false }).waitFor();
  const saved = await worker.evaluate(async () => {
    const records = await db.listItems();
    const copy = await db.getItem(records.find(record => record.name.endsWith('Copy')).id);
    const image = await createImageBitmap(copy.blob);
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
    return { count: records.length, size: [image.width, image.height], masked: pixel(170, 209), before: pixel(90, 209), box: pixel(11, 20) };
  });
  assert.deepEqual(saved, { count: 2, size: [700, 400], masked: [19, 28, 47, 255], before: [186, 200, 219, 255], box: [234, 57, 82, 255] });
  console.log('PASS editor tools, multiline text, move, delete, undo, redo, crop, saved copy and pixel checks');
  for (const format of ['png', 'jpeg']) {
    const download = page.waitForEvent('download');
    if (format === 'png') await click('#download');
    else { await click('#formats'); await click('[data-mime="image/jpeg"]'); }
    const meta = await sharp(await (await download).path()).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], [format, 700, 400]);
  }
  await click('#copy');
  await page.getByText('Image copied').waitFor();
  console.log('PASS PNG and JPEG file dimensions, clipboard write');
  await page.evaluate(() => localStorage.setItem('language', 'zh'));
  await page.goto(url + await create(1440, 31000));
  await page.waitForSelector('#sheet');
  await page.evaluate(() => {
    const area = document.querySelector('#workspace');
    area.scrollTop = area.scrollHeight;
  });
  await page.waitForFunction(() => parseInt(document.querySelector('#preview').style.top, 10) > 15000);
  assert.equal(await page.locator('#save').innerText(), '保存副本');
  await click('#fit');
  await page.waitForFunction(() => {
    const area = document.querySelector('#workspace');
    return area.scrollHeight === area.clientHeight && area.scrollTop === 0;
  });
  const longDownload = page.waitForEvent('download', {timeout: 15000});
  await click('#download');
  const longMeta = await sharp(await (await longDownload).path()).metadata();
  assert.deepEqual([longMeta.format, longMeta.width, longMeta.height], ['png',1440,31000]);
  console.log('PASS exported 1440 × 31000 PNG from the editor');
  await click('#width');
  await click('#zoom-in');
  await click('#zoom-out');
  await page.setViewportSize({ width: 410, height: 750 });
  await page.waitForFunction(() => document.querySelector('#editor').clientWidth < 500);
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 410);
  await page.goto(url + 'missing');
  await page.locator('#message a').waitFor();
  assert.deepEqual(errors, []);
  console.log('PASS 31,000-pixel page scroll, fit, zoom, Chinese labels, narrow layout and missing item');
} finally {
  await context?.close();
  await rm(folder, { recursive: true, force: true });
}
