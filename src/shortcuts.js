// Launcher shortcuts for an `npm i -g` install: when to write them. How is in each OS's own shortcuts.js.
// Written from the app rather than a postinstall: npm runs no uninstall hooks anyway, and plain node has no shortcut API.
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { app, nativeImage } from 'electron'
import { LAUNCH_MODES } from './launch-mode.js'
import { LinuxDesktopEntry } from './linux/shortcuts.js'
import { MacBundle } from './macos/shortcuts.js'
import { WindowsLinks } from './windows/shortcuts.js'

const SHORTCUTS = { win32: WindowsLinks, darwin: MacBundle, linux: LinuxDesktopEntry }

export function writeShortcuts(mode, appPath, packageName, bin, { appId = `com.electron.${packageName}`, name = app.getName(), description = '', icon, schemes = [] } = {}) {
  const Shortcuts = SHORTCUTS[process.platform]
  if (!Shortcuts) return

  // An installed package and a repo checkout get their own shortcuts, so both stay launchable
  const local = mode === LAUNCH_MODES.NPM_START || mode === LAUNCH_MODES.NPM_DEV
  const shortcut = { id: local ? `${appId}.local` : appId, name: local ? `${name} (local)` : name, description, schemes, bin }
  Shortcuts.setAppId?.(shortcut.id)
  if (mode === LAUNCH_MODES.NPX_TEMP || mode === LAUNCH_MODES.NPM_DEV) return // an npx cache dir is deleted later, and dev shouldn't touch the user's shortcuts

  const os = new Shortcuts(shortcut, appPath, mode)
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

  const iconAt = iconPath && loadIcon(iconPath)
  let failed
  for (const path of due) {
    try { os.write(path, iconAt); state[path] = { install, content } } catch (err) { failed ??= err } // a failed one is retried on the next launch
  }
  fs.mkdirSync(app.getPath('userData'), { recursive: true })
  fs.writeFileSync(stateFile, JSON.stringify(state))
  os.relaunch?.() // @macOS into the bundle just written
  if (failed) throw failed
}

function readJson(path) {
  try { return JSON.parse(fs.readFileSync(path, 'utf8')) } catch { return {} }
}

// The icon as a function giving its PNG at a size, for each OS to build its own icon file from.
// Falls back to Electron's icon: dev runs write no shortcuts, so a bad path would otherwise only show up as missing ones
function loadIcon(path) {
  const image = nativeImage.createFromPath(path)
  if (!image.isEmpty()) return size => image.resize({ width: size, height: size, quality: 'best' }).toPNG()
  console.warn(`[electron-update-from-npm] cannot read icon ${path}, using Electron's`)
  return null
}
