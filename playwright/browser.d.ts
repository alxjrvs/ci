import type { Browser, LaunchOptions, Page, Response } from '@playwright/test'

export declare const FALLBACK_CHROME: string
export declare const FORCE_ONLINE: string
export declare const SCROLL_THROUGH: string
export declare const IMAGES_DECODED: string
export declare function chromeExecutable(
  own: string,
  deps?: { env?: Record<string, string | undefined>; exists?: (path: string) => boolean }
): string | undefined
export declare function settleAfter(
  page: Page,
  action: () => Promise<unknown>,
  options?: { idle?: number; timeout?: number; log?: (line: string) => void }
): Promise<void>
export declare function launchBrowser(options?: LaunchOptions): Promise<Browser>
export declare function loadForShot(page: Page, url: string, options?: { timeout?: number }): Promise<Response | null>
