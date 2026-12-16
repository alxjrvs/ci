// @ts-check

/**
 * The Playwright preset every site's `playwright.config.ts` starts from, so
 * the suites agree on what a spec file is, how CI treats a flake and which
 * devices run. Node >= 20; `@playwright/test` is the caller's (a peer).
 *
 *   import { defineConfig } from '@playwright/test'
 *   import { sitePreset } from 'jrvs-works-ci/playwright'
 *   export default defineConfig(sitePreset({ port: 4399, dev: 'bunx astro dev --port 4399', ci: 'bunx wrangler dev --port 4399' }))
 *
 * - Specs are `e2e/*.e2e.ts`, so `bun test` (which finds `.test.ts` and
 *   `.spec.ts`) never runs them.
 * - In CI a test that passes only on a retry fails the run
 *   (`failOnFlakyTests`): retries record a trace, they never hide a flake.
 * - Service workers are blocked (one activating mid-navigation aborts a
 *   `goto`; opt back in per spec) and the page's CSP is bypassed (the axe
 *   script is injected; a CSP is asserted elsewhere).
 * - `desktop` runs every spec; `phone` (a Pixel 7) runs `phone` (default:
 *   every spec; a RegExp narrows it).
 * - `E2E_BASE_URL` runs the specs against a deployed origin and boots nothing.
 * - Anything the preset sets, `overrides` replaces (`use` is merged a key deep).
 */

import { devices } from '@playwright/test'

/** The widths the shots and the layout checks share: a phone, a column and a desktop page. */
export const VIEWPORTS = Object.freeze({
  phone: Object.freeze({ width: 390, height: 844 }),
  column: Object.freeze({ width: 480, height: 800 }),
  page: Object.freeze({ width: 1440, height: 900 }),
})

/**
 * @param {import('./config').SitePresetOptions} options
 * @returns {import('@playwright/test').PlaywrightTestConfig}
 */
export function sitePreset({ port, dev, ci: ciCommand, ready = '/', phone = true, env = process.env, overrides = {} }) {
  const ci = Boolean(env.CI)
  const external = env.E2E_BASE_URL
  const url = `http://localhost:${port}`
  const { use: useOverrides, ...rest } = overrides
  /** @type {import('@playwright/test').PlaywrightTestConfig['projects']} */
  const projects = [{ name: 'desktop', use: { ...devices['Desktop Chrome'] } }]
  if (phone !== false)
    projects.push({
      name: 'phone',
      use: { ...devices['Pixel 7'] },
      ...(phone instanceof RegExp ? { testMatch: phone } : {}),
    })
  return {
    testDir: './e2e',
    outputDir: './test-results',
    testMatch: /.*\.e2e\.ts$/,
    timeout: 60_000,
    expect: { timeout: external ? 20_000 : 15_000 },
    fullyParallel: true,
    forbidOnly: ci,
    retries: ci ? 1 : 0,
    failOnFlakyTests: ci,
    workers: ci ? 2 : undefined,
    reporter: ci ? [['github'], ['list']] : 'list',
    use: {
      baseURL: external ?? url,
      trace: 'on-first-retry',
      screenshot: 'only-on-failure',
      serviceWorkers: 'block',
      bypassCSP: true,
      ...useOverrides,
    },
    projects,
    webServer: external
      ? undefined
      : {
          command: ci ? ciCommand : dev,
          url: new URL(ready, url).href,
          reuseExistingServer: !ci,
          timeout: 240_000,
          stdout: 'ignore',
          stderr: 'pipe',
        },
    ...rest,
  }
}
