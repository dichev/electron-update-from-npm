// createShortcuts() writes launchers on the first launch of each install or update, then only when what they contain changes.
// These tests pin when shortcuts are written, that a deleted one stays deleted until the next install, which name
// and app id each kind of launch gets, that a failed write is retried rather than thrown, and the icon conversion.
// They run the @windows flavour on any OS; the @macOS bundle's only on macOS, as it is built with the system's own tools,
// from a stand-in for npm's Electron.app.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  dirs: {}, // set per test
  app: { getAppPath: () => mocks.dirs.app, getPath: name => mocks.dirs[name], getName: () => 'my-app', setAppUserModelId: vi.fn(), relaunch: vi.fn(), exit: vi.fn() },
  shell: { writeShortcutLink: vi.fn() },
  // A fake image whose PNG bytes name the file and the size it was resized to, e.g. 'icon256'
  nativeImage: { createFromPath: vi.fn(path => ({ isEmpty: () => path.endsWith('missing.png'), resize: ({ width }) => ({ toPNG: () => Buffer.from(`${path.match(/(\w+)\.png$/)[1]}${width}`) }) })) },
}))
vi.mock('electron', () => ({ app: mocks.app, shell: mocks.shell, nativeImage: mocks.nativeImage }))

import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

const { platform, execPath } = process
let tmp

function installAt(...segments) {
  mocks.dirs.app = join(tmp, ...segments, 'my-app')
  fs.mkdirSync(mocks.dirs.app, { recursive: true })
}

async function launch(options = { appId: 'com.example.my-app', name: 'My App' }, updaterOptions) {
  const { NpmUpdater } = await import('../src/updater.js')
  new NpmUpdater({ name: 'my-app', version: '1.0.0' }, updaterOptions).createShortcuts(options)
}

// Makes the next launch look like the first one after an update: the stored birth times are an older install's
function update() {
  const file = join(mocks.dirs.userData, 'electron-update-from-npm.json')
  fs.writeFileSync(file, JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8'))).map(([path, written]) => [path, { ...written, install: 1 }]))))
}

const written = () => mocks.shell.writeShortcutLink.mock.calls.map(([path, , { appUserModelId }]) => [path.includes('Start Menu') ? 'start' : 'desktop', basename(path), appUserModelId])

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(process, 'platform', { value: 'win32' })
  tmp = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'shortcuts-')))
  mocks.dirs = { appData: join(tmp, 'appData'), desktop: join(tmp, 'desktop'), userData: join(tmp, 'userData'), home: join(tmp, 'home') }
  fs.mkdirSync(join(mocks.dirs.appData, 'Microsoft/Windows/Start Menu/Programs'), { recursive: true })
  fs.mkdirSync(mocks.dirs.desktop)
  mocks.shell.writeShortcutLink.mockImplementation(path => { fs.writeFileSync(path, ''); return true })
  installAt('npm', 'node_modules')
})

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  Object.defineProperty(process, 'execPath', { value: execPath })
  vi.unstubAllEnvs()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('createShortcuts', () => {
  it('creates Start Menu and Desktop shortcuts on a new install, under the app id', async () => {
    await launch()
    expect(written()).toEqual([
      ['start', 'My App.lnk', 'com.example.my-app'],
      ['desktop', 'My App.lnk', 'com.example.my-app'],
    ])
    expect(mocks.app.setAppUserModelId).toHaveBeenCalledWith('com.example.my-app')
  })

  it('starts the app in its own folder', async () => {
    await launch()
    const cwds = mocks.shell.writeShortcutLink.mock.calls.map(([, , { cwd }]) => cwd)
    expect(cwds).toEqual([mocks.dirs.app, mocks.dirs.app])
  })

  it('writes nothing on later launches of the same install, so a deleted shortcut stays deleted', async () => {
    await launch()
    fs.rmSync(join(mocks.dirs.desktop, 'My App.lnk'))
    vi.clearAllMocks()
    await launch()
    expect(written()).toEqual([])
    expect(mocks.app.setAppUserModelId).toHaveBeenCalledWith('com.example.my-app')
  })

  it('re-points existing shortcuts and recreates deleted ones after an update', async () => {
    await launch()
    fs.rmSync(join(mocks.dirs.desktop, 'My App.lnk'))
    update()
    vi.clearAllMocks()
    await launch()
    expect(written().map(([place]) => place)).toEqual(['start', 'desktop'])
  })

  it('re-points the remaining shortcuts when what they contain changes, but keeps a deleted one deleted', async () => {
    installAt('src')
    await launch()
    fs.rmSync(join(mocks.dirs.desktop, 'My App (local).lnk'))
    vi.clearAllMocks()
    await launch({ appId: 'com.example.renamed', name: 'My App' }) // likewise a moved checkout, a new logo, or a new PATH on macOS
    expect(written()).toEqual([['start', 'My App (local).lnk', 'com.example.renamed.local']])
  })

  it('gives a repo checkout its own shortcuts, so both stay launchable', async () => {
    installAt('src')
    await launch()
    expect(written()).toEqual([
      ['start', 'My App (local).lnk', 'com.example.my-app.local'],
      ['desktop', 'My App (local).lnk', 'com.example.my-app.local'],
    ])
  })

  it.each([
    ['an npx run', () => installAt('.npm', '_npx', 'ab12', 'node_modules'), {}, 'com.example.my-app'],
    ['dev', () => installAt('src'), { dev: true }, 'com.example.my-app.local'],
  ])('writes none for %s, but still sets the app id', async (_, setup, config, appId) => {
    setup()
    await launch(undefined, config)
    expect(written()).toEqual([])
    expect(mocks.app.setAppUserModelId).toHaveBeenCalledWith(appId)
  })

  it('logs a failed write instead of throwing, still writes the rest, and retries the failed one on the next launch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mocks.shell.writeShortcutLink.mockReturnValueOnce(false)
    await expect(launch()).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledWith('[electron-update-from-npm] shortcuts failed:', expect.stringContaining('cannot write'))
    expect(written().map(([place]) => place)).toEqual(['start', 'desktop'])
    expect(mocks.app.setAppUserModelId).toHaveBeenCalledWith('com.example.my-app')
    vi.clearAllMocks()
    await launch()
    expect(written().map(([place]) => place)).toEqual(['start'])
    warn.mockRestore()
  })

  it('defaults the app id to the package name and the shortcut name to the app name', async () => {
    await launch({})
    expect(written()[0]).toEqual(['start', 'my-app.lnk', 'com.electron.my-app'])
  })

  describe('icon', () => {
    const icoDir = () => join(mocks.dirs.userData, 'shortcut-icons/com.electron.my-app')
    const icos   = () => fs.existsSync(icoDir()) ? fs.readdirSync(icoDir()).map(name => join(icoDir(), name)) : []
    const icons  = () => mocks.shell.writeShortcutLink.mock.calls.map(([, , { icon, iconIndex }]) => [icon, iconIndex])

    it('points the shortcuts at the PNG converted to an .ico in userData, resolved from the app dir', async () => {
      await launch({ name: 'My App', icon: 'build/icon.png' })
      expect(mocks.nativeImage.createFromPath).toHaveBeenCalledWith(join(mocks.dirs.app, 'build/icon.png'))
      const [ico] = icos()
      expect(icons()).toEqual([[ico, 0], [ico, 0]])
    })

    it('puts the PNG into the .ico at every size Windows shows, which would scale a missing one with jagged edges', async () => {
      await launch({ name: 'My App', icon: 'icon.png' })
      const file  = fs.readFileSync(icos()[0])
      const sizes = [16, 20, 24, 30, 32, 36, 40, 48, 60, 64, 72, 80, 96, 256]
      expect([0, 2, 4].map(at => file.readUInt16LE(at))).toEqual([0, 1, sizes.length]) // ICONDIR: reserved, icon type, images
      const entries = sizes.map((_, i) => file.subarray(6 + 16 * i, 22 + 16 * i))
      expect(entries.map(entry => [entry[0] || 256, entry[1] || 256, entry.readUInt16LE(4), entry.readUInt16LE(6)])).toEqual(sizes.map(size => [size, size, 1, 32])) // width, height, planes, bpp
      const pngs = entries.map(entry => file.subarray(entry.readUInt32LE(12), entry.readUInt32LE(12) + entry.readUInt32LE(8)).toString())
      expect(pngs).toEqual(sizes.map(size => `icon${size}`))
    })

    it('writes a new logo to a new .ico, as Explorer caches icons by path, and removes the old one', async () => {
      await launch({ name: 'My App', icon: 'icon.png' })
      const [old] = icos()
      vi.clearAllMocks()
      await launch({ name: 'My App', icon: 'logo.png' })
      const [ico] = icos()
      expect(icos()).toHaveLength(1)
      expect(ico).not.toBe(old)
      expect(icons()).toEqual([[ico, 0], [ico, 0]])
      expect(fs.readFileSync(ico).toString('latin1')).toContain('logo256')
    })

    it("keeps Electron's icon without the option", async () => {
      await launch()
      expect(icons()).toEqual([[process.execPath, 0], [process.execPath, 0]])
      expect(mocks.nativeImage.createFromPath).not.toHaveBeenCalled()
      expect(icos()).toEqual([])
    })

    it("falls back to Electron's icon, with a warning, when the PNG can't be read", async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      await launch({ name: 'My App', icon: 'missing.png' })
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('cannot read icon'))
      expect(icons()).toEqual([[process.execPath, 0], [process.execPath, 0]])
      warn.mockRestore()
    })
  })
})

describe.runIf(platform === 'darwin')('the @macOS bundle', () => {
  const bundle   = (name = 'My App') => join(mocks.dirs.home, `Applications/${name}.app`)
  const electron = name => join(bundle(name), 'Contents/MacOS/Electron')
  const npm      = () => join(mocks.dirs.app, 'node_modules/electron/dist/Electron.app')
  const plist    = (key, app = bundle()) => execFileSync('plutil', ['-extract', key, 'raw', join(app, 'Contents/Info.plist')], { encoding: 'utf8' }).trim()
  const runFrom  = path => Object.defineProperty(process, 'execPath', { value: path })

  // What npm installs: the electron package, with its Electron.app, which the app then runs from
  function installElectron(version) {
    for (const dir of ['MacOS', 'Resources']) fs.mkdirSync(join(npm(), 'Contents', dir), { recursive: true })
    fs.writeFileSync(join(npm(), '../../package.json'), '{}')
    fs.writeFileSync(join(npm(), 'Contents/MacOS/Electron'), `electron ${version}`)
    fs.writeFileSync(join(npm(), 'Contents/Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Electron</string>
  <key>CFBundleIdentifier</key><string>com.github.Electron</string>
  <key>CFBundleIconFile</key><string>electron.icns</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>LSEnvironment</key><dict><key>MallocNanoZone</key><string>0</string></dict>
</dict>
</plist>`)
    runFrom(join(npm(), 'Contents/MacOS/Electron'))
  }

  beforeEach(() => {
    Object.defineProperty(process, 'platform', { value: 'darwin' })
    vi.stubEnv('HOME', mocks.dirs.home)
    vi.stubEnv('PATH', '/opt/node/bin:/usr/bin:/bin')
    installElectron('45.0.0')
  })

  it("copies npm's Electron.app under the app's name and id, linked to the app, with this launch's PATH", async () => {
    await launch()
    expect(['CFBundleName', 'CFBundleDisplayName', 'CFBundleIdentifier', 'CFBundleIconFile'].map(key => plist(key))).toEqual(['My App', 'My App', 'com.example.my-app', 'electron.icns'])
    expect([plist('LSEnvironment.PATH'), plist('LSEnvironment.MallocNanoZone')]).toEqual(['/opt/node/bin:/usr/bin:/bin', '0'])
    expect(fs.readFileSync(electron(), 'utf8')).toBe('electron 45.0.0')
    expect(fs.readlinkSync(join(bundle(), 'Contents/Resources/app'))).toBe(mocks.dirs.app)
    expect(plist('CFBundleName', npm())).toBe('Electron')
  })

  it("declares the schemes of the app's links, which only a bundle can own", async () => {
    await launch({ appId: 'com.example.my-app', name: 'My App', schemes: ['my-app'] })
    expect(plist('CFBundleURLTypes.0.CFBundleURLSchemes.0')).toBe('my-app')
  })

  it('moves the app into its bundle, with the arguments it was started with', async () => {
    await launch()
    expect(mocks.app.relaunch).toHaveBeenCalledWith({ execPath: electron(), args: process.argv.slice(1) })
    expect(mocks.app.exit).toHaveBeenCalled()
  })

  it('moves it there from a bin that started it on npm\'s Electron, and leaves it there once it is', async () => {
    await launch()
    vi.clearAllMocks()
    await launch()
    expect(mocks.app.relaunch).toHaveBeenCalledWith({ execPath: electron(), args: process.argv.slice(1) })
    vi.clearAllMocks()
    runFrom(electron())
    await launch()
    expect(mocks.app.relaunch).not.toHaveBeenCalled()
  })

  it('tells the app whether it runs from its bundle, where the Dock has its icon already', async () => {
    const { NpmUpdater } = await import('../src/updater.js')
    const updater = new NpmUpdater({ name: 'my-app', version: '1.0.0' })
    updater.createShortcuts({ name: 'My App' })
    expect(updater.inBundle).toBe(false)
    runFrom(electron())
    expect(updater.inBundle).toBe(true)
  })

  it('keeps a repo checkout in the terminal that started it, its bundle written all the same', async () => {
    installAt('src')
    installElectron('45.0.0')
    await launch()
    expect(plist('CFBundleIdentifier', bundle('My App (local)'))).toBe('com.example.my-app.local')
    expect(mocks.app.relaunch).not.toHaveBeenCalled()
  })

  it("leaves a bundle whose Electron an update outdated for npm's, which then replaces it", async () => {
    await launch()
    installElectron('46.0.0')
    update()
    vi.clearAllMocks()
    runFrom(electron())
    await launch()
    expect(mocks.app.relaunch).toHaveBeenCalledWith({ execPath: join(npm(), 'Contents/MacOS/Electron'), args: [mocks.dirs.app, ...process.argv.slice(1)] })
    expect(fs.readFileSync(electron(), 'utf8')).toBe('electron 45.0.0')
    vi.clearAllMocks()
    runFrom(join(npm(), 'Contents/MacOS/Electron'))
    await launch()
    expect(fs.readFileSync(electron(), 'utf8')).toBe('electron 46.0.0')
    expect(mocks.app.relaunch).toHaveBeenCalledWith({ execPath: electron(), args: process.argv.slice(1) })
  })

  it("replaces a checkout's bundle when npm brings it a newer Electron, in the same folder", async () => {
    installAt('src')
    installElectron('45.0.0')
    await launch()
    installElectron('46.0.0')
    await launch()
    expect(fs.readFileSync(electron('My App (local)'), 'utf8')).toBe('electron 46.0.0')
  })

  it('changes only the name, id, icon and PATH of the bundle the app is running from, and marks it changed for the Dock to read again', async () => {
    await launch()
    const built = fs.statSync(bundle()).ino
    fs.utimesSync(bundle(), new Date(0), new Date(0))
    runFrom(electron())
    await launch({ appId: 'com.example.renamed', name: 'My App' })
    expect(plist('CFBundleIdentifier')).toBe('com.example.renamed')
    expect(fs.statSync(bundle()).ino).toBe(built)
    expect(fs.statSync(bundle()).mtimeMs).toBeGreaterThan(0)
  })

  it("changes a checkout's bundle in place too when only this launch's PATH is new, rather than copying Electron again", async () => {
    installAt('src')
    installElectron('45.0.0')
    await launch()
    const built = fs.statSync(bundle('My App (local)')).ino
    vi.stubEnv('PATH', '/opt/node24/bin:/usr/bin:/bin')
    await launch()
    expect(plist('LSEnvironment.PATH', bundle('My App (local)'))).toBe('/opt/node24/bin:/usr/bin:/bin')
    expect(fs.statSync(bundle('My App (local)')).ino).toBe(built)
  })

  it('leaves the bundle as it is while the app runs from it, and replaces it on the next launch', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await launch()
    const running = spawn('bash', ['-c', `exec -a "${electron()}" sleep 30`])
    await vi.waitFor(() => execFileSync('pgrep', ['-f', `^${bundle()}/`]))
    installElectron('46.0.0')
    await launch()
    expect(warn).toHaveBeenCalledWith('[electron-update-from-npm] shortcuts failed:', expect.stringContaining('is running from'))
    expect(fs.readFileSync(electron(), 'utf8')).toBe('electron 45.0.0')
    running.kill()
    await once(running, 'exit')
    await launch()
    expect(fs.readFileSync(electron(), 'utf8')).toBe('electron 46.0.0')
    warn.mockRestore()
  })

  it('writes none for an npx run, which stays on npm\'s Electron', async () => {
    installAt('.npm', '_npx', 'ab12', 'node_modules')
    await launch()
    expect(fs.existsSync(bundle())).toBe(false)
    expect(mocks.app.relaunch).not.toHaveBeenCalled()
  })

  it('puts the PNG into the bundle as an .icns of 256 and 512 px', async () => {
    await launch({ name: 'My App', icon: 'icon.png' })
    expect(plist('CFBundleIconFile')).toBe('icon.icns')
    const file = fs.readFileSync(join(bundle(), 'Contents/Resources/icon.icns'))
    expect([file.toString('latin1', 0, 4), file.readUInt32BE(4)]).toEqual(['icns', file.length])
    expect([file.toString('latin1', 8, 12), file.readUInt32BE(12), file.toString('latin1', 16, 23)]).toEqual(['ic08', 15, 'icon256'])
    expect([file.toString('latin1', 23, 27), file.readUInt32BE(27), file.toString('latin1', 31, 38)]).toEqual(['ic09', 15, 'icon512'])
  })
})
