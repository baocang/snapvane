#!/usr/bin/env node
import {mkdtemp, mkdir, writeFile, readFile, rm,readdir} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join,resolve,dirname} from 'node:path'
import {unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import {execFileSync} from 'node:child_process'
const {version}=JSON.parse(await readFile('package.json','utf8'))
const path='artifacts/snapvane-'+version+'.zip'
const bytes=await readFile(path)
const digest=createHash('sha256').update(bytes).digest('hex')
assert.equal(digest,(await readFile(path+'.sha256','utf8')).split(' ')[0])
const dir=await mkdtemp(join(tmpdir(),'snapvane-release-'))
try {
  const files=unzipSync(bytes)
  for (const [name,binary] of Object.entries(files)) {
    const target=resolve(dir,name)
    assert.ok(target.startsWith(dir+'/'))
    await mkdir(dirname(target),{recursive:true})
    await writeFile(target,binary)
    assert.ok((await readFile(join('dist',name))).equals(binary))
  }
  const manifest=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'))
  assert.equal(manifest.version,version)
  assert.equal(manifest.manifest_version,3)
  const icon=await sharp(files[manifest.icons[128]]).metadata()
  assert.deepEqual([icon.width,icon.height,icon.hasAlpha],[128,128,true])
  console.log('PASS ZIP checksum, manifest, distribution byte comparison and icon')
  for(const locale of ['en','zh_CN']){
    const folder='store/screenshots/'+locale
    const images=(await readdir(folder)).filter(f=>f.endsWith('.png'))
    assert.equal(images.length,5)
    for (const file of images) {
      const meta=await sharp(join(folder,file)).metadata()
      assert.deepEqual([meta.width,meta.height,meta.hasAlpha],[1280,800,false])
    }
    console.log('PASS '+locale+' · 5 screenshots · 1280 × 800 RGB PNG')
  }
  for (const test of ['direct-tab', 'mp4', 'ultrawide', 'integration']) {
    execFileSync(process.execPath,['tests/'+test+'.mjs'],{env:{...process.env,SNAPVANE_DIST:dir,STORE_ASSETS:'0'},stdio:'inherit'})
  }
  console.log('PASS release ZIP installed in a disposable Chrome for Testing profile')
} finally {await rm(dir,{recursive:true,force:true})}
