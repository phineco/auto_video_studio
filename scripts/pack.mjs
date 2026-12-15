import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  renameSync,
  rmSync,
  copyFileSync
} from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
if (process.platform !== 'darwin' || process.arch !== 'arm64')
  throw Error('此打包脚本面向 Apple Silicon Mac')
const { productName: name, version, main, type } = JSON.parse(readFileSync('package.json', 'utf8'))
const run = (command, args) => execFileSync(command, args, { stdio: 'inherit' })
const bundle = 'release/' + name + '.app',
  root = bundle + '/Contents',
  resources = root + '/Resources',
  dest = resources + '/app'
const runtime = 'node_modules/electron/dist'
if (!existsSync(runtime + '/Electron.app')) run(process.execPath, ['node_modules/electron/install.js'])
mkdirSync('release', { recursive: true })
if (existsSync(bundle)) rmSync(bundle, { recursive: true })
run('ditto', [runtime + '/Electron.app', bundle])
rmSync(resources + '/default_app.asar', { force: true })
mkdirSync(dest, { recursive: true })
cpSync('out', dest + '/out', { recursive: true })
writeFileSync(dest + '/package.json', JSON.stringify({ name, productName: name, version, main, type }))
for (const license of ['LICENSE', 'LICENSES.chromium.html'])
  copyFileSync(runtime + '/' + license, resources + '/' + license)
if (existsSync('.tmp/ggml-base.bin')) {
  const hash = createHash('sha1').update(readFileSync('.tmp/ggml-base.bin')).digest('hex')
  if (hash !== '465707469ff3a37a2b9b8d8f89f2f99de7299dac') throw Error('Whisper base 模型文件不完整')
  copyFileSync('.tmp/ggml-base.bin', resources + '/ggml-base.bin')
}
const icon = 'release/Studio.iconset'
mkdirSync(icon, { recursive: true })
run('swift', ['-module-cache-path', 'release/swift-cache', 'scripts/icon.swift', icon])
function chunk(type, data) {
  const header = Buffer.alloc(8)
  header.write(type)
  header.writeUInt32BE(data.length + 8, 4)
  return Buffer.concat([header, data])
}
const sizes = {
  icp4: '16x16',
  icp5: '32x32',
  icp6: '32x32@2x',
  ic07: '128x128',
  ic08: '256x256',
  ic09: '512x512',
  ic10: '512x512@2x',
  ic11: '16x16@2x',
  ic12: '32x32@2x',
  ic13: '128x128@2x',
  ic14: '256x256@2x'
}
const entries = Object.entries(sizes).map(([key, size]) =>
  chunk(key, readFileSync(icon + '/icon_' + size + '.png'))
)
writeFileSync(resources + '/electron.icns', chunk('icns', Buffer.concat(entries)))
const plist = join(root, 'Info.plist')
run('plutil', ['-remove', 'ElectronAsarIntegrity', plist])
for (const [k, v] of Object.entries({
  CFBundleName: name,
  CFBundleDisplayName: name,
  CFBundleExecutable: name,
  CFBundleIdentifier: 'com.phineco.autovideostudio',
  CFBundleVersion: version,
  CFBundleShortVersionString: version,
  LSApplicationCategoryType: 'public.app-category.video'
}))
  run('plutil', ['-replace', k, '-string', v, plist])
renameSync(root + '/MacOS/Electron', root + '/MacOS/' + name)
run('codesign', ['--deep', '--force', '--sign', '-', bundle])
run('codesign', ['--deep', '--strict', '--verify', bundle])
console.log('已生成 ' + bundle)
