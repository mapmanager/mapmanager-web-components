import { expect, test, type Locator, type Page } from '@playwright/test'

/**
 * Layout plot-grid select (not the JSON transfer menu).
 * Label accessible text includes option captions (e.g. Layout1×1…), so match a
 * prefix rather than an exact ``Layout`` string.
 */
function layoutSelect(pool: Locator): Locator {
  return pool.locator('.nicepool-controls label').filter({ hasText: /^Layout/ }).locator('select')
}

async function plotSnapshot(page: Page) {
  return page.locator('.nicepool-plot').first().evaluate((element) => {
    const plot = element as HTMLElement & {
      _fullData: Array<{ x: unknown[]; y: unknown[] }>
      _fullLayout: { xaxis: { title: { text: string } }; yaxis: { title: { text: string } } }
    }
    return {
      x: [...plot._fullData[0]!.x],
      y: [...plot._fullData[0]!.y],
      xTitle: plot._fullLayout.xaxis.title.text,
      yTitle: plot._fullLayout.yaxis.title.text,
    }
  })
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('600 rows · primary none', { exact: true })).toBeVisible()
  await expect(page.locator('.nicepool-plot .plot-container')).toBeVisible()
})

test('changing X and Y updates the rendered Plotly specification', async ({ page }) => {
  const before = await plotSnapshot(page)

  await page.getByLabel('X column: velocity').check({ force: true })
  await expect.poll(async () => (await plotSnapshot(page)).xTitle).toBe('velocity')
  await page.getByLabel('Y column: duration').check({ force: true })
  await expect.poll(async () => (await plotSnapshot(page)).yTitle).toBe('duration')

  const after = await plotSnapshot(page)
  expect(after.x).not.toEqual(before.x)
  expect(after.y).not.toEqual(before.y)
})

test('keeps preset selection visible while preset editing is toggled', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.getByLabel('Preset')).toBeVisible()
  const presetBox = await pool.getByLabel('Preset').boundingBox()
  const layoutBox = await layoutSelect(pool).boundingBox()
  expect(presetBox).not.toBeNull()
  expect(layoutBox).not.toBeNull()
  expect(presetBox!.y).toBeLessThan(layoutBox!.y)
  await expect(pool.getByRole('group', { name: 'Saved workspace' })).toBeVisible()

  await pool.evaluate((element) => {
    (element as HTMLElement & { setShowPresetEditing(visible: boolean): void }).setShowPresetEditing(false)
  })

  await expect(pool.getByLabel('Preset')).toBeVisible()
  await expect(pool.getByRole('group', { name: 'Saved workspace' })).toHaveCount(0)
})

test('collapses and restores controls through the public element API', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  const controls = pool.locator('.nicepool-controls')

  await expect.poll(() => controls.evaluate((element) => element.getBoundingClientRect().width)).toBe(520)
  await pool.evaluate((element) => {
    (element as HTMLElement & { setControlsCollapsed(collapsed: boolean): void }).setControlsCollapsed(true)
  })
  await expect.poll(() => controls.evaluate((element) => element.getBoundingClientRect().width)).toBe(0)
  await expect(pool.getByLabel('Preset')).toBeVisible()
  await expect.poll(() => pool.evaluate((element) =>
    (element as HTMLElement & { getControlsCollapsed(): boolean }).getControlsCollapsed(),
  )).toBe(true)

  await pool.evaluate((element) => {
    (element as HTMLElement & { setControlsCollapsed(collapsed: boolean): void }).setControlsCollapsed(false)
  })
  await expect.poll(() => controls.evaluate((element) => element.getBoundingClientRect().width)).toBe(520)
})

test('defaults tables collapsed and restores them through the public element API', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  const tables = pool.getByRole('region', { name: 'Tables', exact: true })

  await expect.poll(() => pool.evaluate((element) =>
    (element as HTMLElement & { getTablesCollapsed(): boolean }).getTablesCollapsed(),
  )).toBe(true)
  await expect.poll(() => tables.evaluate((element) => element.getBoundingClientRect().height)).toBe(0)

  await pool.evaluate((element) => {
    (element as HTMLElement & { setTablesCollapsed(collapsed: boolean): void }).setTablesCollapsed(false)
  })
  // Bounding box can be 220–221px (CSS height plus border/subpixel).
  await expect.poll(() => tables.evaluate((element) => element.getBoundingClientRect().height)).toBeGreaterThanOrEqual(220)
  await expect.poll(() => tables.evaluate((element) => element.getBoundingClientRect().height)).toBeLessThan(230)
  await expect.poll(() => pool.evaluate((element) =>
    (element as HTMLElement & { getTablesCollapsed(): boolean }).getTablesCollapsed(),
  )).toBe(false)

  await pool.evaluate((element) => {
    (element as HTMLElement & { setTablesCollapsed(collapsed: boolean): void }).setTablesCollapsed(true)
  })
  await expect.poll(() => tables.evaluate((element) => element.getBoundingClientRect().height)).toBe(0)
})

test('replaceData keeps plot state and emits only the replacement lifecycle event', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()

  const result = await pool.evaluate(async (element) => {
    const nicePool = element as HTMLElement & {
      getState(): { layout: string; plots: Array<Record<string, unknown>> }
      setState(state: unknown): void
      replaceData(input: unknown): void
      getSelection(): { primaryRowId: string | null; selectedRowIds: string[] }
      setSelection(selection: unknown): void
      setNicePoolPresets(presets: unknown[]): void
      getNicePoolPresets(): unknown[]
      applyNicePoolPreset(name: string): void
    }
    const events: string[] = []
    for (const name of ['nicepool-data-replaced', 'nicepool-data-reset', 'nicepool-selection-change']) {
      element.addEventListener(name, () => events.push(name))
    }
    const state = nicePool.getState()
    state.layout = '1x2'
    state.plots[0] = { ...state.plots[0], xColumn: 'velocity', yColumn: 'duration', pointSize: 13 }
    nicePool.setState(state)
    nicePool.setNicePoolPresets([{ schemaVersion: 1, name: 'Current', state }])
    nicePool.applyNicePoolPreset('Current')
    nicePool.setSelection({ primaryRowId: 'row-0001', selectedRowIds: ['row-0001', 'row-0002'] })
    nicePool.replaceData({
      rowIdColumn: 'pool_row_id',
      rows: [
        { pool_row_id: 'row-0002', accept: 'yes', channel: 'green', roi_id: 'roi-1', condition: 'control', time: 1, amplitude: 2, velocity: 3, duration: 4 },
        { pool_row_id: 'new-row', accept: 'yes', channel: 'red', roi_id: 'roi-2', condition: 'treated', time: 5, amplitude: 6, velocity: 7, duration: 8 },
      ],
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    return { state: nicePool.getState(), selection: nicePool.getSelection(), presets: nicePool.getNicePoolPresets(), events }
  })

  expect(result.state.layout).toBe('1x2')
  expect(result.state.plots[0]).toMatchObject({ xColumn: 'velocity', yColumn: 'duration', pointSize: 13 })
  expect(result.selection).toEqual({ primaryRowId: null, selectedRowIds: ['row-0002'] })
  expect(result.presets).toHaveLength(1)
  expect(result.events).toEqual(['nicepool-data-replaced'])
  await expect(pool.getByLabel('Preset')).toHaveValue('Current')
  await expect.poll(async () => (await plotSnapshot(page)).x).toEqual([3, 7])
})

test('emits one selection for point clicks, drag selections, and clears', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()

  const selections = await pool.evaluate(async (element) => {
    const received: unknown[] = []
    element.addEventListener('nicepool-selection-change', (event) => {
      received.push((event as CustomEvent).detail)
    })
    const plot = element.shadowRoot!.querySelector('.nicepool-plot') as HTMLElement & {
      emit(name: string, event: unknown): void
    }
    plot.emit('plotly_selected', { points: [] })
    plot.emit('plotly_click', { points: [{ customdata: ['row-0001'] }] })
    await new Promise((resolve) => setTimeout(resolve, 20))
    plot.emit('plotly_selected', {
      points: [{ customdata: ['row-0002'] }, { customdata: ['row-0003'] }],
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
    plot.emit('plotly_selected', { points: [] })
    await new Promise((resolve) => setTimeout(resolve, 20))
    return received
  })

  expect(selections).toEqual([
    { primaryRowId: 'row-0001', selectedRowIds: ['row-0001'] },
    { primaryRowId: 'row-0002', selectedRowIds: ['row-0002', 'row-0003'] },
    { primaryRowId: null, selectedRowIds: [] },
  ])
})

test('organizes controls and labels summary dimensions from plot state', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')

  const filtersBeforePlotType = await pool.evaluate((element) => {
    const root = element.shadowRoot!
    const filters = [...root.querySelectorAll('fieldset')]
      .find((fieldset) => fieldset.querySelector('legend')?.textContent === 'Filters')!
    const plotType = [...root.querySelectorAll('.nicepool-controls > label')]
      .find((label) => label.firstChild?.textContent?.trim() === 'Plot type')!
    return Boolean(filters.compareDocumentPosition(plotType) & Node.DOCUMENT_POSITION_FOLLOWING)
  })
  expect(filtersBeforePlotType).toBe(true)
  const displayControls = await pool.evaluate((element) => {
    const details = element.shadowRoot!.querySelector('.nicepool-display-options') as HTMLDetailsElement
    details.open = true
    return [...details.querySelectorAll('label')].map((label) => label.textContent?.trim())
  })
  expect(displayControls).toContain('Point size')
  expect(displayControls).toContain('Raw points')

  const categoryAlignment = await pool.evaluate((element) => {
    const root = element.shadowRoot!
    const columnHeader = root.querySelector('.nicepool-column-selector thead th:nth-child(2)')!.getBoundingClientRect()
    const category = root.querySelector('.nicepool-category-row th:nth-child(2)')!.getBoundingClientRect()
    return { columnX: columnHeader.x, categoryX: category.x }
  })
  expect(categoryAlignment.categoryX).toBe(categoryAlignment.columnX)

  await pool.evaluate((element) => {
    const nicePool = element as HTMLElement & {
      getState(): { layout: string; plots: Array<Record<string, unknown>> }
      setState(state: unknown): void
      setTablesCollapsed(collapsed: boolean): void
    }
    const state = nicePool.getState()
    state.plots[0] = {
      ...state.plots[0],
      plotType: 'swarm',
      groupColumn: 'condition',
      colorColumn: null,
      yColumn: 'amplitude',
    }
    nicePool.setState(state)
    nicePool.setTablesCollapsed(false)
    const summaryTab = [...element.shadowRoot!.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((button) => button.textContent?.includes('summary'))!
    summaryTab.click()
  })

  const summaryPanel = pool.locator('.nicepool-summary-panel')
  const summaryTable = summaryPanel.getByRole('table', { name: 'Summary', exact: true })
  const rawDataTable = summaryPanel.getByRole('table', { name: 'Raw Data', exact: true })
  await expect(summaryTable.getByRole('columnheader', { name: 'condition', exact: true })).toHaveCount(1)
  await expect(summaryPanel.getByRole('columnheader', { name: 'Color', exact: true })).toHaveCount(0)
  await expect(rawDataTable.getByRole('columnheader', { name: 'row_id', exact: true })).toHaveCount(3)
  await expect(rawDataTable.getByRole('columnheader', { name: 'condition', exact: true })).toHaveCount(3)
  await expect(rawDataTable.getByRole('columnheader', { name: 'amplitude', exact: true })).toHaveCount(3)
})

test('publishes complete preset collections for user saves, overwrites, and deletes', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.getByRole('group', { name: 'Saved workspace' })).toBeVisible()

  await pool.evaluate((element) => {
    const received: unknown[] = []
    element.addEventListener('nicepool-presets-change', (event) => {
      received.push((event as CustomEvent).detail)
    })
    ;(element as HTMLElement & { __presetEvents?: unknown[] }).__presetEvents = received
  })

  const savedWorkspace = pool.getByRole('group', { name: 'Saved workspace' })
  await savedWorkspace.getByLabel('Name').fill('Host preset')
  await savedWorkspace.getByRole('button', { name: 'Save' }).click()
  await expect(pool.getByLabel('Preset')).toHaveValue('Host preset')
  await expect(pool.getByRole('status')).toHaveText("Saved preset 'Host preset'")

  await layoutSelect(pool).selectOption('1x2')
  await savedWorkspace.getByRole('button', { name: 'Save' }).click()
  await savedWorkspace.getByRole('button', { name: 'Delete' }).click()
  await expect(pool.getByRole('status')).toHaveText("Deleted preset 'Host preset'")

  const events = await pool.evaluate((element) =>
    (element as HTMLElement & { __presetEvents?: Array<Array<{ name: string; state: { layout: string } }>> }).__presetEvents,
  )
  expect(events).toHaveLength(3)
  expect(events?.[0]).toHaveLength(1)
  expect(events?.[0]?.[0]?.name).toBe('Host preset')
  expect(events?.[0]?.[0]?.state.layout).toBe('1x1')
  expect(events?.[1]).toHaveLength(1)
  expect(events?.[1]?.[0]?.state.layout).toBe('1x2')
  expect(events?.[2]).toEqual([])
})

test('keeps the applied preset name when another plot cell becomes active', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container').first()).toBeVisible()
  await pool.evaluate((element) => {
    const nicePool = element as HTMLElement & {
      getState(): { layout: string; activePlotIndex: number }
      setNicePoolPresets(presets: unknown[]): void
      applyNicePoolPreset(name: string): void
    }
    const state = nicePool.getState()
    state.layout = '2x2'
    state.activePlotIndex = 3
    nicePool.setNicePoolPresets([{ schemaVersion: 1, name: 'Figure 1', state }])
    nicePool.applyNicePoolPreset('Figure 1')
  })
  await expect(pool.getByLabel('Preset')).toHaveValue('Figure 1')

  await pool.locator('.nicepool-plot-cell').first().click({ position: { x: 5, y: 5 } })
  await expect.poll(() => pool.evaluate((element) =>
    (element as HTMLElement & { getState(): { activePlotIndex: number } }).getState().activePlotIndex,
  )).toBe(0)
  await expect(pool.getByLabel('Preset')).toHaveValue('Figure 1')
})

test('toggle buttons collapse and restore panels at their dragged sizes', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  const controls = pool.locator('.nicepool-controls')
  const tables = pool.getByRole('region', { name: 'Tables', exact: true })
  const controlsToggle = pool.getByRole('button', { name: 'Toggle controls panel' })
  const tablesToggle = pool.getByRole('button', { name: 'Toggle tables panel' })
  const width = () => controls.evaluate((element) => element.getBoundingClientRect().width)
  const height = () => tables.evaluate((element) => element.getBoundingClientRect().height)

  await expect.poll(width).toBe(520)
  await expect(controlsToggle).toHaveAttribute('aria-pressed', 'true')
  // Drag the controls splitter 100px left; the toggle must restore this width.
  const splitter = pool.getByRole('separator', { name: 'Resize controls' })
  const box = (await splitter.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 - 100, box.y + box.height / 2)
  await page.mouse.up()
  await expect.poll(width).toBe(420)

  await controlsToggle.click()
  await expect.poll(width).toBe(0)
  await expect(controlsToggle).toHaveAttribute('aria-pressed', 'false')
  await controlsToggle.click()
  await expect.poll(width).toBe(420)

  await expect.poll(height).toBe(0)
  await expect(tablesToggle).toHaveAttribute('aria-pressed', 'false')
  await tablesToggle.click()
  await expect.poll(height).toBeGreaterThanOrEqual(220)
  await expect(tablesToggle).toHaveAttribute('aria-pressed', 'true')
  await tablesToggle.click()
  await expect.poll(height).toBe(0)
})

test('removing the element while a plot is still drawing raises no page error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto('/element-demo.html')
  await expect(page.locator('nice-pool .nicepool-plot .plot-container')).toBeVisible()
  await page.evaluate(async () => {
    for (let round = 0; round < 3; round += 1) {
      const element = document.createElement('nice-pool') as HTMLElement & { initializeData(...args: unknown[]): void }
      document.body.append(element)
      element.initializeData({ rowIdColumn: 'id', rows: [{ id: 'a', x: 1, y: 2 }, { id: 'b', x: 3, y: 4 }] }, [{ name: 'Four', state: { layout: '2x2' } }], 'Four')
      await Promise.resolve()
      element.remove()
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  })
  expect(errors).toEqual([])
})

/** Load a small dataset whose schema carries a key NicePool does not declare. */
async function initializeSmallDataset(pool: Locator, presetNames: string[], defaultPreset: string | null) {
  await pool.evaluate((element, { presetNames, defaultPreset }) => {
    const nicePool = element as HTMLElement & { initializeData(...args: unknown[]): void }
    nicePool.initializeData({
      rowIdColumn: 'id',
      schema: [
        { name: 'id', description: 'Row identity.', type: 'string', axis_label: 'ID' },
        { name: 'x', description: 'First value.', type: 'number', axis_label: 'X value' },
        { name: 'y', type: 'number', axis_label: 'Y value' },
      ],
      rows: [{ id: 'a', x: 1, y: 2 }, { id: 'b', x: 3, y: 4 }],
      aggregation: { groupByColumn: 'x', preserveColumns: [] },
    }, presetNames.map((name) => ({ name, state: { plots: [{ pointSize: 9 }] } })), defaultPreset)
  }, { presetNames, defaultPreset })
}

test('Columns tab lists the schema, and the tables panel survives new data', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()
  await initializeSmallDataset(pool, ['Points'], 'Points')
  await pool.getByRole('button', { name: 'Toggle tables panel' }).click()
  await expect(pool.getByRole('tab')).toHaveText(['Data', 'Columns', 'Aggregate', 'Selection', 'Plot 1 summary'])
  await pool.getByRole('tab', { name: 'Columns' }).click()
  const table = pool.getByRole('table', { name: 'Columns', exact: true })
  await expect(table.getByRole('columnheader')).toHaveText(['#', 'name', 'type', 'axis_label', 'description'])
  await expect(table.locator('tbody tr')).toHaveText([/IDRow identity\.$/, /X valueFirst value\.$/, /Y value$/])

  await initializeSmallDataset(pool, ['Points'], 'Points')
  await expect(pool.getByRole('tab', { name: 'Columns' })).toHaveAttribute('aria-selected', 'true')
  await expect(table).toBeVisible()
})

test('Aggregate tab falls back to Data while the active plot has no aggregate', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()
  await initializeSmallDataset(pool, [], null)
  await pool.getByRole('button', { name: 'Toggle tables panel' }).click()
  const dataLevel = pool.locator('.nicepool-controls label').filter({ hasText: /^Data level/ }).locator('select')
  await dataLevel.selectOption('aggregate')
  await pool.getByRole('tab', { name: 'Aggregate' }).click()
  await dataLevel.selectOption('source')
  await expect(pool.getByRole('tab', { name: 'Data', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(pool.getByRole('table', { name: 'Data', exact: true })).toBeVisible()
  await dataLevel.selectOption('aggregate')
  await expect(pool.getByRole('tab', { name: 'Aggregate' })).toHaveAttribute('aria-selected', 'true')
})

test('offers None only without presets, and restores the plots of a preset', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()
  const options = () => pool.getByLabel('Preset').locator('option').allTextContents()
  const restore = pool.getByRole('button', { name: 'Restore plots' })
  const pointSize = () => pool.evaluate((element) =>
    (element as HTMLElement & { getState(): { plots: Array<{ pointSize: number }> } }).getState().plots[0]!.pointSize)

  await initializeSmallDataset(pool, [], null)
  await expect.poll(options).toEqual(['None'])
  await expect(restore).toBeDisabled()

  await initializeSmallDataset(pool, ['Points'], null)
  await expect.poll(options).toEqual(['Choose a preset', 'Points'])
  await expect(pool.getByLabel('Preset').locator('option').first()).toHaveAttribute('disabled', '')
  await expect(pool.getByLabel('Preset')).toHaveValue('')

  await initializeSmallDataset(pool, ['Points'], 'Points')
  await expect.poll(options).toEqual(['Points'])
  await pool.evaluate((element) => {
    const nicePool = element as HTMLElement & { getState(): { plots: Array<Record<string, unknown>> }; setState(state: unknown): void }
    const state = nicePool.getState()
    state.plots[0] = { ...state.plots[0], pointSize: 20 }
    nicePool.setState(state)
  })
  expect(await pointSize()).toBe(20)
  await restore.click()
  expect(await pointSize()).toBe(9)
  await expect(pool.getByLabel('Preset')).toHaveValue('Points')
})

test('frees the WebGL contexts of plots that stop using them', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()
  const alive = await pool.evaluate(async (element) => {
    const contexts = new Set<WebGLRenderingContext>()
    const original = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
      const context = (original as (...values: unknown[]) => unknown).apply(this, args)
      if (context && String(args[0]).includes('webgl')) contexts.add(context as WebGLRenderingContext)
      return context
    } as typeof original
    const nicePool = element as HTMLElement & {
      getState(): { layout: string; plots: Array<Record<string, unknown>> }
      setState(state: unknown): void
    }
    const settle = () => new Promise((resolve) => setTimeout(resolve, 300))
    const counts: number[] = []
    for (let round = 0; round < 4; round += 1) {
      for (const [layout, plotType] of [['2x2', 'scatter'], ['1x1', 'box']]) {
        const state = nicePool.getState()
        state.layout = layout!
        state.plots = state.plots.map((plot) => ({ ...plot, plotType, groupColumn: 'condition' }))
        nicePool.setState(state)
        await settle()
      }
      counts.push([...contexts].filter((context) => !context.isContextLost()).length)
    }
    return counts
  })
  expect(alive).toEqual([0, 0, 0, 0])
})

test('draws one line per color from the plot type list, and tabulates its means', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await pool.evaluate((element) => {
    const nicePool = element as HTMLElement & {
      setData(input: unknown): void
      setTablesCollapsed(collapsed: boolean): void
      setControlsCollapsed(collapsed: boolean): void
    }
    nicePool.setData({
      rowIdColumn: 'id',
      rows: ['a', 'b'].flatMap((cell, index) => ['axon', 'dendrite'].flatMap((part) => [10, 20].map((radius) => (
        { id: `${cell}-${part}-${radius}`, radius, count: radius + index * 2, cell, part }
      )))),
    })
    nicePool.setControlsCollapsed(false)
    nicePool.setTablesCollapsed(false)
  })
  const plotType = pool.getByLabel('Plot type')
  await plotType.selectOption('line')
  await expect(pool.getByRole('tab', { name: 'Aggregate' })).toBeEnabled()

  const traces = () => pool.evaluate((element) => {
    const plot = element.shadowRoot!.querySelector('.js-plotly-plot') as (HTMLElement & { data?: Array<{ name: string; y: number[] }> }) | null
    // Not drawn yet on a slow machine: return nothing, so the poll tries again.
    return plot?.data?.map(({ name, y }) => [name, [...y]]) ?? []
  })
  await expect.poll(traces).toEqual([['data', [11, 21]]])
  await pool.evaluate((element) => {
    const nicePool = element as HTMLElement & { getState(): { plots: Record<string, unknown>[] }; setState(state: unknown): void }
    const state = nicePool.getState()
    state.plots[0] = { ...state.plots[0], colorColumn: 'part', showErrorBars: true }
    nicePool.setState(state)
  })
  await expect.poll(traces).toEqual([['axon', [11, 21]], ['dendrite', [11, 21]]])

  await pool.getByRole('tab', { name: 'Aggregate' }).click()
  const table = pool.getByRole('table', { name: 'Plot 1 aggregate' })
  await expect(table.getByRole('columnheader', { name: 'dendrite mean' })).toHaveCount(1)
  await expect(table.getByRole('row').nth(1)).toHaveText(['1', '10', '11', '1', '2', '11', '1', '2'].join(''))
  await plotType.selectOption('scatter')
  await expect(pool.getByRole('tab', { name: 'Aggregate' })).toBeDisabled()
})

test('Data tab rows and plotted points share one selection', async ({ page }) => {
  await page.goto('/element-demo.html')
  const pool = page.locator('nice-pool')
  await expect(pool.locator('.nicepool-plot .plot-container')).toBeVisible()
  await pool.evaluate((element) => {
    const nicePool = element as HTMLElement & {
      setData(input: unknown): void
      getState(): { plots: Record<string, unknown>[] }
      setState(state: unknown): void
    }
    nicePool.setData({
      rowIdColumn: 'id',
      preFilterColumns: ['part'],
      // Numeric IDs, because selections always hold strings.
      rows: Array.from({ length: 250 }, (_, id) => ({ id, x: id, y: id % 7, part: id % 2 ? 'odd' : 'even' })),
    })
    const state = nicePool.getState()
    state.plots[0] = { ...state.plots[0], plotType: 'scatter', xColumn: 'x', yColumn: 'y', preFilters: { part: 'even' } }
    nicePool.setState(state)
    const events: unknown[] = []
    Object.assign(window, { selectionEvents: events })
    element.addEventListener('nicepool-selection-change', (event) => events.push((event as CustomEvent).detail))
  })
  const events = () => page.evaluate(() => (window as unknown as { selectionEvents: unknown[] }).selectionEvents)
  const table = pool.getByRole('table', { name: 'Data', exact: true })
  const selected = table.locator('tr.nicepool-row-selected')
  const tablesToggle = pool.getByRole('button', { name: 'Toggle tables panel' })
  await tablesToggle.click()

  await table.locator('tbody tr').nth(2).click()
  await table.locator('tbody tr').nth(3).click({ modifiers: ['Shift'] })
  await expect(selected).toHaveCount(2)
  // Row 3 is filtered out of the plot, and is still selected and reported.
  expect(await events()).toEqual([
    { primaryRowId: '2', selectedRowIds: ['2'] },
    { primaryRowId: '3', selectedRowIds: ['2', '3'] },
  ])

  // A plot click while the panel is closed shows its row once the panel opens.
  await tablesToggle.click()
  await pool.evaluate((element) => {
    const plot = element.shadowRoot!.querySelector('.js-plotly-plot') as HTMLElement & { emit(name: string, event: unknown): void }
    plot.emit('plotly_click', { points: [{ customdata: '180' }] })
  })
  await expect.poll(async () => (await events()).length).toBe(3)
  expect((await events())[2]).toEqual({ primaryRowId: '180', selectedRowIds: ['180'] })
  await tablesToggle.click()
  await expect(pool.getByText('Rows 101–200 of 250')).toBeVisible()
  await expect(selected).toHaveCount(1)
  await expect(selected).toBeInViewport({ ratio: 1 })

  // A host selection turns the page too, but is not reported back to the host.
  await pool.evaluate((element) => {
    (element as HTMLElement & { setSelection(value: unknown): void }).setSelection({ primaryRowId: '249', selectedRowIds: ['249'] })
  })
  await expect(pool.getByText('Rows 201–250 of 250')).toBeVisible()
  await expect(selected).toBeInViewport({ ratio: 1 })
  expect(await events()).toHaveLength(3)

  await page.keyboard.press('Escape')
  await expect(selected).toHaveCount(0)
  await pool.getByRole('tab', { name: 'Columns' }).click()
  await pool.getByRole('table', { name: 'Columns', exact: true }).locator('tbody tr').first().click()
  expect(await events()).toHaveLength(4)
})
