import { afterEach, describe, expect, it, vi } from 'vitest'

import { copyPng, dataUrlToBlob } from '../src/vue/plotImage'

const png = new Blob(['x'], { type: 'image/png' })

/** Stand in for the browser clipboard. Returns what is written to it. */
function stubClipboard(acceptsPromise: boolean): unknown[] {
  const written: unknown[] = []
  vi.stubGlobal('ClipboardItem', class {
    constructor(readonly items: Record<string, unknown>) {
      if (!acceptsPromise && items['image/png'] instanceof Promise) throw new TypeError('not a Blob')
    }
  })
  vi.stubGlobal('navigator', {
    clipboard: { write: async ([item]: { items: Record<string, unknown> }[]) => { written.push(item!.items['image/png']) } },
  })
  return written
}

describe('plot image', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('decodes a base64 data URL and rejects anything else', async () => {
    const blob = dataUrlToBlob(`data:image/png;base64,${btoa('PNG\xff')}`)
    expect(blob.type).toBe('image/png')
    expect([...new Uint8Array(await blob.arrayBuffer())]).toEqual([80, 78, 71, 255])
    expect(() => dataUrlToBlob('data:image/svg+xml,<svg/>')).toThrow('base64')
  })

  it('hands over the unfinished image where the browser accepts it', async () => {
    const written = stubClipboard(true)
    const image = Promise.resolve(png)
    await copyPng(image)
    expect(written).toEqual([image])
    expect(written[0]).toBeInstanceOf(Promise)
  })

  it('waits for the image in older browsers, and passes on a failed drawing', async () => {
    const written = stubClipboard(false)
    await copyPng(Promise.resolve(png))
    expect(written).toEqual([png])
    await expect(copyPng(Promise.reject(new Error('no plot')))).rejects.toThrow('no plot')
  })
})
