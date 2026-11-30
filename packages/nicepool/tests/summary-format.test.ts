import { describe, expect, it } from 'vitest'

import { DatasetStore, defaultPlotState } from '../src/core'
import { prepareScatter, prepareSwarm } from '../src/plots/prepare'
import { formatPlotSummaryToTsv, formatRepresentedDataTable } from '../src/plots/summary-format'
import { summarizePlot } from '../src/plots/summary'
import { edgeDataset } from './fixtures'

describe('plot summary export', () => {
  it('includes parameters, aggregate statistics, and category-block raw data', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset), plotType: 'swarm' as const,
      yColumn: 'y', groupColumn: 'condition', colorColumn: 'cohort',
    }
    const summary = summarizePlot(prepareSwarm(dataset, state))
    const report = formatPlotSummaryToTsv(summary)

    expect(report).toContain('=== Plot state ===')
    expect(report).toContain('=== Summary table ===')
    expect(report).toContain('condition\tcohort\tcount')
    expect(report).toContain('count\tfirst\tsecond\tlast\tmin\tmax\tmean\tmedian\tstd\tsem\tcv')
    expect(report).toContain('=== Raw data ===')
    expect(report).toContain('control_row_id\tcontrol_y\tcontrol_cohort\ttreated_row_id\ttreated_y\ttreated_cohort')
    for (const represented of summary.representedRows) expect(report).toContain(String(represented.rowId))

    const aggregateOnly = formatPlotSummaryToTsv(summary, { includeParameters: false, includeRepresentedRows: false })
    expect(aggregateOnly).not.toContain('=== Plot state ===')
    expect(aggregateOnly).toContain('=== Summary table ===')
    expect(aggregateOnly).not.toContain('=== Raw data ===')

    const labeled = formatPlotSummaryToTsv(summary, {
      xLabel: 'Condition', yLabel: 'Response', groupLabel: 'Condition', colorLabel: 'Cohort',
    })
    expect(labeled).toContain('Condition\tCohort\tcount')
    expect(labeled).toContain('control_row_id\tcontrol_Response\tcontrol_Cohort\ttreated_row_id\ttreated_Response\ttreated_Cohort')
  })

  it('omits color sub-columns when color is inactive', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = { ...defaultPlotState(dataset), plotType: 'swarm' as const, yColumn: 'y', groupColumn: 'condition' }
    const report = formatPlotSummaryToTsv(summarizePlot(prepareSwarm(dataset, state)))

    expect(report).toContain('condition\tcount')
    expect(report).not.toContain('\tcolor\t')
    expect(report).toContain('control_row_id\tcontrol_y\ttreated_row_id\ttreated_y')
    expect(report).not.toContain('control_cohort')
  })

  it('pads shorter category blocks and preserves prepare order', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = { ...defaultPlotState(dataset), plotType: 'swarm' as const, yColumn: 'y', groupColumn: 'condition' }
    const table = formatRepresentedDataTable(summarizePlot(prepareSwarm(dataset, state)))

    expect(table.headers).toEqual(['control_row_id', 'control_y', 'treated_row_id', 'treated_y'])
    expect(table.rows).toEqual([
      ['a', 1, 'c', 5],
      ['b', 3, 'e', 9],
    ])
  })

  it('keeps scatter raw data in long form', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset),
      plotType: 'scatter' as const,
      xColumn: 'x',
      yColumn: 'y',
      colorColumn: 'condition',
    }
    const table = formatRepresentedDataTable(summarizePlot(prepareScatter(dataset, state)), {
      xLabel: 'Time',
      yLabel: 'Response',
      colorLabel: 'Condition',
    })

    expect(table.headers).toEqual(['row_id', 'Time', 'Response', 'Condition'])
    expect(table.rows.map((row) => row[0])).toEqual(['a', 'b', 'c', 'e'])
  })
})
