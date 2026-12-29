import { describe, expect, it } from 'vitest'

import { DatasetStore, NicePoolEngine, type DatasetInput, type PlotState } from '../src/core'
import { buildPlotlySpecification } from '../src/plots/plotly'
import { prepareSwarm } from '../src/plots/prepare'

const nothing = { primaryRowId: null, selectedRowIds: [] }
/** Rows start with the last group, so the order of appearance differs from the color order. */
const input: DatasetInput = {
  rowIdColumn: 'id',
  rows: ['Basal', 'Axon', 'Apical'].flatMap((part, index) => [1, 2, 3].map((k) => (
    { id: `${part}${k}`, part, cell: `c${k}`, x: k, y: index * 3 + k }))),
  aggregation: { groupByColumn: 'part', preserveColumns: [] },
}
const apical = '#1f77b4', axon = '#ff7f0e', basal = '#2ca02c'

function colorsOf(patch: Partial<PlotState>): [string, string][] {
  const engine = new NicePoolEngine()
  engine.setData(input)
  engine.setPlotState({ ...engine.plotState, xColumn: 'x', yColumn: 'y', groupColumn: 'part', colorColumn: 'part', ...patch })
  const { traces } = buildPlotlySpecification(engine.prepareVisiblePlots()[0]!.data, nothing, 'dark', 'scatter')
  return (traces as Record<string, any>[]).map(({ name, line, marker }) => [name, marker?.color ?? line?.color])
}

describe('series colors', () => {
  it('gives each group one color in every plot type, in the same order', () => {
    const groups = [['Apical', apical], ['Axon', axon], ['Basal', basal]]
    for (const plotType of ['box', 'violin'] as const) expect(colorsOf({ plotType })).toEqual([...groups, ...groups])
    for (const plotType of ['swarm', 'scatter'] as const) expect(colorsOf({ plotType })).toEqual(groups)
    for (const plotType of ['line', 'histogram', 'cumulativeHistogram'] as const) {
      expect(colorsOf({ plotType, groupColumn: null })).toEqual(groups)
      expect(colorsOf({ plotType, colorColumn: null })).toEqual(groups)
    }
  })

  it('keeps the color of a group when a filter hides the others', () => {
    for (const plotType of ['box', 'line', 'histogram'] as const) {
      const colors = colorsOf({ plotType, groupColumn: plotType === 'box' ? 'part' : null, preFilters: { part: 'Basal' } })
      expect(new Set(colors.map(([, color]) => color))).toEqual(new Set([basal]))
    }
    expect(colorsOf({ plotType: 'box', dataLevel: 'aggregate', preFilters: { part: 'Basal' } })[0]).toEqual(['Basal', basal])
  })

  it('uses the first color without groups, and works on data prepared directly', () => {
    expect(colorsOf({ plotType: 'scatter', colorColumn: null })).toEqual([['data', apical]])
    const dataset = new DatasetStore(input)
    const engine = new NicePoolEngine()
    engine.setData(input)
    const state: PlotState = { ...engine.plotState, plotType: 'swarm', yColumn: 'y', groupColumn: 'part' }
    const { traces } = buildPlotlySpecification(prepareSwarm(dataset, state), nothing, 'dark', 'scatter')
    expect((traces as Record<string, any>[]).map(({ marker }) => marker.color)).toEqual([apical, axon, basal])
  })
})
