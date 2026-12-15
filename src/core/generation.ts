import { readFile, writeFile } from 'node:fs/promises'
import { setTimeout as wait } from 'node:timers/promises'
import { base, type Profile } from '../config'
import { request } from './ai'
import { ff, probe } from './media'

export async function submit(
  p: Profile,
  token: string,
  prompt: string,
  jpeg: Buffer,
  signal: AbortSignal
) {
  const url = base(p.url)
  if (p.provider === 'wan') {
    const res = await request(
      url + '/services/aigc/video-generation/video-synthesis',
      token,
      signal,
      {
        model: p.model,
        input: { prompt, img_url: 'data:image/jpeg;base64,' + jpeg.toString('base64') },
        parameters: { resolution: p.resolution, duration: p.seconds, audio: false }
      },
      true
    )
    if (!res.output?.task_id) throw Error('万相没有返回任务 ID，请检查模型与首帧')
    return String(res.output.task_id)
  }
  if (!p.imageNode || !p.textNode || !p.textField || !p.model) throw Error('请填写工作流 ID 和节点参数')
  const data = new FormData()
  data.append('file', new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }), 'reference.jpg')
  const upload = await request(url + '/openapi/v2/media/upload/binary', token, signal, data)
  const image = upload.data?.fileName
  if (!image) throw Error('RunningHub 图片上传失败')
  const result = await request(url + '/task/openapi/create', token, signal, {
    apiKey: token,
    workflowId: p.model,
    nodeInfoList: [
      { nodeId: p.imageNode, fieldName: 'image', fieldValue: image },
      { nodeId: p.textNode, fieldName: p.textField, fieldValue: prompt }
    ]
  })
  if (!result.data?.taskId) throw Error('RunningHub 未返回任务 ID，请检查工作流节点')
  return String(result.data.taskId)
}

export async function query(p: Profile, key: string, id: string, signal: AbortSignal) {
  const url = base(p.url)
  if (p.provider === 'wan') {
    const res = await request(url + '/tasks/' + encodeURIComponent(id), key, signal)
    const out = res.output
    if (out?.task_status === 'SUCCEEDED' && out.video_url) return String(out.video_url)
    if (['PENDING', 'RUNNING'].includes(out?.task_status)) return null
    throw Error('万相任务未成功，请在控制台查看原因')
  }
  const res = await request(url + '/openapi/v2/query', key, signal, { taskId: id })
  if (res.status === 'SUCCESS') {
    const item =
      res.results?.find((x: any) => /mp4|mov|webm|video/i.test(x.outputType || x.url)) ||
      res.results?.[0]
    if (item?.url) return String(item.url)
  }
  if (['QUEUED', 'RUNNING', 'PENDING', 'CREATE'].includes(res.status)) return null
  throw Error('RunningHub 任务未成功，请检查任务状态')
}

async function download(url: string, path: string, signal: AbortSignal, limit: number) {
  if (new URL(url).protocol !== 'https:') throw Error('生成结果地址需使用 HTTPS')
  const res = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(180000)])
  })
  if (!res.ok || !res.body) throw Error('下载生成结果失败')
  const parts: Buffer[] = []
  let length = 0
  for await (const chunk of res.body as any) {
    length += chunk.byteLength
    if (length > limit) throw Error('文件超出大小限制')
    parts.push(Buffer.from(chunk))
  }
  await writeFile(path, Buffer.concat(parts))
}
export async function generateImage(
  p: Profile,
  key: string,
  prompt: string,
  portrait: boolean,
  out: string,
  signal: AbortSignal
) {
  const res = await request(base(p.url) + '/images/generations', key, signal, {
    model: p.model,
    prompt,
    n: 1,
    size: portrait ? '1024x1536' : '1536x1024'
  })
  const first = res.data?.[0]
  const raw = out + '.source'
  if (first?.b64_json) await writeFile(raw, Buffer.from(first.b64_json, 'base64'))
  else if (first?.url) await download(first.url, raw, signal, 25e6)
  else throw Error('图片接口未返回图片')
  await normalize(raw, out, signal)
}
export async function normalize(file: string, dest: string, signal: AbortSignal) {
  await ff(
    [
      '-loglevel',
      'error',
      '-protocol_whitelist',
      'file,pipe',
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      'scale=1536:1536:force_original_aspect_ratio=decrease',
      '-q:v',
      '2',
      dest
    ],
    signal
  )
  return readFile(dest)
}
export async function collect(p: Profile, key: string, id: string, dest: string, signal: AbortSignal) {
  for (let step = 0; step < 180; step++) {
    const link = await query(p, key, id, signal)
    if (link) {
      await download(link, dest, signal, 200e6)
      const info = await probe(dest)
      return info.duration
    }
    await wait(5000, undefined, { signal })
  }
  throw Error('等待超过 15 分钟，可在调用记录继续查询原任务')
}
