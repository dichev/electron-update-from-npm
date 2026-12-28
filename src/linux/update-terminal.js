// @linux: the update script run in a terminal of its own, which shows the update's progress.
// Node built-ins only, as bin/update.js imports it
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

// The user's own choice first, then the common ones, each with what it takes a command after
const TERMINALS = [
  ['xdg-terminal-exec'],
  ['x-terminal-emulator', '-e'],
  ['gnome-terminal', '--'],
  ['ptyxis', '--'],
  ['kgx', '-e'],
  ['konsole', '-e'],
  ['xfce4-terminal', '-x'],
  ['alacritty', '-e'],
  ['kitty'],
  ['foot'],
  ['xterm', '-e'],
]

// Runs the script in the first terminal on the PATH, and resolves to whether it started there. A terminal can fail to open, and
// one handing over to its running server exits at once either way, so the script itself tells, by taking the claim
export async function startInTerminal(command, args, options) {
  const dirs = (process.env.PATH ?? '').split(delimiter)
  const [terminal, ...flags] = TERMINALS.find(([name]) => dirs.some(dir => fs.existsSync(join(dir, name)))) ?? []
  if (!terminal) return false

  let claim, failed = false
  try { claim = fs.mkdtempSync(join(tmpdir(), 'electron-update-')) } catch { return false }
  spawn(terminal, [...flags, command, ...args, '--claim', claim], options)
    .on('error', () => failed = true)
    .on('exit', code => failed ||= code !== 0)
  for (let waited = 0; !failed && fs.existsSync(claim) && waited < 10_000; waited += 100) await sleep(100)
  return !takeClaim(claim) // taken here, it leaves a terminal opening late nothing to run the update a second time with
}

// The claim is a folder, which only one of them can remove
export function takeClaim(claim) {
  try { fs.rmdirSync(claim); return true } catch { return false }
}
