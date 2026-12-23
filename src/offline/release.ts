// What the build tells the worker (scripts/offline-release.ts).
/** Path below the app's address ('' is the page itself), bytes to download, and the SHA-256 it may have. */
export type ReleaseFile = [path: string, bytes: number, ...hashes: string[]]
export interface Release { version: string; files: ReleaseFile[]; withdrawn?: boolean }

/**
 * How the names of this app's stores begin. Other sites may live under the same address, above this one's path or beside
 * it: only names that begin so are ever touched.
 */
export const storePrefix = (scope: string): string => `${STORES}${new URL(scope).pathname}|`
/** Also how the worker's file is told from anything else that is served at its address. */
export const STORES = 'travel-book-offline|'
