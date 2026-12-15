import { stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import { extname } from 'node:path'

const types: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.wav': 'audio/wav'
}

export async function serveMedia(file: string, request: Request) {
  const { size } = await stat(file)
  const range = request.headers.get('range')
  let start = 0,
    end = size - 1
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range)
    if (!m || (!m[1] && !m[2])) return new Response(null, { status: 416 })
    if (!m[1]) start = Math.max(0, size - Number(m[2]))
    else {
      start = Number(m[1])
      if (m[2]) end = Math.min(end, Number(m[2]))
    }
  }
  if (start > end || start >= size)
    return new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */' + size } })
  const body =
    request.method === 'HEAD'
      ? null
      : (Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream)
  return new Response(body, {
    status: range ? 206 : 200,
    headers: {
      'Content-Type': types[extname(file).toLowerCase()] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Content-Length': String(end - start + 1),
      ...(range ? { 'Content-Range': 'bytes ' + start + '-' + end + '/' + size } : {})
    }
  })
}
