<script setup lang="ts">
import { onMounted, ref, computed } from 'vue'
import { ElMessage } from 'element-plus'
import { useStudio, call } from './state'
import { initial, allowed, defaults, stages, type Stage, type Route } from '../config'
const studio = useStudio(),
  config = ref(initial()),
  keys = ref<Record<string, string>>({}),
  idx = ref(0),
  step = ref<Stage>('analysis')
const p = computed(() => config.value.profiles[idx.value])
const routes = { ...stages, image: '生成首帧', video: '图生视频', voice: '合成配音' }
function options(k: Route) {
  return config.value.profiles.filter((m) => allowed(k, m))
}
onMounted(async () => (config.value = await call('config')))
function duplicate() {
  const row = { ...p.value, id: crypto.randomUUID(), label: p.value.label + ' 副本', hasKey: false }
  idx.value = config.value.profiles.push(row) - 1
}
async function save() {
  await studio.run('保存模型设置', async () => {
    config.value = await call('configure', config.value, keys.value)
    keys.value = {}
    ElMessage.success('已保存模型和提示词')
  })
}
async function model() {
  const id = await call('select', 'model')
  if (id) config.value.whisper = id
}
</script>
<template>
  <main class="library">
    <div class="spread">
      <h2>模型中心</h2>
      <el-button type="primary" @click="save">保存全部设置</el-button>
    </div>
    <div class="panels">
      <article>
        <h3>环节分配</h3>
        <p>可以复制右侧配置，修改模型后单独分配。切换页面前请保存。</p>
        <label v-for="(title, k) in routes" :key="k"
          >{{ title
          }}<el-select v-model="config.routes[k]"
            ><el-option v-for="m in options(k)" :key="m.id" :value="m.id" :label="m.label" /></el-select
        ></label>
        <label
          >分析帧数<el-input-number v-model="config.samples" :min="2" :max="32" :precision="0"
        /></label>
        <label>项目预算 ¥<el-input-number v-model="config.budget" :min="0" :precision="2" /></label>
        <p>
          预算按项目累计估算，单价为 0
          时不计入。使用第三方服务前请核对单价。订阅额度、未定价项目与账单分开核算。
        </p>
        <label
          >本地转写<el-button @click="model">{{
            config.whisper ? '已选择 · 更换模型' : '选择 Whisper GGML .bin'
          }}</el-button></label
        >
      </article>
      <article>
        <div class="spread">
          <h3>模型与服务商</h3>
          <el-button @click="duplicate">复制为新配置</el-button>
        </div>
        <div class="versions">
          <button
            v-for="(m, i) in config.profiles"
            :class="{ active: i === idx }"
            @click="idx = i"
            :key="m.id"
          >
            {{ m.label }}
          </button>
        </div>
        <label>显示名称<el-input v-model="p.label" maxlength="38" /></label>
        <label
          >协议<small>{{ p.provider }}</small></label
        >
        <template v-if="!['codex', 'cosy'].includes(p.provider)">
          <label>服务根地址<el-input v-model="p.url" /></label>
          <label
            >API Key<el-input
              v-model="keys[p.id]"
              type="password"
              autocomplete="off"
              :placeholder="p.hasKey ? '已加密保存 · 留空不修改' : '输入密钥'"
          /></label>
          <el-button
            v-if="p.hasKey"
            @click="
              () => {
                keys[p.id] = ''
                p.hasKey = false
              }
            "
            >清除密钥</el-button
          >
          <p>更换地址后需重新输入密钥。密钥仅在主进程解密。</p>
        </template>
        <p v-else-if="p.provider === 'codex'">
          调用本机已登录的 Codex CLI，以只读模式分析关键帧和文字。模型可留空。
        </p>
        <p v-else>使用本机 cosyvoice-tts 技能和已有的音色配置。音色需与模型匹配。</p>
        <label
          >{{ p.provider === 'runninghub' ? '工作流 ID' : '模型 ID'
          }}<el-input v-model="p.model" placeholder="模型名称"
        /></label>
        <label v-if="p.provider === 'cosy'"
          >音色 ID<el-input v-model="p.voice" placeholder="使用技能默认音色"
        /></label>
        <template v-if="p.provider === 'wan'">
          <label
            >生成时长<el-input-number v-model="p.seconds" :min="2" :max="15" :precision="0"
          /></label>
          <label
            >分辨率<el-select v-model="p.resolution"
              ><el-option label="720P" value="720P" /><el-option
                label="1080P"
                value="1080P" /></el-select
          ></label>
        </template>
        <template v-if="p.provider === 'runninghub'">
          <label>图片节点 ID<el-input v-model="p.imageNode" /></label>
          <label>提示节点 ID<el-input v-model="p.textNode" /></label>
          <label>提示词字段<el-input v-model="p.textField" /></label>
        </template>
        <label
          >¥ / {{ p.provider === 'wan' ? '秒' : '次'
          }}<el-input-number v-model="p.price" :min="0" :step="0.1" :precision="4"
        /></label>
        <el-button
          v-if="
            !Object.values(config.routes).includes(p.id) &&
            config.profiles.filter((row) => row.provider === p.provider).length > 1
          "
          @click="
            () => {
              config.profiles.splice(idx, 1)
              idx = 0
            }
          "
          >移除此配置</el-button
        >
        <h4>提示词模板</h4>
        <div class="versions">
          <button
            v-for="(title, k) in stages"
            :key="k"
            @click="step = k"
            :class="{ active: step === k }"
          >
            {{ title }}
          </button>
        </div>
        <el-input type="textarea" v-model="config.prompts[step]" :rows="4" />
        <el-button style="margin-top: 10px" @click="config.prompts[step] = defaults[step]"
          >恢复此项默认</el-button
        >
      </article>
    </div>
  </main>
</template>
