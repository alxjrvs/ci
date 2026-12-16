import type { Browser, BrowserContextOptions, Page } from '@playwright/test'

export type AxeNode = { html: string; target: string[]; failureSummary: string }
export type AxeViolation = { id: string; impact: string; description: string; helpUrl: string; nodes: AxeNode[] }
export type PageResult =
  | { page: string; device: string; ok: true; details: AxeViolation[] }
  | { page: string; device: string; ok: false; error: string; details: AxeViolation[] }

export type AxeOptions = { tags?: readonly string[]; exclude?: readonly string[] }

export type ScanOptions = AxeOptions & {
  browser: Browser
  baseURL: string
  pages: readonly string[]
  /** Device name to context options (default: a 1280×900 desktop and a Pixel 7). */
  devices?: Record<string, BrowserContextOptions>
  /** Waits until the page is what a reader sees (an Astro island mounted, a skeleton gone). */
  settled?: (page: Page, options: { timeout: number }) => Promise<void>
  storageState?: BrowserContextOptions['storageState']
  /** Per page, in ms (default 15000). */
  timeout?: number
}

export declare const AXE_TAGS: readonly string[]
export declare function axePath(cwd?: string): string
export declare function axeViolations(page: Page, options?: AxeOptions): Promise<AxeViolation[]>
export declare function axeScan(page: Page, options?: AxeOptions): Promise<string[]>
export declare function scanPages(options: ScanOptions): Promise<{ results: PageResult[]; violations: string[] }>
export declare function violationLines(results: readonly PageResult[]): string[]
export declare function defaultEmulations(): Promise<Record<string, BrowserContextOptions>>
