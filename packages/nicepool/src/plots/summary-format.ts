import type { PlotSummary, RepresentedDataRow } from './types'

const AGGREGATE_COLUMNS = ['count', 'min', 'max', 'mean', 'median', 'std', 'sem', 'cv', 'first', 'second', 'last'] as const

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

function blockKey(groupValue: string | null, colorValue: string | null): string {
  return JSON.stringify([groupValue, colorValue])
}

/**
 * Column-block order for Raw Data.
 * Group-only: one block per group. With color: one block per (group, color) that
 * appears on the plot, group order then color order (matches Summary rows).
 */
function dataBlocks(
  rows: readonly RepresentedDataRow[],
  isCategorical: boolean,
  includeColor: boolean,
): readonly { groupValue: string | null; colorValue: string | null }[] {
  const groups = [...new Set(rows.map((row) => isCategorical ? categoryKey(row) : row.groupValue))]
  // Categorical rows already come in axis order.
  if (!isCategorical) groups.sort((left, right) => (left ?? '').localeCompare(right ?? ''))
  if (!includeColor) {
    return groups.map((groupValue) => ({ groupValue, colorValue: null }))
  }

  const colors = [...new Set(rows.map((row) => row.colorValue).filter((value): value is string => value !== null))]
    .sort((left, right) => left.localeCompare(right))
  const present = new Set(rows.map((row) => blockKey(isCategorical ? categoryKey(row) : row.groupValue, row.colorValue)))
  const blocks: { groupValue: string | null; colorValue: string | null }[] = []
  for (const groupValue of groups) {
    for (const colorValue of colors) {
      if (present.has(blockKey(groupValue, colorValue))) {
        blocks.push({ groupValue, colorValue })
      }
    }
  }
  return blocks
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
 * Raw Data layout for the current selection only.
 *
 * Filters ``summary.representedRows`` to ``selectedRowIds``, then reuses
 * {@link formatRepresentedDataTable}. Returns ``null`` when nothing is selected
 * or no selected id appears in the active plot's represented rows.
 */
export function formatSelectedRepresentedDataTable(
  summary: PlotSummary,
  selectedRowIds: readonly string[],
  options: RepresentedDataTableOptions = {},
): RepresentedDataTable | null {
  if (!selectedRowIds.length) return null
  const selected = new Set(selectedRowIds)
  const representedRows = summary.representedRows.filter(({ rowId }) => selected.has(rowId))
  if (!representedRows.length) return null
  return formatRepresentedDataTable({ ...summary, representedRows }, options)
}

/** Serialize a represented-data table to TSV (headers + rows). */
export function representedDataTableToTsv(table: RepresentedDataTable): string {
  return [row(table.headers), ...table.rows.map((cells) => row(cells))].join('\n')
}

/**
 * Build the Raw Data table for the summary panel and TSV copy.
 *
 * One column block per group, or group×color when Color by is set. A line also
 * lists X, and a histogram lists its values once. Scatter keeps long-form rows.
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

  if (summary.plotType === 'scatter') {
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

  const isCategorical = CATEGORICAL_PLOT_TYPES.has(summary.plotType)
  const includeGroup = isCategorical || groupColumn !== null
  const xLabel = options.xLabel ?? 'x'
  // The X and Y of a histogram row are the same value, which its X axis describes.
  const valueLabels = isCategorical ? [yLabel] : summary.plotType === 'line' ? [xLabel, yLabel] : [xLabel]
  const values = ({ x, y }: RepresentedDataRow): unknown[] => summary.plotType === 'line' ? [x, y] : [y]
  const blockHeaders = ['row_id', ...(includeGroup ? [groupLabel] : []), ...(includeColor ? [colorLabel] : []), ...valueLabels]

  const blocks = dataBlocks(summary.representedRows, isCategorical, includeColor)
  const byBlock = new Map<string, RepresentedDataRow[]>()
  for (const block of blocks) byBlock.set(blockKey(block.groupValue, block.colorValue), [])
  for (const represented of summary.representedRows) {
    const key = blockKey(isCategorical ? categoryKey(represented) : represented.groupValue, includeColor ? represented.colorValue : null)
    byBlock.get(key)?.push(represented)
  }

  // One block per cluster: row_id [, group] [, color], values. Empty spacer column before blocks after the first.
  const headers: string[] = []
  for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
    if (blockIndex > 0) headers.push('')
    headers.push(...blockHeaders)
  }

  const maxLength = blocks.reduce((longest, block) => Math.max(longest, byBlock.get(blockKey(block.groupValue, block.colorValue))!.length), 0)
  const rows: unknown[][] = []
  for (let index = 0; index < maxLength; index += 1) {
    const cells: unknown[] = []
    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
      if (blockIndex > 0) cells.push('')
      const block = blocks[blockIndex]!
      const point = byBlock.get(blockKey(block.groupValue, block.colorValue))![index]
      if (!point) {
        cells.push(...blockHeaders.map(() => ''))
        continue
      }
      cells.push(displayRepresentedRowId(point.rowId))
      if (includeGroup) cells.push(block.groupValue ?? '')
      if (includeColor) cells.push(block.colorValue ?? '')
      cells.push(...values(point))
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
    ? ['count', 'min', 'q1', 'median', 'q3', 'max', 'iqr', 'mean', 'std', 'sem', 'cv', 'first', 'second', 'last'] as const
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
