// Becomes sw.js: the worker with the list of files of its build, both put in by scripts/offline-release.ts.
import { startWorker, type Release, type WorkerWorld } from './worker'

declare const __RELEASE__: Release

const world = self as unknown as WorkerWorld
startWorker({
  addEventListener: self.addEventListener.bind(self) as WorkerWorld['addEventListener'],
  skipWaiting: () => world.skipWaiting(),
  registration: world.registration, clients: world.clients, caches, crypto,
  fetch: (input, init) => fetch(input, init),
  estimate: async () => (await navigator.storage?.estimate?.()) ?? {},
  now: () => Date.now(),
  sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
}, __RELEASE__)
