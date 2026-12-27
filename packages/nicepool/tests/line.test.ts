import { describe, expect, it } from 'vitest'

import { DatasetStore, NicePoolEngine, createNicePoolState, defaultPlotState, type DatasetInput, type PlotState } from '../src/core'
import { describeEmptyPlot } from '../src/plots/diagnostics'
import { lineTable } from '../src/plots/line-table'
import { buildPlotlySpecification, rowIdsFromPlotlyEvent } from '../src/plots/plotly'
import { prepareLine, preparePlotData } from '../src/plots/prepare'
import { summarizePlot } from '../src/plots/summary'

/** Two cells with an axon and a dendrite, measured at radii 10 and 20. Cell b has no axon at 20. */
const input: DatasetInput = {
  rowIdColumn: 'id',
  rows: [
    { id: 'b20d', cell: 'b', part: 'dendrite', radius: 20, count: 6 },
    { id: 'a10d', cell: 'a', part: 'dendrite', radius: 10, count: 2 },
    { id: 'a20d', cell: 'a', part: 'dendrite', radius: 20, count: 4 },
    { id: 'b10d', cell: 'b', part: 'dendrite', radius: 10, count: 6 },
    { id: 'a10x', cell: 'a', part: 'axon', radius: 10, count: 1 },
    { id: 'a20x', cell: 'a', part: 'axon', radius: 20, count: 3 },
    { id: 'b10x', cell: 'b', part: 'axon', radius: 10, count: 3 },
    { id: 'b20x', cell: 'b', part: 'axon', radius: 20, count: null },
  ],
}
const dataset = new DatasetStore(input)
const stateWith = (patch: Partial<PlotState> = {}): PlotState => ({
  ...defaultPlotState(dataset), plotType: 'line', xColumn: 'radius', yColumn: 'count', colorColumn: 'part', ...patch,
})
const nothing = { primaryRowId: null, selectedRowIds: [] }
const traces = (state: PlotState, selection = nothing as { primaryRowId: string | null; selectedRowIds: string[] }) =>
  buildPlotlySpecification(prepareLine(dataset, state), selection, 'dark', 'scatter').traces as Record<string, any>[]

describe('line plots', () => {
  it('averages Y at each X, one line per color, in ascending X order', () => {
    const { lines, axisLabels } = prepareLine(dataset, stateWith())
    expect(lines.map(({ colorValue }) => colorValue)).toEqual(['axon', 'dendrite'])
    expect(lines[1]!.points.map(({ x, mean, count }) => [x, mean, count])).toEqual([[10, 4, 2], [20, 5, 2]])
    expect(lines[1]!.points[0]!.std).toBeCloseTo(Math.sqrt(8))
    expect(lines[1]!.points[0]!.sem).toBeCloseTo(2)
    expect(axisLabels.y).toBe('count (mean)')
  })

  it('leaves out rows without a value instead of counting them as zero', () => {
    expect(prepareLine(dataset, stateWith()).lines[0]!.points[1]).toEqual(
      { x: 20, mean: 3, std: null, sem: null, count: 1, rowId: 'a20x' })
  })

  it('draws everything as one line without color or group, and respects filters', () => {
    const all = prepareLine(dataset, stateWith({ colorColumn: null }))
    expect(all.lines).toHaveLength(1)
    expect(all.lines[0]!.points[0]!.count).toBe(4)
    const filtered = prepareLine(dataset, stateWith({ preFilters: { cell: 'a' } }))
    expect(filtered.points.map(({ rowId }) => rowId)).toEqual(['a10d', 'a20d', 'a10x', 'a20x'])
  })

  it('splits lines by group, sharing the color and legend entry of their color value', () => {
    const drawn = traces(stateWith({ groupColumn: 'cell' }))
    expect(drawn.map(({ name, showlegend }) => [name, showlegend])).toEqual([
      ['axon', true], ['axon', false], ['dendrite', true], ['dendrite', false],
    ])
    expect(drawn[0]!.line.color).toBe(drawn[1]!.line.color)
    expect(drawn[0]!.line.color).not.toBe(drawn[2]!.line.color)
    expect(drawn.every(({ mode }) => mode === 'lines+markers')).toBe(true)
  })

  it('selects a point only when it stands for one row', () => {
    const [axon, dendrite] = traces(stateWith()) as [Record<string, any>, Record<string, any>]
    expect(axon.customdata).toEqual([null, 'a20x'])
    expect(rowIdsFromPlotlyEvent({ points: [{ customdata: axon.customdata[0] }, { customdata: axon.customdata[1] }] })).toEqual(['a20x'])
    expect(dendrite.customdata).toEqual([null, null])
    const selected = traces(stateWith(), { primaryRowId: 'a20x', selectedRowIds: ['a20x', 'a10d'] })
    expect(selected.at(-1)).toMatchObject({ name: 'Selected', x: [20], y: [3], showlegend: false })
  })

  it('pins a bottom legend to the edge, and leaves other plot types as they were', () => {
    const legend = (state: PlotState) => buildPlotlySpecification(preparePlotData(dataset, state), nothing, 'dark', 'scatter').layout.legend
    expect(legend(stateWith())).toMatchObject({ yref: 'container', y: 0 })
    expect(legend(stateWith({ plotType: 'scatter' }))).toMatchObject({ y: -0.2, yanchor: 'top' })
    expect(legend(stateWith({ legendPosition: 'right' }))).toMatchObject({ x: 1.02 })
  })

  it('shows the chosen error type only when asked', () => {
    expect(traces(stateWith())[1]!.error_y).toBeUndefined()
    expect(traces(stateWith({ showErrorBars: true }))[1]!.error_y.array[0]).toBeCloseTo(2)
    expect(traces(stateWith({ showErrorBars: true, errorBarType: 'std' }))[1]!.error_y.array[0]).toBeCloseTo(Math.sqrt(8))
    expect(traces(stateWith({ showErrorBars: true }))[0]!.error_y.array[1]).toBe(0)
  })

  it('tabulates one row per X and three columns per line', () => {
    const { columns, rows } = lineTable(prepareLine(dataset, stateWith()))
    expect(columns.map(({ axis_label }) => axis_label)).toEqual([
      'radius', 'axon mean', 'axon SE', 'axon n', 'dendrite mean', 'dendrite SE', 'dendrite n',
    ])
    expect(rows.map((row) => columns.map(({ name }) => row[name]))[1]).toEqual([20, 3, null, 1, 5, 1, 2])
    const sparse = lineTable(prepareLine(dataset, stateWith({ groupColumn: 'cell' })))
    expect(sparse.rows[1]).toMatchObject({ '1_mean': null, '1_n': null })
  })

  it('summarizes the source rows, not the means', () => {
    const summary = summarizePlot(preparePlotData(dataset, stateWith()))
    expect(summary.plotType).toBe('line')
    expect(summary.representedRows).toHaveLength(7)
  })

  it('validates its columns and works from a preset', () => {
    const plot = { plotType: 'line', xColumn: 'radius', yColumn: 'count', colorColumn: 'part' } as const
    expect(createNicePoolState(input, { plots: [plot] }).plots[0].plotType).toBe('line')
    expect(() => createNicePoolState(input, { plots: [{ ...plot, xColumn: 'cell' }] })).toThrow('Line xColumn must be numeric')
    const engine = new NicePoolEngine()
    engine.setData({ ...input, aggregation: { groupByColumn: 'radius', preserveColumns: [] } })
    expect(() => engine.setPlotState(stateWith({ dataLevel: 'aggregate' }))).toThrow('Aggregate data level supports')
    engine.setPlotState(stateWith())
    expect(engine.prepareVisiblePlots()[0]!.data.type).toBe('line')
  })

  it('explains an empty plot', () => {
    const empty = new DatasetStore({ rowIdColumn: 'id', schema: ['x', 'y'].map((name) => ({ name, type: 'number' as const, axis_label: name }))
      .concat([{ name: 'id', type: 'string' as never, axis_label: 'id' }]), rows: [{ id: '1', x: 1, y: null }] })
    const state = { ...defaultPlotState(empty), plotType: 'line' as const, xColumn: 'x', yColumn: 'y' }
    expect(describeEmptyPlot(empty, state, prepareLine(empty, state))).toContain('“y” contains only missing values')
  })
})
