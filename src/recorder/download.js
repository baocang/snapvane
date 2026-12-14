import {Download, FileVideo, X} from 'lucide'
import {icon, t, humanSize} from '../ui.js'
import {convertVideo} from './convert.js'

export function downloadFile(blob, filename) {
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  link.href = url
  link.download = filename
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60000)
}

// Share the same progress, cancellation and recovery UI in the preview and
// library. Every filename is rendered as text, never as HTML.
export function videoDownload(item, {choose = false, trim, onFullDownload} = {}) {
  if (document.querySelector('#video-export')) return
  const dialog = document.createElement('dialog')
  dialog.id = 'video-export'
  dialog.setAttribute('aria-labelledby', 'export-title')
  dialog.setAttribute('aria-describedby', 'export-filename')
  dialog.innerHTML = [
    '<div class="export-header"><h2 id="export-title"></h2><button class="icon-btn" id="export-close"></button></div>',
    '<p id="export-filename"></p>',
    '<div id="export-options">',
    '<button id="library-mp4"></button><button id="library-webm"></button>',
    '</div>',
    '<section id="export-progress" hidden>',
    '<progress max="100" value="0"></progress>',
    '<div class="export-line"><span id="export-status" role="status"></span><strong>0%</strong></div>',
    '<button class="btn" id="cancel-mp4"></button></section>',
    '<p id="export-warning" role="alert" hidden></p>'
  ].join('')
  const $ = id => dialog.querySelector('#' + id)
  const name = item.name + (trim ? t(' - clip', ' - 剪辑') : '')
  $('export-title').textContent = t('Download video','下载视频')
  $('export-filename').textContent = name
  $('export-close').innerHTML = icon(X,18)
  $('export-close').title = $('export-close').ariaLabel = t('Close','关闭')
  $('cancel-mp4').textContent = t('Cancel export','取消导出')
  const fileOption = (format, detail) =>
    '<span class="export-format">' + icon(FileVideo,20) + '</span>' +
    '<span><b>' + format + '</b><small>' + detail + '</small></span>' + icon(Download,18)
  $('library-mp4').innerHTML = fileOption('MP4',t('H.264 · Scaled to fit when needed','H.264 · 按需等比缩小'))
  $('library-webm').innerHTML = fileOption('WebM',t('Original file · ','原始文件 · ') + humanSize(item.blob.size))
  let job
  const close = () => {
    job?.abort()
    dialog.close()
    dialog.remove()
  }
  dialog.oncancel = event => { event.preventDefault(); close() }
  $('cancel-mp4').onclick = $('export-close').onclick = close
  $('library-webm').onclick = () => {
    downloadFile(item.blob, item.name + '.webm')
    onFullDownload?.()
    close()
  }
  const interrupt = event => {
    event.preventDefault()
    event.returnValue = true
  }
  const start = async () => {
    if (job) return
    job = new AbortController()
    const {signal} = job
    $('export-title').textContent = t('Exporting MP4','正在导出 MP4')
    $('export-filename').textContent = name + '.mp4'
    $('export-options').hidden = $('export-close').hidden = true
    $('export-status').textContent = t('Keep this tab open','请保持此标签页打开')
    $('export-progress').hidden = false
    const bar = dialog.querySelector('progress')
    bar.ariaLabel = $('export-title').textContent
    $('cancel-mp4').focus()
    window.addEventListener('beforeunload', interrupt)
    try {
      const {blob} = await convertVideo(item.blob, {
        format:'mp4', trim, signal,
        onResize:({width,height}) => {
          $('export-status').textContent = t('Scaled to ','已缩放至 ') + width + ' × ' + height
        },
        onProgress:fraction => {
          bar.value = Math.round(fraction * 100)
          dialog.querySelector('strong').textContent = bar.value + '%'
        }
      })
      signal.throwIfAborted()
      downloadFile(blob, name + '.mp4')
      if (!trim) onFullDownload?.()
      close()
    } catch {
      if (signal.aborted) return
      $('export-progress').hidden = $('library-mp4').hidden = true
      $('export-options').hidden = $('export-close').hidden = $('export-warning').hidden = false
      $('export-title').textContent = t('MP4 export unavailable','无法导出 MP4')
      $('export-filename').textContent = item.name
      $('export-warning').textContent = t(
        'Chrome couldn’t convert this recording on this device. Download the original WebM with all its tracks.',
        '此设备上的 Chrome 无法转换这段录屏。您可以下载保留全部音视频轨道的 WebM 原文件。'
      )
      $('library-webm').focus()
    } finally {
      window.removeEventListener('beforeunload', interrupt)
      job = null
    }
  }
  $('library-mp4').onclick = start
  document.body.append(dialog)
  dialog.showModal()
  if (choose) $('library-mp4').focus()
  else void start()
}
