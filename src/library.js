import {Video, ImagePlus, Search, Image, Layers, Download, Pencil, Trash2, Play, X, ArrowDownToLine, HardDrive, UploadCloud} from 'lucide'
import {getItem, listItems, removeItem, renameItem, cleanName} from './db.js'
import {t, lang, icon, openItem, timecode, humanSize} from './ui.js'
import {importImage} from './import.js'
import {videoDownload, downloadFile} from './recorder/download.js'

const $ = id => document.getElementById(id)
const modal = $('modal')
let items = [], filter = 'all', task, activeId, busy = false
const thumbs = new Map()
const date = new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en', {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})
const filters = [
  ['all',Layers,t('All','全部')],
  ['image',Image,t('Screenshots','截图')],
  ['video',Video,t('Recordings','录屏')]
]
const info = {
  import:[t('Open image','打开图片'),t('Choose a PNG, JPEG or WebP file, or paste an image. A copy will be added to this library.', '选择 PNG、JPEG 或 WebP 文件，或直接粘贴图片。图库将保存一份副本。')],
  rename:[t('Rename','重命名'),'',t('Save','保存')],
  remove:[t('Delete this capture?','删除此文件？'),'',t('Delete','删除')],
  privacy:[t('Your files stay here','文件保存在本机'),
    t('Snapvane stores screenshots, imports, recordings, edits you save and thumbnails in this Chrome profile. It does not send them to a server. Microphone and shared audio are optional.','Snapvane 在此 Chrome 个人资料中保存截图、导入的图片、录屏、手动保存的编辑副本和缩略图，不会上传到服务器。麦克风和共享声音均为可选项。') + '\n\n' +
    t('Use the trash button to delete a file. Removing the extension or clearing its data also removes the library. Download important files first. Exported files and clipboard copies are separate.', '使用删除按钮移除文件。卸载插件或清除插件数据会移除图库，请提前下载重要文件。已导出文件和剪贴板副本需单独管理。')]
}
const title = t('Library','本地图库')
document.querySelector('h1').textContent = title
document.title = title + ' · Snapvane'
$('record').innerHTML = icon(Video,17) + t('Record screen','录制屏幕')
$('record').onclick = () => chrome.tabs.create({url:chrome.runtime.getURL('recorder.html')})
$('open').innerHTML = icon(ImagePlus,17) + info.import[0]
$('open').onclick = () => show('import')
$('query').placeholder = $('query').ariaLabel = t('Search by name','搜索文件名')
$('query').previousElementSibling.innerHTML = icon(Search,17)
$('query').oninput = render
$('privacy').textContent = t('Privacy & storage','隐私与存储')
$('privacy').onclick = () => show('privacy')
$('local').innerHTML = icon(HardDrive,16) + t('Saved in this Chrome profile','仅保存在当前 Chrome 个人资料中')
$('cancel').textContent = t('Cancel','取消')
for (const button of [$('close'),$('dismiss')]) {
  button.innerHTML = icon(X,18)
  button.title = button.ariaLabel = t('Close','关闭')
}
$('dismiss').onclick = () => { $('error').hidden = true }
$('close').onclick = $('cancel').onclick = () => modal.close()
$('drop').firstElementChild.innerHTML = icon(UploadCloud,32) + t('Choose a file or drop it here','选择文件或拖到此处')
for (const [id,symbol,label] of filters) {
  const button = document.createElement('button')
  button.innerHTML = icon(symbol,17) + label
  button.dataset.kind = id
  button.onclick = () => { filter = id; render() }
  $('filters').append(button)
}
function error(message) {
  if (modal.open) {
    $('problem').hidden = false
    $('problem').textContent = message
  } else {
    $('error').hidden = false
    $('error').firstElementChild.textContent = message
  }
}
function show(action, item) {
  task = action
  activeId = item?.id
  const [heading, text, button] = info[action]
  $('dialog-title').textContent = heading
  $('details').textContent = action === 'remove' ? t('Permanently delete “'+item.name+'” from this library? Downloaded copies will remain.','将从图库中永久删除“'+item.name+'”。已下载的副本会保留。') : text
  $('name').hidden = $('name').disabled = action !== 'rename'
  $('name').value = item?.name || ''
  $('name').ariaLabel = t('File name','文件名')
  $('drop').hidden = action !== 'import'
  $('file').value = ''
  $('problem').hidden = true
  $('actions').hidden = !button
  $('confirm').textContent = button || ''
  $('confirm').classList.toggle('danger',action === 'remove')
  modal.showModal()
  if (action === 'rename') $('name').select()
}
async function perform(fn) {
  if (busy) return
  busy = true
  $('confirm').disabled = $('file').disabled = $('close').disabled = $('cancel').disabled = true
  try {
    await fn()
    modal.close()
    await refresh()
  } catch (e) {
    error(e.name === 'QuotaExceededError' ? t('Local storage is full.', '本地空间不足。') : e.message)
  } finally {
    busy = false
    $('confirm').disabled = $('file').disabled = $('close').disabled = $('cancel').disabled = false
  }
}
modal.oncancel = event => { if (busy) event.preventDefault() }
$('form').onsubmit = event => {
  event.preventDefault()
  if (task === 'rename') {
    if (!cleanName($('name').value)) return error(t('Enter a file name.','请输入文件名。'))
    void perform(() => renameItem(activeId,$('name').value))
  }
  if (task === 'remove') void perform(() => removeItem(activeId))
}
$('file').onchange = () => {
  if ($('file').files.length) void perform(() => importImage($('file').files[0]))
}
document.ondragover = event => {
  event.preventDefault()
  if (modal.open && task === 'import') $('drop').classList.add('drag')
}
document.ondragleave = () => $('drop').classList.remove('drag')
document.ondrop = event => {
  event.preventDefault()
  $('drop').classList.remove('drag')
  const file = event.dataTransfer.files[0]
  if (file && (!modal.open || task === 'import')) void perform(() => importImage(file))
}
document.onpaste = event => {
  const file = event.clipboardData.files[0]
  if (file && (!modal.open || task === 'import')) {
    event.preventDefault()
    void perform(() => importImage(file))
  }
}

async function download(item) {
  try {
    const file = await getItem(item.id)
    if (!file) return refresh()
    if (file.kind === 'video') videoDownload(file, {choose:true})
    else downloadFile(file.blob, file.name + '.png')
  } catch {
    error(t('Could not open this file for download.', '无法打开此文件进行下载。'))
  }
}
function tile(item) {
  const video = item.kind === 'video'
  const article = document.createElement('article')
  const size = item.width + ' × ' + item.height
  article.innerHTML = '<button class="thumb"></button><div class="meta"><div><button class="title"></button><span class="subtitle"></span></div><div class="tools"></div></div>'
  const thumb = article.querySelector('.thumb')
  const label = article.querySelector('.title')
  label.title = label.textContent = item.name
  thumb.ariaLabel = (video ? t('Play ','播放 ') : t('Edit ','编辑 ')) + item.name
  thumb.onclick = label.onclick = () => openItem(item)
  if (item.preview) {
    if (!thumbs.has(item.id)) thumbs.set(item.id,URL.createObjectURL(item.preview))
    const img = document.createElement('img')
    img.loading = 'lazy'
    img.src = thumbs.get(item.id)
    img.alt = ''
    thumb.append(img)
  } else thumb.innerHTML = icon(video ? Video : Image,44)
  if (video || item.height > item.width * 1.6) {
    const tag = document.createElement('i')
    tag.innerHTML = video ? icon(Play,12) + timecode(item.duration) : icon(ArrowDownToLine,13) + t('Long image','长图')
    thumb.append(tag)
  }
  const sub = article.querySelector('.subtitle')
  sub.textContent = date.format(item.createdAt) + ' · ' + size + (item.scaled ? t(' · Scaled',' · 已缩放') : '')
  sub.title = new Date(item.createdAt).toLocaleString() + ' · ' + size + ' · ' + humanSize(item.size)
  for (const [action,symbol,caption,fn] of [
    ['rename',Pencil,info.rename[0],()=>show('rename',item)],
    ['download',Download,t('Download','下载'),()=>download(item)],
    ['remove',Trash2,info.remove[2],()=>show('remove',item)]
  ]) {
    const button = document.createElement('button')
    button.className = 'icon-btn ' + action
    button.innerHTML = icon(symbol,16)
    button.ariaLabel = button.title = caption
    button.onclick = fn
    article.querySelector('.tools').append(button)
  }
  return article
}
function render() {
  const query = $('query').value.trim().toLowerCase()
  const matches = items.filter(item => (filter === 'all' || item.kind === filter) && item.name.toLowerCase().includes(query))
  for (const button of $('filters').children) {
    button.ariaPressed = String(button.dataset.kind === filter)
  }
  $('results').replaceChildren(...matches.map(tile))
  $('empty').hidden = !!matches.length
  if (!matches.length) {
    const first = !items.length && !query && filter === 'all'
    $('empty').querySelector('h2').textContent = first ? t('Your first capture starts here','开始第一次截图') : t('No matching captures','没有匹配的文件')
    $('empty').querySelector('p').textContent = first ? t('Click Snapvane in the Chrome toolbar to capture a page, or open an image to start editing.', '点击 Chrome 工具栏中的 Snapvane 进行截图，或打开图片开始编辑。') : t('Try another name or view all files.', '请搜索其他名称或查看全部文件。')
    const button = $('empty').querySelector('button')
    button.textContent = first ? info.import[0] : t('Show all','显示全部')
    button.onclick = first ? () => show('import') : () => { filter = 'all'; $('query').value = ''; render() }
  }
}
async function refresh() {
  try {
    items = await listItems()
    const ids = new Set(items.map(item=>item.id))
    for (const [id,url] of thumbs) if (!ids.has(id)) {
      URL.revokeObjectURL(url)
      thumbs.delete(id)
    }
    const size = items.reduce((n,item) => n+item.size,0)
    $('stats').textContent = items.length + t(items.length === 1 ? ' file' : ' files',' 个文件') + ' · ' + (size ? humanSize(size) : '0 KB')
    render()
  } catch { error(t('Could not read the library. Check local storage.', '无法读取图库，请检查本地存储。')) }
}
const channel = new BroadcastChannel('snapvane-items')
channel.onmessage = refresh
const params = new URLSearchParams(location.search)
const key = params.get('error')
if (key && /^[a-f0-9-]{36}$/.test(key)) {
  chrome.storage.session.get(key).then(result => {
    if (result[key]) error(result[key])
    return chrome.storage.session.remove(key)
  })
}
if (params.get('import') === '1') show('import')
if (location.search) history.replaceState(null,'','library.html')
void refresh()
