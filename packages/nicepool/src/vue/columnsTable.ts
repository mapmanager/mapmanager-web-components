import type { ColumnSchema, NicePoolRow, NicePoolValue } from '../core/types'

function scalar(value: unknown): NicePoolValue {
  if (value === null || value === undefined) return null
  return typeof value === 'object' ? JSON.stringify(value) : value as NicePoolValue
}

/**
 * Describe a dataset's columns as a table, with one row per column.
 *
 * Every key the caller supplied becomes a table column, including keys NicePool
 * does not use itself. Keys keep the order they were supplied in, except that
 * `description` comes last.
 */
export function columnsTable(schema: readonly ColumnSchema[]): {
  rows: readonly NicePoolRow[]
  columns: readonly ColumnSchema[]
} {
  const keys = new Set<string>()
  for (const column of schema) {
    for (const [key, value] of Object.entries(column)) if (value !== undefined) keys.add(key)
  }
  if (keys.delete('description')) keys.add('description')
  const names = [...keys]
  return {
    rows: schema.map((column) => {
      const values = column as unknown as Record<string, unknown>
      return Object.fromEntries(names.map((name) => [name, scalar(values[name])]))
    }),
    columns: names.map((name) => ({ name, type: 'string', axis_label: name })),
  }
}
