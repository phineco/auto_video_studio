import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Project, HistoryRow } from '../shared'
export class Store {
  db: DatabaseSync
  constructor(readonly root: string) {
    this.db = new DatabaseSync(join(root, 'studio.db'))
    this.db
      .exec(`CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT, cover TEXT, duration REAL,updated INTEGER,data TEXT);
 CREATE TABLE IF NOT EXISTS files(id TEXT PRIMARY KEY,path TEXT,kind TEXT);
 CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY,value TEXT);`)
  }
  set(key: string, value: unknown) {
    this.db.prepare('INSERT OR REPLACE INTO prefs VALUES (?,?)').run(key, JSON.stringify(value))
  }
  get<T>(key: string, def: T): T {
    const row = this.db.prepare('SELECT value FROM prefs WHERE key=?').get(key)
    return row ? JSON.parse(String(row.value)) : def
  }
  asset(path: string, kind = 'media') {
    const id = randomUUID()
    this.db.prepare('INSERT INTO files VALUES(?,?,?)').run(id, path, kind)
    return id
  }
  path(id: string, kind = 'media') {
    const row = this.db.prepare('SELECT path FROM files WHERE id=? AND kind=?').get(id, kind)
    if (!row) throw Error('未找到已授权的文件，请重新选择')
    return String(row.path)
  }
  list() {
    return this.db
      .prepare('SELECT id,name,cover,duration,updated FROM projects ORDER BY updated DESC')
      .all() as unknown as HistoryRow[]
  }
  project(id: string): Project {
    const row = this.db.prepare('SELECT data FROM projects WHERE id=?').get(id)
    if (!row) throw Error('项目不存在')
    return JSON.parse(String(row.data))
  }
  write(p: Project) {
    this.db
      .prepare('INSERT OR REPLACE INTO projects VALUES (?,?,?,?,?,?)')
      .run(p.id, p.name, p.shots[0].thumb, p.duration, Date.now(), JSON.stringify(p))
  }
  save(data: Project) {
    const p = this.project(data.id)
    const { start, end, variants, transcript, analysis, marketing } = data
    if (!Array.isArray(variants) || !variants.length || variants.length > 30)
      throw Error('请保留 1 到 30 个版本')
    this.write({
      ...p,
      start,
      end,
      variants,
      transcript,
      analysis,
      marketing,
      board: data.board,
      brief: data.brief,
      degree: data.degree
    })
  }
}
