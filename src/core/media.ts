import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const execute = promisify(execFile)
export async function ff(args: string[], signal?: AbortSignal) {
  try {
    return await execute('ffmpeg', ['-nostdin', '-hide_banner', '-y', ...args], {
      signal,
      timeout: 1800000,
      maxBuffer: 16 * 1024 * 1024
    })
  } catch (err: any) {
    if (signal?.aborted) throw Error('已停止')
    if (err.code === 'ENOENT') throw Error('找不到 ffmpeg，请先安装 FFmpeg。')
    throw Error('视频处理失败 ' + (err.stderr || '').slice(-500))
  }
}

export async function probe(file: string, minDuration = 0.5) {
  const { stdout } = await execute('ffprobe', [
    '-v',
    'error',
    '-show_streams',
    '-show_format',
    '-of',
    'json',
    file
  ])
  const { streams, format } = JSON.parse(stdout)
  const video = streams.find((s: any) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const duration = Number(video?.duration || format.duration)
  if (!video || !Number.isFinite(duration) || duration < minDuration)
    throw Error('请选择时长至少为 0.5 秒的有效视频')
  const rotate = video.side_data_list?.find((s: any) => s.rotation)?.rotation || 0
  const [w, h] = Math.abs(rotate) % 180 ? [video.height, video.width] : [video.width, video.height]
  return {
    duration,
    width: Number(w),
    height: Number(h),
    audio: streams.some((s: any) => s.codec_type === 'audio'),
    codec: String(video.codec_name)
  }
}

export async function thumbnail(file: string, time: number, signal?: AbortSignal) {
  if (!Number.isFinite(time) || time < 0) throw Error('取点时间无效')
  const { stdout } = await execute(
    'ffmpeg',
    [
      '-nostdin',
      '-loglevel',
      'error',
      '-ss',
      String(time),
      '-threads',
      '2',
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      'scale=240:240:force_original_aspect_ratio=decrease',
      '-f',
      'image2pipe',
      '-vcodec',
      'mjpeg',
      '-q:v',
      '4',
      'pipe:1'
    ],
    { encoding: 'buffer', signal, timeout: 15000, maxBuffer: 1024 * 1024 }
  )
  if (!stdout.length) throw Error('取点没有可用画面')
  return 'data:image/jpeg;base64,' + stdout.toString('base64')
}

export async function frame(file: string, time: number, destination: string, signal?: AbortSignal) {
  await ff(
    [
      '-loglevel',
      'error',
      '-ss',
      String(time),
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      'scale=640:640:force_original_aspect_ratio=decrease',
      '-q:v',
      '3',
      destination
    ],
    signal
  )
}

export function boundaries(duration: number, cuts: number[]) {
  const points = [0]
  const step = Math.max(5, duration / 30)
  for (const time of cuts) {
    if (time - points.at(-1)! >= Math.max(0.65, duration / 75) && duration - time > 0.5)
      points.push(time)
  }
  points.push(duration)
  const parts: number[] = []
  for (let i = 1; i < points.length; i++) {
    const from = points[i - 1],
      span = points[i] - from
    const count = Math.ceil(span / step)
    for (let j = 0; j < count; j++) parts.push(+(from + (span * j) / count).toFixed(3))
  }
  return [...parts, duration]
}

export async function storyboard(file: string, dir: string, duration: number, signal?: AbortSignal) {
  await mkdir(dir, { recursive: true })
  const { stderr } = await ff(
    [
      '-nostats',
      '-i',
      file,
      '-an',
      '-vf',
      "fps=5,scale=240:-2,select='gt(scene,0.28)',showinfo",
      '-f',
      'null',
      '-'
    ],
    signal
  )
  const cuts = [...stderr.matchAll(/pts_time:\s*([\d.]+)/g)].map((m) => Number(m[1]))
  const pts = boundaries(duration, cuts)
  const shots = []
  for (let i = 0; i < pts.length - 1; i++) {
    const start = pts[i],
      end = pts[i + 1],
      thumb = join(dir, i + '.jpg')
    await frame(file, (start + end) / 2, thumb, signal)
    shots.push({ start, end, thumb, cut: !start || cuts.some((t) => Math.abs(t - start) < 0.001) })
  }
  return shots
}

export interface Edit {
  start: number
  end: number
  offsets: number[]
  clip?: string
  voice?: string
  caption?: string
}

export function timeline(edit: Edit, duration: number) {
  const { start, end, offsets } = edit
  const span = end - start
  if (![start, end].every(Number.isFinite) || start < 0 || end > duration + 0.001 || span < 0.25)
    throw Error('替换范围无效，最短 0.25 秒')
  if (
    !offsets.length ||
    offsets.length > 10 ||
    offsets.some((t) => !Number.isFinite(t) || t < 0 || t + span / offsets.length > duration + 0.002)
  )
    throw Error('取材片段超出原片范围')
  return offsets.map((t) => ({ start: t, duration: span / offsets.length }))
}

function timestamp(sec: number) {
  const ms = Math.round(sec * 1000)
  return (
    [Math.floor(ms / 3600000), Math.floor(ms / 60000) % 60, Math.floor(ms / 1000) % 60]
      .map((n) => String(n).padStart(2, '0'))
      .join(':') +
    ',' +
    String(ms % 1000).padStart(3, '0')
  )
}

export async function render(
  file: string,
  edit: Edit,
  dir: string,
  signal?: AbortSignal,
  preview = false
) {
  const info = await probe(file)
  const parts = timeline(edit, info.duration)
  const { clip, voice, caption } = edit,
    span = edit.end - edit.start,
    start = preview ? 0 : edit.start,
    end = start + span,
    duration = preview ? span : info.duration
  const args = [
    '-loglevel',
    'error',
    ...(preview ? ['-ss', String(edit.start), '-t', String(span)] : []),
    '-i',
    file
  ]
  const filters: string[] = []
  const w = info.width - (info.width % 2),
    h = info.height - (info.height % 2)
  const scale =
    'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ',setsar=1'
  if (clip) {
    const replacement = await probe(clip)
    if (replacement.duration + 0.15 < span) throw Error('替换视频过短，请缩短替换范围')
    args.push('-i', clip)
    filters.push('[1:v]trim=duration=' + span + ',setpts=PTS-STARTPTS,' + scale + '[hook]')
  } else {
    parts.forEach((p, i) => {
      args.push('-ss', String(p.start), '-t', String(p.duration), '-i', file)
      filters.push('[' + (i + 1) + ':v]setpts=PTS-STARTPTS,' + scale + '[p' + i + ']')
    })
    filters.push(
      parts.map((_, i) => '[p' + i + ']').join('') + 'concat=n=' + parts.length + ':v=1:a=0[hook]'
    )
  }
  filters.push(
    '[hook]tpad=stop_mode=clone:stop_duration=1,setpts=PTS-STARTPTS+' + start + '/TB[top]',
    '[0:v]setpts=PTS-STARTPTS,' + scale + '[base]',
    "[base][top]overlay=enable='gte(t," + start + ')*lt(t,' + end + ")':eof_action=pass[v]"
  )
  if (voice) {
    const length = Number(
      (
        await execute('ffprobe', [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'csv=p=0',
          voice
        ])
      ).stdout
    )
    if (!length || length > span + 0.05)
      throw Error('配音长 ' + length.toFixed(2) + ' 秒，需精简口播或延长替换区间')
    const index = clip ? 2 : 1 + parts.length
    args.push('-i', voice)
    filters.push(
      '[' +
        index +
        ':a]adelay=' +
        Math.round(start * 1000) +
        ':all=1,apad=whole_dur=' +
        duration +
        '[vo]'
    )
    if (info.audio)
      filters.push(
        "[0:a]volume=0:enable='between(t," + start + ',' + end + ")'[sound]",
        '[sound][vo]amix=inputs=2:normalize=0[a]'
      )
  }
  const tmp = join(dir, 'preview.partial.mp4'),
    dest = join(dir, preview ? 'preview.mp4' : 'video.mp4')
  await ff(
    [
      ...args,
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[v]',
      '-map',
      voice ? (info.audio ? '[a]' : '[vo]') : '0:a:0?',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-c:v',
      'libx264',
      '-threads',
      '4',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-t',
      String(duration),
      '-movflags',
      '+faststart',
      tmp
    ],
    signal
  )
  const check = await probe(tmp, 0.05)
  if (Math.abs(check.duration - duration) > 0.2 || ((info.audio || voice) && !check.audio))
    throw Error('导出时长或声轨校验未通过')
  await rename(tmp, dest)
  if (!preview && caption?.trim())
    await writeFile(
      join(dir, 'video.srt'),
      '1\n' + timestamp(start) + ' --> ' + timestamp(end) + '\n' + caption.trim() + '\n'
    )
  return dest
}

export async function exportVersion(
  file: string,
  edit: Edit,
  parent: string,
  name: string,
  meta: object,
  signal?: AbortSignal
) {
  const dir = await mkdtemp(join(parent, name.replace(/[^a-zA-Z0-9一-龥_-]/g, '_').slice(0, 32) + '-'))
  const output = await render(file, edit, dir, signal)
  await writeFile(
    join(dir, 'version.json'),
    JSON.stringify(
      {
        ...meta,
        range: [edit.start, edit.end],
        sources: edit.clip ? 'external' : edit.offsets,
        voice: !!edit.voice
      },
      null,
      2
    )
  )
  return output
}
