#!/usr/bin/env node
import { build } from 'esbuild'
import sharp from 'sharp'
import { readdir, rm, cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { strict as assert } from 'node:assert'
import { fileURLToPath } from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
const json = async path => JSON.parse(await readFile(path, 'utf8'))
const pkg = await json('package.json')
const manifest = await json('src/manifest.json')
assert.equal(pkg.version, manifest.version)
for (const locale of ['en', 'zh_CN']) {
  const messages = await json('src/_locales/' + locale + '/messages.json')
  for (const [,key] of JSON.stringify(manifest).matchAll(/__MSG_(\w+?)__/g)) assert.ok(messages[key]?.message)
  assert.ok(messages.description.message.length <= 132)
}
const pages = ['popup','library','editor','recorder']
const entries = ['background','encoder',...pages]
const result = await build({
  absWorkingDir: process.cwd(), entryPoints: entries.map(entry => 'src/' + entry + '.js'), target: 'chrome120', bundle: true,
  outdir: 'dist', write:false, format:'esm', platform:'browser', legalComments:'inline', metafile:true
})
await rm('dist', {recursive:true,force:true})
await mkdir('dist/icons', {recursive:true})
for (const output of result.outputFiles) await writeFile(output.path, output.contents)
for (const file of await readdir('src')) {
  if (/\.(css|html|json)$/.test(file) || file === '_locales') await cp('src/'+file, 'dist/'+file, {recursive:true})
}
for (const size of [16,32,48,128]) {
  const inset = size === 128 ? 16 : 0
  await sharp('src/icons/mark.svg', {density:288}).resize(size - inset*2)
    .extend({top:inset, bottom:inset, left:inset, right:inset, background:'#00000000'})
    .png().toFile('dist/icons/'+size+'.png')
}
const license = [await readFile("LICENSE","utf8")]
for (const [name, version] of Object.entries(pkg.dependencies)) {
  license.push(name + ' ' + version + '\nSource including unmodified source files: https://registry.npmjs.org/' + name + '/-/' + name + '-' + version + '.tgz\n' + await readFile('node_modules/'+name+'/LICENSE','utf8'))
}
await writeFile('dist/NOTICE.txt', license.join('\n\n'))
for (const entry of pages) {
  const html = await readFile('dist/'+entry+'.html','utf8')
  assert.ok(html.includes(entry+'.js'))
  assert.doesNotMatch(html, /<script(?![^>]+src=)/)
}
console.log('Built Snapvane ' + pkg.version + ' · Manifest V3 · ' + result.outputFiles.length + ' local bundles')
