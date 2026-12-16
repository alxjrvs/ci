import { describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const STAMP = join(import.meta.dir, '..', 'bin', 'review-stamp.mjs')
const { adoptedAt, checkConclusion, greenBase, isCheck } = (await import(STAMP)) as typeof import('../bin/review-stamp.mjs')

function repo(): { dir: string; git: (...args: string[]) => string; stamp: (...args: string[]) => { code: number; out: string } } {
  const dir = mkdtempSync(join(tmpdir(), 'stamp-'))
  const { GITHUB_REPOSITORY: _repo, GH_TOKEN: _token, ...rest } = process.env
  const env = { ...rest, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }
  const git = (...args: string[]): string => execFileSync('git', args, { cwd: dir, env, encoding: 'utf8' }).trim()
  const stamp = (...args: string[]): { code: number; out: string } => {
    try {
      return { code: 0, out: execFileSync('node', [STAMP, ...args], { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' }) }
    } catch (error) {
      const e = error as { status: number; stdout: string; stderr: string }
      return { code: e.status, out: e.stdout + e.stderr }
    }
  }
  git('init', '-q', '-b', 'main')
  writeFileSync(join(dir, 'a.txt'), 'one\n')
  git('add', '.')
  git('commit', '-q', '-m', 'base\n\nRefs: none')
  return { dir, git, stamp }
}

describe('review-stamp', () => {
  test('a stamped pass passes; an unstamped commit fails', () => {
    const { dir, git, stamp } = repo()
    const base = git('rev-parse', 'HEAD')
    git('checkout', '-q', '-b', 'feature')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    git('commit', '-q', '-am', 'change\n\nRefs: #1')
    expect(stamp('check', base, 'HEAD').code).toBe(1)
    expect(stamp('stamp', 'pass', '--base', 'main').code).toBe(0)
    expect(stamp('check', base, 'HEAD').code).toBe(0)
  })

  test('a fail stamp, or a change after the review, fails', () => {
    const { dir, git, stamp } = repo()
    const base = git('rev-parse', 'HEAD')
    git('checkout', '-q', '-b', 'feature')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    git('commit', '-q', '-am', 'change\n\nRefs: #1')
    stamp('stamp', 'fail', '--base', 'main')
    expect(stamp('check', base, 'HEAD').out).toContain('its review failed')
    stamp('stamp', 'pass', '--base', 'main')
    writeFileSync(join(dir, 'a.txt'), 'three\n')
    git('commit', '-q', '--amend', '--no-edit', '-a')
    expect(stamp('check', base, 'HEAD').out).toContain('changed after its review')
  })

  test('a pure revert needs no stamp and clears what it undoes', () => {
    const { dir, git, stamp } = repo()
    const base = git('rev-parse', 'HEAD')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    git('commit', '-q', '-am', 'oops\n\nRefs: none')
    git('revert', '--no-edit', 'HEAD')
    expect(stamp('check', base, 'HEAD').code).toBe(0)
  })

  test('a binary file\'s stamp holds in any clone, however git shortens blob names', () => {
    const { dir, git, stamp } = repo()
    const base = git('rev-parse', 'HEAD')
    git('checkout', '-q', '-b', 'feature')
    writeFileSync(join(dir, 'icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))
    git('add', '.')
    git('commit', '-q', '-m', 'icon\n\nRefs: #1')
    expect(stamp('stamp', 'pass', '--base', 'main').code).toBe(0)
    // CI's clone has more objects than the author's, so git shows longer blob names there.
    git('config', 'core.abbrev', '12')
    expect(stamp('check', base, 'HEAD').code).toBe(0)
  })

  test('a stamp made before --full-index still passes, binary or text', () => {
    const { dir, git, stamp } = repo()
    const base = git('rev-parse', 'HEAD')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    writeFileSync(join(dir, 'icon.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))
    git('add', '.')
    git('commit', '-q', '-m', 'both\n\nRefs: #1')
    // The old ID, as an author's clone that shortened blob names to 9 characters computed it.
    const diff = git('diff-tree', '-p', '-U0', '--root', '--no-color', '--abbrev=9', 'HEAD')
    const old = execFileSync('git', ['patch-id', '--verbatim'], { cwd: dir, input: `${diff}\n`, encoding: 'utf8' }).split(/\s+/)[0]
    git('commit', '-q', '--amend', '--no-edit', '--trailer', `Agent-Reviewed: ${old} pass`)
    expect(stamp('check', base, 'HEAD').code).toBe(0)
  })

  test('--full-index leaves a text change\'s ID as it was', () => {
    const { dir, git, stamp } = repo()
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    git('commit', '-q', '-am', 'text\n\nRefs: #1')
    const diff = git('diff-tree', '-p', '-U0', '--root', '--no-color', 'HEAD')
    const old = execFileSync('git', ['patch-id', '--verbatim'], { cwd: dir, input: `${diff}\n`, encoding: 'utf8' }).split(/\s+/)[0]
    expect(stamp('id').out.trim()).toBe(old)
  })

  test('a reusable workflow\'s check run counts as the check', () => {
    expect(isCheck('Review', 'Review')).toBe(true)
    expect(isCheck('review / Review', 'Review')).toBe(true)
    expect(isCheck('audit / Audit (full)', 'Audit')).toBe(false)
    expect(isCheck('Claude review', 'Review')).toBe(false)
    const run = (name: string, conclusion: string | null, id: number, status = 'completed') => ({ id, name, conclusion, status, app: { slug: 'github-actions' } })
    expect(checkConclusion([run('review / Review', 'success', 2), run('review / Review', 'failure', 1)], 'Review')).toBe('success')
    expect(checkConclusion([run('review / Review', 'failure', 1), run('review / Review', null, 2, 'queued')], 'Review')).toBe('pending')
    expect(checkConclusion([run('test / Test', 'success', 1)], 'Review')).toBe('')
  })

  test('a skipped run says nothing; a newer queued re-run is pending', () => {
    const run = (name: string, conclusion: string | null, id: number, status = 'completed') => ({ id, name, conclusion, status, app: { slug: 'github-actions' } })
    expect(checkConclusion([run('review / Review', 'success', 1), run('review / Review', 'skipped', 2)], 'Review')).toBe('success')
    expect(isCheck('Review / Review', 'Review')).toBe(true)
    expect(isCheck('a / b / Review', 'Review')).toBe(false)
  })

  test('outside the repo, adoption is the first commit whose workflows call jrvs-works/ci', () => {
    const { dir, git } = repo()
    const before = git('rev-parse', 'HEAD')
    mkdirSync(join(dir, '.github', 'workflows'), { recursive: true })
    writeFileSync(join(dir, '.github', 'workflows', 'ci.yml'), 'jobs:\n  review:\n    uses: jrvs-works/ci/.github/workflows/review.yml@v1\n')
    git('add', '.')
    git('commit', '-q', '-m', 'adopt\n\nRefs: none')
    const adopted = git('rev-parse', 'HEAD')
    writeFileSync(join(dir, 'a.txt'), 'two\n')
    git('commit', '-q', '-am', 'skip ci\n\nRefs: none')
    const head = git('rev-parse', 'HEAD')
    expect(adoptedAt(before, dir)).toBe(false)
    expect(adoptedAt(adopted, dir)).toBe(true)
    expect(adoptedAt(adopted, dir, 'Audit')).toBe(false)
    // No run on the head ([skip ci]) and a red adoption commit: judge from before it.
    const ran: Record<string, string> = { [adopted]: 'failure' }
    expect(greenBase(head, dir, { status: (c) => ran[c] ?? '', adopted: (c) => adoptedAt(c, dir) })).toBe(before)
    ran[adopted] = 'success'
    expect(greenBase(head, dir, { status: (c) => ran[c] ?? '', adopted: (c) => adoptedAt(c, dir) })).toBe(adopted)
  })
})
