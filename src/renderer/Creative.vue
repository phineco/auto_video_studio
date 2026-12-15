<script setup lang="ts">
import { useCreative } from './useCreative'
import { media } from '../shared'
import { stages, estimate } from '../config'
const {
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
} = useCreative()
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
          ><small>{{ c.whisper ? 'Whisper · 本机处理' : '需先配置 Whisper' }}</small>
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
        <p>
          替换 {{ region.start.toFixed(2) }} –
          {{ region.end.toFixed(2) }} 秒。未指定视频时按原片取点重剪。
        </p>
        <el-input
          v-model="v.prompt"
          type="textarea"
          :rows="4"
          placeholder="镜头提示词，描述场景、动作、节奏和构图"
        />
        <h4>参考首帧</h4>
        <div class="line">
          <el-button @click="selectImage">选择图片</el-button
          ><el-button :disabled="!v.prompt" @click="generate('image')">按提示词生成首帧</el-button>
        </div>
        <p>也可以直接选用下方原片帧。文字生图只发送提示词。</p>
        <div class="strip">
          <button
            v-for="sh in p.shots"
            :key="sh.thumb"
            @click="v.image = sh.thumb"
            :class="{ active: v.image === sh.thumb }"
          >
            <img :src="media(sh.thumb)" />
          </button>
        </div>
        <div class="line">
          <img v-if="v.image" class="refimg" :src="media(v.image)" /><video
            v-if="v.clip"
            class="refimg"
            :src="media(v.clip)"
            controls
          />
        </div>
        <p>
          {{ route('video').label }} · 预估 ¥{{ estimate(route('video')).toFixed(2) }} /
          条。批量只处理已有首帧和提示词、尚无替换视频的版本。
        </p>
        <div class="line">
          <el-button type="primary" :disabled="!v.image || !v.prompt" @click="generate('video')"
            >生成本版视频</el-button
          ><el-button @click="generate('video', true)">批量生成视频</el-button>
        </div>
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
        <p>配音会覆盖替换段原声。重写时优先查看替换视频，其次查看已导出版本，最后根据原片取点抽帧。</p>
        <div class="line">
          <el-button @click="s.view = 'edit'">检查取点</el-button
          ><el-button type="primary" @click="s.batch([v])">导出此版</el-button
          ><el-button :disabled="!v.output" @click="run('review')">检查成片画面</el-button>
        </div>
        <p style="white-space: pre-wrap">{{ review }}</p>
      </article>
    </div>
    <div class="spread">
      <h2>调用记录</h2>
      <div class="line">
        <el-select style="width: 165px" v-model="filter" @change="checked = []" aria-label="按环节筛选">
          <el-option value="" label="全部环节" />
          <el-option v-for="(name, k) in stageNames" :key="k" :value="k" :label="name" />
        </el-select>
        <el-button v-if="checked.length" @click="checked = []"
          >清除选择 ({{ checked.length }}/2)</el-button
        >
      </div>
    </div>
    <p v-if="visible.length">
      勾选两条记录即可并排查看。未完成的调用保留预估费用，实际费用以服务商账单为准。
    </p>
    <p v-else>当前没有调用记录。</p>
    <div class="history">
      <article v-for="row in visible" :key="row.id">
        <div class="spread">
          <h3>{{ row.label }} · {{ row.status }}</h3>
          <el-checkbox
            :model-value="checked.includes(row.id)"
            @change="
              checked = checked.includes(row.id)
                ? checked.filter((id) => id !== row.id)
                : [...checked, row.id]
            "
            >对照</el-checkbox
          >
        </div>
        <p>
          {{ row.model || '默认模型' }} / {{ stageNames[row.stage] }} ·
          {{ (row.elapsed / 1000).toFixed(1) }} s ·
          {{ row.cost ? '预估 ¥' + row.cost : '未计价' }}
        </p>
        <pre>{{ row.result }}</pre>
        <div v-if="row.asset" class="line">
          <video
            v-if="row.stage === 'video'"
            controls
            class="refimg"
            preload="metadata"
            :src="media(row.asset)"
          />
          <img v-if="row.stage === 'image'" class="refimg" :src="media(row.asset)" />
          <audio v-if="row.stage === 'voice'" controls :src="media(row.asset)" />
          <el-button v-else @click="useResult(row)">应用到当前版本</el-button>
        </div>
        <div v-if="row.task && !row.asset" class="line">
          <small>{{ row.task }}</small><el-button @click="resume(row)">继续查询</el-button>
        </div>
        <small>{{ new Date(row.at).toLocaleString() }}</small>
      </article>
    </div>
  </main>
</template>
