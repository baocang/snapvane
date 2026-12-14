// Sample local frames with a separate decoder. Seeking here must not move the
// user's playhead or make a slow recording block the trim controls.
export function createFilmstrip(canvas, player) {
  let stop
  const rail = canvas.parentElement
  const cursor = rail.querySelector('#playhead')
  let length = 0
  function position() {
    cursor.style.left = Math.min(100, 100 * (player.currentTime || 0) / (length || 1)) + '%'
  }
  player.addEventListener('timeupdate', position)
  player.addEventListener('seeking', position)
  rail.addEventListener('pointerdown', event => {
    if (event.target.tagName === 'INPUT' || event.button !== 0 || rail.querySelector('input').disabled) return
    event.preventDefault()
    const box = rail.getBoundingClientRect()
    player.pause()
    player.currentTime = length * Math.max(0, Math.min(1, (event.clientX - box.left) / box.width))
  })
  function clear() {
    stop?.abort()
    canvas.hidden = true
  }
  async function show(url, duration) {
    clear()
    length = duration
    position()
    const controller = stop = new AbortController()
    const {signal} = controller
    const video = document.createElement('video')
    video.preload = 'auto'
    video.muted = true
    function once(name) {
      return new Promise((resolve, reject) => {
        const timeout = setTimeout(() => finish(false), 4200)
        const end = new AbortController()
        const finish = ok => {
          clearTimeout(timeout)
          end.abort()
          ok ? resolve() : reject(Error('Preview unavailable'))
        }
        const options = {once:true, signal:end.signal}
        video.addEventListener(name, () => finish(true), options)
        video.addEventListener('error', () => finish(false), options)
        signal.addEventListener('abort', () => finish(false), options)
      })
    }
    try {
      const loaded = once('loadeddata')
      video.src = url
      await loaded
      const n = Math.min(14, Math.max(5, Math.round(rail.clientWidth / 77)))
      const height = 100, width = 158
      canvas.width = n * width
      canvas.height = height
      const context = canvas.getContext('2d',{alpha:false})
      const scale = Math.max(width/video.videoWidth, height/video.videoHeight)
      const w = width/scale, h = height/scale
      for (let i=0; i<n; i++) {
        signal.throwIfAborted()
        const sought = once('seeked')
        video.currentTime = (i + 0.5) / n * duration
        await sought
        signal.throwIfAborted()
        context.drawImage(video, (video.videoWidth-w)/2, (video.videoHeight-h)/2,w,h, i*width,0,width,height)
      }
      canvas.hidden = false
    } catch {
      // Raw, interrupted or unseekable clips can still use the numeric slider.
      if (!signal.aborted) canvas.hidden = true
    } finally {
      video.removeAttribute('src')
      video.load()
    }
  }
  return {show,clear}
}
