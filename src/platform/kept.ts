// The stores of the trips and of the autosaved books, and whether there is anything in them. Apart from store.ts and
// trips.ts, so that the page new visitors meet can ask without loading all that works with them.
import { createStore, keys, type UseStore } from 'idb-keyval'

// One database per store: idb-keyval creates a single object store per database.
let trips: UseStore | null = null, saves: UseStore | null = null
export const tripStore = () => (trips ??= createStore('travel-book-trips', 'trips'))
export const saveStore = () => (saves ??= createStore('travel-book-autosave', 'books'))

const any = async (store: UseStore): Promise<boolean> => (await keys(store)).length > 0
/** Whether any trip is kept here. */
export const hasTrips = () => any(tripStore())
/** Whether the browser keeps any book, of a folder or of a trip. */
export const hasAutosaves = () => any(saveStore())
