/** Scalar values accepted at the NicePool dataset boundary. */
export type NicePoolValue = string | number | boolean | null

/** One row in the caller-provided authoritative dataset. */
export type NicePoolRow = Readonly<Record<string, NicePoolValue>>

export type ColumnType = 'number' | 'string' | 'boolean' | 'categorical'

/** Optional caller-owned declaration for one dataset column. */
export interface ColumnSchema {
  name: string
  type: ColumnType
  axis_label: string
  category?: string
  categorical?: boolean
}

/** Caller-authored recipe for deriving one row per group from source rows. */
export interface AggregationConfig {
  /** Source column whose distinct values define aggregate rows. */
  groupByColumn: string
  /** Source columns copied only when constant within every aggregate group. */
  preserveColumns: readonly string[]
}

/** Complete table payload accepted by dataset reset and state-preserving replacement APIs. */
export interface DatasetInput {
  rows: readonly NicePoolRow[]
  rowIdColumn: string
  schema?: readonly ColumnSchema[]
  preFilterColumns?: readonly string[]
  aggregation?: AggregationConfig
}

/** Stable external row identity. */
export type RowId = string

/** Primary and multi-row selection owned by the NicePool engine. */
export interface NicePoolSelection {
  primaryRowId: RowId | null
  selectedRowIds: readonly RowId[]
}

export type PlotType = 'scatter' | 'swarm' | 'box' | 'violin' | 'histogram' | 'cumulativeHistogram' | 'line'
export type ErrorBarType = 'std' | 'sem'
export type PlotLayout = '1x1' | '1x2' | '2x1' | '2x2'
export type LegendPosition = 'bottom' | 'right' | 'top' | 'left'
export type NicePoolTheme = 'dark' | 'light'
export type DataLevel = 'source' | 'aggregate'
export type AggregateStatistic = 'mean' | 'median' | 'std' | 'sem' | 'min' | 'max' | 'cv' | 'count' | 'first' | 'second' | 'last'

/** Serializable configuration for one Slice 1 plot. */
export interface PlotState {
  plotType: PlotType
  dataLevel: DataLevel
  aggregateStatistic: AggregateStatistic
  preFilters: Readonly<Record<string, NicePoolValue>>
  xColumn: string
  yColumn: string
  groupColumn: string | null
  colorColumn: string | null
  useAbsoluteValue: boolean
  removeValuesThreshold: number | null
  swarmJitterAmount: number
  swarmGroupOffset: number
  jitterSeed: number
  histogramBins: number
  showRaw: boolean
  showMean: boolean
  showErrorBars: boolean
  errorBarType: ErrorBarType
  pointSize: number
  showLegend: boolean
  legendPosition: LegendPosition
  showPlotlyToolbar: boolean
  showHover: boolean
  showAxes: boolean
  showHorizontalGrid: boolean
  showVerticalGrid: boolean
  cvEpsilon: number
}

/** Serializable state for the complete four-slot plotting workspace. */
export interface NicePoolState {
  schemaVersion: 1
  layout: PlotLayout
  activePlotIndex: number
  plots: readonly [PlotState, PlotState, PlotState, PlotState]
}

/** Named complete plotting workspace. */
export interface NicePoolPreset {
  schemaVersion: 1
  name: string
  state: NicePoolState
}

/** Dataset-aware overrides accepted by {@link createNicePoolState}. */
export interface NicePoolStateOverrides {
  layout?: PlotLayout
  activePlotIndex?: number
  plots?: readonly Partial<PlotState>[]
}

/** Named dataset-aware overrides used to construct a complete preset. */
export interface NicePoolPresetDefinition {
  name: string
  state: NicePoolStateOverrides
}

/** Error raised when a complete dataset cannot satisfy the public contract. */
export class DatasetValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DatasetValidationError'
  }
}

/** Error raised when plot state is incompatible with the current dataset. */
export class PlotConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PlotConfigurationError'
  }
}

/** Error raised when caller-supplied serialized state violates its contract. */
export class StateValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StateValidationError'
  }
}
