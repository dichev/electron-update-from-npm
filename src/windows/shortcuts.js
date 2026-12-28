// @windows: Start Menu + Desktop .lnk files
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { join } from 'node:path'
import { app, shell } from 'electron'

// Those Windows shows icons at, on displays scaled from 100% to 200%. It scales a missing one itself, with jagged edges
const ICO_SIZES = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]

export class WindowsLinks {
  #ico
  inputs = [process.execPath]
  constructor(shortcut, appPath) {
    this.shortcut = shortcut
    this.appPath = appPath
  }

  // Shared by the process and its shortcuts, so a pinned taskbar icon groups with the window
  static setAppId(id) {
    app.setAppUserModelId(id)
  }

  paths() {
    return [join(app.getPath('appData'), 'Microsoft/Windows/Start Menu/Programs'), app.getPath('desktop')].map(dir => join(dir, `${this.shortcut.name}.lnk`))
  }

  write(path, iconAt) {
    const written = shell.writeShortcutLink(path, 'create', { // 'create' overwrites an existing one
      target:         process.execPath,
      args:           `"${this.appPath}"`,
      cwd:            this.appPath, // else Explorer starts the app in System32
      description:    this.shortcut.description,
      icon:           iconAt ? this.#ico ??= this.#writeIco(iconAt) : process.execPath,
      iconIndex:      0,
      appUserModelId: this.shortcut.id,
    })
    if (!written) throw new Error(`cannot write ${path}`)
  }

  // Kept in userData: the package dir is replaced on every update, and the shortcuts outlive it.
  // Named by content, as Explorer caches icons by path: a new logo needs a new file to show.
  #writeIco(iconAt) {
    const ico  = toIco(ICO_SIZES.map(size => iconAt(size)))
    const dir  = join(app.getPath('userData'), 'shortcut-icons', this.shortcut.id)
    const name = `${createHash('sha1').update(ico).digest('hex').slice(0, 8)}.ico`
    fs.mkdirSync(dir, { recursive: true })
    for (const old of fs.readdirSync(dir)) if (old !== name) fs.rmSync(join(dir, old))
    fs.writeFileSync(join(dir, name), ico)
    return join(dir, name)
  }
}

// ICONDIR (reserved, type 1, count) + an ICONDIRENTRY per PNG (width and height with 0 = 256, planes 1, 32 bpp, byte length, offset),
// then the PNGs, one per ICO_SIZES
function toIco(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length)
  head.writeUInt16LE(1, 2)
  head.writeUInt16LE(pngs.length, 4)
  let offset = head.length
  pngs.forEach((png, i) => {
    const entry = 6 + 16 * i
    head[entry] = head[entry + 1] = ICO_SIZES[i] % 256
    head.writeUInt16LE(1, entry + 4)
    head.writeUInt16LE(32, entry + 6)
    head.writeUInt32LE(png.length, entry + 8)
    head.writeUInt32LE(offset, entry + 12)
    offset += png.length
  })
  return Buffer.concat([head, ...pngs])
}
