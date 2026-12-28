// @macOS: where an app's bundle is and what it holds. No electron import: an app's bin reads it on plain node.
import fs from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const applicationsDir = () => join(homedir(), 'Applications')
export const electronBinary  = electronApp => join(electronApp, 'Contents/MacOS/Electron')
const appOf = binary => join(binary, '../../..') // the .app a binary runs from

// The Electron of the app's up-to-date bundle, for its bin to start it on. The bundle is searched for, as a bin doesn't know its name.
// None when ~/Applications is missing or can't be read, so the bin starts the app all the same
export function bundledElectron(appDir, electron) {
  const dir = applicationsDir()
  const npmElectron = appOf(electron)
  try {
    const bundle = fs.readdirSync(dir)
      .filter(name => name.endsWith('.app')) // not a .new or .old left by a crash
      .map(name => join(dir, name))
      .find(path => isCurrent(path, appDir, npmElectron))
    return bundle && electronBinary(bundle)
  } catch {
    return undefined
  }
}

export const inBundle = appDir => linksTo(appOf(process.execPath), appDir)

// Whether a bundle runs this app, on the same Electron as npm's
export function isCurrent(bundle, appDir, npmElectron) {
  const version = electronVersion(npmElectron)
  return !!version && linksTo(bundle, appDir) && electronVersion(bundle) === version
}

// A bundle runs the app it links to, so an install and a repo checkout each find their own
function linksTo(bundle, appDir) {
  try { return fs.readlinkSync(join(bundle, 'Contents/Resources/app')) === fs.realpathSync(appDir) } catch { return false }
}

export function electronVersion(electronApp) {
  try { return /<key>CFBundleVersion<\/key>\s*<string>([^<]+)/.exec(fs.readFileSync(join(electronApp, 'Contents/Info.plist'), 'utf8'))?.[1] } catch { return undefined }
}
