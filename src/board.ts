import type { Project, Variant } from './shared'

export function invalidate(v: Variant) {
  delete v.output
  delete v.accepted
}
export function fork(v: Variant): Variant {
  const next: Variant = {
    ...v,
    id: crypto.randomUUID(),
    name: v.name.slice(0, 26) + ' 副本',
    offsets: [...v.offsets],
    range: v.range && { ...v.range }
  }
  invalidate(next)
  return next
}
export function bounds(p: Project, v: Variant) {
  return v.range || { start: p.start, end: p.end }
}
export function scoped(p: Project, v: Variant): Project {
  return { ...p, ...bounds(p, v) }
}
export function sources(p: Project, v: Variant, times: number[]) {
  const { start, end } = bounds(p, v)
  const count = times.length
  if (count < 1 || count > 10 || !times.every(Number.isFinite) || (end - start) / count < 0.08)
    throw Error('取材数量应在 1 至 10 段之间，每段至少 0.08 秒')
  const max = Math.max(0, p.duration - (end - start) / count)
  v.offsets = times.map((t) => Math.min(max, Math.max(0, t)))
  invalidate(v)
}
export function setRange(p: Project, v: Variant, a: number, b: number) {
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    b - a < Math.max(0.25, v.offsets.length * 0.08) ||
    a < 0 ||
    b > p.duration + 0.001
  )
    throw Error('请检查替换范围，或减少取材段数')
  v.range = { start: a, end: Math.min(b, p.duration) }
  sources(p, v, v.offsets)
}
export function shotAt(p: Project, t: number) {
  return p.shots.findIndex((sh) => sh.start <= t && t < sh.end)
}
export function connectShot(p: Project, v: Variant, shot: number, slot: number) {
  if (!p.shots[shot] || slot < 0 || slot > v.offsets.length || !Number.isInteger(slot))
    throw Error('无效的分镜连接')
  const next = [...v.offsets]
  next[slot] = p.shots[shot].start
  sources(p, v, next)
  delete v.clip
  delete v.model
}
export function boardLayout(p: Project) {
  const count = p.variants.length
  const pos: Record<string, { x: number; y: number }> = {
    source: { x: 0, y: Math.max(0, (Math.min(count, 3) - 1) * 121) },
    shots: { x: 258, y: Math.max(0, (Math.min(count, 3) - 1) * 121 - 64) }
  }
  p.variants.forEach((v, i) => {
    pos[v.id] = { x: 578, y: i * 242 }
    pos['out-' + v.id] = { x: 940, y: i * 242 + 16 }
  })
  return pos
}
