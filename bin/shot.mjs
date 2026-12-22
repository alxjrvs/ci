#!/usr/bin/env node
// @ts-check

/**
 * shot.mjs: a full-page screenshot of one page, for an agent with no browser
 * preview. Node >= 20; `@playwright/test` is the caller's (a peer).
 *
 *   shot </path|url> [--base <origin>] [--width phone|column|page] [--out <dir>] [--serve "<command>"]
 *
 * A `/path` is loaded on `--base` (default `$SHOT_BASE`, else
 * http://localhost:4321). When nothing answers there, `--serve` starts that
 * command for the shot and stops it after; without it, shot says to start
 * the dev server. A site names both once in its script:
 * `"shot": "shot --base http://localhost:4399 --serve 'bunx astro dev --port 4399'"`.
 *
 * `--width` is a preset width (`VIEWPORTS`: phone 390, column 480, page 1440,
 * the default) or a number. The page is scrolled through first so lazy images
 * load. The PNG goes to `--out` (default `.shots/`, keep it gitignored) and
 * its path is printed for the agent to read. Exit codes: 0 shot, 1 the shot
 * failed, 2 usage.
 */

import { mkdirSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser, loadForShot } from '../playwright/browser.mjs'
import { ensureServer } from '../playwright/serve.mjs'

export const WIDTHS = Object.freeze({ phone: 390, column: 480, page: 1440 })

const USAGE = 'usage: shot </path|url> [--base <origin>] [--width phone|column|page|<px>] [--out <dir>] [--serve "<command>"]'

/**
 * @param {readonly string[]} argv
 * @param {Record<string, string | undefined>} [env]
 */
export function parseArgs(argv, env = process.env) {
  /** @type {string | undefined} */
  let target
  let base = env.SHOT_BASE || 'http://localhost:4321'
  let width = WIDTHS.page
  let widthName = 'page'
  let out = '.shots'
  /** @type {string | undefined} */
  let serve
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? ''
    const [flag, inline] = arg.startsWith('--') ? [arg.split('=', 1)[0], arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : undefined] : [arg]
    const value = () => {
      const v = inline ?? argv[++i]
      if (!v) throw new Error(`${flag} needs a value\n${USAGE}`)
      return v
    }
    if (flag === '--base') base = value()
    else if (flag === '--out') out = value()
    else if (flag === '--serve') serve = value()
    else if (flag === '--width') {
      const w = value()
      if (Object.hasOwn(WIDTHS, w)) width = WIDTHS[/** @type {keyof typeof WIDTHS} */ (w)]
      else if (/^\d+$/.test(w) && Number(w) >= 200) width = Number(w)
      else throw new Error(`--width must be phone, column, page or a width in px, not "${w}"\n${USAGE}`)
      widthName = w
    } else if (arg.startsWith('--')) throw new Error(`unknown flag ${arg}\n${USAGE}`)
    else if (target === undefined) target = arg
    else throw new Error(`one target only, got "${target}" and "${arg}"\n${USAGE}`)
  }
  if (!target) throw new Error(USAGE)
  if (!target.startsWith('/') && !/^https?:\/\//.test(target)) throw new Error(`a target is /path or a URL, not "${target}"\n${USAGE}`)
  // A /path goes on the end of --base, prefix and all, the way gallery joins them.
  const url = target.startsWith('/') ? new URL(base.replace(/\/+$/, '') + target).href : new URL(target).href
  return { target, url, origin: new URL(url).origin, width, widthName, out: resolve(out), serve }
}

/** `<target>-<width>.png`, the target reduced to a safe file name. */
export function fileName(/** @type {{ target: string, widthName: string }} */ { target, widthName }) {
  const path = /^https?:\/\//.test(target) ? new URL(target).pathname : target
  const slug = path.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'home'
  return `${slug}-${widthName}.png`
}

/** @param {readonly string[]} argv */
export async function main(argv = process.argv.slice(2)) {
  let args
  try {
    args = parseArgs(argv)
  } catch (error) {
    console.error(/** @type {Error} */ (error).message)
    return 2
  }
  const stop = await ensureServer(args.origin, args.serve)
  try {
    const browser = await launchBrowser()
    try {
      const page = await browser.newPage({ viewport: { width: args.width, height: 800 } })
      const response = await loadForShot(page, args.url)
      if (response && !response.ok()) console.error(`[shot] warning: ${args.url} answered ${response.status()}`)
      mkdirSync(args.out, { recursive: true })
      const file = join(args.out, fileName(args))
      await page.screenshot({ path: file, fullPage: true })
      console.log(file)
    } finally {
      await browser.close()
    }
  } finally {
    stop()
  }
  return 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`[shot] ${error instanceof Error ? error.message : error}`)
      process.exit(1)
    }
  )
}
