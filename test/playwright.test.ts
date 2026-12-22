import { describe, expect, mock, test } from 'bun:test'
import { join } from 'node:path'

// The repo installs nothing: stand in for the two devices the preset reads.
mock.module('@playwright/test', () => ({
  devices: {
    'Desktop Chrome': { viewport: { width: 1280, height: 720 }, defaultBrowserType: 'chromium' },
    'Pixel 7': { viewport: { width: 412, height: 839 }, isMobile: true, defaultBrowserType: 'chromium' },
  },
}))

const { sitePreset, VIEWPORTS } = await import('../playwright/config.mjs')
const { violationLines } = await import('../playwright/axe.mjs')
const { chromeExecutable, FALLBACK_CHROME } = await import('../playwright/browser.mjs')
const { fileName, parseArgs } = await import('../bin/shot.mjs')
const { parseGalleryArgs, readSections, renderGallery, slugOf } = await import('../bin/gallery.mjs')

const base = { port: 4399, dev: 'astro dev', ci: 'wrangler dev' }

describe('sitePreset', () => {
  test('locally: the dev server, reused, no retries', () => {
    const config = sitePreset({ ...base, env: {} })
    expect(config.webServer).toMatchObject({ command: 'astro dev', url: 'http://localhost:4399/', reuseExistingServer: true })
    expect(config.retries).toBe(0)
    expect(config.failOnFlakyTests).toBe(false)
    expect(config.use).toMatchObject({ baseURL: 'http://localhost:4399', serviceWorkers: 'block', bypassCSP: true })
    expect(config.projects?.map((p) => p.name)).toEqual(['desktop', 'phone'])
  })

  test('in CI: the built site, a flake fails the run', () => {
    const config = sitePreset({ ...base, ready: '/build/', env: { CI: '1' } })
    expect(config.webServer).toMatchObject({ command: 'wrangler dev', url: 'http://localhost:4399/build/', reuseExistingServer: false })
    expect(config.retries).toBe(1)
    expect(config.failOnFlakyTests).toBe(true)
    expect(config.forbidOnly).toBe(true)
  })

  test('E2E_BASE_URL boots nothing and widens the budget', () => {
    const config = sitePreset({ ...base, env: { E2E_BASE_URL: 'https://example.com' } })
    expect(config.webServer).toBeUndefined()
    expect(config.use?.baseURL).toBe('https://example.com')
    expect(config.expect?.timeout).toBe(20_000)
  })

  test('the phone runs every spec, a pattern, or none', () => {
    expect(sitePreset({ ...base, env: {}, phone: /smoke/ }).projects?.[1]?.testMatch).toEqual(/smoke/)
    expect(sitePreset({ ...base, env: {}, phone: false }).projects?.map((p) => p.name)).toEqual(['desktop'])
  })

  test('overrides replace, use merges a key deep', () => {
    const config = sitePreset({ ...base, env: {}, overrides: { retries: 2, use: { trace: 'off' } } })
    expect(config.retries).toBe(2)
    expect(config.use).toMatchObject({ trace: 'off', bypassCSP: true })
  })

  test('the shared widths', () => {
    expect(VIEWPORTS.phone.width).toBe(390)
    expect(VIEWPORTS.page.width).toBe(1440)
  })
})

describe('axe', () => {
  test('a failed scan is a violation, never clean', () => {
    const lines = violationLines([
      { page: '/', device: 'desktop', ok: true, details: [{ id: 'color-contrast', impact: 'serious', description: '', helpUrl: '', nodes: [] }] },
      { page: '/a/', device: 'Pixel 7', ok: false, error: 'timeout', details: [] },
      { page: '/b/', device: 'desktop', ok: true, details: [] },
    ])
    expect(lines).toEqual(['/ (desktop): color-contrast', '/a/ (Pixel 7): the scan itself failed: timeout'])
  })
})

describe('chromeExecutable', () => {
  test('override, own, sandbox fallback, else Playwright’s default', () => {
    expect(chromeExecutable('/own', { env: { SHOT_CHROME_PATH: '/x' }, exists: () => false })).toBe('/x')
    expect(chromeExecutable('/own', { env: {}, exists: (p) => p === '/own' })).toBeUndefined()
    expect(chromeExecutable('/own', { env: {}, exists: (p) => p === FALLBACK_CHROME })).toBe(FALLBACK_CHROME)
    expect(chromeExecutable('/own', { env: {}, exists: () => false })).toBeUndefined()
  })
})

describe('shot', () => {
  test('a path on the base, the page width by default', () => {
    const args = parseArgs(['/build/', '--base', 'http://localhost:4399'], {})
    expect(args).toMatchObject({ url: 'http://localhost:4399/build/', origin: 'http://localhost:4399', width: 1440, widthName: 'page' })
    expect(fileName(args)).toBe('build-page.png')
  })

  test('a /path keeps the base path, as gallery does', () => {
    expect(parseArgs(['/intro/', '--base', 'http://localhost:4321/docs'], {}).url).toBe('http://localhost:4321/docs/intro/')
    expect(parseArgs(['/intro/', '--base', 'http://localhost:4321/docs/'], {}).url).toBe('http://localhost:4321/docs/intro/')
    expect(parseArgs(['https://e.com/a', '--base', 'http://localhost:4321/docs'], {}).url).toBe('https://e.com/a')
  })

  test('SHOT_BASE, named and numeric widths, inline values', () => {
    expect(parseArgs(['/', '--width=phone'], { SHOT_BASE: 'http://x:1' })).toMatchObject({ url: 'http://x:1/', width: 390 })
    expect(parseArgs(['/', '--width', '800'], {}).width).toBe(800)
    expect(parseArgs(['/', '--serve', 'bunx astro dev --port 1'], {}).serve).toBe('bunx astro dev --port 1')
    expect(fileName(parseArgs(['https://e.com/a/b/', '--width', 'column'], {}))).toBe('a-b-column.png')
  })

  test('refuses what it cannot shoot', () => {
    expect(() => parseArgs([], {})).toThrow('usage')
    expect(() => parseArgs(['home'], {})).toThrow('/path or a URL')
    expect(() => parseArgs(['/', '--width', 'wide'], {})).toThrow('--width')
    expect(() => parseArgs(['/', '/b'], {})).toThrow('one target only')
    expect(() => parseArgs(['/', '--dark'], {})).toThrow('unknown flag')
  })
})

describe('gallery', () => {
  test('args', () => {
    const args = parseGalleryArgs(['--pages', 'p.json', '--base=http://h:1/'], {})
    expect(args).toMatchObject({ base: 'http://h:1', pages: join(process.cwd(), 'p.json'), sha: 'local' })
    expect(() => parseGalleryArgs([], {})).toThrow('--pages is required')
    expect(() => parseGalleryArgs(['--pages'], {})).toThrow('needs a value')
  })

  test('sections are checked, labels default to the path', () => {
    expect(readSections([{ title: 'A', pages: [{ path: '/x/' }] }])).toEqual([{ title: 'A', pages: [{ path: '/x/', label: '/x/' }] }])
    expect(() => readSections({})).toThrow('list of')
    expect(() => readSections([{ title: 'A', pages: [{ path: 'x' }] }])).toThrow('starting with /')
    expect(() => readSections([{ title: 'A', pages: [{ path: '/' }, { path: '/home' }] }])).toThrow('share the file name home')
  })

  test('the page lists failures first and escapes text', () => {
    const html = renderGallery({
      title: 'A <b>',
      sha: 'abc',
      base: 'http://h',
      sections: [{ title: 'Ref', pages: [{ path: '/', label: 'Home' }] }],
      failed: [{ path: '/gone/', error: 'answered 404' }],
    })
    const withFailed = renderGallery({
      title: 't',
      sha: 's',
      base: 'http://h',
      sections: [{ title: 'Ref', pages: [{ path: '/gone/', label: 'Gone' }] }],
      failed: [{ path: '/gone/', error: 'answered 500' }],
    })
    expect(html).toContain('A &lt;b&gt;')
    expect(html.indexOf('1 page failed')).toBeLessThan(html.indexOf('<h2>Ref</h2>'))
    expect(html).toContain('src="home-desk.png"')
    expect(html).toContain('src="home-phone.png"')
    expect(slugOf('/a/b/')).toBe('a-b')
    expect(withFailed).not.toContain('gone-desk.png')
  })
})

describe('ensureServer', () => {
  test('a started server stops when the script is interrupted', async () => {
    const { spawn } = await import('node:child_process')
    const { answers } = await import('../playwright/serve.mjs')
    const port = 43000 + Math.floor(Math.random() * 1000)
    const base = `http://localhost:${port}/`
    const server = `node -e "require('http').createServer((q, s) => s.end('ok')).listen(${port})"`
    const script = `import { ensureServer } from ${JSON.stringify(join(import.meta.dir, '../playwright/serve.mjs'))}
await ensureServer(${JSON.stringify(base)}, ${JSON.stringify(server)}, { log: () => {} })
console.log('ready')
setInterval(() => {}, 1000)`
    const child = spawn(process.execPath, ['--eval', script], { stdio: ['ignore', 'pipe', 'inherit'] })
    await new Promise((ready) => child.stdout?.on('data', ready))
    expect(await answers(base)).toBe(true)
    child.kill('SIGINT')
    await new Promise((exited) => child.on('exit', exited))
    await new Promise((settle) => setTimeout(settle, 500))
    expect(await answers(base)).toBe(false)
  }, 20_000)
})
