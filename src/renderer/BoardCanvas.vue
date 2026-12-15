<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted, onBeforeUnmount } from 'vue'
import {
  VueFlow,
  Handle,
  Position,
  useVueFlow,
  type Node,
  type Edge,
  type Connection,
  type NodeDragEvent
} from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import { MiniMap } from '@vue-flow/minimap'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/minimap/dist/style.css'
import './board.css'
import {
  Film,
  LayoutGrid,
  Play,
  Copy,
  Trash2,
  Plus,
  Minus,
  Undo2,
  Redo2,
  Maximize,
  Workflow,
  PanelRight,
  Download,
  Layers,
  Clapperboard,
  ArrowUp,
  ArrowDown,
  X,
  AudioLines,
  Sparkles,
  Scissors,
  ChevronRight,
  FolderOpen,
  Check
} from 'lucide-vue-next'
import { ElMessage } from 'element-plus'
import { useThumbnails } from './useThumbnails'
import { useCreative } from './useCreative'
import { call } from './state'
import { clock, media, type Variant } from '../shared'
import { stages, estimate } from '../config'
import { boardLayout, bounds, connectShot, fork, invalidate, setRange, sources } from '../board'

const {
  s,
  p,
  v,
  index,
  region,
  run,
  c,
  transcribe,
  degree,
  count,
  brief,
  selectImage,
  generate,
  speech,
  route
} = useCreative()
const { fitView, zoomIn, zoomOut, viewport, setCenter, findNode } = useVueFlow()
p.value.board ??= { positions: {} }
const board = p.value.board
const initialViewport = board.viewport
// Programmatic zoom and fit do not emit a mouse-based viewportChangeEnd.
let viewTimer: ReturnType<typeof setTimeout> | undefined
function persistView() {
  board.viewport = { ...viewport.value }
}
watch(
  viewport,
  () => {
    clearTimeout(viewTimer)
    viewTimer = setTimeout(persistView, 120)
  },
  { deep: true }
)
onBeforeUnmount(() => {
  clearTimeout(viewTimer)
  persistView()
})
function locate() {
  slot.value = 0
  focusBranch()
}
const panel = ref<'edit' | 'plan' | 'make'>('edit'),
  open = ref(true)
const shot = ref(0),
  slot = ref(0)
const movie = ref<{ id: string; title: string; time: number }>()
const xy = computed(() => ({ ...boardLayout(p.value), ...board.positions }))
const nodes = computed<Node[]>(() => {
  function card(id: string, type: string, data: object = {}): Node {
    return { id, type, position: { ...xy.value[id] }, data, selectable: false }
  }
  return [
    card('source', 'inputVideo'),
    card('shots', 'shots'),
    ...p.value.variants.flatMap((row, i) => [
      card(row.id, 'branch', { row, i }),
      card('out-' + row.id, 'result', { row, i })
    ])
  ]
})
const edges = computed<Edge[]>(() => {
  function link(source: string, target: string, active: boolean, external = false): Edge {
    return {
      id: source + '_' + target,
      source,
      target,
      selectable: false,
      updatable: false,
      style: {
        stroke: active ? '#51dbb4' : '#45566b',
        strokeWidth: active ? 2.6 : 1.8,
        strokeDasharray: external ? '6 5' : 'none'
      }
    }
  }
  return [
    link('source', 'shots', true),
    ...p.value.variants.flatMap((row) => [
      ...(row.clip ? [] : [link('shots', row.id, row.id === v.value.id)]),
      link(row.id, 'out-' + row.id, row.id === v.value.id, !row.output)
    ])
  ]
})
function fit() {
  fitView({ padding: 0.1, maxZoom: 1.1, duration: 200 })
}
function arrange() {
  board.positions = {}
  nextTick(() => requestAnimationFrame(fit))
}
function moved({ nodes }: NodeDragEvent) {
  for (const n of nodes) board.positions[n.id] = { ...n.position }
}
function focusBranch() {
  nextTick(() =>
    requestAnimationFrame(() => {
      const node = findNode(v.value.id)
      if (node)
        setCenter(node.position.x + 260, node.position.y + 104, {
          zoom: Math.max(0.8, viewport.value.zoom),
          duration: 240
        })
    })
  )
}
function inspect(tab: typeof panel.value) {
  panel.value = tab
  open.value = true
}
function select(i: number) {
  if (index.value !== i) slot.value = 0
  index.value = i
  inspect('edit')
}
function duplicate() {
  if (p.value.variants.length >= 30) return ElMessage.warning('最多保留 30 个版本')
  const row = fork(v.value)
  const bottom =
    Math.max(...p.value.variants.flatMap((a) => [xy.value[a.id].y, xy.value['out-' + a.id].y - 16])) +
    242
  board.positions[row.id] = { x: xy.value[v.value.id].x, y: bottom }
  board.positions['out-' + row.id] = { x: xy.value['out-' + v.value.id].x, y: bottom + 16 }
  select(p.value.variants.push(row) - 1)
  focusBranch()
}
function remove() {
  if (p.value.variants.length === 1) return
  const id = v.value.id
  // Freeze the remaining positions before removing a branch so neighboring cards stay put.
  board.positions = { ...xy.value }
  delete board.positions[id]
  delete board.positions['out-' + id]
  p.value.variants.splice(index.value, 1)
  select(Math.max(0, index.value - 1))
  focusBranch()
}
const snapshot = () => JSON.stringify({ positions: board.positions, variants: p.value.variants })
type Step = { json: string; selected: number }
let previous: Step = { json: snapshot(), selected: index.value }
const past = ref<Step[]>([]),
  future = ref<Step[]>([])
watch(snapshot, (json) => {
  if (json === previous.json) return
  past.value.push(previous)
  if (past.value.length > 60) past.value.shift()
  future.value = []
  previous = { json, selected: index.value }
})
watch(index, (i) => {
  if (previous.json === snapshot()) previous.selected = i
})
function restore(redo = false) {
  const step = (redo ? future : past).value.pop()
  if (!step) return
  ;(redo ? past : future).value.push(previous)
  previous = step
  const data = JSON.parse(step.json)
  board.positions = data.positions
  p.value.variants = data.variants
  const changed = index.value !== step.selected
  select(Math.min(step.selected, data.variants.length - 1))
  slot.value = 0
  if (changed) focusBranch()
}
function shortcut(e: KeyboardEvent) {
  if (
    s.busy ||
    movie.value ||
    document.querySelector('.el-overlay:not([style*="display: none"])') ||
    (e.target as Element)?.closest('input,textarea,[contenteditable]')
  )
    return
  if (!e.metaKey && !e.ctrlKey) return
  const key = e.key.toLowerCase()
  if (key === 'z' || key === 'd') {
    e.preventDefault()
    if (key === 'z') restore(e.shiftKey)
    else duplicate()
  }
}
onMounted(() => window.addEventListener('keydown', shortcut))
onBeforeUnmount(() => window.removeEventListener('keydown', shortcut))

function apply(action: () => void) {
  try {
    action()
  } catch (e: any) {
    ElMessage.warning(e.message)
  }
}
function replace(i: number, at: number, n = shot.value) {
  apply(() => {
    const row = p.value.variants[i]
    connectShot(p.value, row, n, at)
    select(i)
    slot.value = at
    if (Math.abs(row.offsets[at] - p.value.shots[n].start) > 0.005)
      ElMessage.info('尾部时长不足，已向前调整取点')
  })
}
function connect(link: Connection) {
  const i = p.value.variants.findIndex((row) => row.id === link.target)
  if (link.source === 'shots' && i >= 0) replace(i, i === index.value ? slot.value : 0)
}
function drag(e: DragEvent, n: number) {
  shot.value = n
  e.dataTransfer!.setData('application/x-studio-shot', String(n))
}
function drop(e: DragEvent, i: number, at: number) {
  const n = e.dataTransfer?.getData('application/x-studio-shot')
  if (n) replace(i, at, Number(n))
}
function pickSlot(i: number, j: number) {
  select(i)
  slot.value = j
}
function modify(j: number, delta: number) {
  const list = [...v.value.offsets]
  const [t] = list.splice(j, 1)
  if (delta) list.splice(j + delta, 0, t)
  apply(() => {
    sources(p.value, v.value, list)
    slot.value = Math.min(j + delta, list.length - 1)
  })
}
function retime(j: number, time: number | undefined) {
  if (time == null) return
  const list = [...v.value.offsets]
  list[j] = time
  apply(() => sources(p.value, v.value, list))
}
function resize(a?: number, b?: number) {
  apply(() => setRange(p.value, v.value, a ?? NaN, b ?? NaN))
}
function caption(text: string) {
  if (v.value.caption === text) return
  v.value.caption = text
  delete v.value.voice
  invalidate(v.value)
}
const thumb = useThumbnails(p, index)
function rangeLabel(row: Variant) {
  const { start, end } = bounds(p.value, row)
  return +start.toFixed(2) + ' – ' + +end.toFixed(2) + ' s'
}
function play(id: string, title: string, time = 0) {
  movie.value = { id, title, time }
}
function preview(i: number) {
  const row = p.value.variants[i]
  s.run('预览替换段 · ' + row.name, async () => {
    await s.save()
    const id = await call('preview', p.value.id, row.id)
    play(id, row.name + ' · ' + rangeLabel(row))
  })
}
async function asset(kind: 'clip' | 'voice', clear = false) {
  const row = v.value
  const id = clear ? undefined : await call('select', kind)
  if (!clear && !id) return
  row[kind] = id
  if (kind === 'clip') row.model = id ? '外部视频' : undefined
  invalidate(row)
}
async function plan() {
  const len = p.value.variants.length
  await run('plan')
  if (p.value.variants.length > len) {
    const placed = p.value.variants.slice(0, len)
    let y = Math.max(...placed.flatMap((row) => [xy.value[row.id].y, xy.value['out-' + row.id].y - 16]))
    for (const row of p.value.variants.slice(len)) {
      y += 242
      board.positions[row.id] = { x: 578, y }
      board.positions['out-' + row.id] = { x: 940, y: y + 16 }
    }
    slot.value = 0
    inspect('make')
    focusBranch()
  }
}
</script>
<template>
  <main class="canvas">
    <div class="bar spread">
      <div class="line">
        <Workflow :size="17" /><b :title="p.name">{{ p.name }}</b
        ><small>{{ p.variants.length }} 个分支</small>
        <button title="撤销 ⌘Z" :disabled="!past.length" @click="restore()"><Undo2 /></button>
        <button title="重做 ⇧⌘Z" :disabled="!future.length" @click="restore(true)"><Redo2 /></button>
      </div>
      <div class="line">
        <button @click="inspect('plan')"><Sparkles />AI 拆解</button>
        <button @click="duplicate" title="复制所选分支 ⌘D"><Copy />复制分支</button>
        <el-button type="primary" @click="s.batch(p.variants)"><Download />全部导出</el-button>
        <button title="显示或隐藏侧栏" :class="{ active: open }" @click="open = !open">
          <PanelRight />
        </button>
      </div>
    </div>
    <div class="workspace">
      <div class="stage">
        <VueFlow
          :nodes="nodes"
          :edges="edges"
          :default-viewport="initialViewport"
          :fit-view-on-init="!initialViewport"
          :min-zoom="0.08"
          :max-zoom="2.5"
          :delete-key-code="null"
          :zoom-on-double-click="false"
          :connection-radius="28"
          :snap-to-grid="true"
          :snap-grid="[8, 8]"
          @node-drag-stop="moved"
          @connect="connect"
        >
          <Background pattern-color="#3b4453" :gap="22" :size="1.2" />
          <MiniMap
            v-if="p.variants.length > 3"
            pannable
            zoomable
            :width="132"
            :height="84"
            node-color="#58bdab"
            mask-color="#0b1015ad"
          />
          <template #node-inputVideo>
            <div class="card original">
              <div class="nodeTitle">
                <Film />原片<small>{{ clock(p.duration) }}</small>
              </div>
              <button class="poster nodrag" @click="play(p.source, p.name)">
                <img :src="media(p.shots[0].thumb)" draggable="false" /><Play />
              </button>
              <div class="spread">
                <small>{{ p.width }} × {{ p.height }}</small
                ><button class="nodrag" @click="inspect('plan')">拆解<ChevronRight /></button>
              </div>
            </div>
            <Handle type="source" :position="Position.Right" :connectable="false" />
          </template>
          <template #node-shots>
            <Handle type="target" :position="Position.Left" :connectable="false" />
            <div class="card shotsCard">
              <div class="nodeTitle">
                <LayoutGrid />分镜池<small>{{ p.shots.length }} 段</small>
              </div>
              <div class="sheet nodrag nowheel nopan">
                <button
                  v-for="(sh, n) in p.shots"
                  :key="sh.thumb"
                  :class="{ chosen: shot === n }"
                  draggable="true"
                  @dragstart="drag($event, n)"
                  @click="shot = n"
                  @dblclick="play(p.source, '原片分镜 ' + (n + 1), sh.start)"
                >
                  <img :src="media(sh.thumb)" draggable="false" /><span>{{ clock(sh.start) }}</span>
                </button>
              </div>
              <div class="spread nodrag">
                <button @click="play(p.source, '分镜 ' + (shot + 1), p.shots[shot].start)">
                  <Play />镜头 {{ shot + 1 }}
                </button>
                <button class="use" @click="replace(index, slot)">替换所选<ChevronRight /></button>
              </div>
            </div>
            <Handle
              class="send"
              type="source"
              :position="Position.Right"
              title="连接到版本左侧，替换所选镜头"
            />
          </template>
          <template #node-branch="{ data: { row, i } }">
            <Handle class="receive" type="target" :position="Position.Left" title="接入分镜池中的镜头" />
            <div
              class="card branch"
              :class="{ selected: i === index }"
              @click="select(i)"
              @dragover.prevent
              @drop.stop.prevent="drop($event, i, i === index ? slot : 0)"
            >
              <div class="nodeTitle">
                <em>{{ String(i + 1).padStart(2, '0') }}</em><b>{{ row.name }}</b>
                <small>{{ rangeLabel(row) }}</small>
              </div>
              <div class="frames nodrag nowheel nopan">
                <button v-if="row.clip" @click.stop="play(row.clip, row.name)">
                  <Play />{{ row.model || '替换视频' }}
                </button>
                <template v-else>
                  <button
                    v-for="(t, j) in row.offsets as number[]"
                    :key="j"
                    :class="{ chosen: i === index && j === slot }"
                    @click.stop="pickSlot(i, j)"
                    @dblclick.stop="play(p.source, row.name, t)"
                    @drop.stop.prevent="drop($event, i, j)"
                  >
                    <img :src="thumb(t)" draggable="false" /><span>{{ +t.toFixed(2) }}s</span>
                  </button>
                  <button
                    class="add"
                    v-if="row.offsets.length < 10"
                    title="追加分镜池所选镜头"
                    @click.stop="replace(i, row.offsets.length)"
                    @drop.stop.prevent="drop($event, i, row.offsets.length)"
                  >
                    <Plus />
                  </button>
                </template>
              </div>
              <div class="spread">
                <small
                  ><AudioLines />{{ row.voice ? '独立配音' : '原声' }} ·
                  {{ row.caption ? '已配台词' : '无台词' }}</small
                >
                <button class="nodrag" @click.stop="preview(i)"><Play />预览替换段</button>
              </div>
            </div>
            <Handle type="source" :position="Position.Right" :connectable="false" />
          </template>
          <template #node-result="{ data: { row, i } }">
            <Handle type="target" :position="Position.Left" :connectable="false" />
            <div class="card result" @click="select(i)">
              <div class="nodeTitle">
                <Clapperboard />成片 {{ String(i + 1).padStart(2, '0')
                }}<small :class="{ done: row.output }">{{
                  row.accepted ? '已通过' : row.output ? '已导出' : '待导出'
                }}</small>
              </div>
              <div class="output">
                <b>{{ row.name }}</b><small
                  >MP4 · {{ clock(p.duration) }} · {{ row.clip ? '替换视频' : '本地剪辑' }}</small
                >
              </div>
              <div class="spread nodrag">
                <template v-if="row.output"
                  ><button class="use" @click.stop="play(row.output, row.name)"><Play />播放</button>
                  <button title="在访达中显示" @click.stop="call('reveal', row.output)">
                    <FolderOpen />
                  </button>
                  <button
                    title="审核通过"
                    :class="{ active: row.accepted }"
                    @click.stop="row.accepted = !row.accepted"
                  >
                    <Check /></button
                ></template>
                <button v-else class="export" @click.stop="s.batch([row])"><Download />导出此版</button>
              </div>
            </div>
          </template>
        </VueFlow>
        <div class="tools line">
          <button title="缩小" @click="zoomOut()"><Minus /></button
          ><small>{{ Math.round(viewport.zoom * 100) }}%</small>
          <button title="放大" @click="zoomIn()"><Plus /></button>
          <button title="显示全部" @click="fit"><Maximize /></button>
          <button title="自动排列" @click="arrange"><Layers />自动排列</button>
        </div>
      </div>
      <aside v-if="open" class="inspector">
        <div class="line switch">
          <button
            v-for="[key, label] in [
              ['edit', '剪辑'],
              ['make', '画面与口播'],
              ['plan', 'AI 拆解']
            ] as const"
            :key="key"
            :class="{ active: panel === key }"
            @click="inspect(key)"
          >
            {{ label }}
          </button>
        </div>
        <div class="fields">
          <div class="spread">
            <el-select v-model="index" @change="locate" aria-label="定位分支">
              <el-option
                v-for="(row, i) in p.variants"
                :value="i"
                :key="row.id"
                :label="i + 1 + ' · ' + row.name"
              />
            </el-select>
            <button title="删除此分支" :disabled="p.variants.length === 1" @click="remove">
              <Trash2 />
            </button>
          </div>
          <template v-if="panel === 'edit'">
            <el-input v-model="v.name" @input="invalidate(v)" maxlength="32" placeholder="分支名称" />
            <div class="spread">
              <strong>替换区间</strong><small>{{ +(region.end - region.start).toFixed(2) }} 秒</small>
            </div>
            <div class="line">
              <el-input-number
                :model-value="region.start"
                :step="0.1"
                :precision="3"
                :controls="false"
                aria-label="替换开始秒数"
                @change="(a: number) => resize(a, region.end)"
              />至
              <el-input-number
                :model-value="region.end"
                :step="0.1"
                :precision="3"
                :controls="false"
                aria-label="替换结束秒数"
                @change="(b: number) => resize(region.start, b)"
              />
            </div>
            <el-slider
              range
              :min="0"
              :max="p.duration"
              :step="0.01"
              :model-value="[region.start, region.end]"
              @change="(x: any) => resize(x[0], x[1])"
            />
            <small>区间外保留原片 · 全长 {{ clock(p.duration) }}</small>
            <div class="spread">
              <strong>画面顺序</strong><button @click="asset('clip')">导入视频</button>
            </div>
            <template v-if="v.clip">
              <video :src="media(v.clip)" controls />
              <button @click="asset('clip', true)">恢复原片取材</button>
            </template>
            <template v-else>
              <small>拖入分镜或连线替换，按顺序等分时长</small>
              <small>取材起点（秒） · 双击缩略图播放原片</small>
              <div
                v-for="(t, j) in v.offsets"
                :key="j"
                class="line take"
                :class="{ current: j === slot }"
                @click="slot = j"
                @dragover.prevent
                @drop.prevent="drop($event, index, j)"
              >
                <img :src="thumb(t)" @dblclick="play(p.source, '取材 ' + (j + 1), t)" />
                <el-input-number
                  aria-label="取材起点（秒）"
                  :model-value="t"
                  :precision="3"
                  :step="0.1"
                  :controls="false"
                  @change="(x: number) => retime(j, x)"
                />
                <button title="前移" :disabled="!j" @click.stop="modify(j, -1)"><ArrowUp /></button
                ><button title="后移" :disabled="j === v.offsets.length - 1" @click.stop="modify(j, 1)">
                  <ArrowDown /></button
                ><button title="移除镜头" :disabled="v.offsets.length === 1" @click.stop="modify(j, 0)">
                  <X />
                </button>
              </div>
              <button
                class="append"
                :disabled="v.offsets.length >= 10"
                @click="replace(index, v.offsets.length)"
              >
                <Plus />追加镜头 {{ shot + 1 }}
              </button>
            </template>
            <div class="spread">
              <strong>台词与声音</strong
              ><button @click="inspect('make')">AI 制作<ChevronRight /></button>
            </div>
            <el-input
              type="textarea"
              :rows="3"
              :model-value="v.caption"
              @input="caption"
              placeholder="输入替换段台词，导出为 SRT"
            />
            <div class="spread">
              <small>{{ v.voice ? '已替换配音' : '保留原声' }}</small><button
                @click="asset('voice', !!v.voice)"
              >
                <AudioLines />{{ v.voice ? '恢复原声' : '导入配音' }}
              </button>
            </div>
            <audio v-if="v.voice" :src="media(v.voice)" controls />
            <button @click="s.view = 'edit'"><Scissors />打开分镜剪辑</button>
          </template>
          <template v-if="panel === 'make'">
            <strong>镜头提示词</strong>
            <el-input v-model="v.prompt" type="textarea" :rows="4" placeholder="描述动作、构图和节奏" />
            <div class="spread">
              <strong>参考首帧</strong><button @click="selectImage">选图片</button>
            </div>
            <img class="reference" v-if="v.image" :src="media(v.image)" />
            <div class="spread">
              <button @click="v.image = p.shots[shot].thumb">使用镜头 {{ shot + 1 }}</button
              ><button :disabled="!v.prompt" @click="generate('image')">生成首帧</button>
            </div>
            <small>{{ route('video').label }} · 预估 ¥{{ estimate(route('video')).toFixed(2) }}</small>
            <el-button :disabled="!v.image || !v.prompt" @click="generate('video')"
              >生成替换视频</el-button
            >
            <video v-if="v.clip" :src="media(v.clip)" controls />
            <strong>口播台词</strong>
            <el-input
              type="textarea"
              :rows="3"
              :model-value="v.caption"
              @input="caption"
              placeholder="改动台词后需重新配音"
            />
            <div class="spread">
              <button @click="run('caption')">重写口播</button
              ><button :disabled="!v.caption" @click="speech">合成配音</button>
            </div>
            <audio v-if="v.voice" :src="media(v.voice)" controls />
          </template>
          <template v-if="panel === 'plan'">
            <div class="spread">
              <strong>原片资料</strong
              ><button :disabled="!c.whisper || !p.audio" @click="transcribe">本地语音转写</button>
            </div>
            <el-input
              type="textarea"
              v-model="p.transcript"
              :rows="3"
              placeholder="口播内容或商品资料"
            />
            <template v-for="k in ['analysis', 'marketing'] as const" :key="k">
              <div class="spread">
                <button class="use" @click="run(k)"><Sparkles />{{ stages[k] }}</button
                ><small>{{ route(k).label }}</small>
              </div>
              <el-input v-model="p[k]" type="textarea" :rows="3" placeholder="可直接填写或编辑结果" />
            </template>
            <strong>从所选分支裂变</strong>
            <el-select v-model="degree"
              ><el-option
                v-for="d in ['轻度 · 调整动作', '中度 · 场景与动作', '深度 · 重构创意']"
                :key="d"
                :value="d"
            /></el-select>
            <el-input v-model="brief" placeholder="受众、商品约束和创意方向" />
            <div class="spread">
              新增数量<el-input-number v-model="count" :min="1" :max="10" :precision="0" />
            </div>
            <el-button type="primary" @click="plan">生成方案并添加分支</el-button>
          </template>
        </div>
        <div class="bottom line">
          <el-button @click="preview(index)"><Play />预览替换段</el-button
          ><el-button type="primary" @click="s.batch([v])">导出此版</el-button>
        </div>
      </aside>
    </div>
    <el-dialog
      :model-value="!!movie"
      @close="movie = undefined"
      :title="movie?.title"
      width="min(800px,80vw)"
      top="5vh"
      destroy-on-close
    >
      <video
        v-if="movie"
        class="screen"
        style="height: 72vh"
        :src="media(movie.id) + '#t=' + movie.time"
        autoplay
        controls
        playsinline
      />
    </el-dialog>
  </main>
</template>
