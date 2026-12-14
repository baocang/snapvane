export async function convertVideo(blob, {format = 'webm', trim, signal, onProgress, onResize} = {}) {
  signal?.throwIfAborted()
  const worker = new Worker(chrome.runtime.getURL('encoder.js'), {type:'module'})
  let cancel
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason)
      signal?.addEventListener('abort', cancel, {once:true})
      worker.onmessage = ({data}) => {
        if (data.error) reject(new Error(data.error))
        else if (data.result) resolve(data.result)
        else if (data.dimensions) onResize?.(data.dimensions)
        else onProgress?.(data.percent / 100)
      }
      worker.onerror = worker.onmessageerror = () => reject(new Error('Video worker unavailable'))
      worker.postMessage({blob, format, trim, progress:!!onProgress})
    })
  } finally {
    signal?.removeEventListener('abort', cancel)
    worker.terminate()
  }
}
