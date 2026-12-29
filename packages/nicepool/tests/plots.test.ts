import { describe, expect, it } from 'vitest'

import { DatasetStore, defaultPlotState } from '../src/core'
import { preparePlotData, prepareDistribution, prepareHistogram, prepareScatter, prepareSwarm } from '../src/plots/prepare'
import { buildPlotlySpecification, rowIdsFromPlotlyEvent } from '../src/plots/plotly'
import { summarizePlot } from '../src/plots/summary'
import { edgeDataset } from './fixtures'

describe('plot preparation and summaries', () => {
  it('summarizes the exact filtered and transformed scatter points', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset),
      xColumn: 'x',
      yColumn: 'y',
      preFilters: { accept: 'yes' },
      groupColumn: 'condition',
      useAbsoluteValue: true,
    }
    const data = prepareScatter(dataset, state)
    const summary = summarizePlot(data)

    expect(data.points.map(({ rowId }) => rowId)).toEqual(['a', 'b', 'e'])
    expect(data.points.map(({ x }) => x)).toEqual([2, 1, 3])
    expect(summary.representedRows.map(({ rowId }) => rowId)).toEqual(['a', 'b', 'e'])
    expect(summary.aggregateRows).toHaveLength(1)
  })

  it('supports categorical scatter X values with optional color grouping', () => {
    const dataset = new DatasetStore(edgeDataset)
    const baseState = {
      ...defaultPlotState(dataset),
      xColumn: 'condition',
      yColumn: 'y',
    }
    const ungrouped = prepareScatter(dataset, baseState)
    expect(ungrouped.points.map(({ x }) => x)).toEqual([
      'control', 'control', 'treated', 'treated',
    ])
    expect(summarizePlot(ungrouped).aggregateRows).toHaveLength(1)

    const colored = prepareScatter(dataset, { ...baseState, colorColumn: 'accept' })
    expect(new Set(colored.points.map(({ colorValue }) => colorValue))).toEqual(new Set(['yes', 'no']))
    expect(summarizePlot(colored).aggregateRows).toHaveLength(2)
  })

  it('retains missing rows in the dataset but omits them from required projections', () => {
    const dataset = new DatasetStore({
      rowIdColumn: 'id',
      rows: [
        { id: 'complete', x: 1, y: 2, group: 'a', color: 'red' },
        { id: 'missing-y', x: 2, y: null, group: 'a', color: 'red' },
        { id: 'missing-color', x: 3, y: 4, group: 'a', color: null },
      ],
    })
    expect(dataset.rows).toHaveLength(3)
    const state = { ...defaultPlotState(dataset), xColumn: 'x', yColumn: 'y', colorColumn: 'color' }
    expect(prepareScatter(dataset, state).points.map(({ rowId }) => rowId)).toEqual(['complete'])
  })

  it('produces stable swarm coordinates and summaries', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset),
      plotType: 'swarm' as const,
      yColumn: 'y',
      groupColumn: 'condition',
      colorColumn: 'cohort',
    }
    const first = prepareSwarm(dataset, state)
    const second = prepareSwarm(dataset, state)

    expect(first.categories).toEqual(['control', 'treated'])
    expect(first.points.map(({ x }) => x)).toEqual(second.points.map(({ x }) => x))
    expect(new Set(first.points.map(({ rowId }) => rowId)).size).toBe(first.points.length)
    expect(summarizePlot(first).representedRows).toHaveLength(4)
  })

  it.each(['scatter', 'swarm'] as const)('changes only raw %s traces for the SVG fallback', (plotType) => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset),
      plotType,
      xColumn: 'x',
      yColumn: 'y',
      groupColumn: 'condition',
      showMean: true,
      showErrorBars: true,
    }
    const data = plotType === 'scatter' ? prepareScatter(dataset, state) : prepareSwarm(dataset, state)
    const selection = { primaryRowId: 'a', selectedRowIds: ['a', 'b'] }
    const webgl = buildPlotlySpecification(data, selection, 'dark', 'scattergl')
    const svg = buildPlotlySpecification(data, selection, 'dark', 'scatter')

    expect(svg.layout).toEqual(webgl.layout)
    expect(svg.config).toEqual(webgl.config)
    expect(svg.traces).toHaveLength(webgl.traces.length)
    webgl.traces.forEach((trace, index) => {
      const fallbackTrace = svg.traces[index]
      if (trace.type === 'scattergl') {
        expect(fallbackTrace?.type).toBe('scatter')
        expect({ ...fallbackTrace, type: 'scattergl' }).toEqual(trace)
      } else {
        expect(fallbackTrace).toEqual(trace)
      }
    })
  })

  it('does not change non-point plot specifications for the SVG fallback', () => {
    const dataset = new DatasetStore(edgeDataset)
    const base = { ...defaultPlotState(dataset), xColumn: 'x', yColumn: 'y', groupColumn: 'condition' }
    const selection = { primaryRowId: null, selectedRowIds: [] }
    const prepared = [
      prepareHistogram(dataset, { ...base, plotType: 'histogram' }),
      prepareHistogram(dataset, { ...base, plotType: 'cumulativeHistogram' }),
      prepareDistribution(dataset, { ...base, plotType: 'box' }),
      prepareDistribution(dataset, { ...base, plotType: 'violin' }),
    ]

    for (const data of prepared) {
      expect(buildPlotlySpecification(data, selection, 'dark', 'scatter')).toEqual(
        buildPlotlySpecification(data, selection, 'dark', 'scattergl'),
      )
    }
  })

  it('orders numeric categorical groups and plot-summary rows numerically', () => {
    const dataset = new DatasetStore({
      rowIdColumn: 'id',
      rows: [{ id: 'a', epochLevel: 10, y: 1 }, { id: 'b', epochLevel: 2, y: 2 }],
      schema: [
        { name: 'id', type: 'string', axis_label: 'ID' },
        { name: 'epochLevel', type: 'number', axis_label: 'Epoch level', categorical: true },
        { name: 'y', type: 'number', axis_label: 'Response' },
      ],
    })
    const baseState = { ...defaultPlotState(dataset), groupColumn: 'epochLevel', yColumn: 'y' }
    const prepared = [
      prepareSwarm(dataset, { ...baseState, plotType: 'swarm' }),
      prepareDistribution(dataset, { ...baseState, plotType: 'box' }),
      prepareDistribution(dataset, { ...baseState, plotType: 'violin' }),
    ]
    for (const data of prepared) {
      expect(data.categories).toEqual(['2', '10'])
      const summary = summarizePlot(data)
      expect(summary.aggregateRows.map(({ groupValue }) => groupValue)).toEqual(['2', '10'])
      expect(summary.representedRows.map(({ rowId }) => rowId)).toEqual(['b', 'a'])
    }
    const specification = buildPlotlySpecification(prepared[0]!, { primaryRowId: null, selectedRowIds: [] }, 'dark', 'scattergl')
    expect(specification.layout.xaxis).toMatchObject({ title: { text: 'Epoch level' } })
    expect(specification.layout.yaxis).toMatchObject({ title: { text: 'Response' } })
  })

  it('uses schema axis labels across scatter and histogram plots', () => {
    const dataset = new DatasetStore({
      rowIdColumn: 'id',
      rows: [{ id: 'a', x: 1, y: 2 }],
      schema: [
        { name: 'id', type: 'string', axis_label: 'ID' },
        { name: 'x', type: 'number', axis_label: 'Elapsed time' },
        { name: 'y', type: 'number', axis_label: 'Voltage' },
      ],
    })
    const selection = { primaryRowId: null, selectedRowIds: [] }
    const scatterState = { ...defaultPlotState(dataset), xColumn: 'x', yColumn: 'y' }
    const scatter = buildPlotlySpecification(prepareScatter(dataset, scatterState), selection, 'dark', 'scattergl')
    expect(scatter.layout.xaxis).toMatchObject({ title: { text: 'Elapsed time' } })
    expect(scatter.layout.yaxis).toMatchObject({ title: { text: 'Voltage' } })
    const histogramState = { ...scatterState, plotType: 'histogram' as const }
    const histogram = buildPlotlySpecification(prepareHistogram(dataset, histogramState), selection, 'dark', 'scattergl')
    expect(histogram.layout.xaxis).toMatchObject({ title: { text: 'Elapsed time' } })
    expect(histogram.layout.yaxis).toMatchObject({ title: { text: 'Count' } })
    const cumulative = buildPlotlySpecification(prepareHistogram(dataset, { ...histogramState, plotType: 'cumulativeHistogram' }), selection, 'dark', 'scattergl')
    expect(cumulative.layout.yaxis).toMatchObject({ title: { text: 'Cumulative proportion' } })
  })

  it('shares distribution preparation while adding box quartiles', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset), plotType: 'box' as const,
      groupColumn: 'condition', colorColumn: null, yColumn: 'y',
    }
    const data = prepareDistribution(dataset, state)
    const summary = summarizePlot(data)
    expect(data.categories).toEqual(['control', 'treated'])
    expect(summary.aggregateRows[0]?.statistics).toMatchObject({ q1: 1.5, q3: 2.5, iqr: 1 })
    expect(typeof data.points[0]?.centerX).toBe('number')
    expect(buildPlotlySpecification(data, { primaryRowId: null, selectedRowIds: [] }, 'dark', 'scattergl').traces[0]).toMatchObject({
      type: 'box',
      boxpoints: false,
    })
    const violin = prepareDistribution(dataset, { ...state, plotType: 'violin' })
    expect(buildPlotlySpecification(violin, { primaryRowId: null, selectedRowIds: [] }, 'dark', 'scattergl').traces[0]).toMatchObject({
      type: 'violin',
      points: false,
    })
  })

  it.each(['box', 'violin'] as const)('applies the Hover option to %s raw point traces', (plotType) => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset), plotType,
      groupColumn: 'condition', colorColumn: null, yColumn: 'y',
    }
    const hiddenTraces = buildPlotlySpecification(
      prepareDistribution(dataset, state),
      { primaryRowId: null, selectedRowIds: [] },
      'dark',
      'scattergl',
    ).traces
    const shownTraces = buildPlotlySpecification(
      prepareDistribution(dataset, { ...state, showHover: true }),
      { primaryRowId: null, selectedRowIds: [] },
      'dark',
      'scattergl',
    ).traces
    const hiddenRaw = hiddenTraces.find((trace) => trace.type === 'scatter') as {
      hoverinfo?: unknown
      hovertemplate?: unknown
    }
    const shownRaw = shownTraces.find((trace) => trace.type === 'scatter') as {
      hoverinfo?: unknown
      hovertemplate?: unknown
    }

    expect(hiddenTraces[0]).toMatchObject({ type: plotType, hoverinfo: 'skip' })
    expect(hiddenRaw.hoverinfo).toBe('none')
    expect(hiddenRaw.hovertemplate).toBeUndefined()
    expect(shownRaw.hovertemplate).toContain('row=%{customdata[0]}')
    expect(shownRaw.hoverinfo).toBeUndefined()
  })

  it.each(['box', 'violin'] as const)('draws a yellow selection overlay for %s raw points', (plotType) => {
    const dataset = new DatasetStore(edgeDataset)
    const data = prepareDistribution(dataset, {
      ...defaultPlotState(dataset),
      plotType,
      groupColumn: 'condition',
      colorColumn: null,
      yColumn: 'y',
    })
    const specification = buildPlotlySpecification(
      data,
      { primaryRowId: 'a', selectedRowIds: ['a'] },
      'dark',
      'scattergl',
    )
    const overlay = specification.traces.at(-1)
    expect(overlay).toMatchObject({
      type: 'scatter',
      mode: 'markers',
      name: 'Selected',
      meta: { nicepoolSelectionOverlay: true },
      marker: { color: '#eab308' },
    })
    expect(specification.traces.some((trace) => trace.type === plotType)).toBe(true)
    expect(specification.traces.some((trace) => trace.type === 'scatter' && trace.name !== 'Selected')).toBe(true)
  })

  it('does not render a numeric zero line through the first swarm category', () => {
    const dataset = new DatasetStore(edgeDataset)
    const data = prepareSwarm(dataset, {
      ...defaultPlotState(dataset),
      plotType: 'swarm',
      yColumn: 'y',
      groupColumn: 'condition',
      showVerticalGrid: false,
    })
    const specification = buildPlotlySpecification(
      data,
      { primaryRowId: null, selectedRowIds: [] },
      'dark',
      'scattergl',
    )

    expect(specification.layout.xaxis).toMatchObject({ showgrid: false, zeroline: false })
  })

  it('uses shared histogram edges and deterministic cumulative proportions', () => {
    const dataset = new DatasetStore(edgeDataset)
    const histogramState = {
      ...defaultPlotState(dataset), plotType: 'histogram' as const,
      xColumn: 'x', groupColumn: 'condition', histogramBins: 2,
    }
    const histogram = prepareHistogram(dataset, histogramState)
    const grouped = new Map<string | null, typeof histogram.bins>()
    for (const group of ['control', 'treated']) grouped.set(group, histogram.bins.filter((bin) => bin.groupValue === group))
    expect(grouped.get('control')?.map(({ lower, upper }) => [lower, upper])).toEqual(grouped.get('treated')?.map(({ lower, upper }) => [lower, upper]))
    expect(histogram.bins.reduce((total, bin) => total + bin.count, 0)).toBe(histogram.points.length)
    expect(summarizePlot(histogram).bins).toHaveLength(4)

    const cumulative = prepareHistogram(dataset, { ...histogramState, plotType: 'cumulativeHistogram' })
    expect(cumulative.bins.filter((bin) => bin.groupValue === 'control').at(-1)?.cumulativeProportion).toBe(1)
    expect(buildPlotlySpecification(cumulative, { primaryRowId: null, selectedRowIds: [] }, 'dark', 'scattergl').traces[0]).toMatchObject({ type: 'scatter', mode: 'lines' })
  })

  it('decodes stable row identity from Plotly selection events', () => {
    expect(rowIdsFromPlotlyEvent({
      points: [{ customdata: ['a'] }, { customdata: ['b'] }, { customdata: ['a'] }],
    })).toEqual(['a', 'b'])
  })

  it('changes Plotly selection revision when shared selection changes', () => {
    const dataset = new DatasetStore(edgeDataset)
    const data = prepareScatter(dataset, { ...defaultPlotState(dataset), xColumn: 'x', yColumn: 'y' })
    const multiple = buildPlotlySpecification(data, { primaryRowId: 'a', selectedRowIds: ['a', 'b'] }, 'dark', 'scattergl')
    const single = buildPlotlySpecification(data, { primaryRowId: 'c', selectedRowIds: ['c'] }, 'dark', 'scattergl')
    const cleared = buildPlotlySpecification(data, { primaryRowId: null, selectedRowIds: [] }, 'dark', 'scattergl')
    expect(multiple.layout.selectionrevision).toBe('["a","b"]')
    expect(single.layout.selectionrevision).toBe('["c"]')
    expect(cleared.layout.selectionrevision).toBe('[]')
  })

  it('defaults scatter, swarm, box, and violin to lasso dragmode', () => {
    const dataset = new DatasetStore(edgeDataset)
    const selection = { primaryRowId: null, selectedRowIds: [] }
    const base = { ...defaultPlotState(dataset), xColumn: 'x', yColumn: 'y', groupColumn: 'condition' }
    const lassoPlots = [
      prepareScatter(dataset, { ...base, plotType: 'scatter' }),
      prepareSwarm(dataset, { ...base, plotType: 'swarm' }),
      prepareDistribution(dataset, { ...base, plotType: 'box' }),
      prepareDistribution(dataset, { ...base, plotType: 'violin' }),
    ]
    for (const data of lassoPlots) {
      expect(buildPlotlySpecification(data, selection, 'dark', 'scattergl').layout.dragmode).toBe('lasso')
    }
    const histogram = prepareHistogram(dataset, { ...base, plotType: 'histogram' })
    expect(buildPlotlySpecification(histogram, selection, 'dark', 'scattergl').layout.dragmode).toBe('zoom')
  })

  it('renders selected points in one final overlay above raw and summary traces', () => {
    const dataset = new DatasetStore(edgeDataset)
    const data = prepareSwarm(dataset, {
      ...defaultPlotState(dataset),
      plotType: 'swarm',
      yColumn: 'y',
      groupColumn: 'condition',
      colorColumn: 'cohort',
      showMean: true,
      showErrorBars: true,
    })
    const specification = buildPlotlySpecification(
      data,
      { primaryRowId: 'a', selectedRowIds: ['a', 'c'] },
      'dark',
      'scattergl',
    )
    const overlay = specification.traces.at(-1)

    expect(overlay).toMatchObject({
      type: 'scattergl',
      mode: 'markers',
      name: 'Selected',
      showlegend: false,
      meta: { nicepoolSelectionOverlay: true },
      marker: { color: '#eab308' },
    })
    expect(specification.traces.at(-2)).toMatchObject({ name: 'mean ± sem' })
    expect(specification.traces.at(-2)).toMatchObject({
      marker: { color: '#6b7280', line: { color: '#6b7280', width: 3 }, size: 18 },
      error_y: { color: '#6b7280', thickness: 2, width: 6 },
    })
    expect(specification.traces.every(({ type }) => type === 'scattergl')).toBe(true)
  })

  it('ignores row identities reported by the display-only selection overlay', () => {
    const overlayData = { meta: { nicepoolSelectionOverlay: true } }
    expect(rowIdsFromPlotlyEvent({
      points: [
        { customdata: ['a'], data: overlayData },
        { customdata: ['a'] },
        { customdata: ['b'], data: overlayData },
      ],
    })).toEqual(['a'])
  })

  it('omits the selected overlay when points are hidden or no plotted rows are selected', () => {
    const dataset = new DatasetStore(edgeDataset)
    const base = { ...defaultPlotState(dataset), xColumn: 'x', yColumn: 'y' }
    const selection = { primaryRowId: 'a', selectedRowIds: ['a'] }
    const hidden = buildPlotlySpecification(prepareScatter(dataset, { ...base, showRaw: false }), selection, 'dark', 'scatter')
    const absent = buildPlotlySpecification(prepareScatter(dataset, base), { primaryRowId: null, selectedRowIds: [] }, 'dark', 'scatter')

    expect(hidden.traces).toHaveLength(0)
    expect(absent.traces.some((trace) => trace.name === 'Selected')).toBe(false)
  })

  it('maps display options and theme only at the Plotly boundary', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset),
      xColumn: 'x',
      yColumn: 'y',
      legendPosition: 'left' as const,
      showPlotlyToolbar: false,
      showHover: true,
      showAxes: false,
      showHorizontalGrid: false,
      showVerticalGrid: true,
    }
    const data = prepareScatter(dataset, state)
    const specification = buildPlotlySpecification(data, { primaryRowId: null, selectedRowIds: [] }, 'dark', 'scattergl')
    expect(specification.config.displayModeBar).toBe(false)
    expect(specification.layout.paper_bgcolor).toBe('#111827')
    expect(specification.layout.hovermode).toBe('closest')
    expect(specification.layout.legend).toMatchObject({ xanchor: 'right', orientation: 'v' })
    expect(specification.layout.xaxis).toMatchObject({ showline: false, showticklabels: false, showgrid: true })
    expect(specification.layout.yaxis).toMatchObject({ showline: false, showticklabels: false, showgrid: false })
  })

  it('makes room for X labels, so the axis title stays below them', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = { ...defaultPlotState(dataset), xColumn: 'x', yColumn: 'y', groupColumn: dataset.categoricalColumns()[0]! }
    const none = { primaryRowId: null, selectedRowIds: [] }
    for (const plotType of ['swarm', 'box', 'violin'] as const) {
      const { layout } = buildPlotlySpecification(preparePlotData(dataset, { ...state, plotType }), none, 'dark', 'scatter')
      expect(layout.xaxis?.automargin).toBe(true)
    }
    const { layout } = buildPlotlySpecification(prepareScatter(dataset, state), none, 'dark', 'scatter')
    expect(layout.xaxis?.automargin).toBe(true)
  })

  it('keeps click hit-testing active when visible hover labels are disabled', () => {
    const dataset = new DatasetStore(edgeDataset)
    const data = prepareScatter(dataset, {
      ...defaultPlotState(dataset),
      xColumn: 'x',
      yColumn: 'y',
      showHover: false,
    })
    const specification = buildPlotlySpecification(
      data,
      { primaryRowId: null, selectedRowIds: [] },
      'dark',
      'scattergl',
    )
    expect(specification.layout.hovermode).toBe('closest')
    expect(specification.traces[0]).toMatchObject({ hoverinfo: 'none' })
  })
})
