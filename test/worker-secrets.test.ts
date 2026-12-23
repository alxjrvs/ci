import { describe, expect, test } from 'bun:test'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const ACTION = Bun.YAML.parse(readFileSync(join(import.meta.dir, '..', 'worker-secrets', 'action.yml'), 'utf8')) as {
  runs: { steps: { run: string }[] }
}
const RUN = ACTION.runs.steps[0]!.run

const KEY = '-----BEGIN PRIVATE KEY-----\nabc def\n-----END PRIVATE KEY-----\n'

/** The action's script with stand-ins for op and bunx: what it ran, and the body it sent. */
function sync(workers: string, { cf, refusal = '' }: { cf: boolean; refusal?: string }): { code: number | null; out: string; calls: string[]; bodies: unknown[] } {
  const dir = mkdtempSync(join(tmpdir(), 'secrets-'))
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  const script = (name: string, body: string): void => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  // op run … -- <command>: runs the command with the Environment's variables set already.
  script('op', 'while [ "$1" != -- ]; do shift; done; shift; exec "$@"')
  script(
    'bunx',
    `if [ "$1" = --no-install ]; then exit ${cf ? 0 : 1}; fi
echo "$*" >> "$LOG/calls"
for arg in "$@"; do if [ -f "$arg" ]; then cat "$arg" >> "$LOG/bodies"; echo >> "$LOG/bodies"; fi; done
if [ "$1" = cf ] && [ -n "${refusal}" ]; then echo "${refusal}" >&2; exit 1; fi`
  )
  const run = spawnSync('bash', ['-c', RUN], {
    encoding: 'utf8',
    env: { PATH: `${bin}:${process.env.PATH}`, LOG: dir, TMPDIR: dir, OP_ENVIRONMENT_ID: 'e', WORKERS: workers, KITH_GOOGLE_KEY: KEY, KITH_TOKEN: 't', CF_X: 'x', OTHER: 'no' }
  })
  const lines = (name: string): string[] =>
    existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8').trim().split('\n') : []
  return {
    code: run.status,
    out: run.stdout,
    calls: lines('calls').map(call => call.replace(/\S*\/tmp\.\S+/, '<file>')),
    bodies: lines('bodies').map(body => JSON.parse(body))
  }
}

const FLAT = { GOOGLE_KEY: KEY, TOKEN: 't' }

describe('worker-secrets', () => {
  test('with cf, sends every prefixed key untouched in one bulk edit', () => {
    const { code, out, calls, bodies } = sync('KITH_ --name kith\n', { cf: true })
    expect(code).toBe(0)
    expect(calls).toEqual(['cf workers secrets bulk-edit --worker kith --file <file> --quiet'])
    expect(bodies).toEqual([
      {
        secrets: {
          GOOGLE_KEY: { name: 'GOOGLE_KEY', type: 'secret_text', text: KEY },
          TOKEN: { name: 'TOKEN', type: 'secret_text', text: 't' }
        }
      }
    ])
    expect(out).toContain('::add-mask::abc def')
    expect(out).toContain('Syncing KITH_* as Worker secrets: GOOGLE_KEY TOKEN')
  })

  test('without cf, or with another wrangler argument, uses wrangler', () => {
    for (const [workers, cf] of [
      ['KITH_ --name kith', false],
      ['KITH_ --name kith --env staging', true]
    ] as const) {
      const { code, calls, bodies } = sync(workers, { cf })
      expect(code).toBe(0)
      expect(calls).toEqual([`wrangler secret bulk <file> ${workers.slice('KITH_ '.length)}`])
      expect(bodies).toEqual([FLAT])
    }
  })

  test('a Worker that does not exist yet goes to wrangler, which drafts it', () => {
    const { code, calls, bodies } = sync('KITH_ --name new', { cf: true, refusal: '[10007] This Worker does not exist' })
    expect(code).toBe(0)
    expect(calls[1]).toBe('wrangler secret bulk <file> --name new')
    expect(bodies[1]).toEqual(FLAT)
  })

  test('nothing of its own reaches a prefix that reads CF_', () => {
    expect(sync('CF_ --name w', { cf: true }).out).toContain('Syncing CF_* as Worker secrets: X\n')
  })

  test('a prefix with no keys warns and sends nothing; any other refusal fails', () => {
    const none = sync('NONE_ --name kith', { cf: true })
    expect(none.code).toBe(0)
    expect(none.calls).toEqual([])
    expect(none.out).toContain('::warning')
    const refused = sync('KITH_ --name kith', { cf: true, refusal: '[10000] Authentication error' })
    expect(refused.code).not.toBe(0)
    expect(refused.out).toContain('[10000] Authentication error')
    expect(refused.calls).toHaveLength(1)
  })
})
