import { scoped } from '../board'
import { normalize, generateImage, submit, collect } from '../core/generation'
import { existsSync } from 'node:fs'
import { safeStorage } from 'electron'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import {
  initial,
  base,
  allowed,
  selected,
  stages,
  estimate,
  remaining,
  type Usage,
  type Config,
  type Profile,
  type Stage,
  type Route
} from '../config'
import { Store } from './store'
import { sample, chat, codex, instruction, transcribe, speak, parsePlans } from '../core/ai'
import { frame } from '../core/media'

export function models(store: Store, signal: () => AbortSignal) {
  const config = () => store.get('settings', initial())
  const usage = (id: string) => store.get<Usage[]>('usage/' + id, [])
  const key = (profile: Profile) => {
    const encrypted = store.get('token/' + profile.id, '')
    return encrypted ? safeStorage.decryptString(Buffer.from(encrypted, 'base64')) : ''
  }
  function configure(c: Config, keys: Record<string, string>) {
    const previous = config()
    const profiles = c.profiles.map((p) => {
      const {
        id,
        label,
        provider,
        url,
        model,
        price,
        resolution,
        seconds,
        voice,
        imageNode,
        textNode,
        textField
      } = p
      const clean = {
        id,
        label,
        provider,
        url: ['cosy', 'codex'].includes(provider) ? '' : base(url),
        model,
        price,
        resolution,
        seconds,
        voice,
        imageNode,
        textNode,
        textField
      }
      estimate(clean)
      return clean
    })
    for (const [k, id] of Object.entries(c.routes))
      if (!profiles.some((p) => p.id === id && allowed(k as Route, p))) throw Error('模型与环节不匹配')
    if (
      !Number.isFinite(c.budget) ||
      c.budget < 0 ||
      !Number.isInteger(c.samples) ||
      c.samples < 2 ||
      c.samples > 32
    )
      throw Error('预算或抽帧数无效')
    const next = profiles.map((p) => {
      const prev = previous.profiles.find((a) => a.id === p.id)
      const reset = prev?.url !== p.url || prev?.provider !== p.provider
      const secret = keys[p.id]
      if (secret) store.set('token/' + p.id, safeStorage.encryptString(secret).toString('base64'))
      else if (reset || secret === '') store.set('token/' + p.id, '')
      return { ...p, hasKey: !!store.get('token/' + p.id, '') }
    })
    for (const old of previous.profiles)
      if (!next.some((p) => p.id === old.id)) store.set('token/' + old.id, '')
    store.set('settings', { ...c, profiles: next })
    return config()
  }
  if (!store.get('settings', null)) {
    const c = initial()
    const path = join(process.resourcesPath, 'ggml-base.bin')
    if (existsSync(path)) c.whisper = store.asset(path, 'model')
    store.set('settings', c)
  }
  async function track(
    id: string,
    stage: Route,
    operation: (
      p: Profile,
      token: string,
      r: Usage,
      s: AbortSignal,
      persist: () => void
    ) => Promise<void>,
    variant?: string
  ) {
    const c = config(),
      p = selected(c, stage),
      cost = estimate(p)
    const rows = usage(id)
    remaining(rows, c.budget, cost)
    const token = key(p)
    if (!['codex', 'cosy', 'chat'].includes(p.provider) && !token) throw Error('请在模型中心配置密钥')
    const row: Usage = {
      id: randomUUID(),
      stage,
      label: p.label,
      model: p.model,
      at: Date.now(),
      elapsed: 0,
      status: '处理中',
      cost,
      variant
    }
    rows.unshift(row)
    const save = () => store.set('usage/' + id, rows)
    save()
    try {
      await operation(p, token, row, signal(), save)
      row.status = '完成'
      return row
    } catch (e) {
      row.status = '未完成'
      throw e
    } finally {
      row.elapsed = Date.now() - row.at
      save()
    }
  }
  return {
    config,
    configure,
    usage,
    generate: async (id: string, index: number, stage: 'video' | 'image') => {
      const project = store.project(id),
        v = project.variants[index],
        p = scoped(project, v),
        profile = selected(config(), stage)
      if (!['video', 'image'].includes(stage) || !v?.prompt.trim()) throw Error('请先填写提示词')
      if (!profile.model) throw Error('请先配置模型或工作流 ID')
      if (!estimate(profile)) throw Error('请先配置生成单价用于预算校验')
      if (stage === 'video') {
        if (!v.image) throw Error('请先选择首帧')
        if (profile.provider === 'wan' && profile.seconds < p.end - p.start)
          throw Error('万相生成时长短于替换区间')
        if (
          profile.provider === 'runninghub' &&
          (!profile.textNode || !profile.imageNode || !profile.textField)
        )
          throw Error('请先配置图片与提示词节点')
      }
      return track(
        id,
        stage,
        async (m, token, row, s, persist) => {
          const file = join(store.root, p.id, row.id)
          if (stage === 'image') {
            await generateImage(m, token, v.prompt, p.width < p.height, file + '.jpg', s)
            row.asset = store.asset(file + '.jpg')
          } else {
            const jpeg = await normalize(store.path(v.image!), file + '.jpg', s)
            row.profileId = m.id
            row.endpoint = m.url
            row.task = await submit(m, token, v.prompt, jpeg, s)
            persist()
            const duration = await collect(m, token, row.task, file + '.mp4', s)
            row.asset = store.asset(file + '.mp4')
            row.result = '生成视频 ' + duration.toFixed(2) + ' 秒'
          }
        },
        v.id
      )
    },
    resumeTask: async (id: string, rowId: string) => {
      const p = store.project(id),
        rows = usage(id),
        row = rows.find((r) => r.id === rowId)
      if (!row?.task || row.asset) throw Error('无可查询的任务')
      const m = config().profiles.find((a) => a.id === row.profileId && a.url === row.endpoint)
      if (!m) throw Error('原服务配置已修改，请恢复原地址')
      const path = join(store.root, p.id, row.id + '.mp4')
      await collect(m, key(m), row.task, path, signal())
      row.asset = store.asset(path)
      row.status = '完成'
      store.set('usage/' + id, rows)
      return row
    },
    plans: (id: string, text: string, count: number, index: number) => {
      const p = store.project(id),
        v = p.variants[index]
      return parsePlans(text, scoped(p, v), count).map((item: typeof v) => ({ ...item, range: v.range }))
    },
    asr: async (id: string) => {
      if (!config().whisper) throw Error('请在模型中心选择 Whisper GGML 模型文件')
      return transcribe(
        store.path(store.project(id).source),
        store.path(config().whisper, 'model'),
        signal()
      )
    },
    analyze: async (id: string, stage: Stage, count: number, extra: string, index: number) => {
      const project = store.project(id),
        c = config(),
        v = project.variants[index],
        p = scoped(project, v)
      if (!(stage in stages) || !Number.isInteger(count) || count < 1 || count > 10)
        throw Error('分析参数无效')
      const needsFrames = ['analysis', 'review', 'caption'].includes(stage)
      let frames = needsFrames
        ? sample(p.shots, c.samples).map((sh) => ({
            time: (sh.start + sh.end) / 2,
            file: store.path(sh.thumb)
          }))
        : []
      if (stage === 'review' && !v.output) throw Error('请先导出选中版本')
      if (stage === 'review' || stage === 'caption') {
        const output = stage === 'review' ? v.output : v.clip || v.output
        {
          frames = []
          for (let i = 0; i < Math.min(c.samples, 6); i++) {
            const offset = ((i + 0.5) * (p.end - p.start)) / Math.min(c.samples, 6)
            const part = (p.end - p.start) / v.offsets.length
            const time = !output
              ? v.offsets[Math.floor(offset / part)] + (offset % part)
              : output === v.clip
                ? offset
                : p.start + offset
            const file = join(store.root, p.id, 'inspect' + i + '.jpg')
            await frame(store.path(output || p.source), time, file, signal())
            frames.push({ file, time: p.start + offset })
          }
        }
      }
      const prompt = instruction(
        stage,
        c.prompts[stage],
        p,
        count,
        extra,
        frames.map((f) => f.time)
      )
      const images = frames.map((f) => f.file)
      return track(
        id,
        stage,
        async (provider, secret, row, s) => {
          row.result =
            provider.provider === 'codex'
              ? await codex(provider, prompt, images, stage === 'plan', s)
              : await chat(provider, secret, prompt, images, s)
          if (stage === 'plan') parsePlans(row.result, p, count)
        },
        v.id
      )
    },
    speech: async (id: string, index: number) => {
      const p = store.project(id),
        v = p.variants[index]
      if (!v.caption.trim()) throw Error('请先填写台词')
      return track(
        id,
        'voice',
        async (profile, _key, row, s) => {
          const out = join(store.root, id, row.id + '.mp3')
          await speak(v.caption, profile, out, s)
          row.asset = store.asset(out)
        },
        v.id
      )
    }
  }
}
