#!/usr/bin/env node
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const listing = process.argv.includes('--listing')
const root = fileURLToPath(new URL('..',import.meta.url))
const run = (name,env = {}) => execFileSync(process.execPath,['tests/'+name+'.mjs'],{
  cwd:root, stdio:'inherit', env:{...process.env, ...env}
})
if (!listing) {
  for (const name of ['capture','editor','recorder','direct-tab','mp4','ultrawide','native-tab']) run(name)
}
for (const lang of ['en','zh_CN']) {
  run('integration', {TEST_LOCALE:lang, STORE_ASSETS:listing ? '1' : '0'})
}
