import { ref } from 'vue'
import { defineStore } from 'pinia'
import { ElMessage } from 'element-plus'
import type { Actions } from '../main/actions'
import type { Project, HistoryRow, Variant } from '../shared'
declare global {
  interface Window {
    studio: (key: string, ...args: unknown[]) => Promise<any>
  }
}
export function call<K extends keyof Actions>(
  key: K,
  ...args: Parameters<Actions[K]>
): Promise<Awaited<ReturnType<Actions[K]>>> {
  return window.studio(key, ...JSON.parse(JSON.stringify(args)))
}
export const useStudio = defineStore('studio', () => {
  const project = ref<Project>(),
    recent = ref<HistoryRow[]>([]),
    busy = ref(''),
    selected = ref(0),
    view = ref('home')
  let cancelled = false
  async function run(title: string, task: () => Promise<void>) {
    if (busy.value) return
    busy.value = title
    cancelled = false
    try {
      await task()
    } catch (e: any) {
      ElMessage.error({ message: e.message.replace(/^.*?Error: /, ''), duration: 5500 })
    } finally {
      busy.value = ''
    }
  }
  async function cancel() {
    cancelled = true
    await window.studio('cancel')
  }
  async function refresh() {
    recent.value = await call('list')
  }
  async function save() {
    if (project.value) await call('save', project.value)
  }
  async function load(id?: string) {
    await run(id ? '打开项目' : '识别场景与提取关键帧', async () => {
      await save()
      const p = id ? await call('open', id) : await call('importVideo')
      if (p) {
        project.value = p
        selected.value = Math.max(
          0,
          p.variants.findIndex((v) => v.id === p.board?.selected)
        )
        view.value = 'board'
        await refresh()
      }
    })
  }
  async function batch(items: Variant[]) {
    await run('选择导出位置', async () => {
      const folder = await call('folder')
      if (!folder || !project.value) return
      const errors: string[] = []
      for (const [idx, v] of items.entries()) {
        if (cancelled) break
        busy.value = '导出 ' + (idx + 1) + ' / ' + items.length + ' · ' + v.name
        try {
          await save()
          v.output = await call('render', project.value.id, v.id, folder)
          v.accepted = false
          await save()
        } catch (e: any) {
          errors.push(v.name + ' ' + e.message)
        }
      }
      if (errors.length) throw Error(errors.join(' / '))
      if (!cancelled) {
        if (view.value !== 'board') view.value = 'compare'
        ElMessage.success('导出完成，可并排审核成片')
      }
    })
  }
  return {
    project,
    recent,
    selected,
    busy,
    view,
    run,
    save,
    load,
    refresh,
    batch,
    cancel,
    cancelled: () => cancelled
  }
})
