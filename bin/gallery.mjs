#!/usr/bin/env node
// @ts-check

/**
 * gallery.mjs: a screenshot gallery of a site, every listed page at a desktop
 * (1440×900) and a phone (390×844), written as `index.html` beside the PNGs,
 * for a reviewer to scroll through a PR's look in one place. Node >= 20;
 * `@playwright/test` is the caller's (a peer).
 *
 *   gallery --pages <file.json> [--base <origin>] [--out <dir>] [--serve "<command>"] [--title <text>] [--sha <sha>]
 *
 * `--pages` lists the sections and their pages:
 * `[{ "title": "Reference", "pages": [{ "path": "/", "label": "Home" }] }]`.
 * `--base` and `--serve` work as in shot (default `$SHOT_BASE`, else
 * http://localhost:4321). `--out` defaults to `.gallery/`. A page that fails
 * is listed at the top of the gallery and the run exits 1; every other page is
 * still shot. Exit 2 is usage.
 */

import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launchBrowser, loadForShot } from '../playwright/browser.mjs'
import { ensureServer } from '../playwright/serve.mjs'

export const VIEWS = Object.freeze([
  Object.freeze({ key: 'desk', width: 1440, height: 900 }),
  Object.freeze({ key: 'phone', width: 390, height: 844 }),
])

const USAGE = 'usage: gallery --pages <file.json> [--base <origin>] [--out <dir>] [--serve "<command>"] [--title <text>] [--sha <sha>]'

/**
 * @param {readonly string[]} argv
 * @param {Record<string, string | undefined>} [env]
 */
export function parseGalleryArgs(argv, env = process.env) {
  /** @type {Record<string, string>} */
  const values = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? ''
    const eq = arg.indexOf('=')
    const flag = eq > 0 ? arg.slice(0, eq) : arg
    if (!['--pages', '--base', '--out', '--serve', '--title', '--sha'].includes(flag)) throw new Error(`unknown argument ${arg}\n${USAGE}`)
    const v = eq > 0 ? arg.slice(eq + 1) : argv[++i]
    if (!v) throw new Error(`${flag} needs a value\n${USAGE}`)
    values[flag.slice(2)] = v
  }
  if (!values.pages) throw new Error(`--pages is required\n${USAGE}`)
  return {
    pages: resolve(values.pages),
    base: (values.base ?? env.SHOT_BASE ?? 'http://localhost:4321').replace(/\/+$/, ''),
    out: resolve(values.out ?? '.gallery'),
    serve: values.serve,
    title: values.title ?? 'Screenshot gallery',
    sha: values.sha ?? 'local',
  }
}

/**
 * The sections in a pages file, checked.
 * @param {unknown} json
 * @returns {import('./gallery').GallerySection[]}
 */
export function readSections(json) {
  if (!Array.isArray(json)) throw new Error('the pages file is a list of { title, pages } sections')
  /** @type {Map<string, string>} */
  const slugs = new Map()
  return json.map((section, i) => {
    if (!section || typeof section.title !== 'string' || !Array.isArray(section.pages))
      throw new Error(`section ${i + 1} needs a title and a pages list`)
    return {
      title: section.title,
      pages: section.pages.map((/** @type {any} */ page, j) => {
        if (!page || typeof page.path !== 'string' || !page.path.startsWith('/'))
          throw new Error(`${section.title} page ${j + 1} needs a path starting with /`)
        // Two paths with one slug would share a PNG, and one would show the other's page.
        const twin = slugs.get(slugOf(page.path))
        if (twin !== undefined && twin !== page.path) throw new Error(`${page.path} and ${twin} share the file name ${slugOf(page.path)}: list one`)
        slugs.set(slugOf(page.path), page.path)
        return { path: page.path, label: typeof page.label === 'string' ? page.label : page.path }
      }),
    }
  })
}

/** A page path as a file-name slug. */
export const slugOf = (/** @type {string} */ path) => path.replace(/[^A-Za-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'home'

const escape = (/** @type {string} */ text) =>
  text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c)

/**
 * The gallery page: failures first, then each section's pages, desktop beside phone.
 * @param {{ title: string, sha: string, base: string, sections: import('./gallery').GallerySection[], failed: { path: string, error: string }[] }} gallery
 */
export function renderGallery({ title, sha, base, sections, failed }) {
  const failures = failed.length
    ? `<section class="failed"><h2>${failed.length} page${failed.length === 1 ? '' : 's'} failed</h2><ul>${failed
        .map((f) => `<li><code>${escape(f.path)}</code>: ${escape(f.error)}</li>`)
        .join('')}</ul></section>`
    : ''
  const body = sections
    .map(
      (s) =>
        `<section><h2>${escape(s.title)}</h2>${s.pages
          .map((p) => {
            // A failed page shows no picture: an older run's PNG may still sit in the folder.
            const views = failed.some((f) => f.path === p.path)
              ? '<p>Not shot: listed above.</p>'
              : VIEWS.map(
                  (v) => `<a href="${slugOf(p.path)}-${v.key}.png"><img loading="lazy" alt="${escape(`${p.label}, ${v.key}`)}" src="${slugOf(p.path)}-${v.key}.png" width="${v.width}"></a>`
                ).join('')
            return `<article><h3><a href="${escape(base + p.path)}">${escape(p.label)}</a> <code>${escape(p.path)}</code></h3><div class="views">${views}</div></article>`
          })
          .join('')}</section>`
    )
    .join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(title)}</title><style>
body{font:15px/1.4 system-ui,sans-serif;margin:0 auto;padding:1rem;max-width:110rem;background:#f4f4f2;color:#1c1c1c}
h1{margin:0 0 .25rem}h2{margin:2rem 0 .5rem;border-bottom:1px solid #ccc}h3{font-size:1rem;margin:1rem 0 .5rem}code{color:#555;font-size:.85em}
.views{display:flex;gap:1rem;align-items:flex-start}.views a:first-child{flex:4}.views a:last-child{flex:1}.views img{width:100%;height:auto;border:1px solid #ccc;background:#fff}
.failed{background:#fde8e8;padding:.5rem 1rem;border:1px solid #c33}
</style></head><body><h1>${escape(title)}</h1><p>Commit <code>${escape(sha)}</code> on <code>${escape(base)}</code></p>${failures}${body}</body></html>\n`
}

/** @param {readonly string[]} argv */
export async function main(argv = process.argv.slice(2)) {
  let args
  let sections
  try {
    args = parseGalleryArgs(argv)
    sections = readSections(JSON.parse(readFileSync(args.pages, 'utf8')))
  } catch (error) {
    console.error(/** @type {Error} */ (error).message)
    return 2
  }
  mkdirSync(args.out, { recursive: true })
  /** @type {{ path: string, error: string }[]} */
  const failed = []
  const stop = await ensureServer(args.base, args.serve)
  try {
    const browser = await launchBrowser()
    try {
      for (const view of VIEWS) {
        const page = await browser.newPage({ viewport: { width: view.width, height: view.height } })
        for (const { path } of sections.flatMap((s) => s.pages)) {
          try {
            const response = await loadForShot(page, args.base + path)
            if (response && !response.ok()) throw new Error(`answered ${response.status()}`)
            await page.screenshot({ path: join(args.out, `${slugOf(path)}-${view.key}.png`), fullPage: true })
          } catch (error) {
            if (!failed.some((f) => f.path === path)) failed.push({ path, error: error instanceof Error ? error.message.split('\n')[0] ?? '' : String(error) })
          }
        }
        await page.close()
      }
    } finally {
      await browser.close()
    }
  } finally {
    stop()
  }
  const index = join(args.out, 'index.html')
  writeFileSync(index, renderGallery({ title: args.title, sha: args.sha, base: args.base, sections, failed }))
  console.log(index)
  for (const f of failed) console.error(`[gallery] ${f.path}: ${f.error}`)
  return failed.length ? 1 : 0
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(`[gallery] ${error instanceof Error ? error.message : error}`)
      process.exit(1)
    }
  )
}
