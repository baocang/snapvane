import {saveItem} from './db.js'
import {t, openItem} from './ui.js'

export async function importImage(file) {
  if (!file || !['image/png', 'image/jpeg','image/webp'].includes(file.type))
    throw Error(t('Choose a PNG, JPEG or WebP image.', '请选择 PNG、JPEG 或 WebP 图片。'))
  let bitmap
  try { bitmap = await createImageBitmap(file) }
  catch { throw Error(t('Could not read this image.', '无法读取这张图片。')) }
  try {
    const {width, height} = bitmap
    if (Math.max(width,height) > 32000 || width * height > 80000000)
      throw Error(t('Use an image up to 32,000 pixels per side and 80 megapixels.', '图片每边最多 32,000 像素，总像素最多 8,000 万。'))
    const canvas = new OffscreenCanvas(width, height)
    canvas.getContext('2d').drawImage(bitmap,0,0)
    const blob = await canvas.convertToBlob({type:'image/png'})
    const item = await saveItem({kind:'image', name:file.name.replace(/\.[^.]+$/, ''), blob, width, height})
    await openItem(item)
  } finally { bitmap.close() }
}
