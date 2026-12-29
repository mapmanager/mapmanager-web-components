import { readFile } from 'node:fs/promises'

import { expect, test, type Locator, type Page } from '@playwright/test'

interface Pool extends HTMLElement {
  getState(): { layout: string; activePlotIndex: number; plots: Array<Record<string, unknown>> }
  initializeData(input: unknown, definitions: unknown, name: string | null): void
  applyNicePoolPreset(name: string): void
  getSelection(): { selectedRowIds: string[] }
  setSelection(selection: unknown): void
}

const box = { plotType: 'box', groupColumn: 'g', xColumn: 'x', yColumn: 'y' }

/** Open the element demo with three groups, and start on a preset. */
async function openPool(page: Page, preset: string): Promise<Locator> {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()
  await pool.evaluate((element, [name, plot]) => {
    const rows = ['Apical', 'Axon', 'Basal'].flatMap((g, i) =>
      Array.from({ length: 20 }, (_, k) => ({ id: `${g}${k}`, g, x: k, y: k * (i + 1) })))
    const schema = [['id', 'string'], ['g', 'string'], ['x', 'number'], ['y', 'number']]
      .map(([column, type]) => ({ name: column, type, axis_label: column === 'g' ? 'Compartment' : column }))
    const line = { plotType: 'line', xColumn: 'x', yColumn: 'y', colorColumn: 'g', showLegend: true }
    ;(element as Pool).initializeData({ rows, schema, rowIdColumn: 'id' }, [
      { name: 'Box', state: { layout: '1x1', plots: [plot] } },
      { name: 'Line', state: { layout: '1x1', plots: [line] } },
      { name: 'Two', state: { layout: '1x2', plots: [plot, { ...line, pointSize: 4 }, { pointSize: 11 }] } },
      { name: 'Histogram', state: { layout: '1x1', plots: [{ plotType: 'histogram', xColumn: 'x' }] } },
      { name: 'Cumulative', state: { layout: '1x1', plots: [{ plotType: 'cumulativeHistogram', xColumn: 'x' }] } },
      { name: 'Swarm', state: { layout: '1x1', plots: [{ ...(plot as object), plotType: 'swarm' }] } },
      { name: 'Scatter', state: { layout: '1x1', plots: [{ plotType: 'scatter', xColumn: 'x', yColumn: 'y' }] } },
    ], name as string)
    const target = element as Pool & { changes?: number }
    target.changes = 0
    element.addEventListener('nicepool-state-change', () => { target.changes! += 1 })
  }, [preset, box] as const)
  return pool
}

const plots = (pool: Locator) => pool.evaluate((element) => (element as Pool).getState().plots)
const changes = (pool: Locator) => pool.evaluate((element) => (element as Pool & { changes: number }).changes)
const quickButton = (pool: Locator) => pool.getByRole('button', { name: 'Quick options' })
const quickPanel = (pool: Locator) => pool.locator('.nicepool-quick-options')

interface PlotElement extends HTMLElement { data: Array<{ name: string; x: ArrayLike<unknown> }> }
const traceNames = (pool: Locator) => pool.locator('.nicepool-plot').first().evaluate((plot) =>
  (plot as PlotElement).data.map(({ name }) => name))
const firstTraceLength = (pool: Locator) => pool.locator('.nicepool-plot').first().evaluate((plot) =>
  (plot as PlotElement).data[0]!.x.length)

async function setNumber(control: Locator, value: number): Promise<void> {
  await control.fill(String(value))
  await control.press('Tab')
}

test('Quick options shows the same options as the controls panel', async ({ page }) => {
  const pool = await openPool(page, 'Box')
  await quickButton(pool).click()
  const left = pool.locator('.nicepool-display-options')
  await left.locator('summary').click()
  const labels = (panel: Locator) => panel.locator('.nicepool-display-options-panel').textContent()
  expect(await labels(quickPanel(pool))).toEqual(await labels(left))

  // Box points follow the size, and both places show it.
  await setNumber(quickPanel(pool).getByLabel('Point size'), 13)
  await expect(left.getByLabel('Point size')).toHaveValue('13')
  await expect.poll(() => pool.locator('.nicepool-plot').evaluate((plot) =>
    (plot as HTMLElement & { data: Array<{ type: string; marker?: { size?: number } }> }).data
      .filter(({ type }) => type === 'scatter').map(({ marker }) => marker?.size))).toEqual([13, 13, 13])
  await setNumber(left.getByLabel('Point size'), 6)
  await expect(quickPanel(pool).getByLabel('Point size')).toHaveValue('6')
  expect(await changes(pool)).toBe(2)

  await pool.evaluate((element) => (element as Pool).applyNicePoolPreset('Histogram'))
  await expect(quickPanel(pool).getByLabel('Point size')).toBeDisabled()
})

test('raw points, mean and error work from Quick options for the plots that have them', async ({ page }) => {
  const pool = await openPool(page, 'Swarm')
  await quickButton(pool).click()
  const quick = quickPanel(pool)
  await quick.getByLabel('Show mean').check()
  await quick.getByLabel('Show error bars').check()
  await quick.getByLabel('Error type').selectOption('std')
  expect((await plots(pool))[0]).toMatchObject({ showMean: true, showErrorBars: true, errorBarType: 'std' })
  await expect.poll(() => traceNames(pool)).toContain('mean ± std')

  const available: Record<string, boolean[]> = {}
  for (const preset of ['Scatter', 'Line', 'Swarm', 'Box', 'Histogram']) {
    await pool.evaluate((element, name) => (element as Pool).applyNicePoolPreset(name), preset)
    await expect(pool.getByLabel('Preset')).toHaveValue(preset)
    available[preset] = await Promise.all(['Raw points', 'Show mean', 'Show error bars'].map((name) => quick.getByLabel(name).isEnabled()))
  }
  expect(available).toEqual({
    Scatter: [true, false, false],
    Line: [false, false, true],
    Swarm: [true, true, true],
    Box: [true, false, false],
    Histogram: [false, false, false],
  })
})

test('points hidden on a swarm can be shown again after changing it to scatter', async ({ page }) => {
  const pool = await openPool(page, 'Swarm')
  await quickButton(pool).click()
  await quickPanel(pool).getByLabel('Raw points').uncheck()
  await pool.locator('.nicepool-controls > label').filter({ hasText: /^Plot type/ }).locator('select').selectOption('scatter')
  await expect.poll(() => traceNames(pool)).toEqual([])
  await quickPanel(pool).getByLabel('Raw points').check()
  await expect.poll(() => traceNames(pool)).toEqual(['data'])
})

test('Histogram bins sets the bins of both histograms, and is hidden for other plots', async ({ page }) => {
  const pool = await openPool(page, 'Box')
  await quickButton(pool).click()
  const bins = quickPanel(pool).getByLabel('Histogram bins')
  await expect(bins).toHaveCount(0)
  // Bars have one X value per bin. The cumulative line starts one step earlier, at zero.
  for (const [preset, extra] of [['Histogram', 0], ['Cumulative', 1]] as const) {
    await pool.evaluate((element, name) => (element as Pool).applyNicePoolPreset(name), preset)
    await expect(bins).toHaveValue('50')
    for (const count of [10, 1, 200]) {
      await setNumber(bins, count)
      await expect.poll(() => firstTraceLength(pool)).toBe(count + extra)
    }
  }
})

test('a box plot changed to a histogram keeps showing the same column', async ({ page }) => {
  const pool = await openPool(page, 'Box')
  const plotType = pool.locator('.nicepool-controls > label').filter({ hasText: /^Plot type/ }).locator('select')
  await plotType.selectOption('histogram')
  expect((await plots(pool))[0]).toMatchObject({ plotType: 'histogram', xColumn: 'y' })
  await expect(pool.locator('.nicepool-plot .xtitle')).toHaveText('y')
  await plotType.selectOption('cumulativeHistogram')
  expect((await plots(pool))[0]).toMatchObject({ plotType: 'cumulativeHistogram', xColumn: 'y' })
})

test('the toolbar starts with Layout and Edit plot on one line, then Plot options', async ({ page }) => {
  const pool = await openPool(page, 'Box')
  const [layout, edit, options, type] = await Promise.all([
    pool.locator('.nicepool-control-row-with-menu select').nth(0), pool.locator('.nicepool-control-row-with-menu select').nth(1),
    pool.locator('.nicepool-display-options'), pool.locator('.nicepool-controls > label').filter({ hasText: /^Plot type/ }),
  ].map((locator) => locator.boundingBox()))
  expect(layout!.y).toBe(edit!.y)
  expect(options!.y).toBeGreaterThan(layout!.y)
  expect(type!.y).toBeGreaterThan(options!.y)
  const row = pool.locator('.nicepool-control-row-with-menu')
  expect((await row.boundingBox())!.height).toBeLessThan(32)
  expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
})

test('the line summary lists its raw data in one block per group', async ({ page }) => {
  const pool = await openPool(page, 'Line')
  await pool.evaluate((element) => (element as Pool & { setTablesCollapsed(collapsed: boolean): void }).setTablesCollapsed(false))
  await pool.getByRole('tab', { name: 'Plot 1 summary' }).click()
  const block = ['row_id', 'Compartment', 'x', 'y']
  const headers = pool.getByRole('table', { name: 'Raw Data', exact: true }).locator('th')
  await expect(headers).toHaveText([...block, '', ...block, '', ...block])
})

test('a number that is not allowed returns to the value in use', async ({ page }) => {
  const pool = await openPool(page, 'Histogram')
  await quickButton(pool).click()
  const bins = quickPanel(pool).getByLabel('Histogram bins')
  for (const value of ['500', '0', '2.5', '']) {
    await bins.fill(value)
    await bins.press('Tab')
    await expect(bins).toHaveValue('50')
  }
  expect(await changes(pool)).toBe(0)
  await pool.evaluate((element) => (element as Pool).applyNicePoolPreset('Box'))
  await quickPanel(pool).getByLabel('Point size').fill('31')
  await page.keyboard.press('Tab')
  await expect(quickPanel(pool).getByLabel('Point size')).toHaveValue('5')
  // Applying the preset is the only change.
  expect(await changes(pool)).toBe(1)
})

test('Apply to all plots copies only the changed option to the visible plots', async ({ page }) => {
  const pool = await openPool(page, 'Two')
  await quickButton(pool).click()
  await setNumber(quickPanel(pool).getByLabel('Point size'), 9)
  expect((await plots(pool)).map(({ pointSize }) => pointSize)).toEqual([9, 4, 11, 5])

  await quickPanel(pool).getByLabel('Apply to all plots').check()
  expect((await plots(pool)).map(({ pointSize }) => pointSize)).toEqual([9, 4, 11, 5])
  expect(await changes(pool)).toBe(1)

  await setNumber(quickPanel(pool).getByLabel('Point size'), 12)
  expect((await plots(pool)).map(({ pointSize }) => pointSize)).toEqual([12, 12, 11, 5])
  expect((await plots(pool)).map(({ showLegend }) => showLegend)).toEqual([false, true, false, false])
  expect(await changes(pool)).toBe(2)
})

test('Quick options stays open over other plots, and Escape closes it before clearing a selection', async ({ page }) => {
  const pool = await openPool(page, 'Two')
  const selected = () => pool.evaluate((element) => (element as Pool).getSelection().selectedRowIds)
  await pool.evaluate((element) => (element as Pool).setSelection({ primaryRowId: 'Axon3', selectedRowIds: ['Axon3'] }))
  await quickButton(pool).click()
  await expect(quickPanel(pool).getByRole('heading')).toHaveText('Plot 1')
  await pool.locator('.nicepool-plot-cell').nth(1).click({ position: { x: 5, y: 5 } })
  await expect(quickPanel(pool).getByRole('heading')).toHaveText('Plot 2')
  await expect(quickPanel(pool).getByLabel('Point size')).toHaveValue('4')

  await page.keyboard.press('Escape')
  await expect(quickPanel(pool)).toHaveCount(0)
  expect(await selected()).toEqual(['Axon3'])
  await page.keyboard.press('Escape')
  expect(await selected()).toEqual([])
})

test('copies and saves the active plot as a PNG image', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  const pool = await openPool(page, 'Two')
  await pool.locator('.nicepool-plot-cell').nth(1).click({ position: { x: 5, y: 5 } })
  await quickButton(pool).click()
  const expected = await pool.locator('.nicepool-plot').nth(1).evaluate((plot) => [plot.clientWidth * 2, plot.clientHeight * 2])

  await quickPanel(pool).getByRole('button', { name: 'Copy' }).click()
  await expect(pool.locator('.nicepool-footer-status')).toHaveText('Copied Plot 2 image')
  expect(await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const image = await createImageBitmap(await item!.getType('image/png'))
    return [image.width, image.height]
  })).toEqual(expected)

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    quickPanel(pool).getByRole('button', { name: 'Save PNG' }).click(),
  ])
  expect(download.suggestedFilename()).toBe('nicepool-plot-2.png')
  const bytes = await readFile(await download.path())
  expect([...bytes.subarray(1, 4)]).toEqual([80, 78, 71])
  expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual(expected)
})

test('Escape and a click on an empty part of a plot each clear the selection once', async ({ page }) => {
  const pool = await openPool(page, 'Scatter')
  await expect(pool.getByRole('button', { name: /Clear selection/ })).toHaveCount(0)
  await expect(pool.locator('.nicepool-footer-status')).toHaveAttribute('title', /Press Esc or click an empty part/)
  await pool.evaluate((element) => {
    const target = element as HTMLElement & { cleared: number }
    target.cleared = 0
    element.addEventListener('nicepool-selection-change', () => { target.cleared += 1 })
  })
  const status = pool.locator('.nicepool-footer-status')
  const area = (await pool.locator('.nicepool-plot .nsewdrag').first().boundingBox())!
  const clears = [() => page.keyboard.press('Escape'), () => page.mouse.click(area.x + 8, area.y + 8)]
  for (const [index, clear] of clears.entries()) {
    await pool.evaluate((element) => (element as HTMLElement & { setSelection(next: object): void })
      .setSelection({ primaryRowId: 'Axon3', selectedRowIds: ['Axon3', 'Basal4'] }))
    await expect(status).toHaveText('Selected 2')
    await clear()
    await expect(status).toHaveText('Selected 0')
    expect(await pool.evaluate((element) => (element as HTMLElement & { cleared: number }).cleared)).toBe(index + 1)
  }
})

test('the axis title stays below tilted number labels in small line plots with a legend', async ({ page }) => {
  const pool = await openPool(page, 'Line')
  await pool.evaluate((element) => {
    const target = element as Pool & { setControlsCollapsed(collapsed: boolean): void }
    target.style.width = '300px' // Narrow enough to tilt the labels in any font.
    target.style.height = '660px'
    target.setControlsCollapsed(true)
    const rows = ['monkey', 'mouse'].flatMap((g) => Array.from({ length: 60 }, (_, k) => ({ id: `${g}${k}`, g, x: k * 30, y: k % 9 })))
    const schema = [['id', 'string'], ['g', 'string'], ['x', 'number'], ['y', 'number']]
      .map(([name, type]) => ({ name, type, axis_label: name === 'x' ? 'Radius (µm)' : name }))
    const line = { plotType: 'line', xColumn: 'x', yColumn: 'y', colorColumn: 'g', showLegend: true }
    target.initializeData({ rows, schema, rowIdColumn: 'id' },
      [{ name: 'Grid', state: { layout: '2x2', plots: [line, line, line, line] } }], 'Grid')
  })
  await expect(pool.locator('.nicepool-plot .xtitle')).toHaveCount(4)
  const plot = pool.locator('.nicepool-plot').first()
  await expect(plot.locator('.xtick text').nth(1)).toHaveAttribute('transform', /rotate\([1-9]/)
  await expect.poll(() => plot.evaluate((element) => element.querySelector('.xtitle')!.getBoundingClientRect().top
    - Math.max(...[...element.querySelectorAll('.xtick text')].map((label) => label.getBoundingClientRect().bottom)))).toBeGreaterThan(0)
})

test('the axis title stays below the labels when a box plot replaces a line plot', async ({ page }) => {
  const pool = await openPool(page, 'Line')
  await expect(pool.locator('.nicepool-plot .legend')).toBeVisible()
  await pool.evaluate((element) => (element as Pool).applyNicePoolPreset('Box'))
  await expect(pool.locator('.xtitle')).toHaveText('Compartment')
  await expect.poll(() => pool.locator('.nicepool-plot').evaluate((plot) => {
    const title = plot.querySelector('.xtitle')!.getBoundingClientRect()
    return [...plot.querySelectorAll('.xtick text')].map((label) => label.getBoundingClientRect())
      .filter((label) => label.left < title.right && title.left < label.right && label.bottom > title.top + 1).length
  })).toBe(0)
})

test('the Y axis title stays left of long number labels in small plots', async ({ page }) => {
  const pool = await openPool(page, 'Box')
  await pool.evaluate((element) => {
    const target = element as Pool & { setControlsCollapsed(collapsed: boolean): void }
    target.style.width = '490px'
    target.style.height = '620px'
    target.setControlsCollapsed(true)
    const rows = ['Apical', 'Axon'].flatMap((g) => Array.from({ length: 20 }, (_, k) => ({ id: `${g}${k}`, g, y: k * 12e6 })))
    const schema = [['id', 'string'], ['g', 'string'], ['y', 'number']]
      .map(([name, type]) => ({ name, type, axis_label: name === 'y' ? '3D hull volume (µm³)' : name }))
    const box = { plotType: 'box', groupColumn: 'g', yColumn: 'y', showLegend: false }
    target.initializeData({ rows, schema, rowIdColumn: 'id' },
      [{ name: 'Grid', state: { layout: '2x2', plots: [box, box, box, box] } }], 'Grid')
  })
  await expect(pool.locator('.nicepool-plot .ytitle')).toHaveCount(4)
  const plot = pool.locator('.nicepool-plot').first()
  await expect(plot.locator('.ytick text').last()).toHaveText(/00M$/)
  await expect.poll(() => plot.evaluate((element) => Math.min(...[...element.querySelectorAll('.ytick text')]
    .map((label) => label.getBoundingClientRect().left)) - element.querySelector('.ytitle')!.getBoundingClientRect().right)).toBeGreaterThan(4)
})
