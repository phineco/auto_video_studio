import { bounds } from '../board'
import { models } from './models'
import { dialog, shell } from 'electron'
import { basename, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { probe, storyboard, exportVersion, render, thumbnail } from '../core/media'
import { makeVariants, type Project } from '../shared'
import { Store } from './store'

export async function pick(name: string, extensions: string[]) {
  const answer = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name, extensions }]
  })
  return answer.filePaths[0] as string | undefined
}
export const movieTypes = ['mp4', 'mov', 'm4v', 'webm', 'mkv']
export async function ingest(store: Store, file: string, signal?: AbortSignal) {
  const info = await probe(file)
  const id = randomUUID(),
    end = Math.min(5, Math.floor(info.duration * 50) / 100)
  const shots = await storyboard(file, join(store.root, id), info.duration, signal)
  const p: Project = {
    ...info,
    id,
    name: basename(file),
    source: store.asset(file),
    start: 0,
    end,
    shots: shots.map((s) => ({ ...s, thumb: store.asset(s.thumb) })),
    variants: makeVariants(info.duration, end),
    transcript: '',
    analysis: '',
    marketing: ''
  }
  store.write(p)
  return p
}
export function actions(store: Store, signal: () => AbortSignal) {
  function resolveEdit(id: string, variant: string) {
    const p = store.project(id),
      v = p.variants.find((row) => row.id === variant)
    if (!v) throw Error('版本不存在')
    return {
      p,
      v,
      edit: {
        ...bounds(p, v),
        offsets: v.clip ? [0] : v.offsets,
        clip: v.clip && store.path(v.clip),
        voice: v.voice && store.path(v.voice),
        caption: v.caption
      }
    }
  }
  return {
    ...models(store, signal),
    list: () => store.list(),
    open: (id: string) => {
      const p = store.project(id)
      if (!existsSync(store.path(p.source))) throw Error('原片已移动，请重新导入')
      return p
    },
    save: (p: Project) => store.save(p),
    importVideo: async () => {
      const file = await pick('视频', movieTypes)
      if (file) return ingest(store, file, signal())
    },
    select: async (kind: 'clip' | 'voice' | 'image' | 'model') => {
      const extensions = {
        clip: movieTypes,
        voice: ['wav', 'mp3', 'm4a', 'aac'],
        image: ['jpg', 'jpeg', 'png', 'webp'],
        model: ['bin']
      }[kind]
      if (!extensions) throw Error('文件类型错误')
      const file = await pick('素材', extensions)
      if (file) return store.asset(file, kind === 'model' ? 'model' : 'media')
    },
    folder: async () => {
      const d = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] })
      if (!d.canceled) return store.asset(d.filePaths[0], 'dir')
    },
    reveal: (id: string) => shell.showItemInFolder(store.path(id)),
    thumbnail: (id: string, time: number) => {
      const p = store.project(id)
      if (time >= p.duration) throw Error('取点超过原片时长')
      return thumbnail(store.path(p.source), time, signal())
    },
    preview: async (id: string, variant: string) => {
      const { p, edit } = resolveEdit(id, variant)
      // Keep only the latest preview for this project. Issue a fresh media URL on each rebuild.
      const dest = await render(store.path(p.source), edit, join(store.root, p.id), signal(), true)
      return store.asset(dest)
    },
    render: async (id: string, variant: string, folder: string) => {
      const { p, v, edit } = resolveEdit(id, variant)
      const dest = await exportVersion(
        store.path(p.source),
        edit,
        store.path(folder, 'dir'),
        v.name,
        { name: v.name, model: v.model, source: p.name, prompt: v.prompt },
        signal()
      )
      return store.asset(dest)
    }
  }
}
export type Actions = ReturnType<typeof actions>
