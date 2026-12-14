import {
  Camera, Video, Keyboard, Images, ImagePlus, Mic, Volume2, Timer, ChevronRight, CircleDot,
  Pause, Play, Square, ArrowUpRight, AppWindow, Monitor
} from 'lucide'
import {icon, lang, t, timecode} from './ui.js'
import {countItems} from './db.js'

const $ = id => document.getElementById(id)
const open = async path => {
  await chrome.tabs.create({url:chrome.runtime.getURL(path)})
  window.close()
}

function viewfinder(mode) {
  const detail = {
    visible: '<path d="M5 13V6a2 2 0 0 1 2-2h9m22 0h9a2 2 0 0 1 2 2v7m0 18v7a2 2 0 0 1-2 2h-9m-22 0H7a2 2 0 0 1-2-2v-7" stroke="#315bef" stroke-width="2.2" stroke-linecap="round" fill="none"/>',
    area: '<path d="M1 0h52v44H1zM17 16v22h29V16z" fill-rule="evenodd" clip-path="url(#area)" fill="#f5f8ff" opacity=".52"/><rect x="16" y="15" width="30" height="23" rx="2" fill="none" stroke="#2247df" stroke-dasharray="3 2" stroke-width="1.8"/><path d="m35 25 4 14 3.3-5 5.7-2z" fill="#18318b" stroke="white" stroke-width="1.3" stroke-linejoin="round"/>',
    full: '<path d="M10 35v6h34v-6" fill="#a2befa"/><path d="M16 38h14" stroke="white" stroke-width="2" stroke-linecap="round"/><rect x="36" y="1" width="15" height="41" rx="7.5" fill="white"/><path d="M43.5 8v27m-4-23 4-4 4 4m-8 19 4 4 4-4" stroke="#315bef" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'
  }
  return '<svg width="54" height="44" viewBox="0 0 54 44" aria-hidden="true"><defs><clipPath id="'+mode+'"><rect x="9" y="8" width="36" height="28" rx="4"/></clipPath></defs><g clip-path="url(#'+mode+')"><rect width="54" height="44" fill="#cde6ff"/><circle cx="34" cy="16" r="4.5" fill="#ffb858"/><path d="M5 25 20 15 32 25 40 21 50 28V39H5" fill="#709ffb"/><path d="M4 34 25 21 40 32 49 24V40H4" fill="#345de8"/><path d="m0 29 23 6 22-9 11 16H0" fill="#203898"/></g>'+detail[mode]+'</svg>'
}
function labelled(button, label, markup) {
  button.ariaLabel = button.title = label
  button.innerHTML = markup
}
function alertText(message) {
  $('alert').hidden = false
  $('alert').textContent = message
}
function panel(record) {
  $('record').ariaPressed = String(record)
  $('screenshot').ariaPressed = String(!record)
  $('shots').hidden = record
  $('video').hidden = !record
}
$('screenshot').innerHTML = icon(Camera,18) + t('Screenshot','截图')
$('record').innerHTML = icon(Video,19) + t('Record','录屏')
$('record').onclick = () => panel(true)
$('screenshot').onclick = () => panel(false)
labelled($('language'),t('切换为中文','Switch to English'),t('中','EN'))
$('language').onclick = async () => {
  const language = t('zh','en')
  localStorage.setItem('language',language)
  await chrome.storage.local.set({language})
  location.reload()
}
labelled($('shortcuts'),t('Customize shortcuts','自定义快捷键'),icon(Keyboard,20))
$('shortcuts').onclick = () => chrome.tabs.create({url:'chrome://extensions/shortcuts'})
const modes = [
  ['visible',t('Visible area','可见区域'),t('Capture what you see','截取当前屏幕内的网页')],
  ['area',t('Select area','选取区域'),t('Drag to frame a selection','拖动鼠标框选截图范围')],
  ['full',t('Full page','整页长图'),t('Scroll and stitch automatically','自动滚动并拼接完整网页')]
]
for (const [mode,title,hint] of modes) {
  const button = document.createElement('button')
  button.id = 'shot-' + mode
  button.className = 'mode'
  button.innerHTML = viewfinder(mode) + '<span><b>' + title + '</b><small>' + hint + '</small></span><kbd></kbd>'
  button.onclick = async () => {
    button.disabled = true
    try {
      if (await chrome.runtime.sendMessage({type:'capture',mode,lang,delay:Number($('delay').value)})) window.close()
      else await checkCapture()
    } catch {
      alertText(t('Reopen Snapvane to try again.', '请重新打开 Snapvane 后重试。'))
    }
    button.disabled = false
  }
  $('modes').append(button)
}
chrome.commands.getAll().then(commands => {
  for (const {name,shortcut} of commands) {
    const key = $('shot-'+name)?.querySelector('kbd')
    if (!key) continue
    if (shortcut) {
      key.textContent = shortcut
      key.classList.toggle('long', shortcut.length > 6)
    } else key.innerHTML = icon(ChevronRight,16)
  }
})
$('delay-label').firstElementChild.innerHTML = icon(Timer,17) + t('Capture delay','延时截图')
for (const n of [0,3,5,10]) {
  $('delay').add(new Option(n ? n + t(' sec',' 秒') : t('Off','关闭'), n))
}
$('delay').value = localStorage.getItem('delay') || '0'
$('delay').onchange = () => localStorage.setItem('delay', $('delay').value)
$('library').innerHTML = icon(Images,18) + t('Library','本地图库')
$('library').onclick = () => open('library.html')
countItems().then(n => {
  if (n) $('library').insertAdjacentHTML('beforeend','<small>'+n+'</small>')
}).catch(() => alertText(t('Library unavailable. Check local storage.', '图库不可用，请检查本地存储空间。')))
$('import').innerHTML = icon(ImagePlus,17) + t('Open image','打开图片')
$('import').onclick = () => open('library.html?import=1')
const source = chrome.tabs.query({active:true, currentWindow:true}).then(([tab]) => tab).catch(()=>null)
$('source').firstElementChild.innerHTML = icon(AppWindow,18)
source.then(tab => {
  $('choose').textContent = tab?.title || t('Current tab','当前标签页')
  $('choose').title = $('choose').textContent
})
for (const [id, symbol, label, initial] of [
  ['mic',Mic,t('Microphone','麦克风'),false],
  ['audio',Volume2,t('Shared audio','共享音频'),false],
  ['countdown',Timer,t('3-second countdown','倒计时 3 秒'),true]
]) {
  const input = $(id)
  input.previousElementSibling.innerHTML = icon(symbol,18) + label
  input.checked = (localStorage.getItem(id) ?? String(initial)) === 'true'
  input.onchange = () => localStorage.setItem(id,String(input.checked))
}
$('record-tab').innerHTML = icon(CircleDot,19) + t('Record current tab','录制当前标签页')
$('record-tab').onclick = async () => {
  $('record-tab').disabled = true
  try {
    const tab = await source
    if (!tab?.id || tab.url?.startsWith(chrome.runtime.getURL(''))) {
      alertText(t('Open Snapvane on the web page you want to record.', '请在要录制的网页上打开 Snapvane。'))
      return
    }
    const ok = await chrome.runtime.sendMessage({
      type:'record-this-tab',sourceId:tab.id,mic:$('mic').checked,
      audio:$('audio').checked,countdown:$('countdown').checked
    })
    if (ok) return window.close()
    alertText(t('Check for an active recording, then reopen Snapvane on your tab.', '请确认没有正在录制的任务，然后在当前标签页重新打开 Snapvane。'))
  } catch {
    alertText(t('Could not start. Reload Snapvane in Chrome and try again.', '启动失败。请在 Chrome 扩展程序页面重新加载 Snapvane 后重试。'))
  } finally { $('record-tab').disabled = false }
}
$('recorder').innerHTML = icon(Monitor,16) + t('Window or screen','窗口或屏幕') + icon(ArrowUpRight,15)
$('recorder').onclick = () => open('recorder.html?' + new URLSearchParams({
  mic:Number($('mic').checked),audio:Number($('audio').checked),countdown:$('countdown').checked ? 3 : 0
}))
let current, clock
function renderRecording(record) {
  clearInterval(clock)
  current = record
  $('setup').hidden = !!record
  $('live').hidden = !record
  if (!record) return
  panel(true)
  const waiting = record.state === 'countdown'
  $('pause').hidden = waiting
  $('focus').textContent = t('Go to recorder','查看录屏页面')
  if (waiting) {
    $('live-label').innerHTML = icon(Timer,16) + t('Starting soon','即将开始录制')
    $('clock').textContent = String(record.remaining)
    $('stop').textContent = t('Cancel','取消')
    return
  }
  const paused = record.state === 'paused'
  $('live-label').innerHTML = icon(CircleDot,16) + (paused ? t('Paused','已暂停') : t('Recording','正在录制'))
  const tick = () => { $('clock').textContent = timecode(record.elapsed + (paused ? 0 : (Date.now() - record.at) / 1000)) }
  tick()
  if (!paused) clock = setInterval(tick,250)
  $('pause').innerHTML = (paused ? icon(Play,17) + t('Resume','继续') : icon(Pause,17) + t('Pause','暂停'))
  $('stop').innerHTML = icon(Square,16) + t('Stop','停止')
}
async function focusRecorder(id) {
  const tab = await chrome.tabs.update(id,{active:true})
  await chrome.windows.update(tab.windowId,{focused:true})
  window.close()
}
async function control(command) {
  if (!current) return
  const tabId = current.tabId
  const canceling = current.state === 'countdown'
  try {
    await chrome.runtime.sendMessage({type:'record-command',command,tabId})
    if (command === 'stop' && !canceling) await focusRecorder(tabId)
  } catch { alertText(t('Open the recorder tab to check your recording.', '请切换到录屏页面查看录制状态。')) }
}
$('pause').onclick = () => control(current?.state === 'paused' ? 'resume' : 'pause')
$('stop').onclick = () => control('stop')
$('focus').onclick = () => current && focusRecorder(current.tabId)
chrome.storage.onChanged.addListener((changes,area) => {
  if (area === 'session' && changes.record) renderRecording(changes.record.newValue)
})
chrome.storage.session.get('record').then(({record}) => renderRecording(record))
async function checkCapture() {
  const active = await chrome.runtime.sendMessage({type:'shot-state'})
  for (const button of document.querySelectorAll('.mode')) button.disabled = !!active
  if (!active) {
    if ($('alert').querySelector('button')) $('alert').hidden = true
    return
  }
  alertText(t('Capturing','截图中') + ' ' + active.status)
  const cancel = document.createElement('button')
  cancel.textContent = t('Cancel','取消')
  cancel.onclick = () => chrome.runtime.sendMessage({type:'cancel-shot'})
  $('alert').append(cancel)
  setTimeout(checkCapture,500)
}
void checkCapture()
