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
    if (req.messages[0].content.includes('基于分支')) {
      const plans = Array.from({ length: 3 }, (_, i) => ({
        name: '新分支 ' + i,
        prompt: '画面 ' + i,
        offsets: [i],
        caption: '台词 ' + i
      }))
      return Response.json({ choices: [{ message: { content: JSON.stringify({ plans }) } }] })
    }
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
      await until('document.querySelectorAll(".vue-flow__node").length===8')
      await sleep(800)
      await until(
        "Array.from(document.querySelectorAll('.frames img')).every(el=>el.src.startsWith('data:image/jpeg') && el.naturalWidth>0)"
      )
      assert.equal(
        await js("new Set(Array.from(document.querySelectorAll('.frames img'), el=>el.src)).size"),
        6
      )
      await capture('canvas')
      const current = () => js("(async()=>window.studio('open',(await window.studio('list'))[0].id))()")
      const point = (selector) =>
        js(
          `(()=>{const r=document.querySelector('${selector}').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`
        )
      async function drag(from, to) {
        const a = await point(from),
          b = typeof to === 'string' ? await point(to) : { x: a.x + to.x, y: a.y + to.y }
        const send = (type, { x, y }) =>
          js(
            `document.elementFromPoint(${x},${y}).dispatchEvent(new MouseEvent('${type}',{bubbles:true,cancelable:true,view:window,clientX:${x},clientY:${y},button:0,buttons:${type === 'mouseup' ? 0 : 1}}))`
          )
        await send('mousedown', a)
        for (let i = 1; i <= 12; i++) {
          await send('mousemove', {
            x: Math.round(a.x + ((b.x - a.x) * i) / 12),
            y: Math.round(a.y + ((b.y - a.y) * i) / 12)
          })
          await sleep(18)
        }
        await sleep(110)
        await send('mouseup', b)
        await sleep(250)
      }
      const original = await current()
      await drag('.original .nodeTitle', { x: 18, y: -75 })
      assert.ok((await current()).board.positions.source.y < 210)
      await drag('.send', '.receive')
      const connected = await current()
      assert.deepEqual(connected.variants[0].offsets, [0])
      assert.deepEqual(connected.variants[1], original.variants[1])
      await js("document.querySelector('[title^=撤销]').click()")
      await sleep(200)
      assert.deepEqual((await current()).variants, original.variants)
      await js("document.querySelector('[title^=重做]').click()")
      await sleep(120)
      assert.deepEqual((await current()).variants, connected.variants)
      await js("document.querySelector('[title^=撤销]').click()")
      await sleep(120)
      await click('复制分支')
      await until('document.querySelectorAll(".branch").length===4')
      await sleep(350)
      await click('追加镜头')
      await until('document.querySelectorAll(".take").length===2')
      assert.deepEqual((await current()).variants.slice(0, 3), original.variants)
      await js("document.querySelector('.bottom button').click()")
      await until('document.querySelector(".screen")?.readyState>=2')
      assert.ok(Math.abs((await js("document.querySelector('.screen').duration")) - original.end) < 0.1)
      await js("document.querySelector('.el-dialog__headerbtn').click()")
      await sleep(450)
      await js("document.querySelector('[title=删除此分支]').click()")
      await until('document.querySelectorAll(".branch").length===3')
      await sleep(300)
      await js("document.querySelector('[title=显示全部]').click()")
      await sleep(450)
      const savedViewport = (await current()).board.viewport
      assert.ok(savedViewport.zoom > 0)
      await click('分镜剪辑')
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
 cfg.routes.plan=m.id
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
      await click('创作画布')
      await until("document.querySelector('.branch')")
      await click('全部导出')
      await until("document.querySelectorAll('.result .use').length===3")
      await click('版本对比')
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
      await until('document.querySelectorAll(".result .use").length===3')
      await sleep(500)
      assert.deepEqual((await current()).board.positions.source, connected.board.positions.source)
      assert.deepEqual((await current()).board.viewport, savedViewport)
      await capture('reopen')
      await click('AI 拆解')
      await click('生成方案并添加分支')
      await until("document.querySelector('.el-message-box')")
      await click('确认提交')
      await until("document.querySelectorAll('.branch').length===6")
      await sleep(500)
      assert.equal(calls, 4)
      assert.equal((await current()).variants[3].caption, '台词 0')
      await capture('plans')
      console.log(
        'PASS: import, canvas drag, connect, undo/redo, duplicate, preview, batch export, compare, reopen, mock AI branches'
      )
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
