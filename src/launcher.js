// Which Electron an app's `bin` starts it on: @macOS its own bundle (shortcuts.js) while that has the Electron npm installed,
// npm's otherwise. No electron import: a bin runs on plain node.
import { join } from 'node:path'
import { electronBinary, findBundle } from './lib/mac/bundle.js'

export function launcher(appDir, electron) {
  if (process.platform !== 'darwin') {
    return electron
  }
  const bundle = findBundle(appDir, join(electron, '../../..'))
  return bundle ? electronBinary(bundle) : electron
}
