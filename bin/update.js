// Updates an `npm i -g` install from outside it, as Windows locks the app's running electron.exe until the app quits.
// Node built-ins only — this file sits inside the package npm is replacing.

import { spawn, spawnSync } from 'node:child_process'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import { takeClaim } from '../src/linux/update-terminal.js'
import { ProgressWindow } from '../src/macos/progress-window.js'


// ── 1. CLI, then wait for the app to exit ────────────────────────────────────

const { values, positionals: [pid, name, spec] } = parseArgs({
  allowPositionals: true,
  options: {
    'reopen':  { type: 'string' },
    'current': { type: 'string' },
    'claim':   { type: 'string' },
    'help':    { type: 'boolean', short: 'h' },
  },
})

if (values.help || !spec) {
  console.error('Usage: node update.js <pid> <package> <spec: name@version or github:owner/repo#tag> [--reopen <bin path inside the package> --current <running package dir>] [--claim <path>]')
  process.exit(1)
}

// @linux a terminal that closes or crashes must not end this script too, or the app would never reopen
if (process.platform === 'linux') process.on('SIGHUP', () => {})
// @linux the app took the claim when this terminal was slow to open, and runs the update without it
if (values.claim && !takeClaim(values.claim)) process.exit()

while (true) {
  try {
    process.kill(Number(pid), 0)
  } catch (err) {
    if (err.code !== 'EPERM') break // EPERM: alive, just not ours to signal
  }
  await sleep(200)
}


// ── 2. Update and reopen ─────────────────────────────────────────────────────

// @windows and @linux the updater started this script in a console or terminal already
const progress = process.platform === 'darwin' ? new ProgressWindow() : null
progress?.open(`Updating ${name}`)

// npm 12 fetches the app from git only when allowed. Not with `root`: npm 11 refuses it then, for a global install
const isGit = !(spec === name || spec.startsWith(`${name}@`))
progress?.write(`Updating ${name}${values.reopen ? ', it will reopen when done' : ''}. This window closes by itself.\n\n`)
const { status } = spawnSync(`npm i -g ${spec} ${isGit ? '--allow-git=all' : ''} --loglevel=http`, { shell: true, stdio: progress?.stdio ?? 'inherit' })
if (status === 0) progress?.closeOnExit()
else if (progress) progress.write(`\nThe update failed${values.reopen ? `, so ${name} reopens as it was` : ''}. Press Enter to close this window.\n`)
else await sleep(5_000) // leaves npm's error readable before the window closes

// Reopen even after a failed update: the running copy, as a failed install from npx leaves no global one
if (values.reopen) {
  const dir = status === 0 ? path.join(spawnSync('npm root -g', { shell: true, encoding: 'utf8' }).stdout.trim(), name) : values.current
  spawn(process.execPath, [path.join(dir, values.reopen)], { detached: true, stdio: 'ignore' }).unref()
}
