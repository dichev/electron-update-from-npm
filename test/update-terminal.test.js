// An update @linux runs in a terminal of its own, so its progress shows. These tests pin which terminal is picked, how the update's
// command is handed to it, and that the app learns whether the update really started there, so it never runs twice.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'

const spawn = vi.hoisted(() => vi.fn())
vi.mock('node:child_process', () => ({ spawn }))
// The waiting takes no time here
vi.mock('node:timers/promises', () => ({ setTimeout: () => new Promise(setImmediate) }))

import { startInTerminal, takeClaim } from '../src/linux/update-terminal.js'

let bin
const install = (...names) => names.forEach(name => fs.writeFileSync(join(bin, name), ''))
const claimOf = args => args[args.indexOf('--claim') + 1]

// What the next terminal does once spawned, given its process and the claim handed to the script
const onSpawn = act => spawn.mockImplementation((terminal, args) => {
  const child = new EventEmitter()
  setImmediate(() => act(child, claimOf(args)))
  return child
})

beforeEach(() => {
  vi.clearAllMocks()
  bin = fs.mkdtempSync(join(tmpdir(), 'terminals-'))
  vi.stubEnv('PATH', ['/nowhere', bin].join(delimiter))
  onSpawn((child, claim) => takeClaim(claim)) // the script starts
})

afterEach(() => {
  vi.unstubAllEnvs()
  fs.rmSync(bin, { recursive: true, force: true })
})

describe('startInTerminal', () => {
  it('runs the command in the first terminal on the PATH, after what that takes a command after', async () => {
    install('xterm', 'konsole')
    expect(await startInTerminal('node', ['update.js', 'my-app'], { detached: true })).toBe(true)
    expect(spawn).toHaveBeenCalledExactlyOnceWith('konsole', ['-e', 'node', 'update.js', 'my-app', '--claim', expect.any(String)], { detached: true })
  })

  it('tells when there is no terminal', async () => {
    expect(await startInTerminal('node', ['update.js'])).toBe(false)
    expect(spawn).not.toHaveBeenCalled()
  })

  it('waits for the script when the terminal only hands over to its running server, and exits', async () => {
    install('gnome-terminal')
    onSpawn((child, claim) => {
      child.emit('exit', 0)
      setImmediate(() => takeClaim(claim))
    })
    expect(await startInTerminal('node', ['update.js'])).toBe(true)
  })

  it('tells when the terminal opens nothing, and leaves the script nothing to claim if it runs after all', async () => {
    install('xterm')
    onSpawn(child => child.emit('exit', 1))
    expect(await startInTerminal('node', ['update.js'])).toBe(false)
    expect(takeClaim(claimOf(spawn.mock.calls[0][1]))).toBe(false)
  })
})
