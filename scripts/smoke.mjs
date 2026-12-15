import { app, dialog } from 'electron'
import { mkdtemp, mkdir, writeFile, readdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const root = resolve('.tmp')
await mkdir(root, { recursive: true })
const dir = await mkdtemp(join(root, 'smoke-'))
app.setPath('userData', dir)
const input = join(dir, '竖屏样片.mp4')
execFileSync('ffmpeg', [
  '-loglevel',
  'error',
  '-f',
  'lavfi',
  '-i',
  'testsrc2=size=270x480:rate=24:duration=8',
  '-f',
  'lavfi',
  '-i',
  'sine=duration=8',
  '-c:v',
  'libx264',
  input
])
dialog.showOpenDialog = async (opts) => ({
  canceled: false,
  filePaths: [opts.properties.includes('openDirectory') ? dir : input]
})
// Test a compatible endpoint without sending material to a third party.
const originalFetch = globalThis.fetch
let calls = 0
globalThis.fetch = async (url, options) => {
  if (String(url) === 'http://127.0.0.1:8099/v1/chat/completions') {
    const req = JSON.parse(options.body)
    assert.equal(req.model, 'test-model')
    calls++
    return Response.json({ choices: [{ message: { content: '测试 ' + calls } }] })
  }
  return originalFetch(url, options)
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
app.once('browser-window-created', (_, win) => {
  win.webContents.on('console-message', (details) => {
    if (details.level === 'error') console.error(details.message)
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (str) => win.webContents.executeJavaScript(str)
    const click = (label) =>
      js(`[...document.querySelectorAll("button")].find(b=>b.innerText.includes("${label}")).click()`)
    const until = async (code) => {
      for (let i = 0; i < 150; i++) {
        if (await js(code)) return
        await sleep(150)
      }
      throw Error('timeout: ' + code + ' ' + (await js('document.body.innerText')))
    }
    const capture = async (name) =>
      writeFile(join(root, name + '.png'), (await win.capturePage()).toPNG())
    try {
      await sleep(450)
      await capture('home')
      await click('选择本地视频')
      await until('document.querySelector("video")?.readyState>=2')
      await js("document.querySelector('video').muted=true;document.querySelector('video').play()")
      await until("document.querySelector('video').currentTime>0.25")
      await js("const video=document.querySelector('video');video.pause();video.currentTime=5")
      await until(
        "!document.querySelector('video').seeking && document.querySelector('video').currentTime>=4.95"
      )
      await capture('edit')
      await click('模型中心')
      await sleep(500)
      await capture('models')
      await click('保存全部设置')
      await until("document.body.innerText.includes('已保存模型')")
      await js(`(async()=>{
 const cfg=await window.studio('config')
 const m=cfg.profiles.find(p=>p.provider==='chat')
 m.model='test-model'
 m.price=0.1
 m.url='http://127.0.0.1:8099/v1'
 cfg.routes.marketing=m.id
 await window.studio('configure',cfg,{})
 const [p]=await window.studio('list')
 for(let i=0;i<3;i++)await window.studio('analyze',p.id,'marketing',1,'',0)
 })()`)
      await click('AI 创作')
      await sleep(350)
      await capture('creative')
      await until('document.querySelectorAll(".history article").length===3')
      await js('document.querySelectorAll(".history input")[0].click()')
      await js('document.querySelectorAll(".history input")[2].click()')
      await until('document.querySelectorAll(".history article").length===2')
      assert.equal(calls, 3)
      await click('清除选择')
      await until('document.querySelectorAll(".history article").length===3')
      await click('分镜剪辑')
      await sleep(200)
      await click('全部导出')
      await until('document.querySelectorAll(".compare video").length===4')
      await click('从头同步播放')
      await until("Array.from(document.querySelectorAll('.compare video')).every(v=>v.currentTime>0.25)")
      await click('暂停全部')
      await capture('compare')
      assert.equal(
        (await readdir(dir, { recursive: true })).filter((p) => p.endsWith('/video.mp4')).length,
        3
      )
      await click('项目库')
      await sleep(350)
      await js('document.querySelector(".gallery button").click()')
      await until('document.querySelector(".editor")')
      console.log('PASS: import, player, batch export, compare and reopen')
      app.exit(0)
    } catch (e) {
      console.error(e)
      await capture('failed')
      app.exit(1)
    }
  })
})
setTimeout(() => app.exit(2), 60000)
await import('../out/main/index.js')
