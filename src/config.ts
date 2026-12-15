export const stages = {
  analysis: '画面理解',
  marketing: '营销拆解',
  plan: '裂变方案',
  caption: '口播重写',
  review: '成片质检'
}
export type Stage = keyof typeof stages
export type Route = Stage | 'video' | 'image' | 'voice'
export type Provider = 'codex' | 'chat' | 'wan' | 'runninghub' | 'images' | 'cosy'
export interface Profile {
  id: string
  label: string
  provider: Provider
  url: string
  model: string
  price: number
  hasKey?: boolean
  resolution: string
  seconds: number
  voice: string
  imageNode: string
  textNode: string
  textField: string
}
export function profile(provider: Provider, label: string, url = '', model = ''): Profile {
  return {
    id: crypto.randomUUID(),
    provider,
    label,
    url,
    model,
    price: 0,
    resolution: '720P',
    seconds: 5,
    voice: '',
    imageNode: '',
    textNode: '',
    textField: 'text'
  }
}
export const defaults = {
  analysis: '根据帧序和时间列出人物、场景、动作、商品、画面文字。标出无法确认的细节，区分观察和推测。',
  marketing: '分析开头、需求、卖点、证明、转化，指出每个判断的时间依据。给出值得保留的片段。',
  plan: '围绕同一商品提出明显不同的开头，每个方案交代动作、构图、节奏与衔接。仅使用已证实的商品事实。',
  caption: '按替换区间的实际时长写一句可直接录制的口播，每秒约四个汉字。只输出台词。不得虚构功效。',
  review: '根据导出帧核对替换处的动作、商品一致性和字幕，给出时间及人工复核建议，不推断未提供的声音。'
}
export function initial() {
  const profiles = [
    profile('codex', 'Codex CLI'),
    profile('chat', '兼容 Chat API', 'https://api.openai.com/v1'),
    profile('wan', '万相 · 首帧', 'https://dashscope.aliyuncs.com/api/v1', 'wan2.6-i2v-flash'),
    profile('runninghub', 'RunningHub 工作流', 'https://www.runninghub.cn'),
    profile('images', '兼容 Images API', 'https://api.openai.com/v1', 'gpt-image-1'),
    profile('cosy', 'CosyVoice · 本机技能', '', 'cosyvoice-v3.5-flash')
  ]
  const [c, , v, , i, t] = profiles
  return {
    profiles,
    routes: {
      analysis: c.id,
      marketing: c.id,
      plan: c.id,
      caption: c.id,
      review: c.id,
      video: v.id,
      image: i.id,
      voice: t.id
    },
    prompts: { ...defaults },
    samples: 8,
    whisper: '',
    budget: 50
  }
}
export type Config = ReturnType<typeof initial>
export function selected(c: Config, key: Route) {
  const row = c.profiles.find((p) => p.id === c.routes[key])
  if (!row) throw Error('请先选择模型')
  return row
}
export const allowed = (key: Route, p: Profile) =>
  key === 'video'
    ? ['wan', 'runninghub'].includes(p.provider)
    : key === 'voice'
      ? p.provider === 'cosy'
      : key === 'image'
        ? p.provider === 'images'
        : ['chat', 'codex'].includes(p.provider)
export interface Usage {
  id: string
  stage: string
  label: string
  model: string
  at: number
  cost: number
  elapsed: number
  status: string
  task?: string
  profileId?: string
  endpoint?: string
  result?: string
  asset?: string
  variant?: string
}
export function estimate(profile: Profile) {
  const price = profile.price * (profile.provider === 'wan' ? profile.seconds : 1)
  if (!Number.isFinite(price) || price < 0) throw Error('单价无效')
  return Math.ceil(price * 10000) / 10000
}
export function remaining(uses: Usage[], budget: number, cost: number) {
  if (
    !Number.isFinite(budget) ||
    budget < 0 ||
    !Number.isFinite(cost) ||
    cost < 0 ||
    (cost > 0 && uses.reduce((sum, r) => sum + r.cost, 0) + cost > budget + 1e-8)
  )
    throw Error('已超过项目估算预算，请核对历史用量和预算')
}
export function base(url: string) {
  const u = new URL(url)
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(
      u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))
    )
  )
    throw Error('请填写 HTTPS 服务根地址，密钥单独保存')
  return u.href.replace(/\/+$/, '')
}
