<script setup lang="ts">
import Models from './Models.vue'
import Creative from './Creative.vue'
import { Settings2, Sparkles } from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import {
  PanelsTopLeft,
  Scissors,
  Columns2,
  Plus,
  FolderOpen,
  FileVideo,
  Clapperboard,
  ArrowUpRight,
  Check,
  Trash2,
  Copy,
  FolderInput,
  AudioLines,
  Film
} from 'lucide-vue-next'
import { useStudio, call } from './state'
import { clock, media, type Variant } from '../shared'
const s = useStudio()
const { project: p, view, selected } = storeToRefs(s)
const v = computed(() => p.value?.variants[selected.value])
const player = ref<HTMLVideoElement>(),
  time = ref(0)
const tabs = [
  ['home', '项目库', PanelsTopLeft],
  ['edit', '分镜剪辑', Scissors],
  ['creative', 'AI 创作', Sparkles],
  ['compare', '版本对比', Columns2],
  ['models', '模型中心', Settings2]
] as const
onMounted(() => s.refresh())
function go(key: string) {
  view.value = key
  if (key === 'home') s.refresh()
}
function seek(t: number) {
  if (player.value) player.value.currentTime = t
}
function invalidate(item: Variant) {
  delete item.output
  delete item.accepted
}
function range(a: number, b: number) {
  const x = p.value!
  x.start = Math.max(0, Math.min(a, x.duration - 0.25))
  x.end = Math.min(x.duration, Math.max(b, x.start + 0.25))
  x.variants.forEach((row) => {
    row.offsets = row.offsets.map((t) =>
      Math.min(t, x.duration - (x.end - x.start) / row.offsets.length)
    )
    invalidate(row)
  })
  seek(x.start)
}
function clone() {
  const row = JSON.parse(JSON.stringify(v.value)) as Variant
  invalidate(row)
  row.name += ' 副本'
  row.id = crypto.randomUUID()
  selected.value = p.value!.variants.push(row) - 1
}
function remove() {
  p.value!.variants.splice(selected.value, 1)
  selected.value = 0
}
async function choose(kind: 'clip' | 'voice') {
  const id = await call('select', kind)
  if (id && v.value) {
    if (kind === 'clip') v.value.model = '外部视频'
    v.value[kind] = id
    invalidate(v.value)
  }
}
watch(
  p,
  async () => {
    try {
      await s.save()
    } catch (e: any) {
      console.error(e.message)
    }
  },
  { deep: true }
)
function sync(play: boolean) {
  document.querySelectorAll<HTMLVideoElement>('.compare video').forEach((el, i) => {
    if (play) {
      el.muted = i !== 0
      el.currentTime = 0
      el.play().catch(() => {})
    } else el.pause()
  })
}
</script>
<template>
  <header>
    <div class="brand"><Clapperboard :size="19" /> Auto Video Studio</div>
    <nav>
      <button
        v-for="[key, label, icon] in tabs"
        :key="key"
        :class="{ active: key === view }"
        :disabled="!p && key !== 'home' && key !== 'models'"
        @click="go(key)"
      >
        <component :is="icon" :size="16" />{{ label }}
      </button>
    </nav>
    <el-button type="primary" @click="s.load()"><Plus :size="16" />导入视频</el-button>
  </header>
  <Models v-if="view === 'models'" /><Creative v-if="view === 'creative' && p && v" />
  <main v-if="view === 'home'" class="library">
    <div class="intro">
      <div class="eyebrow">AUTO VIDEO STUDIO &nbsp; / &nbsp; 01</div>
      <h1>一条原片，多个开场。</h1>
      <p>选取片段、调整顺序，保留原声和后续讲解。先在本地剪出三个版本，再决定哪里值得重做。</p>
      <el-button type="primary" size="large" @click="s.load()"
        ><FolderInput :size="18" />选择本地视频</el-button
      >
      <small>MP4 · MOV · M4V · WebM · MKV</small>
      <div class="art">
        <div v-for="i in 3" :key="i">
          <b>0{{ i }}</b
          ><Film />
        </div>
      </div>
    </div>
    <div class="spread">
      <h2>最近项目</h2>
      <small>保存在此 Mac · {{ s.recent.length }} 个项目</small>
    </div>
    <div class="gallery">
      <button v-for="row in s.recent" :key="row.id" @click="s.load(row.id)">
        <img :src="media(row.cover)" /><strong>{{ row.name }}</strong
        ><small>{{ clock(row.duration) }} · {{ new Date(row.updated).toLocaleString() }}</small>
      </button>
      <button class="new" @click="s.load()"><Plus />新建项目</button>
    </div>
  </main>
  <main v-if="view === 'edit' && p && v" class="editor" :key="p.id">
    <section class="left">
      <h3><FileVideo :size="16" />原片分镜 · {{ p.shots.length }}</h3>
      <p>点选取景，双击替换该段。长镜头会按时间细分。</p>
      <div class="shots">
        <button
          v-for="(shot, i) in p.shots"
          :key="shot.thumb"
          :class="{ active: time >= shot.start && time < shot.end }"
          @click="seek(shot.start)"
          @dblclick="range(shot.start, shot.end)"
        >
          <img :src="media(shot.thumb)" />
          <div>
            <b>{{ String(i + 1).padStart(2, '0') }} · {{ shot.cut ? '场景' : '采样' }}</b
            ><small>{{ clock(shot.start) }} – {{ clock(shot.end) }}</small>
          </div>
        </button>
      </div>
    </section>
    <section class="center">
      <div class="spread">
        <strong :title="p.name">{{ p.name }}</strong><small
          >{{ p.width }} × {{ p.height }} · {{ p.audio ? '有声' : '无声' }}</small
        >
      </div>
      <div class="screen">
        <video
          controls
          ref="player"
          :src="media(p.source)"
          @timeupdate="time = player?.currentTime || 0"
        ></video
        ><span>原片</span>
      </div>
      <div class="spread">
        <b>{{ time.toFixed(2) }}s / {{ p.duration.toFixed(2) }}s</b><small>绿色区间为替换段</small>
      </div>
      <div
        class="track"
        @click="seek(($event.offsetX / ($event.currentTarget as HTMLElement).clientWidth) * p.duration)"
      >
        <img
          v-for="sh in p.shots"
          :src="media(sh.thumb)"
          :key="sh.thumb"
          :style="{ width: ((sh.end - sh.start) / p.duration) * 100 + '%' }"
        />
        <div
          :style="{
            left: (p.start / p.duration) * 100 + '%',
            width: ((p.end - p.start) / p.duration) * 100 + '%'
          }"
        ></div>
        <i :style="{ left: (time / p.duration) * 100 + '%' }"></i>
      </div>
      <div class="line">
        <small>替换区间</small>
        <el-input-number
          size="small"
          :precision="2"
          :min="0"
          :max="p.end - 0.25"
          :step="0.1"
          :model-value="p.start"
          @change="range($event || 0, p!.end)"
        />至
        <el-input-number
          size="small"
          :precision="2"
          :min="p.start + 0.25"
          :max="p.duration"
          :step="0.1"
          :model-value="p.end"
          @change="range(p!.start, $event || p!.duration)"
        />秒 <el-button size="small" @click="range(0, Math.min(5, p.duration / 2))">恢复开头</el-button>
      </div>
    </section>
    <section class="right">
      <div class="spread">
        <h3>裂变版本 · {{ p.variants.length }}</h3>
        <button title="复制版本" @click="clone" :disabled="p.variants.length >= 30">
          <Copy :size="16" />
        </button>
      </div>
      <div class="versions">
        <button
          v-for="(item, i) in p.variants"
          :class="{ active: i === selected }"
          :key="item.id"
          @click="selected = i"
        >
          {{ item.name }}<Check v-if="item.output" :size="13" />
        </button>
      </div>
      <div class="line">
        <el-input v-model="v.name" maxlength="32" @input="invalidate(v)" /><button
          @click="remove"
          :disabled="p.variants.length === 1"
        >
          <Trash2 :size="16" />
        </button>
      </div>
      <h4>画面 · {{ (p.end - p.start).toFixed(2) }} 秒</h4>
      <template v-if="!v.clip">
        <p>
          预设按原片时长比例取点，请核对实际内容。按顺序等长拼接。拖动原片进度，再点击取点设置每段起始秒。
        </p>
        <div class="line" v-for="(_, i) in v.offsets" :key="i">
          <small>0{{ i + 1 }}</small>
          <el-input-number
            v-model="v.offsets[i]"
            :precision="2"
            :step="0.1"
            :min="0"
            :max="p.duration - (p.end - p.start) / v.offsets.length"
            @change="invalidate(v)"
          />
          <el-button
            size="small"
            @click="
              () => {
                if (!v || !p) return
                v.offsets[i] = Math.min(time, p.duration - (p.end - p.start) / v.offsets.length)
                invalidate(v)
              }
            "
            >取点</el-button
          >
          <button title="定位" @click="seek(v.offsets[i])"><ArrowUpRight :size="16" /></button>
        </div>
        <el-button @click="choose('clip')"><Film :size="15" />用外部视频替换</el-button></template
      >
      <template v-else
        ><video class="mini" :src="media(v.clip)" controls /><el-button
          @click="
            () => {
              if (!v) return
              delete v.clip
              delete v.model
              invalidate(v)
            }
          "
          >恢复原片取材</el-button
        ></template
      >
      <h4>声音与字幕</h4>
      <el-button v-if="!v.voice" @click="choose('voice')"
        ><AudioLines :size="16" />保留原声 · 选择配音替换</el-button
      >
      <template v-else
        ><audio controls :src="media(v.voice)" /><el-button
          @click="
            () => {
              if (!v) return
              delete v.voice
              invalidate(v)
            }
          "
          >恢复原声</el-button
        ></template
      >
      <el-input
        type="textarea"
        v-model="v.caption"
        @input="invalidate(v)"
        placeholder="替换段台词，填写后附带 SRT 字幕"
      />
      <p>替换配音会覆盖该段全部原声，包括背景音乐。原片内嵌字幕会随画面保留。</p>
      <div class="line">
        <el-button @click="s.batch([v])">导出此版</el-button
        ><el-button type="primary" @click="s.batch(p.variants)"
          >全部导出 ({{ p.variants.length }})</el-button
        >
      </div>
    </section>
  </main>
  <main v-if="view === 'compare' && p" class="library compare">
    <div class="spread">
      <h2>版本对比</h2>
      <div class="line">
        <el-button @click="sync(true)">从头同步播放</el-button
        ><el-button @click="sync(false)">暂停全部</el-button
        ><el-button type="primary" @click="s.batch(p.variants)">批量导出</el-button>
      </div>
    </div>
    <p>并排查看原片与导出结果。同步播放仅打开原片声音，单独播放可切换静音。</p>
    <div class="grid">
      <article>
        <video :src="media(p.source)" controls />
        <h3>原片</h3>
      </article>
      <article v-for="(item, i) in p.variants" :key="item.id">
        <video v-if="item.output" controls :src="media(item.output)" /><button
          v-else
          class="placeholder"
          @click="s.batch([item])"
        >
          点击导出此版
        </button>
        <h3>{{ item.name }}</h3>
        <small>{{ item.model || '本地剪辑' }}</small>
        <div class="line">
          <el-checkbox v-if="item.output" v-model="item.accepted">审核通过</el-checkbox>
          <button
            @click="
              () => {
                selected = i
                view = 'edit'
              }
            "
          >
            编辑</button
          ><button v-if="item.output" @click="call('reveal', item.output)">
            <FolderOpen :size="16" />
          </button>
        </div>
      </article>
    </div>
  </main>
  <div class="busy" v-if="s.busy">
    <article>
      <div class="spin"></div>
      <h3>{{ s.busy }}</h3>
      <el-button @click="s.cancel()">停止任务</el-button>
    </article>
  </div>
</template>
