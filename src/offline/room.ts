import { storePrefix } from './release'

/** Where the app is served. */
export const appScope = (): string => new URL(import.meta.env.BASE_URL, document.baseURI).href

/** Removes the app's own files kept for opening without internet, to make room. They are loaded again at a later visit. */
export async function giveUpKeptApp(): Promise<void> {
  if (typeof caches === 'undefined' || typeof document === 'undefined') return
  const prefix = storePrefix(appScope())
  for (const name of await caches.keys()) if (name.startsWith(prefix)) await caches.delete(name)
}
