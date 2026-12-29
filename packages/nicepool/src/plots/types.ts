import type { DescriptiveStatistics, QuartileStatistics } from '../core/statistics'
import type { AggregateTable } from '../core/aggregation'
import type { NicePoolValue, PlotState, RowId } from '../core/types'

export interface PreparedPoint {
  rowId: RowId
  sourceIndex: number
  x: number | string
  y: number
  groupValue: string | null
  colorValue: string | null
}

export interface PreparedAxisLabels {
  x: string
  y: string
}

export interface PreparedScatterData {
  type: 'scatter'
  state: PlotState
  axisLabels: PreparedAxisLabels
  points: readonly PreparedPoint[]
}

export interface PreparedSwarmPoint extends PreparedPoint {
  x: number
  centerX: number
  category: string
}

export interface PreparedSwarmData {
  type: 'swarm'
  state: PlotState
  axisLabels: PreparedAxisLabels
  categories: readonly string[]
  points: readonly PreparedSwarmPoint[]
}

export interface PreparedDistributionData {
  type: 'box' | 'violin'
  state: PlotState
  axisLabels: PreparedAxisLabels
  categories: readonly string[]
  /** Jittered numeric coordinates (same contract as swarm) for raw + selection overlay. */
  points: readonly PreparedSwarmPoint[]
}

export interface PreparedHistogramBin {
  groupValue: string | null
  colorValue: string | null
  lower: number
  upper: number
  center: number
  count: number
  cumulativeCount: number
  cumulativeProportion: number
}

export interface PreparedHistogramData {
  type: 'histogram' | 'cumulativeHistogram'
  state: PlotState
  axisLabels: PreparedAxisLabels
  points: readonly PreparedPoint[]
  bins: readonly PreparedHistogramBin[]
}

/** Every row of one line at one X value. */
export interface PreparedLinePoint {
  x: number
  mean: number
  /** Sample standard deviation, or null for a single row. */
  std: number | null
  /** Standard error of the mean, or null for a single row. */
  sem: number | null
  count: number
  /** Row behind the point when there is exactly one, so that it can be selected. */
  rowId: RowId | null
}

/** One line: a combination of color and group, with points in ascending X order. */
export interface PreparedLine {
  groupValue: string | null
  colorValue: string | null
  points: readonly PreparedLinePoint[]
}

export interface PreparedLineData {
  type: 'line'
  state: PlotState
  axisLabels: PreparedAxisLabels
  /** The source rows that the means are made from. */
  points: readonly PreparedPoint[]
  lines: readonly PreparedLine[]
}

export type PreparedPlotData = (PreparedLineData | PreparedScatterData | PreparedSwarmData | PreparedDistributionData | PreparedHistogramData) & {
  /** Every value that sets a color, in color order. Includes values the filters hide, so colors stay the same. */
  colorNames?: readonly string[]
}

export interface SummaryRow {
  groupValue: string | null
  colorValue: string | null
  statistics: DescriptiveStatistics & Partial<QuartileStatistics>
}

export interface RepresentedDataRow {
  rowId: RowId
  x: NicePoolValue
  y: number
  groupValue: string | null
  colorValue: string | null
}

/** Structured report derived from the exact prepared data represented by a plot. */
export interface PlotSummary {
  plotType: PreparedPlotData['type']
  parameters: PlotState
  aggregateRows: readonly SummaryRow[]
  representedRows: readonly RepresentedDataRow[]
  bins?: readonly PreparedHistogramBin[]
}

/** Plotly-compatible output plus the prepared data and its report. */
export interface PreparedPlot {
  data: PreparedPlotData
  summary: PlotSummary
  aggregate?: AggregateTable
}
