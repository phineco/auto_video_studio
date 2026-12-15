import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, selected, base, remaining, estimate } from '../src/config'
import { sample, parsePlans, chat } from '../src/core/ai'
import type { Project } from '../src/shared'
test('按环节选择，预算计入已提交和重复任务，密钥不允许写入地址', () => {
  const c = initial()
  assert.equal(selected(c, 'analysis').provider, 'codex')
  const wan = selected(c, 'video')
  wan.price = 0.6
  assert.equal(estimate(wan), 3)
  assert.throws(() => remaining([{ cost: 3 } as any], 5, 3))
  assert.throws(() => base('http://example.com'))
  assert.throws(() => base('https://foo?key=1'))
  assert.equal(base('http://localhost:8888/'), 'http://localhost:8888')
})
test('限制抽帧和分析结果取点范围', () => {
  assert.deepEqual(sample([1, 2, 3, 4, 5], 3), [1, 3, 5])
  const p = { start: 0, end: 4, duration: 20 } as Project
  const raw = JSON.stringify({
    plans: [{ name: '测试', caption: 'hi', prompt: 'turn', offsets: [-1, 30] }]
  })
  assert.deepEqual(parsePlans(raw, p, 1)[0].offsets, [0, 18])
  assert.throws(() => parsePlans(raw, p, 3))
})
test('兼容接口发送模型和文本，拒绝异常返回', async (t) => {
  const c = initial()
  const f = t.mock.method(globalThis, 'fetch', async (_url: string, req: RequestInit) => {
    const data = JSON.parse(String(req.body))
    assert.equal(data.messages[0].content, 'hello')
    return Response.json({ choices: [{ message: { content: 'ok' } }] })
  })
  const answer = await chat(c.profiles[1], '', 'hello', [], new AbortController().signal)
  assert.equal(answer, 'ok')
  assert.equal(f.mock.callCount(), 1)
  f.mock.mockImplementation(async () => Response.json({}))
  await assert.rejects(chat(c.profiles[1], '', 'a', [], new AbortController().signal))
})
