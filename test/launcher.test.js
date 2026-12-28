// launcher() tells an app's bin which Electron to start it on: @macOS the app's own bundle in ~/Applications, npm's anywhere
// else. These tests pin that a bundle is only used for the app it links to, and only while its Electron is the one npm installed.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { launcher } from '../src/launcher.js'

const { platform } = process
let tmp, appDir, electron

// An Electron.app, as much of it as launcher() reads: npm's, or a bundle of it running the app in `linked`
function electronApp(path, version, linked) {
  fs.mkdirSync(join(path, 'Contents/Resources'), { recursive: true })
  fs.writeFileSync(join(path, 'Contents/Info.plist'), `<plist><dict><key>CFBundleVersion</key><string>${version}</string></dict></plist>`)
  if (linked) fs.symlinkSync(linked, join(path, 'Contents/Resources/app'))
  return join(path, 'Contents/MacOS/Electron')
}

const bundle = (name, version, linked) => electronApp(join(tmp, `home/Applications/${name}.app`), version, linked)

beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'darwin' })
  tmp = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'launcher-')))
  for (const name of ['HOME', 'USERPROFILE']) vi.stubEnv(name, join(tmp, 'home')) // homedir() reads the second on Windows
  appDir = join(tmp, 'npm/node_modules/my-app')
  fs.mkdirSync(appDir, { recursive: true })
  electron = electronApp(join(appDir, 'node_modules/electron/dist/Electron.app'), '45.0.0')
})

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('launcher', () => {
  it("starts the app on its bundle's Electron", () => {
    const bundled = bundle('My App', '45.0.0', appDir)
    expect(launcher(appDir, electron)).toBe(bundled)
  })

  it("starts it on npm's with no bundle written yet, or with it deleted", () => {
    expect(launcher(appDir, electron)).toBe(electron)
  })

  it.skipIf(platform === 'win32')("starts it on npm's when ~/Applications can't be read, rather than not at all", () => {
    bundle('My App', '45.0.0', appDir)
    fs.chmodSync(join(tmp, 'home/Applications'), 0o000)
    try {
      expect(launcher(appDir, electron)).toBe(electron)
    } finally {
      fs.chmodSync(join(tmp, 'home/Applications'), 0o755)
    }
  })

  it("starts it on npm's when an update brought another Electron than the bundle's", () => {
    bundle('My App', '44.0.0', appDir)
    expect(launcher(appDir, electron)).toBe(electron)
  })

  it("ignores another app's bundle, and another install's of the same app", () => {
    bundle('Other App', '45.0.0', join(tmp, 'npm/node_modules/other-app'))
    bundle('My App (local)', '45.0.0', join(tmp, 'src/my-app'))
    expect(launcher(appDir, electron)).toBe(electron)
  })

  it('finds the bundle of an install reached over a link', () => {
    const bundled = bundle('My App', '45.0.0', appDir)
    fs.symlinkSync(join(tmp, 'npm'), join(tmp, 'linked'))
    expect(launcher(join(tmp, 'linked/node_modules/my-app'), electron)).toBe(bundled)
  })

  it("starts it on npm's on any other OS", () => {
    bundle('My App', '45.0.0', appDir)
    Object.defineProperty(process, 'platform', { value: 'win32' })
    expect(launcher(appDir, electron)).toBe(electron)
  })
})
