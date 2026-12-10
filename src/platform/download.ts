// Saves a Blob through the browser's download (read-only folders, and browsers without folder access).

/** Starts a download of `blob` as `name`. The object URL is revoked a minute later (large PDFs take a while). */
export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.style.display = 'none'
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
