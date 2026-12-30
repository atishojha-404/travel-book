// The app as the page loads it: a part of its own (see Entry), with all that only the app needs.
import { App } from './App'
import { FilterDefs } from './render/FilterDefs'

export function AppPart({ onAbout }: { onAbout?(): void }) {
  return <><App onAbout={onAbout} /><FilterDefs /></>
}
