const defaultLanguage = (globalThis.chrome?.i18n?.getUILanguage?.() || navigator.language).startsWith('zh') ? 'zh' : 'en'
export const lang = localStorage.getItem('language') || defaultLanguage
document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'
export function t(english, chinese) {
  return lang === 'zh' ? chinese : english
}

// Icon data is bundled with the extension. Never pass page or user content here.
export function icon(node, size = 20) {
  const body = node.map(([tag, attrs]) =>
    '<' + tag + ' ' + Object.entries(attrs).map(([k,v])=>k+'="'+v+'"').join(' ') + '/>'
  ).join('')
  return '<svg aria-hidden="true" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.85" fill="none" stroke-linecap="round" stroke-linejoin="round">' + body + '</svg>'
}

export function openItem(item) {
  const url = (item.kind === 'video' ? 'recorder' : 'editor') + '.html?id=' + encodeURIComponent(item.id)
  return chrome.tabs.create({url: chrome.runtime.getURL(url)})
}

export function timecode(seconds) {
  const number = Math.max(0, Math.floor(seconds || 0))
  const parts = [Math.floor(number / 60) % 60, number % 60]
  if (number >= 3600) parts.unshift(Math.floor(number / 3600))
  return parts.map(n => String(n).padStart(2, '0')).join(':')
}

export function humanSize(bytes) {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(1) + ' GB'
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MB'
  return Math.max(1, Math.round(bytes / 1024)) + ' KB'
}
