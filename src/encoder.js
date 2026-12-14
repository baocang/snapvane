// One dedicated worker per conversion. Blobs are structured-cloned without
// copying the entire recording into the UI thread or extension storage.
import {
  BlobSource, canEncodeVideo, Conversion, Input, MP4, Mp4OutputFormat, Output, QUALITY_HIGH,
  StreamTarget, WEBM, WebMOutputFormat
} from 'mediabunny'

// The muxers patch earlier file offsets during finalization. Support random
// writes without allocating a single ArrayBuffer as large as the recording.
function blobTarget(type) {
  const size = 4 * 1024 ** 2
  const blocks = []
  const stream = new WritableStream({
    write({data, position}) {
      while (data.length) {
        const index = Math.floor(position / size)
        const offset = position % size
        const count = Math.min(size - offset, data.length)
        const previous = blocks[index] || new Blob()
        blocks[index] = new Blob([
          previous.slice(0, offset),
          new Uint8Array(Math.max(0, offset - previous.size)),
          data.subarray(0, count),
          previous.slice(offset + count),
        ])
        data = data.subarray(count)
        position += count
      }
    }
  })
  return {
    target: new StreamTarget(stream, {chunked:true, chunkSize:size}),
    result: () => new Blob(blocks, {type})
  }
}

// A display can be wider than the device's H.264 encoder allows. Probe the
// actual encoder for this display's aspect ratio before initializing the muxer.
async function mp4Video(track) {
  const w = await track.getDisplayWidth()
  const h = await track.getDisplayHeight()
  const long = Math.max(w,h)
  const short = Math.min(w,h)
  const even = n => Math.max(2, 2 * Math.round(n / 2))
  let previous = 0
  for (const [maxLong,maxShort] of [[long,short],[3840,2160],[2560,1440],[1920,1080],[1280,720]]) {
    const scale = Math.min(1, maxLong / long, maxShort / short)
    const width = even(w * scale), height = even(h * scale)
    if (previous === width * height) continue
    previous = width * height
    const options = {width,height,quality:QUALITY_HIGH}
    if (await canEncodeVideo('avc',options)) {
      if (width < w || height < h) postMessage({dimensions:{width,height}})
      return {...options, codec:'avc', keyFrameInterval:2, fit:'contain'}
    }
  }
  throw new Error('No supported H.264 resolution')
}

async function convert({blob, format, trim, progress}) {
  const mp4 = format === 'mp4'
  const input = new Input({formats:[WEBM], source:new BlobSource(blob)})
  const {target,result} = blobTarget(mp4 ? 'video/mp4' : 'video/webm')
  const output = new Output({
    format:mp4 ? new Mp4OutputFormat({fastStart:false}) : new WebMOutputFormat(),
    target
  })
  try {
    const audioCount = (await input.getAudioTracks()).length
    // Preserve the original WebM for the library, only transcoding on demand.
    // Pin the MP4 codecs to AVC and AAC for playback outside the browser.
    const conversion = await Conversion.init({
      input, output, trim,
      ...(mp4 && {
        video:mp4Video,
        audio:{codec:'aac', quality:QUALITY_HIGH}
      })
    })
    if (!conversion.isValid || conversion.discardedTracks.length) {
      throw new Error('Cannot preserve all media tracks')
    }
    if (progress) {
      let last = -1
      conversion.onProgress = fraction => {
        const percent = Math.min(99, Math.floor(fraction * 100))
        if (percent > last) {
          last = percent
          postMessage({percent})
        }
      }
    }
    await conversion.execute()
    const file = result()
    const check = new Input({formats:[mp4 ? MP4 : WEBM], source:new BlobSource(file)})
    try {
      const duration = await check.getDurationFromMetadata()
      const video = await check.getPrimaryVideoTrack()
      const audio = await check.getAudioTracks()
      if (!Number.isFinite(duration) || duration <= 0 || !video || audio.length !== audioCount) {
        throw new Error('Incomplete video')
      }
      if (mp4 && (await video.getCodec() !== 'avc' || (audio.length && await audio[0].getCodec() !== 'aac'))) {
        throw new Error('Unexpected MP4 codecs')
      }
      return {blob:file, duration}
    } finally {
      check.dispose()
    }
  } finally {
    input.dispose()
  }
}

self.onmessage = async event => {
  try {
    postMessage({result:await convert(event.data)})
  } catch (error) {
    postMessage({error:error.message || 'Conversion failed'})
  }
}
