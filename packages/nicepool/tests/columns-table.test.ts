import { describe, expect, it } from 'vitest'

import type { ColumnSchema } from '../src/core/types'
import { columnsTable } from '../src/vue/columnsTable'

describe('columns table', () => {
  it('has one row per column, keys in supplied order, and description last', () => {
    // Callers may supply keys that ColumnSchema does not declare.
    const schema = [
      { name: 'id', description: 'Row identity.', type: 'string', axis_label: 'ID', category: undefined },
      { name: 'length', type: 'number', axis_label: 'Length (µm)', units: 'µm', categorical: false, limits: [0, 1] },
    ] as unknown as ColumnSchema[]
    const table = columnsTable(schema)

    expect(table.columns.map(({ name }) => name)).toEqual([
      'name', 'type', 'axis_label', 'units', 'categorical', 'limits', 'description',
    ])
    expect(table.columns.map(({ axis_label }) => axis_label)).toEqual(table.columns.map(({ name }) => name))
    expect(table.rows).toEqual([
      { name: 'id', type: 'string', axis_label: 'ID', units: null, categorical: null, limits: null, description: 'Row identity.' },
      { name: 'length', type: 'number', axis_label: 'Length (µm)', units: 'µm', categorical: false, limits: '[0,1]', description: null },
    ])
  })

  it('omits description when no column has one', () => {
    expect(columnsTable([{ name: 'a', type: 'number', axis_label: 'A' }]).columns.map(({ name }) => name))
      .toEqual(['name', 'type', 'axis_label'])
  })
})
