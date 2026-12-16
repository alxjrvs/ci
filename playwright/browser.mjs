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
 * fold would come out blank.
 */
export const SCROLL_THROUGH = `(async () => {
  const step = Math.max(200, Math.floor(window.innerHeight * 0.8))
  for (let y = 0; y < document.documentElement.scrollHeight; y += step) {
    window.scrollTo(0, y)
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  window.scrollTo(0, 0)
})()`

/** Waits (five seconds at most) for every image to load or fail, and decode. */
export const IMAGES_DECODED = `Promise.race([
  Promise.all(Array.from(document.images, (img) => (img.complete ? undefined : img.decode().catch(() => undefined)))),
  new Promise((resolve) => setTimeout(resolve, 5000)),
])`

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
  await page.evaluate(SCROLL_THROUGH)
  await page.waitForLoadState('networkidle', { timeout: 30_000 })
  await page.evaluate(IMAGES_DECODED)
  return response
}
