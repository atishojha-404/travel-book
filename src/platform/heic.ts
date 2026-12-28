// HEIC/HEIF decoding through libheif-js (LGPL-3.0). Loaded lazily by decode.ts: the JS glue and
// the ~1.4 MB WASM binary are separate files that are only fetched when the first HEIC appears.
import factory, { type HeifImage, type LibHeif } from 'libheif-js/libheif-wasm/libheif.js'
import { inTime, loadFile } from './latePart'
import wasmUrl from 'libheif-js/libheif-wasm/libheif.wasm?url'

let lib: Promise<LibHeif> | null = null

function load(): Promise<LibHeif> {
  lib ??= (async () => {
    const res = await loadFile(wasmUrl)
    if (!res.ok) throw new Error(`could not load libheif.wasm (${res.status})`)
    const wasmBinary = await res.arrayBuffer()
    // Emscripten uses the options object as the module and may call onRuntimeInitialized
    // synchronously (wasmBinary given), before factory() has returned.
    return await inTime(new Promise<LibHeif>((resolve) => {
      let ready = false
      let mod: LibHeif | null = null
      const opts = { wasmBinary, onRuntimeInitialized: () => { ready = true; if (mod) resolve(mod) } }
      mod = factory(opts)
      if (ready) resolve(mod)
    }), 'the HEIC reader')
  })()
  lib.catch(() => { lib = null })
  return lib
}

/** Decodes the primary image, upright (libheif applies the irot/imir transforms). */
export async function decodeHeic(buf: ArrayBuffer): Promise<ImageData> {
  const heif = await load()
  const decoder = new heif.HeifDecoder()
  let images: HeifImage[] = []
  try {
    images = decoder.decode(new Uint8Array(buf))
    const img = images.find((i) => i.is_primary()) ?? images[0]
    if (!img) throw new Error('HEIC: no image found')
    const width = img.get_width()
    const height = img.get_height()
    const out = new ImageData(width, height)
    const ok = await new Promise<unknown>((resolve) => img.display(out, resolve))
    if (!ok) throw new Error('HEIC: decode failed')
    return out
  } finally {
    for (const i of images) i.free()
    if (decoder.decoder) { heif.heif_context_free(decoder.decoder); decoder.decoder = null }
  }
}
