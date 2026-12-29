import { describe, expect, it } from 'vitest'

import { DatasetStore, defaultPlotState } from '../src/core'
import { preparePlotData, prepareScatter, prepareSwarm } from '../src/plots/prepare'
import {
  displayRepresentedRowId,
  formatPlotSummaryToTsv,
  formatRepresentedDataTable,
  formatSelectedRepresentedDataTable,
  representedDataTableToTsv,
} from '../src/plots/summary-format'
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
    expect(report).toContain('count\tmin\tmax\tmean\tmedian\tstd\tsem\tcv\tfirst\tsecond\tlast')
    expect(report).toContain('=== Raw data ===')
    // group×color clusters: control/one, control/two, treated/one (treated/two has null y)
    expect(report).toContain(
      'row_id\tcondition\tcohort\ty\t\trow_id\tcondition\tcohort\ty\t\trow_id\tcondition\tcohort\ty',
    )
    for (const represented of summary.representedRows) {
      expect(report).toContain(displayRepresentedRowId(String(represented.rowId)))
    }

    const aggregateOnly = formatPlotSummaryToTsv(summary, { includeParameters: false, includeRepresentedRows: false })
    expect(aggregateOnly).not.toContain('=== Plot state ===')
    expect(aggregateOnly).toContain('=== Summary table ===')
    expect(aggregateOnly).not.toContain('=== Raw data ===')

    const labeled = formatPlotSummaryToTsv(summary, {
      xLabel: 'Condition', yLabel: 'Response', groupLabel: 'Condition', colorLabel: 'Cohort',
    })
    expect(labeled).toContain('Condition\tCohort\tcount')
    expect(labeled).toContain(
      'row_id\tCondition\tCohort\tResponse\t\trow_id\tCondition\tCohort\tResponse\t\trow_id\tCondition\tCohort\tResponse',
    )
  })

  it('omits color columns when color is inactive', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = { ...defaultPlotState(dataset), plotType: 'swarm' as const, yColumn: 'y', groupColumn: 'condition' }
    const report = formatPlotSummaryToTsv(summarizePlot(prepareSwarm(dataset, state)))

    expect(report).toContain('condition\tcount')
    expect(report).not.toContain('\tcolor\t')
    expect(report).toContain('row_id\tcondition\ty\t\trow_id\tcondition\ty')
  })

  it('pads shorter category blocks and preserves prepare order', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = { ...defaultPlotState(dataset), plotType: 'swarm' as const, yColumn: 'y', groupColumn: 'condition' }
    const table = formatRepresentedDataTable(summarizePlot(prepareSwarm(dataset, state)))

    expect(table.headers).toEqual(['row_id', 'condition', 'y', '', 'row_id', 'condition', 'y'])
    expect(table.rows).toEqual([
      ['a', 'control', 1, '', 'c', 'treated', 5],
      ['b', 'control', 3, '', 'e', 'treated', 9],
    ])
  })

  it('creates one column block per group×color cluster', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = {
      ...defaultPlotState(dataset),
      plotType: 'swarm' as const,
      yColumn: 'y',
      groupColumn: 'condition',
      colorColumn: 'cohort',
    }
    const table = formatRepresentedDataTable(summarizePlot(prepareSwarm(dataset, state)), {
      groupLabel: 'Condition',
      colorLabel: 'Cohort',
      yLabel: 'Response',
    })

    expect(table.headers).toEqual([
      'row_id', 'Condition', 'Cohort', 'Response', '',
      'row_id', 'Condition', 'Cohort', 'Response', '',
      'row_id', 'Condition', 'Cohort', 'Response',
    ])
    expect(table.rows).toEqual([
      ['a', 'control', 'one', 1, '', 'b', 'control', 'two', 3, '', 'c', 'treated', 'one', 5],
      ['', '', '', '', '', '', '', '', '', '', 'e', 'treated', 'one', 9],
    ])
  })

  it('exposes aggregate stem values without runtime id bookkeeping', () => {
    expect(displayRepresentedRowId('aggregate:stem:"sub-CG380_ses-Recordings"')).toBe('sub-CG380_ses-Recordings')
    expect(displayRepresentedRowId('a')).toBe('a')

    const table = formatRepresentedDataTable({
      plotType: 'swarm',
      parameters: {
        ...defaultPlotState(new DatasetStore(edgeDataset)),
        plotType: 'swarm',
        groupColumn: 'condition',
        yColumn: 'y',
      },
      aggregateRows: [],
      representedRows: [
        { rowId: 'aggregate:stem:"file-one"', x: 'Ch-', y: 1.2, groupValue: 'Ch-', colorValue: null },
        { rowId: 'aggregate:stem:"file-two"', x: 'Ch+', y: 3.4, groupValue: 'Ch+', colorValue: null },
      ],
    }, { groupLabel: 'Cell Type', yLabel: 'Width (s) (mean)' })

    expect(table.headers).toEqual([
      'row_id', 'Cell Type', 'Width (s) (mean)', '',
      'row_id', 'Cell Type', 'Width (s) (mean)',
    ])
    expect(table.rows).toEqual([
      ['file-one', 'Ch-', 1.2, '', 'file-two', 'Ch+', 3.4],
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

  it('gives lines one block per group, with X beside each value', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = { ...defaultPlotState(dataset), plotType: 'line' as const, xColumn: 'x', yColumn: 'y', colorColumn: 'condition' }
    const summary = summarizePlot(preparePlotData(dataset, state))
    const labels = { xLabel: 'Radius', yLabel: 'Crossings', colorLabel: 'Condition' }
    const table = formatRepresentedDataTable(summary, labels)
    const block = ['row_id', 'Condition', 'Radius', 'Crossings']
    expect(table.headers).toEqual([...block, '', ...block])
    expect(table.rows.map((row) => [row[1], row[6]])[0]).toEqual(['control', 'treated'])
    const cells = table.rows.flatMap((row) => [row.slice(0, 4), row.slice(5)]).filter(([id]) => id !== '')
    expect(cells).toHaveLength(summary.representedRows.length)
    for (const { rowId, x, y, colorValue } of summary.representedRows) expect(cells).toContainEqual([rowId, colorValue, x, y])

    // Without color or group, there is a single block.
    const single = summarizePlot(preparePlotData(dataset, { ...state, colorColumn: null }))
    expect(formatRepresentedDataTable(single, labels).headers).toEqual(['row_id', 'Radius', 'Crossings'])
    // Group and color together give one block per combination.
    const both = formatRepresentedDataTable(summarizePlot(preparePlotData(dataset, { ...state, groupColumn: 'cohort' })), labels)
    expect(both.headers.slice(0, 6)).toEqual(['row_id', 'cohort', 'Condition', 'Radius', 'Crossings', ''])
    expect(formatSelectedRepresentedDataTable(summary, [summary.representedRows[0]!.rowId], labels)!.rows).toHaveLength(1)
  })

  it('gives both histograms one block per group, listing each value once under its own name', () => {
    const dataset = new DatasetStore(edgeDataset)
    for (const plotType of ['histogram', 'cumulativeHistogram'] as const) {
      const state = { ...defaultPlotState(dataset), plotType, xColumn: 'y', groupColumn: 'condition' }
      const table = formatRepresentedDataTable(summarizePlot(preparePlotData(dataset, state)), { xLabel: 'Response', yLabel: 'Count' })
      expect(table.headers).toEqual(['row_id', 'condition', 'Response', '', 'row_id', 'condition', 'Response'])
      expect(table.rows[0]).toEqual(['a', 'control', 1, '', 'c', 'treated', 5])
    }
  })

  it('builds selection Raw Data from selected represented rows only', () => {
    const dataset = new DatasetStore(edgeDataset)
    const state = { ...defaultPlotState(dataset), plotType: 'swarm' as const, yColumn: 'y', groupColumn: 'condition' }
    const summary = summarizePlot(prepareSwarm(dataset, state))

    expect(formatSelectedRepresentedDataTable(summary, [])).toBeNull()
    expect(formatSelectedRepresentedDataTable(summary, ['missing'])).toBeNull()

    const table = formatSelectedRepresentedDataTable(summary, ['a', 'c'])
    expect(table).toEqual({
      headers: ['row_id', 'condition', 'y', '', 'row_id', 'condition', 'y'],
      rows: [['a', 'control', 1, '', 'c', 'treated', 5]],
    })
    expect(representedDataTableToTsv(table!)).toBe([
      'row_id\tcondition\ty\t\trow_id\tcondition\ty',
      'a\tcontrol\t1\t\tc\ttreated\t5',
    ].join('\n'))
  })
})
