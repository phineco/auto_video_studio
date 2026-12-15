import { app, BrowserWindow, ipcMain, protocol, net, session } from 'electron'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Store } from './store'
import { actions } from './actions'

process.env.PATH = [
  process.env.PATH,
  '/opt/homebrew/bin',
  '/usr/local/bin',
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS'
].join(':')
const here = dirname(fileURLToPath(import.meta.url))
protocol.registerSchemesAsPrivileged([
  { scheme: 'studio', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true } }
])
let controller = new AbortController()
app.on('before-quit', () => controller.abort())
app.on('window-all-closed', () => app.quit())
app.whenReady().then(async () => {
  const store = new Store(app.getPath('userData'))
  const win = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1080,
    minHeight: 710,
    backgroundColor: '#101216',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 19, y: 19 },
    webPreferences: {
      preload: join(here, '../preload/index.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  session.defaultSession.setPermissionRequestHandler((_w, _p, done) => done(false))
  protocol.handle('studio', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.host !== 'media') return new Response(null, { status: 403 })
      const range = request.headers.get('Range')
      return await net.fetch(pathToFileURL(store.path(url.pathname.slice(1))).href, {
        headers: range ? { Range: range } : {}
      })
    } catch {
      return new Response(null, { status: 404 })
    }
  })
  const api = actions(store, () => controller.signal)
  ipcMain.handle('studio', async (e, key: string, ...args: unknown[]) => {
    if (e.senderFrame !== win.webContents.mainFrame) throw Error('无效窗口')
    if (key === 'cancel') {
      controller.abort()
      controller = new AbortController()
      return
    }
    if (!Object.hasOwn(api, key)) throw Error('未知操作')
    return (api[key as keyof typeof api] as Function)(...args)
  })
  if (!app.isPackaged && process.env.ELECTRON_RENDERER_URL)
    await win.loadURL(process.env.ELECTRON_RENDERER_URL)
  else await win.loadFile(join(here, '../renderer/index.html'))
})
