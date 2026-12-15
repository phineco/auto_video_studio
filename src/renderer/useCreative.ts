import { bounds } from '../board'
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import { initial, stages, estimate, selected, type Stage, type Usage, type Route } from '../config'
import { useStudio, call } from './state'
export function useCreative() {
  const s = useStudio(),
    { selected: index } = storeToRefs(s)
  const p = computed(() => s.project!),
    v = computed(() => p.value.variants[index.value])
  const c = ref(initial()),
    history = ref<Usage[]>([]),
    count = ref(3),
    degree = computed({
      get: () => p.value.degree || '中度 · 场景与动作',
      set: (x) => (p.value.degree = x)
    }),
    brief = computed({ get: () => p.value.brief || '', set: (x) => (p.value.brief = x) }),
    review = ref('')
  const region = computed(() => bounds(p.value, v.value))
  const stageNames: Record<string, string> = { ...stages, image: '首帧', video: '视频', voice: '配音' }
  const filter = ref('')
  const checked = ref<string[]>([])
  const visible = computed(() =>
    history.value.filter((row) =>
      checked.value.length === 2
        ? checked.value.includes(row.id)
        : !filter.value || row.stage === filter.value
    )
  )
  const route = (k: Route) => selected(c.value, k)
  const total = computed(() => history.value.reduce((a, row) => a + row.cost, 0))
  const passed = computed(() => p.value.variants.filter((x) => x.accepted && x.output).length)
  async function refresh() {
    history.value = await call('usage', p.value.id)
  }
  onMounted(async () => {
    c.value = await call('config')
    await refresh()
  })
  async function approve(k: Route, materials: string) {
    const profile = route(k),
      price = estimate(profile)
    const destination =
      profile.url || (profile.provider === 'cosy' ? '阿里云 CosyVoice' : 'Codex CLI 登录账号')
    try {
      await ElMessageBox.confirm(
        '将向 ' +
          destination +
          ' 提交' +
          materials +
          '。' +
          (price ? '预估 ¥' + price.toFixed(4) : '未计价，可能消耗订阅额度或产生费用。') +
          ' 停止等待不会撤销已提交的云端任务。',
        profile.label,
        { confirmButtonText: '确认提交', cancelButtonText: '取消' }
      )
      return true
    } catch {
      return false
    }
  }
  async function run(k: Stage) {
    if (
      !(await approve(
        k,
        '当前环节的提示词、已填文字资料' +
          (['analysis', 'caption', 'review'].includes(k) ? '及关键帧' : '')
      ))
    )
      return
    await s.run(stages[k] + ' · ' + route(k).label, async () => {
      await s.save()
      try {
        const row = await call(
          'analyze',
          p.value.id,
          k,
          count.value,
          degree.value +
            ' ' +
            brief.value +
            (k === 'plan'
              ? ' 基于分支 ' +
                v.value.name +
                ' 取点 ' +
                v.value.offsets.join(',') +
                ' 画面要求 ' +
                v.value.prompt +
                ' 台词 ' +
                v.value.caption
              : '') +
            (k === 'caption' || k === 'review' ? ' ' + v.value.prompt + ' ' + v.value.caption : ''),
          index.value
        )
        const text = row.result!
        if (k === 'plan') {
          const plans = await call('plans', p.value.id, text, count.value, index.value)
          if (p.value.variants.length + plans.length > 30) throw Error('版本过多，请先删除部分版本')
          index.value = p.value.variants.length
          p.value.variants.push(...plans)
          ElMessage.success('已新增 ' + plans.length + ' 个版本，可检查提示词和取点后再生成')
        } else if (k === 'caption') {
          v.value.caption = text
          delete v.value.voice
          delete v.value.output
          delete v.value.accepted
        } else if (k === 'review') review.value = text
        else p.value[k] = text
      } finally {
        await refresh()
      }
    })
  }
  async function selectImage() {
    const id = await call('select', 'image')
    if (id) v.value.image = id
  }
  function useResult(row: Usage) {
    if (row.stage === 'image') v.value.image = row.asset
    else if (row.stage === 'video') {
      v.value.clip = row.asset
      v.value.model = row.label + ' · ' + row.model
      delete v.value.output
      delete v.value.accepted
    }
  }
  async function resume(row: Usage) {
    await s.run('继续查询已提交任务', async () => {
      await call('resumeTask', p.value.id, row.id)
      await refresh()
    })
  }
  async function generate(k: 'video' | 'image', all = false) {
    const items = all ? p.value.variants.filter((a) => a.image && a.prompt.trim() && !a.clip) : [v.value]
    const price = estimate(route(k))
    if (!items.length) return ElMessage.warning('没有同时具备首帧和提示词的待生成版本')
    if (!price || !route(k).hasKey) return ElMessage.warning('请先在模型中心设置单价与密钥')
    if (total.value + price * items.length > c.value.budget + 1e-8)
      return ElMessage.warning('超出项目估算预算')
    if (
      !(await approve(
        k,
        items.length +
          ' 份提示词' +
          (k === 'video' ? '及对应首帧' : '') +
          '，合计预估 ¥' +
          (price * items.length).toFixed(2) +
          '，以下为单次费用'
      ))
    )
      return
    await s.run('正在生成', async () => {
      await s.save()
      try {
        for (const [n, item] of items.entries()) {
          if (s.cancelled()) break
          s.busy = '生成 ' + (n + 1) + ' / ' + items.length + ' · ' + item.name
          index.value = p.value.variants.indexOf(item)
          const row = await call('generate', p.value.id, index.value, k)
          useResult(row)
          await s.save()
        }
      } finally {
        await refresh()
      }
    })
  }
  async function speech() {
    if (!(await approve('voice', '所选版本台词和音色参数'))) return
    await s.run('合成配音', async () => {
      await s.save()
      try {
        v.value.voice = (await call('speech', p.value.id, index.value)).asset
        delete v.value.output
        delete v.value.accepted
      } finally {
        await refresh()
      }
    })
  }
  async function transcribe() {
    await s.run('Whisper 本地转写', async () => {
      p.value.transcript = [p.value.transcript, await call('asr', p.value.id)].filter(Boolean).join('\n')
    })
  }
  return {
    s,
    index,
    p,
    v,
    c,
    history,
    count,
    degree,
    brief,
    review,
    region,
    stageNames,
    filter,
    checked,
    visible,
    route,
    total,
    passed,
    run,
    selectImage,
    useResult,
    resume,
    generate,
    speech,
    transcribe
  }
}
