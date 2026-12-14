#!/usr/bin/env node
import {readFile, readdir, writeFile, mkdir} from 'node:fs/promises'
import {zipSync,unzipSync} from 'fflate'
import assert from 'node:assert/strict'
import {relative, sep} from 'node:path'
import {createHash} from 'node:crypto'
const files = {}
for (const name of (await readdir('dist',{recursive:true,withFileTypes:true})).filter(d=>d.isFile()).map(d=>d.parentPath+'/'+d.name).sort()) {
  const key = relative('dist',name).split(sep).join('/')
  assert.match(key,/^(?:[a-z_]+\.(?:js|html|css)|NOTICE.txt|manifest.json|icons\/\d+.png|_locales\/(?:en|zh_CN)\/messages.json)$/)
  files[key] = await readFile(name)
}
const version = JSON.parse(files['manifest.json']).version
const zip = zipSync(files, {level:9,mtime:new Date(2024,0,1)})
const name = 'artifacts/snapvane-' + version + '.zip'
await mkdir('artifacts',{recursive:true})
await writeFile(name, zip)
const decoded = unzipSync(await readFile(name))
assert.deepEqual(Object.keys(decoded), Object.keys(files))
for (const [path, bytes] of Object.entries(decoded)) assert.ok(files[path].equals(bytes))
const digest = createHash('sha256').update(zip).digest('hex')
await writeFile(name+'.sha256', digest + '  ' + name + '\n')
console.log('Verified ' + name + ' · ' + Object.keys(files).length + ' files · ' + zip.length + ' bytes\nSHA-256 ' + digest)
