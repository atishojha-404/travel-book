// Reads a plain text file that someone wrote in: a notes app's export, a chat, a saved email.

/** Bytes more than any text that can be pasted takes; a longer file is not read to its end. */
const MOST_BYTES = 1_500_000
/** How much of a file is looked at to tell whether it is text. */
const HEAD_BYTES = 65_536
/** How Word (a zip), PDF and rich text files start. */
const NOT_PLAIN = /^(PK\x03\x04|%PDF-|\{\\rtf)/

export type TextFile = { text: string } | { problem: 'not-text' | 'too-long' | 'unreadable' }

/** UTF-16 when its mark is in front, else UTF-8, and what is not that as Windows-1252, which any bytes can be. */
function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return new TextDecoder('windows-1252').decode(bytes) }
}
const isPlain = (text: string): boolean => !text.includes('\0') && !NOT_PLAIN.test(text)

/** The words of a text file, with one kind of line end as in a text box, or why there are none. */
export async function readTextFile(file: File): Promise<TextFile> {
  try {
    const long = file.size > MOST_BYTES
    const text = decode(new Uint8Array(await file.slice(0, long ? HEAD_BYTES : file.size).arrayBuffer()))
    if (!isPlain(text)) return { problem: 'not-text' }
    return long ? { problem: 'too-long' } : { text: text.replace(/\r\n?/g, '\n') }
  } catch {
    return { problem: 'unreadable' }
  }
}
