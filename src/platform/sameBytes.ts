const PIECE = 1 << 20, FIRST = 1 << 12 // two photos of one size mostly differ at once
/** Whether two files of one size hold the same, read a piece at a time. */
export async function sameBytes(a: Blob, b: Blob): Promise<boolean> {
  for (let at = 0, n = FIRST; at < a.size; at += n, n = PIECE) {
    const [x, y] = await Promise.all([a, b].map(async (f) => new Uint8Array(await f.slice(at, at + n).arrayBuffer())))
    if (x.some((v, i) => v !== y[i])) return false
  }
  return true
}
