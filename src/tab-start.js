// Keep the user gesture tied to one tab. A restored, copied or reloaded URL
// cannot start a capture. No stream IDs or page URLs are saved in storage.
let pending
export async function openRecorder(message) {
  if (pending || !Number.isInteger(message.sourceId)) return false
  const nonce = crypto.randomUUID()
  const request = pending = {nonce}
  try {
    const tab = await chrome.tabs.get(message.sourceId)
    if (!tab.active || tab.discarded || (await chrome.storage.session.get('record')).record) return false
    request.options = {
      sourceId:tab.id, mic:message.mic===true, audio:message.audio===true, countdown:message.countdown===true
    }
    request.url = chrome.runtime.getURL('recorder.html#current-' + nonce)
    request.created = chrome.tabs.create({active:false, windowId:tab.windowId, url:request.url})
    const recorder = await request.created
    if (!recorder?.id) return false
    request.started = true
    setTimeout(() => { if (pending === request) pending = null },15000)
    return true
  } finally {
    if (!request.started && pending === request) pending = null
  }
}

export async function claimStart(sender) {
  const request = pending
  if (!request?.created || request.url !== sender.url) return null
  const recorder = await request.created
  if (pending !== request || sender.tab?.id !== recorder.id) return null
  pending = null
  return request.options
}
