import type { PlotSummary, RepresentedDataRow } from './types'

const AGGREGATE_COLUMNS = ['count', 'first', 'second', 'last', 'min', 'max', 'mean', 'median', 'std', 'sem', 'cv'] as const

const CATEGORICAL_PLOT_TYPES = new Set(['swarm', 'box', 'violin'])

export interface RepresentedDataTable {
  headers: readonly string[]
  rows: readonly (readonly unknown[])[]
}

export interface RepresentedDataTableOptions {
  xLabel?: string
  yLabel?: string
  groupLabel?: string | null
  colorLabel?: string | null
}

function cell(value: unknown): string {
  if (value === null || value === undefined) return ''
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  return text.replaceAll('\t', ' ').replaceAll('\r', ' ').replaceAll('\n', ' ')
}

function row(values: readonly unknown[]): string {
  return values.map(cell).join('\t')
}

function categoryKey(row: RepresentedDataRow): string {
  return row.groupValue ?? String(row.x)
}

/**
 * Display label for a represented row id.
 * Aggregate ids look like `aggregate:stem:"file-stem"`; expose the stem value only.
 */
export function displayRepresentedRowId(rowId: string): string {
  if (!rowId.startsWith('aggregate:')) return rowId
  const separator = rowId.indexOf(':', 'aggregate:'.length)
  if (separator < 0) return rowId
  const encoded = rowId.slice(separator + 1)
  try {
    return String(JSON.parse(encoded))
  } catch {
    return encoded
  }
}

/**
 * Build the Raw Data table for the summary panel and TSV copy.
 *
 * Swarm/box/violin use one column block per x-axis category (spreadsheet-oriented).
 * Other plot types keep one long-form row per represented point.
 */
export function formatRepresentedDataTable(
  summary: PlotSummary,
  options: RepresentedDataTableOptions = {},
): RepresentedDataTable {
  const yLabel = options.yLabel ?? 'y'
  const groupColumn = summary.parameters.groupColumn
  const groupLabel = options.groupLabel ?? groupColumn ?? 'group'
  const colorColumn = summary.parameters.colorColumn
  const colorLabel = options.colorLabel ?? colorColumn ?? 'color'
  const includeColor = colorColumn !== null

  if (!CATEGORICAL_PLOT_TYPES.has(summary.plotType)) {
    const headers = [
      'row_id',
      options.xLabel ?? 'x',
      yLabel,
      ...(groupColumn ? [groupLabel] : []),
      ...(includeColor ? [colorLabel] : []),
    ]
    const rows = summary.representedRows.map((represented) => [
      displayRepresentedRowId(represented.rowId),
      represented.x,
      represented.y,
      ...(groupColumn ? [represented.groupValue ?? ''] : []),
      ...(includeColor ? [represented.colorValue ?? ''] : []),
    ])
    return { headers, rows }
  }

  const categories: string[] = []
  const byCategory = new Map<string, RepresentedDataRow[]>()
  for (const represented of summary.representedRows) {
    const category = categoryKey(represented)
    const bucket = byCategory.get(category)
    if (bucket) {
      bucket.push(represented)
    } else {
      categories.push(category)
      byCategory.set(category, [represented])
    }
  }

  // One block per category: row_id, group label, y label [, color]. Headers repeat across blocks.
  const headers: string[] = []
  for (let index = 0; index < categories.length; index += 1) {
    headers.push('row_id', groupLabel, yLabel)
    if (includeColor) headers.push(colorLabel)
  }

  const maxLength = categories.reduce((longest, category) => Math.max(longest, byCategory.get(category)!.length), 0)
  const rows: unknown[][] = []
  for (let index = 0; index < maxLength; index += 1) {
    const cells: unknown[] = []
    for (const category of categories) {
      const point = byCategory.get(category)![index]
      if (!point) {
        cells.push('', '', '')
        if (includeColor) cells.push('')
        continue
      }
      cells.push(displayRepresentedRowId(point.rowId), category, point.y)
      if (includeColor) cells.push(point.colorValue ?? '')
    }
    rows.push(cells)
  }
  return { headers, rows }
}

/** Format the full Python-compatible plot report for clipboard export. */
export function formatPlotSummaryToTsv(
  summary: PlotSummary,
  options: {
    includeParameters?: boolean
    includeRepresentedRows?: boolean
    xLabel?: string
    yLabel?: string
    groupLabel?: string | null
    colorLabel?: string | null
  } = {},
): string {
  const includeParameters = options.includeParameters ?? true
  const includeRepresentedRows = options.includeRepresentedRows ?? true
  const groupColumn = summary.parameters.groupColumn
  const colorColumn = summary.parameters.colorColumn
  const dimensionHeaders = [
    ...(groupColumn ? [options.groupLabel ?? groupColumn] : []),
    ...(colorColumn ? [options.colorLabel ?? colorColumn] : []),
  ]
  const dimensions = (groupValue: string | null, colorValue: string | null): unknown[] => [
    ...(groupColumn ? [groupValue] : []),
    ...(colorColumn ? [colorValue] : []),
  ]
  const lines: string[] = []
  if (includeParameters) {
    lines.push('=== Plot state ===')
    for (const [key, value] of Object.entries(summary.parameters)) {
      lines.push(row([key, value]))
    }
  }

  const aggregateColumns = summary.plotType === 'box' || summary.plotType === 'violin'
    ? ['count', 'first', 'second', 'last', 'min', 'q1', 'median', 'q3', 'max', 'iqr', 'mean', 'std', 'sem', 'cv'] as const
    : AGGREGATE_COLUMNS
  if (lines.length) lines.push('')
  lines.push('=== Summary table ===', row([...dimensionHeaders, ...aggregateColumns]))
  for (const aggregate of summary.aggregateRows) {
    lines.push(row([
      ...dimensions(aggregate.groupValue, aggregate.colorValue),
      ...aggregateColumns.map((column) => aggregate.statistics[column]),
    ]))
  }

  if (summary.bins) {
    lines.push('', '=== Bins ===', row([...dimensionHeaders, 'lower', 'upper', 'center', 'count', 'cumulative_count', 'cumulative_proportion']))
    for (const bin of summary.bins) lines.push(row([
      ...dimensions(bin.groupValue, bin.colorValue), bin.lower, bin.upper, bin.center,
      bin.count, bin.cumulativeCount, bin.cumulativeProportion,
    ]))
  }

  if (includeRepresentedRows) {
    const raw = formatRepresentedDataTable(summary, options)
    lines.push('', '=== Raw data ===', row(raw.headers))
    for (const rawRow of raw.rows) lines.push(row(rawRow))
  }
  return lines.join('\n')
}
