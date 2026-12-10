// Minimal typings for the parts of libheif-js (LGPL-3.0) we use.
declare module 'libheif-js/libheif-wasm/libheif.js' {
  export interface HeifImage {
    get_width(): number
    get_height(): number
    is_primary(): boolean
    free(): void
    display(target: { data: Uint8ClampedArray; width: number; height: number }, cb: (result: unknown) => void): void
  }
  export interface HeifDecoder {
    decoder: number | null
    decode(data: ArrayBuffer | Uint8Array): HeifImage[]
  }
  export interface LibHeif {
    HeifDecoder: new () => HeifDecoder
    heif_context_free(ctx: number): void
  }
  const factory: (opts: { wasmBinary?: ArrayBuffer; onRuntimeInitialized?: () => void }) => LibHeif
  export default factory
}
