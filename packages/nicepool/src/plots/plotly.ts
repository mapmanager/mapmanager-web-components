import type * as Plotly from 'plotly.js'

import type { LegendPosition, NicePoolSelection, NicePoolTheme, RowId } from '../core/types'
import type {
  PreparedDistributionData,
  PreparedHistogramData,
  PreparedLineData,
  PreparedPlotData,
  PreparedPoint,
  PreparedSwarmData,
  PreparedSwarmPoint,
} from './types'

export interface PlotlySpecification {
  traces: Plotly.Data[]
  layout: Partial<Plotly.Layout>
  config: Partial<Plotly.Config>
}

/** Plotly renderer used for raw scatter and swarm point traces. */
export type PointTraceType = 'scatter' | 'scattergl'

/** Marker fill for selected points (user and programmatic selection). */
const SELECTION_MARKER_COLOR = '#eab308'

/** Plotly's default colors, set explicitly so that a group has one color in every plot type. */
const SERIES_COLORS = [
  '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf',
]

/** Value that sets the color of a point, bin or line. */
function colorName({ colorValue, groupValue }: { colorValue: string | null; groupValue: string | null }): string {
  return colorValue ?? groupValue ?? 'data'
}

/** Color of a series, from the place of its name among all names. */
function seriesColor(names: readonly string[], name: string): string {
  return SERIES_COLORS[Math.max(0, names.indexOf(name)) % SERIES_COLORS.length]!
}

/** Points of each color, in color order. */
function groupedPoints<T extends PreparedPoint>(
  points: readonly T[],
  names: readonly string[],
): readonly [string, readonly T[]][] {
  const groups = new Map<string, T[]>()
  for (const point of points) {
    const label = colorName(point)
    const group = groups.get(label) ?? []
    group.push(point)
    groups.set(label, group)
  }
  return [...groups.entries()].sort(([left], [right]) => names.indexOf(left) - names.indexOf(right))
}

function selectedPointIndices(points: readonly PreparedPoint[], selection: NicePoolSelection): number[] {
  const selected = new Set(selection.selectedRowIds)
  return points.flatMap((point, index) => selected.has(point.rowId) ? [index] : [])
}

function pointTrace(
  name: string,
  color: string,
  points: readonly PreparedPoint[],
  selection: NicePoolSelection,
  pointSize: number,
  showHover: boolean,
  pointTraceType: PointTraceType,
): Plotly.Data {
  return {
    type: pointTraceType,
    mode: 'markers',
    name,
    x: points.map(({ x }) => x),
    y: points.map(({ y }) => y),
    customdata: points.map(({ rowId }) => [rowId]),
    selectedpoints: selectedPointIndices(points, selection),
    marker: { size: pointSize, color },
    selected: { marker: { size: pointSize + 4, color: SELECTION_MARKER_COLOR } },
    unselected: { marker: { opacity: selection.selectedRowIds.length ? 0.28 : 0.9 } },
    ...(showHover
      ? { hovertemplate: 'row=%{customdata[0]}<br>x=%{x}<br>y=%{y}<extra>%{fullData.name}</extra>' }
      : { hoverinfo: 'none' }),
  } as unknown as Plotly.Data
}

function selectedPointOverlay(
  points: readonly PreparedPoint[],
  selection: NicePoolSelection,
  pointSize: number,
  pointTraceType: PointTraceType,
): Plotly.Data | null {
  const selected = new Set(selection.selectedRowIds)
  const selectedPoints = points.filter(({ rowId }) => selected.has(rowId))
  if (!selectedPoints.length) return null
  return {
    type: pointTraceType,
    mode: 'markers',
    name: 'Selected',
    x: selectedPoints.map(({ x }) => x),
    y: selectedPoints.map(({ y }) => y),
    marker: { size: pointSize + 4, color: SELECTION_MARKER_COLOR },
    meta: { nicepoolSelectionOverlay: true },
    showlegend: false,
    hoverinfo: 'skip',
  } as unknown as Plotly.Data
}

const SUMMARY_OVERLAY_COLOR = '#6b7280'

function swarmOverlays(data: PreparedSwarmData, pointTraceType: PointTraceType): Plotly.Data[] {
  if (!data.state.showMean && !data.state.showErrorBars) return []
  const groups = new Map<string, { centerX: number; values: number[] }>()
  for (const point of data.points) {
    const key = JSON.stringify([point.category, point.colorValue])
    const group = groups.get(key) ?? { centerX: point.centerX, values: [] }
    group.values.push(point.y)
    groups.set(key, group)
  }
  const x: number[] = []
  const y: number[] = []
  const error: number[] = []
  for (const { centerX, values } of groups.values()) {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length
    const variance = values.length > 1
      ? values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1)
      : 0
    const std = Math.sqrt(variance)
    x.push(centerX)
    y.push(mean)
    error.push(data.state.errorBarType === 'sem' ? std / Math.sqrt(values.length) : std)
  }
  const trace: Plotly.Data = {
    type: pointTraceType,
    mode: data.state.showMean || data.state.showErrorBars ? 'markers' : 'none',
    name: `mean ± ${data.state.errorBarType}`,
    x,
    y,
    marker: data.state.showMean
      ? { symbol: 'line-ew', size: 18, color: SUMMARY_OVERLAY_COLOR, line: { color: SUMMARY_OVERLAY_COLOR, width: 3 } }
      : { size: 1, color: 'rgba(0,0,0,0)' },
    hoverinfo: 'skip',
    showlegend: false,
    ...(data.state.showErrorBars
      ? { error_y: { type: 'data' as const, array: error, visible: true, color: SUMMARY_OVERLAY_COLOR, thickness: 2, width: 6 } }
      : {}),
  }
  return [trace]
}

/**
 * Box/violin shapes plus NicePool-owned raw markers and selection overlay.
 *
 * Sample points use SVG ``scatter`` (not WebGL) so they layer with Plotly's SVG
 * box/violin traces. Jitter lives in prepared coordinates; Plotly sample
 * points are disabled.
 */
function distributionTraces(
  data: PreparedDistributionData,
  names: readonly string[],
  selection: NicePoolSelection,
): Plotly.Data[] {
  const grouped = groupedPoints<PreparedSwarmPoint>(data.points, names)
  const shapes = grouped.map(([name, points]) => ({
    type: data.type,
    name,
    line: { color: seriesColor(names, name) },
    // Category center (no jitter) so the distribution shape stays on the tick.
    x: points.map((point) => point.centerX),
    y: points.map((point) => point.y),
    showlegend: data.state.showLegend,
    hoverinfo: 'skip',
    ...(data.type === 'box'
      ? { boxpoints: false as const }
      : {
          points: false as const,
          box: { visible: true },
          meanline: { visible: true },
        }),
  } as unknown as Plotly.Data))
  // SVG scatter keeps raw points and the yellow overlay above the SVG shapes.
  const pointRenderer: PointTraceType = 'scatter'
  const raw = data.state.showRaw
    ? grouped.map(([name, points]) => ({
        ...pointTrace(
          name,
          seriesColor(names, name),
          points,
          selection,
          data.state.pointSize,
          data.state.showHover,
          pointRenderer,
        ),
        // Shapes own the legend; raw markers would otherwise duplicate entries.
        showlegend: false,
      }))
    : []
  const traces = [...shapes, ...raw]
  if (data.state.showRaw) {
    const overlay = selectedPointOverlay(
      data.points,
      selection,
      data.state.pointSize,
      pointRenderer,
    )
    if (overlay) traces.push(overlay)
  }
  return traces
}

function histogramTraces(data: PreparedHistogramData, names: readonly string[]): Plotly.Data[] {
  const grouped = new Map<string, { name: string; colorIndex: number; color: string; bins: typeof data.bins }>()
  for (const bin of data.bins) {
    const key = JSON.stringify([bin.groupValue, bin.colorValue])
    const name = [bin.groupValue, bin.colorValue].filter((value) => value !== null).join(' / ') || 'data'
    const bins = [...(grouped.get(key)?.bins ?? []), bin]
    grouped.set(key, { name, colorIndex: names.indexOf(colorName(bin)), color: seriesColor(names, colorName(bin)), bins })
  }
  const series = [...grouped.values()].sort((left, right) => left.colorIndex - right.colorIndex)
  return series.map(({ name, color, bins }) => data.type === 'histogram'
    ? ({
        type: 'bar', name,
        x: bins.map(({ center }) => center),
        y: bins.map(({ count }) => count),
        width: bins.map(({ lower, upper }) => upper - lower),
        marker: { color },
        opacity: grouped.size > 1 ? 0.65 : 0.9,
        hovertemplate: 'bin=%{x}<br>count=%{y}<extra>%{fullData.name}</extra>',
      } as Plotly.Data)
    : ({
        type: 'scatter', mode: 'lines', name,
        x: [bins[0]!.lower, ...bins.map(({ upper }) => upper)],
        y: [0, ...bins.map(({ cumulativeProportion }) => cumulativeProportion)],
        line: { shape: 'hv', color },
        hovertemplate: 'x=%{x}<br>cumulative=%{y:.3f}<extra>%{fullData.name}</extra>',
      } as Plotly.Data))
}

function lineTraces(
  data: PreparedLineData,
  names: readonly string[],
  selection: NicePoolSelection,
  pointTraceType: PointTraceType,
): Plotly.Data[] {
  const { state, lines } = data
  // One legend entry per color value. It shows or hides every line of that color.
  const named = new Set<string>()
  const traces = lines.map(({ colorValue, groupValue, points }) => {
    const name = colorName({ colorValue, groupValue })
    const color = seriesColor(names, name)
    const showlegend = !named.has(name)
    named.add(name)
    const label = colorValue !== null && groupValue !== null ? `${colorValue} / ${groupValue}` : name
    return {
      type: pointTraceType,
      mode: 'lines+markers',
      name,
      legendgroup: name,
      showlegend,
      x: points.map(({ x }) => x),
      y: points.map(({ mean }) => mean),
      // Only a point made from a single row can be selected.
      customdata: points.map(({ rowId }) => rowId),
      line: { color, width: 2 },
      marker: { color, size: state.pointSize },
      ...(state.showErrorBars
        ? {
            error_y: {
              type: 'data',
              array: points.map((point) => point[state.errorBarType] ?? 0),
              visible: true,
              color,
              thickness: 1,
              width: 0,
            },
          }
        : {}),
      ...(state.showHover
        ? { text: points.map(({ count }) => `n=${count}`), hovertemplate: `${label}<br>x=%{x}<br>mean=%{y}<br>%{text}<extra></extra>` }
        : { hoverinfo: 'none' }),
    } as unknown as Plotly.Data
  })
  const selectable = lines.flatMap(({ groupValue, colorValue, points }) => points.flatMap(({ x, mean, rowId }) =>
    rowId === null ? [] : [{ rowId, x, y: mean, groupValue, colorValue, sourceIndex: -1 }]))
  const overlay = selectedPointOverlay(selectable, selection, state.pointSize, pointTraceType)
  return overlay ? [...traces, overlay] : traces
}

function legendLayout(position: LegendPosition): Partial<Plotly.Legend> {
  if (position === 'bottom') return { orientation: 'h', x: 0.5, xanchor: 'center', y: -0.2, yanchor: 'top' }
  if (position === 'top') return { orientation: 'h', x: 0.5, xanchor: 'center', y: 1.08, yanchor: 'bottom' }
  if (position === 'left') return { orientation: 'v', x: -0.03, xanchor: 'right', y: 1, yanchor: 'top' }
  return { orientation: 'v', x: 1.02, xanchor: 'left', y: 1, yanchor: 'top' }
}

/** Convert prepared plot data into Plotly-only trace and layout objects. */
export function buildPlotlySpecification(
  data: PreparedPlotData,
  selection: NicePoolSelection,
  theme: NicePoolTheme,
  pointTraceType: PointTraceType,
): PlotlySpecification {
  const names = data.colorNames ?? [...new Set(data.points.map(colorName))].sort((left, right) => left.localeCompare(right))
  let traces: Plotly.Data[]
  if (data.type === 'box' || data.type === 'violin') {
    traces = distributionTraces(data, names, selection)
  } else if (data.type === 'histogram' || data.type === 'cumulativeHistogram') {
    traces = histogramTraces(data, names)
  } else if (data.type === 'line') {
    traces = lineTraces(data, names, selection, pointTraceType)
  } else {
    // Plotly renders WebGL canvases above SVG traces regardless of trace-array
    // order. Keep raw, summary, and selection point layers in the same renderer
    // family so their declared order is honored without giving up WebGL for
    // large datasets. SVG remains the existing fallback when WebGL is absent.
    traces = data.state.showRaw
      ? groupedPoints(data.points, names).map(([name, points]) => pointTrace(
          name, seriesColor(names, name), points, selection, data.state.pointSize, data.state.showHover,
          pointTraceType,
        ))
      : []
    if (data.type === 'swarm') traces.push(...swarmOverlays(data, pointTraceType))
    if (data.state.showRaw) {
      const overlay = selectedPointOverlay(
        data.points, selection, data.state.pointSize, pointTraceType,
      )
      if (overlay) traces.push(overlay)
    }
  }
  const dark = theme === 'dark'
  const axisStyle: Partial<Plotly.LayoutAxis> = {
    // Makes room for long or tilted labels, so the axis title stays clear of them.
    // Without it, Plotly can also leave the title where the previous plot had it.
    automargin: true,
    color: dark ? '#d1d5db' : '#374151',
    showline: data.state.showAxes,
    ticks: data.state.showAxes ? 'outside' : '',
    showticklabels: data.state.showAxes,
    zeroline: data.state.showAxes,
    linecolor: dark ? '#9ca3af' : '#6b7280',
    gridcolor: dark ? '#374151' : '#e5e7eb',
    zerolinecolor: dark ? '#6b7280' : '#9ca3af',
  }
  const categoricalNumericX = data.type === 'swarm'
    || data.type === 'box'
    || data.type === 'violin'
  const layout: Partial<Plotly.Layout> = {
    autosize: true,
    margin: {
      l: data.state.legendPosition === 'left' && data.state.showLegend ? 110 : 58,
      r: data.state.legendPosition === 'right' && data.state.showLegend ? 110 : 20,
      t: data.state.legendPosition === 'top' && data.state.showLegend ? 58 : 24,
      b: data.state.legendPosition === 'bottom' && data.state.showLegend ? 90 : 64,
    },
    paper_bgcolor: dark ? '#111827' : '#ffffff',
    plot_bgcolor: dark ? '#111827' : '#ffffff',
    font: { color: dark ? '#e5e7eb' : '#172033' },
    dragmode: ['scatter', 'swarm', 'box', 'violin', 'line'].includes(data.type) ? 'lasso' : 'zoom',
    selectionrevision: JSON.stringify(selection.selectedRowIds),
    showlegend: data.state.showLegend,
    // Plotly click events use its point-picking/hover pipeline. Keep that
    // pipeline active and suppress only the visible label at trace level.
    hovermode: 'closest',
    legend: data.type === 'line' && data.state.legendPosition === 'bottom'
      // Pinned to the bottom edge, so it clears the X axis at any plot height.
      ? { orientation: 'h', x: 0.5, xanchor: 'center', yref: 'container', y: 0, yanchor: 'bottom' }
      : legendLayout(data.state.legendPosition),
    uirevision: 'nicepool',
    xaxis: categoricalNumericX
      ? {
          ...axisStyle,
          // Category plots use numeric positions starting at zero. A numeric
          // zero line would otherwise look like an unrequested grid line through
          // the first category.
          zeroline: false,
          title: { text: data.state.showAxes ? data.axisLabels.x : '' },
          showgrid: data.state.showVerticalGrid,
          tickmode: 'array',
          tickvals: data.categories.map((_, index) => index),
          ticktext: [...data.categories],
          tickangle: -25,
        }
      : {
          ...axisStyle,
          title: { text: data.state.showAxes ? data.axisLabels.x : '' },
          showgrid: data.state.showVerticalGrid,
        },
    yaxis: {
      ...axisStyle,
      // The gap to the labels in pixels. Plotly's own gap nearly touches long labels.
      title: { text: data.state.showAxes ? data.axisLabels.y : '', standoff: 8 },
      showgrid: data.state.showHorizontalGrid,
    },
    ...(data.type === 'histogram' ? { barmode: 'overlay' as const } : {}),
  }
  return {
    traces,
    layout,
    config: { responsive: true, displaylogo: false, displayModeBar: data.state.showPlotlyToolbar },
  }
}

interface PlotlySelectedPoint {
  customdata?: unknown
  data?: { meta?: unknown }
}

interface PlotlySelectionEvent {
  points?: PlotlySelectedPoint[]
}

function rowIdFromCustomData(value: unknown): RowId | null {
  if (Array.isArray(value) && value[0] != null) return String(value[0])
  return value == null ? null : String(value)
}

function isSelectionOverlayPoint(point: PlotlySelectedPoint): boolean {
  const meta = point.data?.meta
  return !!meta && typeof meta === 'object'
    && (meta as { nicepoolSelectionOverlay?: unknown }).nicepoolSelectionOverlay === true
}

/** Return whether every reported Plotly point belongs to the display-only selection overlay. */
export function isSelectionOverlayEvent(event: PlotlySelectionEvent | null | undefined): boolean {
  const points = event?.points ?? []
  return points.length > 0 && points.every(isSelectionOverlayPoint)
}

/** Decode stable row IDs from Plotly click or area-selection event data. */
export function rowIdsFromPlotlyEvent(event: PlotlySelectionEvent | null | undefined): RowId[] {
  const ids = (event?.points ?? []).filter((point) => !isSelectionOverlayPoint(point)).flatMap(({ customdata }) => {
    const rowId = rowIdFromCustomData(customdata)
    return rowId === null ? [] : [rowId]
  })
  return [...new Set(ids)]
}
