<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import { initial, stages, estimate, selected, type Stage, type Usage, type Route } from '../config'
import { useStudio, call } from './state'
import { media } from '../shared'
const s = useStudio(),
  { selected: index } = storeToRefs(s)
const p = computed(() => s.project!),
  v = computed(() => p.value.variants[index.value])
const c = ref(initial()),
  history = ref<Usage[]>([]),
  count = ref(3),
  degree = ref('中度 · 场景与动作'),
  brief = ref(''),
  review = ref('')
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
        degree.value + ' ' + brief.value + ' ' + v.value.prompt,
        index.value
      )
      const text = row.result!
      if (k === 'plan') {
        const plans = await call('plans', p.value.id, text, count.value)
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
</script>
<template>
  <main class="library">
    <div class="spread">
      <h2>AI 创作</h2>
      <small
        >计价部分预估 ¥{{ total.toFixed(2) }} / {{ c.budget }} · 通过 {{ passed }} 条 · 每条
        {{ passed ? '¥' + (total / passed).toFixed(2) : '待审核' }}</small
      >
    </div>
    <div class="panels">
      <article>
        <h3>01　画面与营销拆解</h3>
        <p>可分步执行，也可直接填写资料。无转写时，模型无法获知画面外的口播。</p>
        <div class="line">
          <el-button @click="transcribe" :disabled="!c.whisper || !p.audio">本地语音转写</el-button
          ><small>需先配置 Whisper</small>
        </div>
        <el-input
          v-model="p.transcript"
          type="textarea"
          :rows="4"
          placeholder="粘贴口播、产品资料或不可改动的卖点"
        />
        <template v-for="k in ['analysis', 'marketing'] as const" :key="k">
          <div class="line">
            <el-button @click="run(k)">{{ stages[k] }}</el-button><small>{{ route(k).label }}</small>
          </div>
          <el-input v-model="p[k]" type="textarea" :rows="4" placeholder="分析结果可手动编辑" />
        </template>
        <h4>02　生成新方案</h4>
        <label
          >裂变程度<el-select v-model="degree"
            ><el-option
              v-for="d in ['轻度 · 调整动作', '中度 · 场景与动作', '深度 · 重构创意']"
              :value="d"
              :key="d" /></el-select
        ></label>
        <label>新增数量<el-input-number v-model="count" :min="1" :max="10" :precision="0" /></label>
        <el-input v-model="brief" placeholder="创意要求、受众、商品约束" />
        <div class="line">
          <el-button type="primary" @click="run('plan')">生成方案</el-button
          ><small>{{ route('plan').label }} · 只生成文字和取点</small>
        </div>
      </article>
      <article>
        <h3>03　审核与制作</h3>
        <div class="versions">
          <button
            v-for="(item, i) in p.variants"
            :class="{ active: index === i }"
            @click="index = i"
            :key="item.id"
          >
            {{ item.name }}
          </button>
        </div>
        <p>替换 {{ p.start.toFixed(2) }} – {{ p.end.toFixed(2) }} 秒。未指定视频时按原片取点重剪。</p>
        <el-input
          v-model="v.prompt"
          type="textarea"
          :rows="4"
          placeholder="镜头提示词，描述场景、动作、节奏和构图"
        />
        <h4>台词与配音</h4>
        <el-input
          v-model="v.caption"
          @input="
            () => {
              delete v.voice
              delete v.output
              delete v.accepted
            }
          "
          type="textarea"
          :rows="3"
          placeholder="替换段台词"
        />
        <div class="line">
          <el-button @click="run('caption')">重写口播</el-button
          ><el-button :disabled="!v.caption" @click="speech">合成配音</el-button>
        </div>
        <audio v-if="v.voice" :src="media(v.voice)" controls />
        <p>配音会覆盖替换段原声。重写时优先查看替换视频，其次查看已导出版本，最后参考原片。</p>
        <div class="line">
          <el-button @click="s.view = 'edit'">检查取点</el-button
          ><el-button type="primary" @click="s.batch([v])">导出此版</el-button
          ><el-button :disabled="!v.output" @click="run('review')">检查成片画面</el-button>
        </div>
        <p style="white-space: pre-wrap">{{ review }}</p>
      </article>
    </div>
    <h2>调用记录与结果对照</h2>
    <p>
      修改模型配置后可用相同输入再次执行。已提交但未完成的调用按预估价保留，最终费用以服务商账单为准。
    </p>
    <div class="history">
      <article v-for="row in history" :key="row.id">
        <h3>{{ row.label }} · {{ row.status }}</h3>
        <p>
          {{ row.model }} / {{ row.stage }} · {{ (row.elapsed / 1000).toFixed(1) }} s ·
          {{ row.cost ? '¥' + row.cost : '未计价' }}
        </p>
        <pre>{{ row.result }}</pre>
        <small>{{ new Date(row.at).toLocaleString() }}</small>
      </article>
    </div>
  </main>
</template>
