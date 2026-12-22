// Promise.withResolvers for browsers without it (Firefox before 121, Safari before 17.4): pdf.js calls it as it loads,
// in the page and in its worker, and its legacy build does not bring its own. Import this before pdf.js.
if (!('withResolvers' in Promise)) {
  Object.defineProperty(Promise, 'withResolvers', {
    configurable: true, writable: true,
    value: function <T>(this: PromiseConstructor) {
      let resolve!: (v: T | PromiseLike<T>) => void, reject!: (e?: unknown) => void
      const promise = new this<T>((ok, fail) => { resolve = ok; reject = fail })
      return { promise, resolve, reject }
    },
  })
}
export {}
