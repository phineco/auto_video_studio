import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initial } from '../src/config'
import { submit, query } from '../src/core/generation'

test('万相使用异步请求与首帧，查询中、成功和失败分支', async (t) => {
  const m = initial().profiles[2],
    s = new AbortController().signal
  const replies = [
    { output: { task_id: 'a' } },
    { output: { task_status: 'PENDING' } },
    { output: { task_status: 'SUCCEEDED', video_url: 'https://example.com/v' } },
    { output: { task_status: 'FAILED' } }
  ]
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()))
  assert.equal(await submit(m, 'test', 'move', Buffer.from('img'), s), 'a')
  const init = mock.mock.calls[0].arguments[1] as RequestInit
  assert.equal((init.headers as any)['X-DashScope-Async'], 'enable')
  assert.match(JSON.parse(String(init.body)).input.img_url, /^data:image\/jpeg;base64,/)
  assert.equal(await query(m, 'test', 'a', s), null)
  assert.equal(await query(m, 'test', 'a', s), 'https://example.com/v')
  await assert.rejects(query(m, 'test', 'a', s))
})
test('RunningHub 将上传的文件名交给指定节点，保留长任务编号并取视频', async (t) => {
  const m = initial().profiles[3],
    s = new AbortController().signal
  Object.assign(m, { model: '12345678901234567890', imageNode: '4', textNode: '6' })
  const replies = [
    { data: { fileName: 'api/first.jpg' } },
    { data: { taskId: '9876543210123456789' } },
    {
      status: 'SUCCESS',
      results: [{ url: 'https://example.com/a.jpg' }, { url: 'https://example.com/b.mp4' }]
    }
  ]
  const mock = t.mock.method(globalThis, 'fetch', async () => Response.json(replies.shift()))
  const task = await submit(m, 'test', 'move', Buffer.from('img'), s)
  assert.equal(task, '9876543210123456789')
  const post = mock.mock.calls[1].arguments[1] as RequestInit
  assert.equal(JSON.parse(String(post.body)).nodeInfoList[0].fieldValue, 'api/first.jpg')
  assert.equal(await query(m, 'test', task, s), 'https://example.com/b.mp4')
})
