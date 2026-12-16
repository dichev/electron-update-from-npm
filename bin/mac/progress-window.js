// @macOS: a Terminal window showing the update's output. It only follows a log, so nothing runs in it: closing it midway
// doesn't stop the update, and the reopened app isn't Terminal's, whose permissions it would otherwise get.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export class ProgressWindow {
  #dir = fs.mkdtempSync(join(tmpdir(), 'electron-update-'))
  #log = fs.openSync(join(this.#dir, 'log'), 'a')

  // What a child process writes to the window
  get stdio() {
    return ['ignore', this.#log, this.#log]
  }

  open(title) {
    // A copy, as npm may replace this package before Terminal opens the script
    const script = join(this.#dir, 'update.command')
    fs.copyFileSync(join(import.meta.dirname, 'progress-window.sh'), script)
    fs.chmodSync(script, 0o755)
    fs.writeFileSync(join(this.#dir, 'pid'), String(process.pid))
    this.write(`\x1b]0;${title}\x07`) // sets the window's title
    spawnSync('open', ['-a', 'Terminal', script])
  }

  write(text) {
    fs.writeSync(this.#log, text)
  }

  // Once this process exits the window closes itself; without this call it waits for Enter, the error readable in it
  closeOnExit() {
    fs.writeFileSync(join(this.#dir, 'succeeded'), '')
  }
}
