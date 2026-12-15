import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  boundaries,
  ff,
  thumbnail,
  probe,
  render,
  exportVersion,
  storyboard,
  timeline
} from '../src/core/media'

test('分镜包含首尾，过滤过密切点', () => {
  assert.deepEqual(boundaries(10, [0.1, 3, 3.2, 9.9]), [0, 3, 6.5, 10])
  assert.throws(() => timeline({ start: 2, end: 3, offsets: [9.5] }, 10))
})

test('带空格的竖屏视频生成三个版本及局部替换，校验时长、字幕和音轨', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'studio 测试 '))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'input.mp4')
  await ff([
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=128x224:rate=24:duration=4',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=420:duration=4',
    '-c:v',
    'libx264',
    file
  ])
  assert.ok((await storyboard(file, join(dir, 'frames'), 4)).length)
  const early = await thumbnail(file, 0.25)
  assert.match(early, /^data:image\/jpeg;base64,/)
  assert.notEqual(early, await thumbnail(file, 2.5))
  await assert.rejects(thumbnail(file, -1))
  for (const offsets of [[2], [1, 2], [3, 1, 2]]) {
    const result = await exportVersion(
      file,
      { start: 0, end: 1, offsets, caption: '开头' },
      dir,
      'test',
      {}
    )
    const data = await probe(result)
    assert.ok(
      data.audio && data.width === 128 && data.height === 224 && Math.abs(data.duration - 4) < 0.1
    )
    assert.match(await readFile(result.replace('.mp4', '.srt'), 'utf8'), /00:00:01,000/)
  }
  const preview = await render(file, { start: 2, end: 3.2, offsets: [0.5, 1.25] }, dir, undefined, true)
  const info = await probe(preview)
  assert.ok(info.audio && Math.abs(info.duration - 1.2) < 0.08)
  const voice = join(dir, 'speech.wav')
  await ff(['-f', 'lavfi', '-i', 'sine=duration=0.8', voice])
  await exportVersion(file, { start: 2, end: 3, offsets: [0], clip: file, voice }, dir, 'local', {})
})
