#!/usr/bin/env node
// Starts the example like a published app's bin. On macOS the first run is on npm's Electron and writes the bundle, later runs start from it.
import { spawn } from 'node:child_process'
import electron from 'electron'
import { launcher } from '../../src/launcher.js' // in your app: from 'electron-update-from-npm/launcher'

const appDir = import.meta.dirname
spawn(launcher(appDir, electron), [appDir, ...process.argv.slice(2)], { stdio: 'inherit' })
