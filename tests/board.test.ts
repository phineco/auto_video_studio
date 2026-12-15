import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boardLayout, bounds, fork, connectShot, setRange, sources } from '../src/board'
import { makeVariants, type Project } from '../src/shared'
import { Store } from '../src/main/store'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
function fixture(): Project {
  return {
    id: 'p',
    name: 'demo',
    source: 'input',
    duration: 12,
    start: 0,
    end: 5,
    width: 100,
    height: 200,
    audio: true,
    codec: 'h264',
    shots: [
      { start: 0, end: 10, thumb: 'a', cut: true },
      { start: 10, end: 12, thumb: 'b', cut: true }
    ],
    variants: makeVariants(12, 5),
    transcript: '',
    analysis: '',
    marketing: ''
  }
}
test('复制分支后独立连线、变更区间和撤销成片审核，不影响其余分支', () => {
  const p = fixture(),
    v = p.variants[0]
  v.output = 'original'
  v.accepted = true
  const branch = fork(v)
  setRange(p, branch, 6, 9)
  connectShot(p, branch, 1, 0)
  assert.deepEqual(branch.offsets, [9])
  assert.deepEqual(bounds(p, v), { start: 0, end: 5 })
  assert.equal(v.accepted, true)
  assert.equal(branch.output, undefined)
  assert.notEqual(v.offsets[0], branch.offsets[0])
  assert.throws(() => sources(p, branch, []))
  assert.throws(() => connectShot(p, branch, 4, 1))
  assert.throws(() => setRange(p, branch, 2, 1))
})
test('保存布局、视口与取材后重启项目，原片信息不被客户端覆盖', () => {
  const dir = mkdtempSync(join(tmpdir(), 'avs-db-'))
  const p = fixture()
  const db = new Store(dir)
  try {
    db.write(p)
    p.board = { positions: boardLayout(p), viewport: { x: 20, y: -110, zoom: 0.7 } }
    p.board.positions.source.x = 312
    p.source = 'other'
    setRange(p, p.variants[1], 2, 4)
    db.save(p)
    const loaded = db.project(p.id)
    assert.deepEqual(loaded.board, p.board)
    assert.equal(loaded.source, 'input')
    assert.deepEqual(loaded.variants[1].range, { start: 2, end: 4 })
  } finally {
    db.db.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
