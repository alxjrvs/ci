// @ts-check

/**
 * Reuse the site's dev server when one answers, or start one for the length
 * of a script (shot, gallery) and stop it after. Node >= 20, zero dependencies.
 */

import { spawn } from 'node:child_process'

/** @param {string} url */
export async function answers(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2000) })
    await response.body?.cancel()
    return true
  } catch {
    return false
  }
}

/**
 * Resolves once `base` answers, starting `command` (a shell line) when it
 * does not. Returns the function that stops what it started.
 * @param {string} base
 * @param {string | undefined} command
 * @param {{ timeout?: number, log?: (line: string) => void }} [options]
 * @returns {Promise<() => void>}
 */
export async function ensureServer(base, command, { timeout = 120_000, log = console.error } = {}) {
  if (await answers(base)) {
    log(`[serve] reusing the server on ${base}`)
    return () => {}
  }
  if (!command) throw new Error(`nothing answers on ${base}: start the dev server, or pass --serve "<command>"`)
  log(`[serve] starting ${command}`)
  const child = spawn(command, { shell: true, detached: true, stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  child.stderr?.on('data', (chunk) => {
    stderr = (stderr + chunk).slice(-4000)
  })
  // The server runs in its own process group, so Ctrl-C or a cancelled job
  // never reaches it: stop it when this process is told to stop, or exits.
  const signals = /** @type {const} */ (['SIGINT', 'SIGTERM', 'SIGHUP'])
  const onSignal = (/** @type {NodeJS.Signals} */ signal) => {
    stop()
    // Nobody else handles it: die of the signal, as without this handler.
    if (process.listenerCount(signal) === 0) process.kill(process.pid, signal)
  }
  const stop = () => {
    for (const signal of signals) process.off(signal, onSignal)
    process.off('exit', stop)
    try {
      if (child.pid) process.kill(-child.pid, 'SIGTERM')
    } catch {
      child.kill()
    }
  }
  for (const signal of signals) process.once(signal, onSignal)
  process.once('exit', stop)
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null)
      throw new Error(`the server exited (${child.exitCode ?? child.signalCode}) before answering:\n${stderr}`)
    if (await answers(base)) return stop
    await new Promise((done) => setTimeout(done, 500))
  }
  stop()
  throw new Error(`nothing answered on ${base} within ${timeout / 1000}s`)
}
