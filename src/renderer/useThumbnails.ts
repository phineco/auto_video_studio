import { watch, ref, onBeforeUnmount } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { media, type Project } from '../shared'
import { shotAt } from '../board'
import { call } from './state'

// One decoder at a time. Reprioritize after edits and keep frames out of project JSON.
export function useThumbnails(p: ComputedRef<Project>, selected: Ref<number>) {
  const cache = ref(new Map<number, string>())
  let pending: number[] = [],
    running = false,
    disposed = false
  const id = p.value.id
  const fallback = (t: number) => media((p.value.shots[shotAt(p.value, t)] || p.value.shots[0]).thumb)
  async function drain() {
    if (running) return
    running = true
    try {
      while (!disposed && pending.length) {
        const time = pending.shift()!
        if (cache.value.has(time)) continue
        try {
          const data = await call('thumbnail', id, time)
          if (!disposed) cache.value.set(time, data)
        } catch {
          // Leave the storyboard frame in place if the codec cannot seek to this frame.
        }
      }
    } finally {
      running = false
    }
  }
  watch(
    () =>
      [p.value.variants[selected.value], ...p.value.variants].flatMap((row) =>
        row && !row.clip ? row.offsets : []
      ),
    (times) => {
      const used = new Set(times)
      for (const t of cache.value.keys()) if (!used.has(t)) cache.value.delete(t)
      pending = [...used]
      void drain()
    },
    { immediate: true }
  )
  onBeforeUnmount(() => {
    disposed = true
  })
  return (t: number) => cache.value.get(t) || fallback(t)
}
