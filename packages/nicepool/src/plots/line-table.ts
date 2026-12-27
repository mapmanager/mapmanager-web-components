import type { ColumnSchema, NicePoolRow, NicePoolValue } from '../core/types'
import type { PreparedLineData } from './types'

/** Table behind a line plot: one row per X value, and a mean, error and count column for each line. */
export function lineTable({ axisLabels, lines, state }: PreparedLineData): {
  columns: readonly ColumnSchema[]
  rows: readonly NicePoolRow[]
  rowIdColumn: string
} {
  const errorLabel = state.errorBarType === 'sem' ? 'SE' : 'SD'
  const columns: ColumnSchema[] = [{ name: 'x', type: 'number', axis_label: axisLabels.x }]
  const byX = new Map<number, Record<string, NicePoolValue>>()
  for (const { points } of lines) for (const { x } of points) byX.set(x, { x })
  lines.forEach(({ colorValue, groupValue, points }, index) => {
    const prefix = [colorValue, groupValue].filter((value) => value !== null).join(' / ')
    for (const label of ['mean', errorLabel, 'n']) {
      const name = `${index}_${label}`
      columns.push({ name, type: 'number', axis_label: prefix ? `${prefix} ${label}` : label })
      for (const row of byX.values()) row[name] = null
    }
    for (const point of points) {
      const row = byX.get(point.x)!
      row[`${index}_mean`] = point.mean
      row[`${index}_${errorLabel}`] = point[state.errorBarType]
      row[`${index}_n`] = point.count
    }
  })
  return { columns, rows: [...byX.values()].sort((left, right) => Number(left.x) - Number(right.x)), rowIdColumn: 'x' }
}
