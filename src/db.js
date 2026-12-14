// Keep previews and metadata separate so opening the library never reads full videos.
let pending
function openDB() {
  if (pending) return pending
  pending = new Promise((resolve, reject) => {
    const request = indexedDB.open('snapvane', 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('items', {keyPath: 'id'}).createIndex('createdAt', 'createdAt')
      request.result.createObjectStore('media')
    }
    request.onerror = () => { pending = undefined; reject(request.error) }
    request.onsuccess = () => {
      const db = request.result
      db.onversionchange = () => { db.close(); pending = undefined }
      db.onclose = () => { pending = undefined }
      resolve(db)
    }
  })
  return pending
}

async function transact(stores, mode, work) {
  const db = await openDB()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode)
    let value
    tx.onabort = () => reject(tx.error || new Error('Storage operation failed'))
    tx.oncomplete = () => resolve(value)
    try {
      work(tx.objectStore('items'), stores.includes('media') && tx.objectStore('media'), result => { value = result })
    } catch (error) {
      tx.abort()
      reject(error)
    }
  })
}

async function makePreview({blob, kind}) {
  let url, source
  try {
    if (kind === 'video') {
      if (typeof document === 'undefined') return null
      source = document.createElement('video')
      source.muted = true
      source.preload = 'auto'
      url = URL.createObjectURL(blob)
      await new Promise((resolve, reject) => {
        const timer = setTimeout(reject, 3000)
        source.onloadeddata = () => { clearTimeout(timer); resolve() }
        source.onerror = () => { clearTimeout(timer); reject() }
        source.src = url
      })
    } else {
      source = await createImageBitmap(blob)
    }
    const w = source.videoWidth || source.width
    const h = Math.min(source.videoHeight || source.height, Math.ceil(w * 0.8))
    const ratio = Math.min(1, 640 / w)
    const canvas = new OffscreenCanvas(Math.max(1, Math.round(w * ratio)), Math.max(1, Math.round(h * ratio)))
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(source, 0, 0, w, h, 0, 0, canvas.width, canvas.height)
    return await canvas.convertToBlob({type: 'image/webp', quality: 0.84})
  } catch {
    // Missing video decoders or a failed preview must not cost a user a recording.
    return null
  } finally {
    source?.close?.()
    if (url) {
      source.removeAttribute('src')
      source.load()
      URL.revokeObjectURL(url)
    }
  }
}

export function cleanName(name) {
  return String(name).replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, '-').trim().replace(/^\.+|\.+$/g, '').slice(0, 120)
}

export async function saveItem({kind, blob, name, width, height, duration, scaled = false}) {
  if (!['image','video'].includes(kind) || !blob?.size || !(width > 0 && height > 0)) throw new TypeError('Invalid capture')
  const item = {
    id: crypto.randomUUID(), kind, name: cleanName(name) || 'Snapvane', width, height, duration,
    size: blob.size, type: blob.type, createdAt: Date.now(), scaled, preview: await makePreview({kind, blob})
  }
  await transact(['items','media'], 'readwrite', (items, media) => {
    items.add(item)
    media.add(blob, item.id)
  })
  announce()
  return {...item, blob}
}

export function getItem(id) {
  if (!id) return Promise.resolve(undefined)
  return transact(['items','media'], 'readonly', (items, media, set) => {
    const meta = items.get(id)
    const file = media.get(id)
    file.onsuccess = () => set(meta.result && file.result ? {...meta.result, blob: file.result} : undefined)
  })
}

export function listItems() {
  return transact(['items'], 'readonly', (items, media, set) => {
    const records = items.index('createdAt').getAll()
    records.onsuccess = () => set(records.result.reverse())
  })
}

export function countItems() {
  return transact(['items'], 'readonly', (items, media, set) => {
    const request = items.count()
    request.onsuccess = () => set(request.result)
  })
}

export async function removeItem(id) {
  await transact(['items','media'], 'readwrite', (items, media) => {
    items.delete(id)
    media.delete(id)
  })
  announce()
}

export async function renameItem(id, value) {
  const name = cleanName(value)
  if (!name) throw new Error('Invalid name')
  await transact(['items'], 'readwrite', (items) => {
    const req = items.get(id)
    req.onsuccess = () => {
      if (req.result) items.put({...req.result, name})
    }
  })
  announce()
}

function announce() {
  const channel = new BroadcastChannel('snapvane-items')
  channel.postMessage('changed')
  channel.close()
}
