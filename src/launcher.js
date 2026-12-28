// Which Electron an app's `bin` starts it on: @macOS its own bundle (macos/shortcuts.js) while that has the Electron npm installed,
// npm's otherwise. No electron import: a bin runs on plain node.
import { bundledElectron } from './macos/bundle.js'

export function launcher(appDir, electron) {
  if (process.platform !== 'darwin') return electron
  return bundledElectron(appDir, electron) ?? electron
}
