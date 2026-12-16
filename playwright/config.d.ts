import type { PlaywrightTestConfig } from '@playwright/test'

export type Viewport = { readonly width: number; readonly height: number }
export declare const VIEWPORTS: { readonly phone: Viewport; readonly column: Viewport; readonly page: Viewport }

export type SitePresetOptions = {
  /** The port the dev and CI servers listen on. */
  port: number
  /** The server command locally (reused when one already answers). */
  dev: string
  /** The server command in CI: the built site, as it deploys. */
  ci: string
  /** The path that answers once the server is up (default `/`). */
  ready?: string
  /** Whether a Pixel 7 runs the specs too, or a RegExp of the spec files it runs. */
  phone?: boolean | RegExp
  /** Where `CI` and `E2E_BASE_URL` are read (default `process.env`). */
  env?: Record<string, string | undefined>
  /** Replaces what the preset sets; `use` is merged one key deep. */
  overrides?: PlaywrightTestConfig
}

export declare function sitePreset(options: SitePresetOptions): PlaywrightTestConfig
