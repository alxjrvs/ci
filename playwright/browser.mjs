// @ts-check

/**
 * Starting Chromium for a script (shot, gallery, an og:image render), the
 * same way on a laptop, in CI and in a cloud sandbox. Node >= 20;
 * `@playwright/test` is the caller's (a peer), imported only on launch.
 *
 * The browser is `SHOT_CHROME_PATH` when set; else the pinned Playwright's
 * own; else the cloud image's (`/opt/pw-browsers/chromium`), so a sandbox
 * with an older preinstalled Chromium still works without
 * `playwright install`.
 */

import { existsSync } from 'node:fs'

/** The Chromium a Claude cloud sandbox ships with. */
export const FALLBACK_CHROME = '/opt/pw-browsers/chromium'

/**
 * The executable to pass Playwright, or undefined for its own.
 * @param {string} own Playwright's own executable path
 * @param {{ env?: Record<string, string | undefined>, exists?: (path: string) => boolean }} [deps]
 */
export function chromeExecutable(own, { env = process.env, exists = existsSync } = {}) {
  if (env.SHOT_CHROME_PATH) return env.SHOT_CHROME_PATH
  if (exists(own)) return undefined
  return exists(FALLBACK_CHROME) ? FALLBACK_CHROME : undefined
}

/**
 * Runs in a page before its scripts: a sandbox without netlink makes
 * Chromium report itself offline, and an app then waits on nothing.
 */
export const FORCE_ONLINE = `Object.defineProperty(Navigator.prototype, 'onLine', { get: () => true })`

/**
 * Scrolls a page through, a viewport at a time, then back to the top: a
 * full-page screenshot never scrolls, so `loading="lazy"` images below the
 * fold would come out blank. It follows the page as it grows; a page still
 * growing after 15 seconds (an infinite feed) is cut short there. Resolves
 * true when it was cut short.
 */
export const SCROLL_THROUGH = `(async () => {
  const step = Math.max(200, Math.floor(window.innerHeight * 0.8))
  const start = document.documentElement.scrollHeight
  const deadline = Date.now() + 15000
  let cut = false
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    if (Date.now() > deadline && document.documentElement.scrollHeight > start) {
      cut = true
      break
    }
    window.scrollTo(0, y)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  window.scrollTo(0, 0)
  return cut
})()`

/** Waits (five seconds at most) for every image to load or fail, and decode. */
export const IMAGES_DECODED = `Promise.race([
  Promise.all(Array.from(document.images, (img) => (img.complete ? undefined : img.decode().catch(() => undefined)))),
  new Promise((resolve) => setTimeout(resolve, 5000)),
])`

/** Requests that may never finish, which a quiet network can't wait for. */
const ENDLESS = new Set(['media', 'eventsource', 'websocket', 'ping'])

/**
 * Runs `action`, then resolves once every request it set off has finished
 * and none has started for `idle` ms, or after `timeout` ms with a warning.
 * Streams and beacons (media, EventSource, WebSocket, ping) don't count:
 * they may never report an end.
 * `waitForLoadState('networkidle')` can't do this: a page that already
 * reached networkidle resolves it at once.
 * @param {import('@playwright/test').Page} page
 * @param {() => Promise<unknown>} action
 * @param {{ idle?: number, timeout?: number, log?: (line: string) => void }} [options]
 */
export async function settleAfter(page, action, { idle = 500, timeout = 15_000, log = console.error } = {}) {
  /** @type {Set<import('@playwright/test').Request>} */
  const open = new Set()
  let last = Date.now()
  const started = (/** @type {import('@playwright/test').Request} */ request) => {
    if (ENDLESS.has(request.resourceType())) return
    open.add(request)
    last = Date.now()
  }
  const ended = (/** @type {import('@playwright/test').Request} */ request) => {
    if (open.delete(request)) last = Date.now()
  }
  page.on('request', started)
  page.on('requestfinished', ended)
  page.on('requestfailed', ended)
  try {
    await action()
    const deadline = Date.now() + timeout
    while (open.size > 0 || Date.now() - last < idle) {
      if (Date.now() >= deadline) {
        log(`[shot] ${open.size} request(s) still open after ${timeout / 1000}s, shooting anyway: ${[...open].map((r) => r.url()).slice(0, 3).join(', ')}`)
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
  } finally {
    page.off('request', started)
    page.off('requestfinished', ended)
    page.off('requestfailed', ended)
  }
}

/**
 * Launches Chromium with `options`, choosing the executable as `chromeExecutable` does.
 * @param {import('@playwright/test').LaunchOptions} [options]
 */
export async function launchBrowser(options = {}) {
  const { chromium } = await import('@playwright/test')
  return chromium.launch({ ...options, executablePath: chromeExecutable(chromium.executablePath()) })
}

/**
 * Loads `url` and readies it for a full-page capture: fonts, lazy images, a frame.
 * @param {import('@playwright/test').Page} page
 * @param {string} url
 * @param {{ timeout?: number }} [options]
 */
export async function loadForShot(page, url, { timeout = 60_000 } = {}) {
  await page.addInitScript(FORCE_ONLINE)
  const response = await page.goto(url, { waitUntil: 'networkidle', timeout })
  await page.evaluate('document.fonts.ready')
  await settleAfter(page, async () => {
    if (await page.evaluate(SCROLL_THROUGH)) console.error(`[shot] ${url} kept growing as it scrolled: scrolled 15s of it`)
  })
  await page.evaluate(IMAGES_DECODED)
  return response
}
