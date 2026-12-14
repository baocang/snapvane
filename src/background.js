import {capture} from './capture.js'
import {saveItem} from './db.js'
import {openRecorder, claimStart} from './tab-start.js'

const modes = ['visible','area','full']
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const url = file => chrome.runtime.getURL(file)
const english = !chrome.i18n.getUILanguage().startsWith('zh')
let job = null
let badgeQueue = Promise.resolve()

async function activeTab() {
  return (await chrome.tabs.query({active:true,currentWindow:true}))[0]
}

function syncBadge() {
  badgeQueue = badgeQueue.catch(() => {}).then(async () => {
    const {record} = await chrome.storage.session.get('record')
    const status = record?.state === 'countdown' ? String(record.remaining) : record?.state === 'paused' ? 'Ⅱ' : 'REC'
    const text = job ? job.status : record ? status : ''
    const color = job ? '#315bef' : record?.state === 'paused' ? '#ad6708' : '#d32d46'
    await chrome.action.setBadgeBackgroundColor({color})
    await chrome.action.setBadgeText({text})
  })
  return badgeQueue
}

let recordQueue = Promise.resolve()
function setRecording(tabId, message) {
  recordQueue = recordQueue.catch(() => {}).then(async () => {
    if (message.state === 'idle') {
      const {record} = await chrome.storage.session.get('record')
      if (record?.tabId !== tabId) return
      await chrome.storage.session.remove('record')
    } else {
      await chrome.storage.session.set({record:{state:message.state, elapsed:Number(message.elapsed) || 0, remaining:message.remaining, tabId, at:Date.now()}})
    }
    await syncBadge()
  })
  return recordQueue
}

chrome.tabs.onRemoved.addListener(id => setRecording(id, {state:'idle'}))
chrome.tabs.onUpdated.addListener((id, change) => {
  if (change.status === 'loading') void setRecording(id, {state:'idle'})
})

function captureName(mode, lang) {
  const labels = lang === 'zh' ? ['可见区域','选区截图','整页长图'] : ['Screenshot','Selection','Full page']
  const d = new Date()
  const pad = n => String(n).padStart(2,'0')
  return labels[modes.indexOf(mode)] + ' ' + d.getFullYear() + '-' + pad(d.getMonth()+1) + '-' + pad(d.getDate()) +
    ' ' + [d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join('.')
}

async function startShot(tab, mode, lang, delay) {
  if (job) return false
  const controller = new AbortController()
  const {signal} = controller
  job = {controller, status: '•••', mode}
  const invalidated = (id, change) => { if (id === tab?.id && change.status === 'loading') controller.abort() }
  chrome.tabs.onUpdated.addListener(invalidated)
  try {
    if (!tab || !modes.includes(mode)) throw new Error(lang === 'zh' ? '请打开网页后重试。' : 'Open a web page first.')
    await syncBadge()
    for (let left = delay; left > 0; left--) {
      signal.throwIfAborted()
      job.status = String(left)
      await syncBadge()
      await sleep(1000)
    }
    signal.throwIfAborted()
    const data = await capture(tab, mode, {lang, signal, onProgress: async (count,total) => {
      job.status = Math.round(count * 100 / total) + '%'
      await syncBadge()
    }})
    signal.throwIfAborted()
    const item = await saveItem({...data, name:captureName(mode,lang), kind:'image'})
    await chrome.tabs.create({url:url('editor.html?id='+item.id)})
  } catch (error) {
    if (error.name !== 'AbortError' && !signal.aborted) {
      const id = crypto.randomUUID()
      const message = error.name === 'QuotaExceededError' ?
        (lang === 'zh' ? '没有足够的本地空间，请先导出并删除不需要的文件。' : 'Local storage is full. Export and remove unneeded captures first.') :
        error.message || (lang === 'zh' ? '截图失败，请重试。' : 'Capture failed. Please try again.')
      await chrome.storage.session.set({[id]:message})
      await chrome.tabs.create({url:url('library.html?error='+id)})
    }
  } finally {
    chrome.tabs.onUpdated.removeListener(invalidated)
    job = null
    await syncBadge()
  }
  return true
}

chrome.commands.onCommand.addListener(async (mode, tab) => {
  if (!modes.includes(mode)) return
  const {language = english ? 'en' : 'zh'} = await chrome.storage.local.get('language')
  await startShot(tab || await activeTab(), mode, language, 0)
})

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(url(''))) return
  if (message.type === 'record-this-tab' && sender.url === url('popup.html')) {
    openRecorder(message).then(respond, () => respond(false))
    return true
  }
  if (message.type === 'claim-recording' && sender.tab?.id) {
    claimStart(sender).then(respond, () => respond(null))
    return true
  }
  if (message.type === 'record-state' && sender.tab?.id && sender.url.split(/[?#]/)[0] === url('recorder.html')
    && ['recording','paused','idle','countdown'].includes(message.state)) {
    setRecording(sender.tab.id, message).then(() => respond(true), () => respond(false))
    return true
  }
  if (message.type === 'shot-state') {
    respond(job && {mode:job.mode,status:job.status})
    return
  }
  if (message.type === 'cancel-shot') {
    job?.controller.abort()
    respond(true)
    return
  }
  if (message.type === 'capture' && modes.includes(message.mode)) {
    activeTab().then(tab => {
      if (job) return respond(false)
      void startShot(tab, message.mode, message.lang === 'zh' ? 'zh' : 'en', [3,5,10].includes(message.delay) ? message.delay : 0)
      respond(true)
    }, () => respond(false))
    return true
  }
})
