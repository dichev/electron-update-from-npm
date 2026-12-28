// Launcher shortcuts for an `npm i -g` install: @windows Start Menu + Desktop .lnk files, @macOS an ~/Applications bundle.
// Written from the app rather than a postinstall: npm runs no uninstall hooks anyway, and plain node has no shortcut API.
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { app, nativeImage, shell } from 'electron'
import { LAUNCH_MODES } from './launch-mode.js'
import { applicationsDir, electronBinary, electronVersion, isCurrent } from './lib/mac/bundle.js'
import { pngAt, toIco, toIcns } from './lib/icons.js'

export function writeShortcuts(mode, appPath, packageName, { appId = `com.electron.${packageName}`, name = app.getName(), description = '', icon, schemes = [] } = {}) {
  // An installed package and a repo checkout get their own shortcuts, so both stay launchable
  const shortcut = mode === LAUNCH_MODES.NPM_START || mode === LAUNCH_MODES.NPM_DEV ? { id: `${appId}.local`, name: `${name} (local)`, description, schemes } : { id: appId, name, description, schemes }
  if (process.platform === 'win32') app.setAppUserModelId(shortcut.id) // shared by the process and its shortcuts, so a pinned taskbar icon groups with the window
  if (mode === LAUNCH_MODES.NPX_TEMP || mode === LAUNCH_MODES.NPM_DEV) return // an npx cache dir is deleted later, and dev shouldn't touch the user's shortcuts

  const os = process.platform === 'win32' ? new WindowsLinks(shortcut, appPath) : process.platform === 'darwin' ? new MacBundle(shortcut, appPath, mode) : null
  if (!os) return

  if (os.relaunch?.()) return // @macOS an outdated bundle is left first, as it can't be replaced under the app running from it

  // A new install or update (npm recreates the package dir, so its birth time identifies it) writes them all; after that, only a change to
  // what they contain (a moved checkout, new options or logo, os.inputs) re-points the ones still there, so a deleted one stays deleted.
  const iconPath  = icon && resolve(appPath, icon)
  const install   = fs.statSync(appPath).birthtimeMs
  const content   = JSON.stringify([appPath, shortcut, iconPath, iconPath && fs.statSync(iconPath, { throwIfNoEntry: false })?.mtimeMs, os.inputs])
  const stateFile = join(app.getPath('userData'), 'electron-update-from-npm.json')
  const state     = readJson(stateFile)
  const due       = os.paths().filter(path => state[path]?.install !== install || (state[path].content !== content && fs.existsSync(path)))
  if (!due.length) return

  shortcut.icon = iconPath && loadIcon(iconPath)
  let failed
  for (const path of due) {
    try { os.write(path); state[path] = { install, content } } catch (err) { failed ??= err } // a failed one is retried on the next launch
  }
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(stateFile, JSON.stringify(state))
  os.relaunch?.() // @macOS into the bundle just written
  if (failed) throw failed
}

function readJson(path) {
  try { return JSON.parse(fs.readFileSync(path, 'utf8')) } catch { return {} }
}

// Falls back to Electron's icon: dev runs write no shortcuts, so a bad path would otherwise only show up as missing ones
function loadIcon(path) {
  const image = nativeImage.createFromPath(path)
  if (!image.isEmpty()) return image
  console.warn(`[electron-update-from-npm] cannot read icon ${path}, using Electron's`)
  return null
}


// @windows: those it shows icons at, on displays scaled from 100% to 200%. It scales a missing one itself, with jagged edges
const ICO_SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]

class WindowsLinks { // @windows
  #ico
  inputs = [process.execPath]
  constructor(shortcut, appPath) {
    this.shortcut = shortcut
    this.appPath = appPath
  }

  paths() {
    return [join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs'), app.getPath('desktop')].map(dir => join(dir, `${this.shortcut.name}.lnk`))
  }

  write(path) {
    const written = shell.writeShortcutLink(path, 'create', { // 'create' overwrites an existing one
      target:         process.execPath,
      args:           `"${this.appPath}"`,
      cwd:            this.appPath, // else Explorer starts the app in System32
      description:    this.shortcut.description,
      icon:           this.shortcut.icon ? this.#ico ??= this.#writeIco() : process.execPath,
      iconIndex:      0,
      appUserModelId: this.shortcut.id,
    })
    if (!written) throw new Error(`cannot write ${path}`)
  }

  // Kept in userData: the package dir is replaced on every update, and the shortcuts outlive it.
  // Named by content, as Explorer caches icons by path: a new logo needs a new file to show.
  #writeIco() {
    const ico  = toIco(Object.fromEntries(ICO_SIZES.map(size => [size, pngAt(this.shortcut.icon, size)])))
    const dir  = join(app.getPath('userData'), 'shortcut-icons', this.shortcut.id)
    const name = `${createHash('sha1').update(ico).digest('hex').slice(0, 8)}.ico`
    fs.mkdirSync(dir, { recursive: true })
    for (const old of fs.readdirSync(dir)) if (old !== name) fs.rmSync(join(dir, old))
    fs.writeFileSync(join(dir, name), ico)
    return join(dir, name)
  }
}


// npm's Electron.app copied (an APFS clone, taking no space) under the app's name, id and icon, and linked to the app.
// Editing the copy keeps its signature valid: Electron's ad-hoc one covers neither the plist nor the resources.
class MacBundle { // @macOS
  constructor(shortcut, appPath, mode) {
    this.shortcut = shortcut
    this.appPath = appPath
    this.mode = mode
    this.path = join(applicationsDir(), `${shortcut.name}.app`)
    // npm's Electron, which isn't the one running once the app runs from its bundle
    this.electron = join(createRequire(join(appPath, 'package.json')).resolve('electron/package.json'), '../dist/Electron.app')
  }

  paths() { return [this.path] }

  get inputs() { return [this.electron, electronVersion(this.electron), process.env.PATH] }

  get current() { return isCurrent(this.path, this.appPath, this.electron) }

  get inside() {
    return fs.existsSync(this.path) && fs.realpathSync(process.execPath).startsWith(`${fs.realpathSync(this.path)}/`)
  }

  // Onto the Electron the app should run on: its bundle's, or npm's once an update has left the bundle's outdated, as the
  // Electron in a bundle can't be replaced under the app running from it. A checkout stays in the terminal that started it
  relaunch() {
    const leaving = !this.current
    const electron = electronBinary(leaving ? this.electron : this.path)
    if (fs.realpathSync(electron) === fs.realpathSync(process.execPath)) return false
    if (leaving ? !this.inside : this.mode !== LAUNCH_MODES.NPM_GLOBAL) return false
    app.relaunch({ execPath: electron, args: leaving ? [this.appPath, ...process.argv.slice(1)] : process.argv.slice(1) })
    app.exit()
    return true
  }

  // Built beside the one there and swapped in whole, so a failed build leaves that one as it was
  write(path) {
    if (this.inside || this.current) return this.#brand(path)
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (spawnSync('pgrep', ['-f', `^${escaped}/Contents/`]).status === 0) throw new Error(`${this.shortcut.name} is running from ${path}`)
    const [next, old] = [`${path}.new`, `${path}.old`]
    for (const leftover of [next, old]) fs.rmSync(leftover, { recursive: true, force: true })
    fs.mkdirSync(join(path, '..'), { recursive: true })
    execFileSync('cp', ['-cR', this.electron, next])
    fs.symlinkSync(this.appPath, join(next, 'Contents/Resources/app'))
    this.#brand(next)
    if (fs.existsSync(path)) fs.renameSync(path, old)
    fs.renameSync(next, path)
    fs.rmSync(old, { recursive: true, force: true })
  }

  // Finder launches get a bare PATH, so the plist passes on this launch's (the update needs npm and node, the app maybe more)
  #brand(bundle) {
    const { name, id, icon, schemes } = this.shortcut
    const set = (key, value, type = 'string') => execFileSync('plutil', ['-replace', key, `-${type}`, value, join(bundle, 'Contents/Info.plist')])
    if (icon) fs.writeFileSync(join(bundle, 'Contents/Resources/icon.icns'), toIcns({
      ic08: pngAt(icon, 256),
      ic09: pngAt(icon, 512)
    }))
    set('CFBundleName', name)
    set('CFBundleDisplayName', name)
    set('CFBundleIdentifier', id)
    set('CFBundleIconFile', icon ? 'icon.icns' : 'electron.icns')
    set('LSEnvironment.PATH', process.env.PATH)
    set('CFBundleURLTypes', JSON.stringify([{ CFBundleURLName: name, CFBundleURLSchemes: schemes }]), 'json')
    fs.utimesSync(bundle, new Date(), new Date()) // else the Dock and Finder keep the icon and name they read from it before
  }
}
