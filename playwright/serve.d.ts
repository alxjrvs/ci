export declare function answers(url: string): Promise<boolean>
export declare function ensureServer(
  base: string,
  command: string | undefined,
  options?: { timeout?: number; log?: (line: string) => void }
): Promise<() => void>
