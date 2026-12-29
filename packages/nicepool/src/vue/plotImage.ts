/** Copying and saving the PNG image of a plot. */

/** Decode a base64 data URL, such as the one Plotly returns, into a blob. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const match = /^data:([^;,]+);base64,(.*)$/.exec(dataUrl)
  if (!match) throw new Error('Expected a base64 data URL')
  const bytes = Uint8Array.from(atob(match[2]!), (character) => character.charCodeAt(0))
  return new Blob([bytes], { type: match[1]! })
}

/**
 * Put a PNG image on the clipboard.
 *
 * Safari only allows this if the clipboard is written during the click, so the
 * unfinished image is handed over. Older Chromium, as in PyQt5, only takes a
 * finished one.
 */
export async function copyPng(png: Promise<Blob>): Promise<void> {
  let item: ClipboardItem
  try {
    item = new ClipboardItem({ 'image/png': png })
  } catch {
    item = new ClipboardItem({ 'image/png': await png })
  }
  await navigator.clipboard.write([item])
}

/** Save an image through the browser's download. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  // The download reads the address after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
