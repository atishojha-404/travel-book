/**
 * Removes a store, emptied first: Chrome gives the room of a removed one back only when nobody has it open any more,
 * which a worker can have for minutes.
 */
export async function removeStore(caches: CacheStorage, name: string): Promise<boolean> {
  try {
    const store = await caches.open(name)
    await Promise.all((await store.keys()).map((r) => store.delete(r)))
  } catch { /* removed all the same */ }
  return caches.delete(name)
}
