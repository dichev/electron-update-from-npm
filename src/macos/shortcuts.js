// @macOS: the app's own bundle in ~/Applications. It is npm's Electron.app copied (an APFS clone, taking no space) under the
// app's name, id and icon, and linked to the app.
// Editing the copy keeps its signature valid: Electron's ad-hoc one covers neither the plist nor the resources.
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { app } from 'electron'
import { LAUNCH_MODES } from '../launch-mode.js'
import { applicationsDir, electronBinary, electronVersion, isCurrent } from './bundle.js'

export class MacBundle {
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
  write(path, iconAt) {
    if (this.inside || this.current) return this.#brand(path, iconAt)
    const escaped = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (spawnSync('pgrep', ['-f', `^${escaped}/Contents/`]).status === 0) throw new Error(`${this.shortcut.name} is running from ${path}`)
    const [next, old] = [`${path}.new`, `${path}.old`]
    for (const leftover of [next, old]) fs.rmSync(leftover, { recursive: true, force: true })
    fs.mkdirSync(join(path, '..'), { recursive: true })
    execFileSync('cp', ['-cR', this.electron, next])
    fs.symlinkSync(this.appPath, join(next, 'Contents/Resources/app'))
    this.#brand(next, iconAt)
    if (fs.existsSync(path)) fs.renameSync(path, old)
    fs.renameSync(next, path)
    fs.rmSync(old, { recursive: true, force: true })
  }

  // Finder launches get a bare PATH, so the plist passes on this launch's (the update needs npm and node, the app maybe more)
  #brand(bundle, iconAt) {
    const { name, id, schemes } = this.shortcut
    const set = (key, value, type = 'string') => execFileSync('plutil', ['-replace', key, `-${type}`, value, join(bundle, 'Contents/Info.plist')])
    if (iconAt) fs.writeFileSync(join(bundle, 'Contents/Resources/icon.icns'), toIcns({
      ic08: iconAt(256),
      ic09: iconAt(512)
    }))
    set('CFBundleName', name)
    set('CFBundleDisplayName', name)
    set('CFBundleIdentifier', id)
    set('CFBundleIconFile', iconAt ? 'icon.icns' : 'electron.icns')
    set('LSEnvironment.PATH', process.env.PATH)
    set('CFBundleURLTypes', JSON.stringify([{ CFBundleURLName: name, CFBundleURLSchemes: schemes }]), 'json')
    fs.utimesSync(bundle, new Date(), new Date()) // else the Dock and Finder keep the icon and name they read from it before
  }
}

// 'icns' + total length, then per PNG its type + length (both big-endian, lengths including the 8-byte headers)
function toIcns(pngsByType) {
  const block = (type, data) => {
    const head = Buffer.alloc(8)
    head.write(type)
    head.writeUInt32BE(data.length + 8, 4)
    return Buffer.concat([head, data])
  }
  return block('icns', Buffer.concat(Object.entries(pngsByType).map(([type, png]) => block(type, png))))
}
