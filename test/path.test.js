// @macOS an app opened from Finder or the Dock has no node on its PATH, so the updater takes the login shell's. These tests pin
// which launches do; they run on any OS.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('electron', () => ({ app: { getAppPath: () => import.meta.dirname } }))
vi.mock('fix-path', () => ({ default: vi.fn() }))

import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import fixPath from 'fix-path'
import { NpmUpdater } from '../src/updater.js'

const { platform } = process
let dir // the only folder on the PATH

function launch(os) {
  Object.defineProperty(process, 'platform', { value: os })
  new NpmUpdater({ name: 'my-app', version: '1.0.0' })
}

beforeEach(() => {
  vi.clearAllMocks()
  dir = fs.mkdtempSync(join(tmpdir(), 'path-'))
  vi.stubEnv('PATH', dir)
})

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: platform })
  vi.unstubAllEnvs()
  fs.rmSync(dir, { recursive: true, force: true })
})

describe('the PATH', () => {
  it("is the login shell's when @macOS opened the app without node on it", () => {
    launch('darwin')
    expect(fixPath).toHaveBeenCalled()
  })

  it("stays a terminal's, which may have a node picked for it alone", () => {
    fs.writeFileSync(join(dir, 'node'), '')
    launch('darwin')
    expect(fixPath).not.toHaveBeenCalled()
  })

  it.each(['win32', 'linux'])('stays as it is on %s, where shortcuts start the app with a full one', os => {
    launch(os)
    expect(fixPath).not.toHaveBeenCalled()
  })
})
