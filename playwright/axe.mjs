// @ts-check

/**
 * axe-core over a page, the WCAG 2.2 AA way every site's accessibility specs
 * run it. Node >= 20; `@playwright/test` and `axe-core` are the caller's
 * (peers), and axe is injected from the local install, so a scan needs no
 * network.
 *
 *   const lines = await axeScan(page)            // [] when clean
 *   const { results, violations } = await scanPages({ browser, baseURL, pages: ['/', '/about/'] })
 *   expect(violations).toEqual([])
 *
 * `scanPages` opens every page at a desktop and again as a Pixel 7 (a phone
 * lays a page out differently), waits for `settled` (default: the load event,
 * no DOM-changing request in flight, two frames), and reports one line per
 * violation. A scan that throws is a line too: it never reads as clean.
 */

import { createRequire } from 'node:module'
import { join } from 'node:path'

/** WCAG 2.0, 2.1 and 2.2 A/AA, and best practice: 2.2's AA adds target size (2.5.8). */
export const AXE_TAGS = Object.freeze(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])

/** axe-core's script: the caller's install first, then one beside this package. */
export function axePath(cwd = process.cwd()) {
  for (const from of [join(cwd, 'package.json'), import.meta.url]) {
    try {
      return createRequire(from).resolve('axe-core/axe.min.js')
    } catch {
      // Try the next.
    }
  }
  throw new Error('axe-core is not installed: add it as a dev dependency (bun add -d axe-core)')
}

/**
 * Runs axe over the page as it stands, injecting it first when absent.
 * @param {import('@playwright/test').Page} page
 * @param {{ tags?: readonly string[], exclude?: readonly string[] }} [options]
 * @returns {Promise<import('./axe').AxeViolation[]>}
 */
export async function axeViolations(page, { tags = AXE_TAGS, exclude = [] } = {}) {
  if (!(await page.evaluate(() => 'axe' in globalThis))) await page.addScriptTag({ path: axePath() })
  return await page.evaluate(
    async ([runOnly, skip]) => {
      // @ts-expect-error axe is the injected global
      const { violations } = await globalThis.axe.run({ exclude: skip.map((s) => [s]) }, { runOnly })
      return violations.map((/** @type {any} */ v) => ({
        id: v.id,
        impact: v.impact,
        description: v.description,
        helpUrl: v.helpUrl,
        nodes: v.nodes.slice(0, 5).map((/** @type {any} */ n) => ({
          html: String(n.html).slice(0, 200),
          target: n.target,
          failureSummary: n.failureSummary,
        })),
      }))
    },
    [[...tags], [...exclude]]
  )
}

/**
 * One line per violation: its id and the nodes it names.
 * @param {import('@playwright/test').Page} page
 * @param {{ tags?: readonly string[], exclude?: readonly string[] }} [options]
 */
export async function axeScan(page, options) {
  return (await axeViolations(page, options)).map((v) => `${v.id} (${v.nodes.map((n) => n.target.join(' ')).join(', ')})`)
}

/** Resource types whose response can still change the DOM. */
const DOM_INPUTS = new Set(['document', 'script', 'stylesheet', 'fetch', 'xhr'])

/**
 * @param {import('./axe').ScanOptions} options
 * @returns {Promise<{ results: import('./axe').PageResult[], violations: string[] }>}
 */
export async function scanPages({ browser, baseURL, pages, devices: emulations, settled, storageState, tags, exclude, timeout = 15_000 }) {
  const all = emulations ?? (await defaultEmulations())
  /** @type {import('./axe').PageResult[]} */
  const results = []
  for (const [device, emulation] of Object.entries(all)) {
    const context = await browser.newContext({ ...emulation, baseURL, storageState, serviceWorkers: 'block', bypassCSP: true })
    const page = await context.newPage()
    /** @type {Set<unknown>} */
    const inFlight = new Set()
    page.on('request', (r) => DOM_INPUTS.has(r.resourceType()) && inFlight.add(r))
    page.on('requestfinished', (r) => inFlight.delete(r))
    page.on('requestfailed', (r) => inFlight.delete(r))
    for (const path of pages) {
      inFlight.clear()
      try {
        await page.goto(path, { waitUntil: 'load', timeout })
        // Half the budget for requests to land (a long-poll never does), the rest for `settled`.
        const idle = Date.now() + timeout / 2
        while (inFlight.size > 0 && Date.now() < idle) await page.waitForTimeout(25)
        if (settled) await settled(page, { timeout: timeout / 2 })
        await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(undefined)))))
        results.push({ page: path, device, ok: true, details: await axeViolations(page, { tags, exclude }) })
      } catch (error) {
        results.push({ page: path, device, ok: false, error: String(error), details: [] })
      }
    }
    await context.close()
  }
  return { results, violations: violationLines(results) }
}

/**
 * @param {readonly import('./axe').PageResult[]} results
 * @returns {string[]}
 */
export function violationLines(results) {
  return results.flatMap((r) =>
    r.ok ? r.details.map((v) => `${r.page} (${r.device}): ${v.id}`) : [`${r.page} (${r.device}): the scan itself failed: ${r.error}`]
  )
}

/** A 1280×900 desktop and a Pixel 7. */
export async function defaultEmulations() {
  const { devices } = await import('@playwright/test')
  const { defaultBrowserType: _browser, ...pixel } = devices['Pixel 7']
  return { desktop: { viewport: { width: 1280, height: 900 } }, 'Pixel 7': pixel }
}
