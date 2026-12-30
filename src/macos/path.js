// @macOS: apps opened from Finder or the Dock get a bare PATH, without the node and npm the update needs. The bundle's plist
// can't pass on a better one: its LSEnvironment gives way to the PATH of whatever opens the app.
import fs from 'node:fs'
import { delimiter, join } from 'node:path'
import fixPath from 'fix-path'

// Takes the PATH of the user's login shell. One with node is a terminal's, as the app's bin runs on it, and stays as it is
export function restorePath() {
  const dirs = (process.env.PATH ?? '').split(delimiter)
  if (!dirs.some(dir => fs.existsSync(join(dir, 'node')))) fixPath()
}
