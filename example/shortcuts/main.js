// Writes real "Shortcuts Example (local)" shortcuts with icon.png: Start Menu + Desktop on Windows, ~/Applications on macOS, the applications menu on Linux. Delete them by hand.
// For a clean first run, also delete electron-update-from-npm.json and shortcut-icons/ in the userData folder this window shows.
import { app, BrowserWindow, dialog } from 'electron'
import { join } from 'node:path'
import { NpmUpdater } from '../../src/index.js'
import pkg from './package.json' with { type: 'json' }

const updater = new NpmUpdater(pkg)

// @macOS once it has run from its bundle (the second run), try: open shortcuts-example://hello
app.on('open-url', async (event, url) => {
  event.preventDefault()
  await app.whenReady()
  dialog.showMessageBox({ message: `Opened by ${url}` })
})
if (updater.inBundle) app.setAsDefaultProtocolClient('shortcuts-example')
updater.createShortcuts({ name: 'Shortcuts Example', icon: 'icon.png', schemes: ['shortcuts-example'] })

// @linux once it has run, try: xdg-open shortcuts-example://hello (on WSL: gio open, as xdg-open hands links to Windows)
if (process.platform === 'linux') {
  app.setAsDefaultProtocolClient('shortcuts-example') // after createShortcuts(), which names the menu entry that links open
  const url = process.argv.find(arg => arg.startsWith('shortcuts-example://'))
  if (url) app.whenReady().then(() => dialog.showMessageBox({ message: `Opened by ${url}` }))
}

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 640, height: 240, icon: join(import.meta.dirname, 'icon.png') })
  win.loadURL(`data:text/html,${encodeURIComponent(`<body style="font: 14px system-ui; padding: 0 16px">
    <p>Launch mode: <b>${updater.launchMode}</b></p>
    <p>In its own bundle (macOS): <b>${updater.inBundle}</b></p>
    <p>userData: <code>${app.getPath('userData')}</code></p>`)}`)
})
