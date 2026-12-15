export interface Board {
  positions: Record<string, { x: number; y: number }>
  viewport?: { x: number; y: number; zoom: number }
  selected?: string
}
export interface Variant {
  range?: { start: number; end: number }
  id: string
  name: string
  prompt: string
  offsets: number[]
  caption: string
  clip?: string
  voice?: string
  image?: string
  output?: string
  accepted?: boolean
  model?: string
}
export interface Project {
  board?: Board
  brief?: string
  degree?: string
  id: string
  name: string
  source: string
  duration: number
  width: number
  height: number
  audio: boolean
  codec: string
  shots: { start: number; end: number; thumb: string; cut: boolean }[]
  start: number
  end: number
  variants: Variant[]
  transcript: string
  analysis: string
  marketing: string
}
export interface HistoryRow {
  id: string
  name: string
  cover: string
  duration: number
  updated: number
}
export function makeVariants(d: number, span: number): Variant[] {
  return [
    ['结果前置', [0.7]],
    ['双镜对照', [0.2, 0.75]],
    ['三段快切', [0.55, 0.85, 0.28]]
  ].map(([name, points], index) => ({
    id: crypto.randomUUID(),
    name: String(name),
    prompt: '',
    caption: '',
    offsets: (points as number[]).map((p) => +((d - span / points.length) * p).toFixed(3))
  }))
}
export const media = (id: string) => 'studio://media/' + id
export function clock(value: number) {
  return (
    String(Math.floor(value / 60)).padStart(2, '0') +
    ':' +
    String(Math.floor(value % 60)).padStart(2, '0')
  )
}
