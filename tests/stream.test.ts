import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { serveMedia } from '../src/core/stream'
test('视频播放器可跳转，支持尾部、开放区间及越界响应', async () => {
  const raw = await readFile('package.json')
  for (const [range, start, end] of [
    ['bytes=7-15', 7, 16],
    ['bytes=-16', raw.length - 16, raw.length],
    ['bytes=18-', 18, raw.length]
  ] as const) {
    const r = await serveMedia(
      'package.json',
      new Request('https://example.org', { headers: { range } })
    )
    assert.equal(r.status, 206)
    assert.equal(r.headers.get('Content-Range'), 'bytes ' + start + '-' + (end - 1) + '/' + raw.length)
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), raw.subarray(start, end))
  }
  assert.equal(
    (
      await serveMedia(
        'package.json',
        new Request('https://example.org', { headers: { range: 'bytes=999999-' } })
      )
    ).status,
    416
  )
})
