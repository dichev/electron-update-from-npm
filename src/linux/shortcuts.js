// @linux: a .desktop file, which adds the app to the desktop's applications menu
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { app } from 'electron'

export class LinuxDesktopEntry {
  inputs = [process.execPath, process.env.PATH]
  constructor(shortcut, appPath) {
    this.shortcut = shortcut
    this.appPath = appPath
    this.id = fileId(shortcut.id)
  }

  // Names the app's windows after its .desktop file, so the desktop shows them under its name and icon
  static setAppId(id) {
    app.setDesktopName(`${fileId(id)}.desktop`)
  }

  paths() {
    const dataHome = process.env.XDG_DATA_HOME || join(app.getPath('home'), '.local/share')
    return [join(dataHome, 'applications', `${this.id}.desktop`)]
  }

  // Menu launches get the session's PATH, often without a version manager's node, so the entry passes on this launch's
  // (the bin and the update need node, the app maybe more), behind node's own folder, which holds npm too
  write(path, iconAt) {
    const { name, description, schemes, bin } = this.shortcut
    const node = realNode()
    const dirs = [node && dirname(node), ...(process.env.PATH ?? '').split(':')].filter(Boolean)
    const PATH = [...new Set(dirs)].join(':') // each once, as a menu launch's has node's folder already
    // Through the app's bin, which may pass Electron switches the app can't start without
    const command = bin ? [node ?? 'node', join(this.appPath, bin)] : [process.execPath, this.appPath]
    const entry = [
      '[Desktop Entry]',
      'Type=Application',
      `Name=${text(name)}`,
      description && `Comment=${text(description)}`,
      `Exec=env ${[`PATH=${PATH}`, ...command].map(quote).join(' ')} %U`, // %U: the link that opens it
      iconAt && `Icon=${text(this.#writeIcon(iconAt))}`,
      `StartupWMClass=${text(app.getName())}`, // what older Electrons name their X11 windows after, instead of the entry
      schemes.length && `MimeType=${schemes.map(scheme => `x-scheme-handler/${scheme};`).join('')}`,
      'Terminal=false',
    ]
    fs.mkdirSync(join(path, '..'), { recursive: true })
    fs.writeFileSync(path, `${entry.filter(Boolean).join('\n')}\n`)
  }

  // Kept in userData: the package dir is replaced on every update, and the entry outlives it
  #writeIcon(iconAt) {
    const file = join(app.getPath('userData'), 'shortcut-icons', `${this.id}.png`)
    fs.mkdirSync(join(file, '..'), { recursive: true })
    fs.writeFileSync(file, iconAt(512))
    return file
  }
}

// Where node itself is, asked of it: a version manager may put a folder on the PATH that is gone after a logout, or a shim
function realNode() {
  try { return execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() } catch { return undefined }
}

// An app id as a file's name: a scoped package's default one has a slash
const fileId = id => id.replace('@', '').replace(/[^\w.-]/g, '-')

// A string value: \ and line breaks escaped, so it stays on its line
const ESCAPES = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' }
const text = value => value.replace(/[\\\n\r\t]/g, char => ESCAPES[char])

// An Exec argument, quoted only where it must be, as xdg-open's own fallback reads no quotes: " ` $ and \ escaped, then written
// as any string value. And % doubled, as it starts a field code
const RESERVED = /[\s"'\\<>~|&;$*?#()`]/
const quote = arg => (RESERVED.test(arg) ? `"${text(arg.replace(/["`$\\]/g, '\\$&'))}"` : arg).replace(/%/g, '%%')
