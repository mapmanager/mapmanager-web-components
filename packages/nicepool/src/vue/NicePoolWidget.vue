<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { NicePoolEngine } from '../core/engine'
import { createNicePoolPresets, validateNicePoolPreset, validateNicePoolPresets, visiblePlotCount } from '../core/state'
import type { AggregateStatistic, ColumnSchema, DataLevel, DatasetInput, NicePoolPreset, NicePoolPresetDefinition, NicePoolSelection, NicePoolState, NicePoolTheme, NicePoolValue, PlotLayout, PlotState, RowId } from '../core/types'
import type { PreparedPlot, PlotSummary } from '../plots/types'
import { describeEmptyPlot } from '../plots/diagnostics'
import {
  formatPlotSummaryToTsv,
  formatRepresentedDataTable,
  formatSelectedRepresentedDataTable,
  representedDataTableToTsv,
} from '../plots/summary-format'
import { lineTable } from '../plots/line-table'
import PlotlyView from './PlotlyView.vue'
import ColumnSelectionTable from './ColumnSelectionTable.vue'
import NicePoolTable from './NicePoolTable.vue'
import { columnsTable } from './columnsTable'
import './widget.css'

const props = withDefaults(defineProps<{ dataset?: DatasetInput; presetStorageKey?: string; theme?: NicePoolTheme; showPresetEditing?: boolean; controlsCollapsed?: boolean; tablesCollapsed?: boolean }>(), {
  presetStorageKey: '',
  theme: 'dark',
  showPresetEditing: true,
  controlsCollapsed: false,
  tablesCollapsed: true,
})
const emit = defineEmits<{
  'selection-change': [selection: NicePoolSelection]
  'state-change': [state: NicePoolState]
  'presets-change': [presets: readonly NicePoolPreset[]]
  'theme-change': [theme: NicePoolTheme]
  'data-reset': []
  'data-replaced': []
}>()
const engine = new NicePoolEngine()
const preparedPlots = shallowRef<readonly PreparedPlot[]>([])
const selection = ref<NicePoolSelection>({ primaryRowId: null, selectedRowIds: [] })
const presets = ref<NicePoolPreset[]>([])
const selectedPresetName = ref('')
const presetName = ref('')
const error = ref<string | null>(null)
const revision = ref(0)
const activeTheme = ref<NicePoolTheme>(props.theme)
const presetEditingVisible = ref(props.showPresetEditing)
const defaultControlsWidth = 520
const maximumControlsWidth = 720
const controlsWidth = ref(props.controlsCollapsed ? 0 : defaultControlsWidth)
const expandedControlsWidth = ref(defaultControlsWidth)
const defaultTablesHeight = 220
const minimumTablesHeight = 80
const maximumTablesHeight = 900
const tablesHeight = ref(props.tablesCollapsed ? 0 : defaultTablesHeight)
const expandedTablesHeight = ref(defaultTablesHeight)
const transientStatus = ref('')
const activeTableTab = ref<'data' | 'columns' | 'aggregate' | 'selection' | 'summary'>('data')
let stopPointerResize: (() => void) | null = null
let statusTimeout: ReturnType<typeof setTimeout> | null = null

/** Footer text: transient copy/paste notices, otherwise live selection count. */
const footerStatus = computed(() => (
  transientStatus.value || `Selected ${selection.value.selectedRowIds.length}`
))

function showStatus(message: string): void {
  transientStatus.value = message
  if (statusTimeout !== null) clearTimeout(statusTimeout)
  statusTimeout = setTimeout(() => {
    transientStatus.value = ''
    statusTimeout = null
  }, 3_000)
}

function showCopyStatus(label: string, rowCount: number): void {
  showStatus(`Copied ${label} (${rowCount.toLocaleString()} ${rowCount === 1 ? 'row' : 'rows'})`)
}

function handleActionError(message: string): void {
  error.value = message
  showStatus('Copy failed')
}

function jsonClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function setTheme(theme: NicePoolTheme, userInitiated = false): void {
  activeTheme.value = theme
  if (userInitiated) emit('theme-change', theme)
}

function getTheme(): NicePoolTheme {
  return activeTheme.value
}

function setControlsWidth(width: number): void {
  const next = Math.min(maximumControlsWidth, Math.max(0, width))
  controlsWidth.value = next
  if (next > 0) expandedControlsWidth.value = next
}

function setControlsCollapsed(collapsed: boolean): void {
  if (collapsed) {
    if (controlsWidth.value > 0) expandedControlsWidth.value = controlsWidth.value
    controlsWidth.value = 0
  } else if (controlsWidth.value === 0) {
    controlsWidth.value = expandedControlsWidth.value
  }
}

function getControlsCollapsed(): boolean {
  return controlsWidth.value === 0
}

function setTablesHeight(height: number): void {
  const next = Math.min(maximumTablesHeight, Math.max(0, height))
  tablesHeight.value = next
  if (next > 0) expandedTablesHeight.value = Math.max(minimumTablesHeight, next)
}

function setTablesCollapsed(collapsed: boolean): void {
  if (collapsed) {
    if (tablesHeight.value > 0) expandedTablesHeight.value = tablesHeight.value
    tablesHeight.value = 0
  } else if (tablesHeight.value === 0) {
    tablesHeight.value = expandedTablesHeight.value
  }
}

function getTablesCollapsed(): boolean {
  return tablesHeight.value === 0
}

function startResize(axis: 'horizontal' | 'vertical', event: PointerEvent): void {
  event.preventDefault()
  stopPointerResize?.()
  const startPosition = axis === 'vertical' ? event.clientX : event.clientY
  const startValue = axis === 'vertical' ? controlsWidth.value : tablesHeight.value
  const onMove = (moveEvent: PointerEvent): void => {
    const position = axis === 'vertical' ? moveEvent.clientX : moveEvent.clientY
    if (axis === 'vertical') setControlsWidth(startValue + position - startPosition)
    else setTablesHeight(startValue - (position - startPosition))
  }
  const stop = (): void => {
    window.removeEventListener('pointermove', onMove)
    window.removeEventListener('pointerup', stop)
    window.removeEventListener('pointercancel', stop)
    document.body.classList.remove('nicepool-resizing')
    stopPointerResize = null
  }
  stopPointerResize = stop
  document.body.classList.add('nicepool-resizing')
  window.addEventListener('pointermove', onMove)
  window.addEventListener('pointerup', stop)
  window.addEventListener('pointercancel', stop)
}

function resizeWithKeyboard(axis: 'horizontal' | 'vertical', event: KeyboardEvent): void {
  const step = event.shiftKey ? 50 : 10
  if (axis === 'vertical' && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
    event.preventDefault()
    setControlsWidth(controlsWidth.value + (event.key === 'ArrowRight' ? step : -step))
  }
  if (axis === 'horizontal' && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
    event.preventDefault()
    setTablesHeight(tablesHeight.value + (event.key === 'ArrowUp' ? step : -step))
  }
}

const state = computed(() => { revision.value; return preparedPlots.value.length ? engine.state : null })
const plotState = computed(() => state.value?.plots[state.value.activePlotIndex] ?? null)
const activeSummary = computed(() => state.value ? preparedPlots.value[state.value.activePlotIndex]?.summary ?? null : null)
const activePrepared = computed(() => state.value ? preparedPlots.value[state.value.activePlotIndex] ?? null : null)
const activeAggregate = computed(() => activePrepared.value?.aggregate ?? null)
function columnLabel(name: string | null | undefined): string | null {
  return name ? engine.dataset.axisLabel(name) : null
}
const summaryGroupColumn = computed(() => activeSummary.value?.parameters.groupColumn ?? null)
const summaryColorColumn = computed(() => activeSummary.value?.parameters.colorColumn ?? null)
const summaryGroupLabel = computed(() => columnLabel(summaryGroupColumn.value))
const summaryColorLabel = computed(() => columnLabel(summaryColorColumn.value))
const summaryXLabel = computed(() => {
  return activePrepared.value?.data.axisLabels.x ?? 'X'
})
const summaryYLabel = computed(() => activePrepared.value?.data.axisLabels.y ?? 'Y')
const representedDataOptions = computed(() => ({
  xLabel: summaryXLabel.value,
  yLabel: summaryYLabel.value,
  groupLabel: summaryGroupLabel.value,
  colorLabel: summaryColorLabel.value,
}))
const rawDataTable = computed(() => activeSummary.value
  ? formatRepresentedDataTable(activeSummary.value, representedDataOptions.value)
  : null)
const selectionDataTable = computed(() => {
  revision.value
  if (!activeSummary.value) return null
  return formatSelectedRepresentedDataTable(
    activeSummary.value,
    selection.value.selectedRowIds,
    representedDataOptions.value,
  )
})
const visibleIndexes = computed(() => state.value ? Array.from({ length: visiblePlotCount(state.value.layout) }, (_, index) => index) : [])
function columnSchemas(names: readonly string[]): readonly ColumnSchema[] {
  return names.map((name) => engine.dataset.columnSchema(name))
}
const numericColumns = computed(() => { revision.value; return preparedPlots.value.length ? columnSchemas(engine.dataset.numericColumns()) : [] })
const scatterXColumns = computed(() => {
  revision.value
  return preparedPlots.value.length ? engine.dataset.schema.filter(({ name }) => name !== engine.dataset.rowIdColumn) : []
})
const aggregateSourceColumns = computed(() => {
  if (!engine.dataset.aggregation) return new Set<string>()
  return new Set([engine.dataset.aggregation.groupByColumn, ...engine.dataset.aggregation.preserveColumns])
})
const categoricalColumns = computed(() => { revision.value; return preparedPlots.value.length ? columnSchemas(engine.dataset.categoricalColumns()) : [] })
const aggregateCategoricalColumns = computed(() => categoricalColumns.value.filter(({ name }) => aggregateSourceColumns.value.has(name)))
const availableCategoricalColumns = computed(() => {
  if (plotState.value?.dataLevel !== 'aggregate' || !engine.dataset.aggregation) return categoricalColumns.value
  return aggregateCategoricalColumns.value
})
const filterColumns = computed(() => { revision.value; return preparedPlots.value.length ? engine.dataset.preFilterColumns() : [] })
const isHistogram = computed(() => plotState.value?.plotType === 'histogram' || plotState.value?.plotType === 'cumulativeHistogram')
const isDistribution = computed(() => plotState.value?.plotType === 'swarm' || plotState.value?.plotType === 'box' || plotState.value?.plotType === 'violin')
const isLine = computed(() => plotState.value?.plotType === 'line')
const supportsErrorBars = computed(() => plotState.value?.plotType === 'swarm' || isLine.value)
const supportsPointSize = computed(() => isLine.value || plotState.value?.plotType === 'scatter' || plotState.value?.plotType === 'swarm')
const showsQuartiles = computed(() => activeSummary.value?.plotType === 'box' || activeSummary.value?.plotType === 'violin')
const availableXColumns = computed(() => {
  if (isHistogram.value || isLine.value) return numericColumns.value
  if (plotState.value?.dataLevel === 'aggregate') {
    return scatterXColumns.value.filter(({ name }) => aggregateSourceColumns.value.has(name))
  }
  return scatterXColumns.value
})
const rawTableColumns = computed(() => { revision.value; return preparedPlots.value.length ? engine.dataset.schema : [] })
/** Table behind the active plot when its points are not source rows. */
const aggregateTable = computed(() => {
  const data = activePrepared.value?.data
  if (data?.type === 'line') return lineTable(data)
  const dataset = activeAggregate.value?.dataset
  return dataset ? { columns: dataset.schema, rows: dataset.rows, rowIdColumn: dataset.rowIdColumn } : null
})
const schemaTable = computed(() => columnsTable(rawTableColumns.value))
/** Chosen tab, or Data while the active plot has no aggregate to show. */
const visibleTableTab = computed(() => (
  activeTableTab.value === 'aggregate' && !aggregateTable.value ? 'data' : activeTableTab.value
))

function emptyPlotMessage(prepared: PreparedPlot): string | null {
  return describeEmptyPlot(prepared.aggregate?.dataset ?? engine.dataset, prepared.data.state, prepared.data)
}

function refresh(): void {
  try {
    preparedPlots.value = engine.prepareVisiblePlots()
    selection.value = engine.selection
    error.value = null
    revision.value += 1
  } catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
}

function persistedPresets(): NicePoolPreset[] {
  if (!props.presetStorageKey) return []
  try {
    const value: unknown = JSON.parse(localStorage.getItem(props.presetStorageKey) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.flatMap((item) => {
      try { return [validateNicePoolPreset(engine.dataset, item as NicePoolPreset)] }
      catch { return [] }
    })
  } catch { return [] }
}

function persistPresets(): void {
  if (props.presetStorageKey) localStorage.setItem(props.presetStorageKey, JSON.stringify(presets.value))
  emit('presets-change', getNicePoolPresets())
}

/** Fully replace the dataset and reset every dataset-dependent view state. */
function setData(input: DatasetInput): void {
  engine.setData(input)
  presets.value = persistedPresets()
  selectedPresetName.value = ''
  refresh()
  emit('data-reset')
}

/** Atomically initialize data, dataset-aware presets, and the active preset. */
function initializeData(
  input: DatasetInput,
  definitions: readonly NicePoolPresetDefinition[],
  defaultPresetName: string | null = null,
): void {
  const nextPresets = createNicePoolPresets(input, definitions)
  if (defaultPresetName !== null && !nextPresets.some(({ name }) => name === defaultPresetName)) {
    throw new Error(`Unknown default NicePool preset ${JSON.stringify(defaultPresetName)}`)
  }
  engine.setData(input)
  presets.value = nextPresets
  selectedPresetName.value = ''
  if (defaultPresetName !== null) {
    engine.applyNicePoolPreset(nextPresets.find(({ name }) => name === defaultPresetName)!)
    selectedPresetName.value = defaultPresetName
  }
  refresh()
  emit('data-reset')
}

/** Replace rows while preserving valid workspace and preset state. */
function replaceData(input: DatasetInput): void {
  engine.replaceData(input)
  refresh()
  emit('data-replaced')
}

function updatePlotState(patch: Partial<PlotState>): void {
  if (!plotState.value) return
  engine.setPlotState({ ...plotState.value, ...patch })
  refresh()
  emit('state-change', getState())
}

function changeDataLevel(dataLevel: DataLevel): void {
  if (!plotState.value || dataLevel === plotState.value.dataLevel) return
  engine.clearSelection()
  const aggregate = engine.dataset.aggregation
  const next = { ...plotState.value, dataLevel }
  if (dataLevel === 'aggregate' && aggregate) {
    if (next.plotType === 'scatter' && !aggregateSourceColumns.value.has(next.xColumn)) {
      next.xColumn = aggregate.groupByColumn
    }
    if (next.groupColumn !== null && !aggregateSourceColumns.value.has(next.groupColumn)) {
      next.groupColumn = ['swarm', 'box', 'violin'].includes(next.plotType)
        ? aggregateCategoricalColumns.value[0]?.name ?? null
        : null
    }
    if (next.colorColumn !== null && !aggregateSourceColumns.value.has(next.colorColumn)) next.colorColumn = null
  }
  engine.setPlotState(next)
  refresh()
  emit('selection-change', engine.selection)
  emit('state-change', getState())
}

function changePlotType(plotType: PlotState['plotType']): void {
  const requiresGroup = ['swarm', 'box', 'violin'].includes(plotType)
  // These need a numeric X column, and start without a group.
  const numericX = ['histogram', 'cumulativeHistogram', 'line'].includes(plotType)
  const groupColumn = requiresGroup && plotState.value?.groupColumn === null
    ? availableCategoricalColumns.value[0]?.name ?? null
    : numericX
      ? null
      : plotState.value?.groupColumn
  const xColumn = numericX && plotState.value && !numericColumns.value.some(({ name }) => name === plotState.value?.xColumn)
    ? numericColumns.value[0]?.name ?? plotState.value.xColumn
    : plotState.value?.xColumn
  const supportsAggregate = ['scatter', 'swarm', 'box', 'violin'].includes(plotType)
  const dataLevel = supportsAggregate ? plotState.value?.dataLevel ?? 'source' : 'source'
  const aggregateXColumn = dataLevel === 'aggregate' && plotType === 'scatter'
    && xColumn !== undefined && !aggregateSourceColumns.value.has(xColumn)
      ? engine.dataset.aggregation?.groupByColumn ?? xColumn
      : xColumn
  updatePlotState({ plotType, dataLevel, ...(groupColumn !== undefined ? { groupColumn } : {}), ...(aggregateXColumn !== undefined ? { xColumn: aggregateXColumn } : {}) })
}

function updateFilter(column: string, value: string): void {
  if (!plotState.value) return
  const preFilters = { ...plotState.value.preFilters }
  if (value === '') delete preFilters[column]
  else preFilters[column] = value as NicePoolValue
  updatePlotState({ preFilters })
}

function setLayout(layout: PlotLayout): void { engine.setLayout(layout); refresh(); emit('state-change', getState()) }
// Choosing which plot to edit does not change the workspace, so the selected preset name stays.
function setActivePlot(index: number): void { engine.setActivePlot(index); refresh(); emit('state-change', getState()) }
function activatePlotFromCell(index: number): void {
  if (index !== engine.state.activePlotIndex) setActivePlot(index)
}

function selectRows(rowIds: RowId[], primaryRowId: RowId | null, additive = false, userInitiated = true): void {
  if (additive) engine.extendSelection(rowIds, primaryRowId)
  else engine.setSelection({ primaryRowId, selectedRowIds: rowIds })
  refresh()
  if (userInitiated) emit('selection-change', engine.selection)
}

function savePreset(): void {
  if (!plotState.value) return
  const name = presetName.value.trim()
  if (!name) { error.value = 'Enter a preset name before saving.'; return }
  const preset = validateNicePoolPreset(engine.dataset, { schemaVersion: 1, name, state: getState() })
  const index = presets.value.findIndex((item) => item.name === name)
  if (index >= 0) presets.value.splice(index, 1, preset)
  else presets.value.push(preset)
  presets.value.sort((a, b) => a.name.localeCompare(b.name))
  selectedPresetName.value = name
  persistPresets()
  error.value = null
  showStatus(`Saved preset '${name}'`)
}

function applyPreset(name: string): void {
  selectedPresetName.value = name
  if (!name) return
  const preset = presets.value.find((item) => item.name === name)
  if (!preset) return
  try { engine.applyNicePoolPreset(jsonClone(preset)); refresh(); emit('state-change', getState()) }
  catch (reason) { error.value = reason instanceof Error ? reason.message : String(reason) }
}

function deletePreset(): void {
  const deleted = selectedPresetName.value
  if (!deleted) return
  presets.value = presets.value.filter(({ name }) => name !== deleted)
  selectedPresetName.value = ''
  persistPresets()
  showStatus(`Deleted preset '${deleted}'`)
}

function setState(next: NicePoolState): void { engine.setState(next); refresh() }
function getState(): NicePoolState { return structuredClone(engine.state) }
function setNicePoolPresets(next: readonly NicePoolPreset[]): void { presets.value = validateNicePoolPresets(engine.dataset, next); persistPresets() }
function getNicePoolPresets(): NicePoolPreset[] { return jsonClone(presets.value) }
function applyNicePoolPreset(name: string): void { applyPreset(name) }
function setShowPresetEditing(visible: boolean): void { presetEditingVisible.value = visible }
function getShowPresetEditing(): boolean { return presetEditingVisible.value }
function setSelection(next: NicePoolSelection): void { engine.setSelection(next); refresh() }
function setPrimarySelection(rowId: RowId | null): void { engine.setPrimarySelection(rowId); refresh() }
function clearSelection(userInitiated = false): void {
  engine.clearSelection()
  refresh()
  if (userInitiated) emit('selection-change', engine.selection)
}
function handleGlobalKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape' || !state.value) return
  event.preventDefault()
  clearSelection(true)
}
function getSelection(): NicePoolSelection { return engine.selection }
function getPlotSummary(plotIndex = engine.state.activePlotIndex): PlotSummary | null { return preparedPlots.value[plotIndex]?.summary ?? null }

async function copySummary(): Promise<void> {
  if (!activeSummary.value) return
  try {
    await navigator.clipboard.writeText(formatPlotSummaryToTsv(activeSummary.value, {
      includeParameters: true,
      includeRepresentedRows: true,
      ...representedDataOptions.value,
    }))
    showStatus(`Copied Plot ${engine.state.activePlotIndex + 1} summary`)
  } catch (reason) {
    showStatus('Copy failed')
    error.value = reason instanceof Error ? reason.message : String(reason)
  }
}

async function copySelectionTable(): Promise<void> {
  if (!selectionDataTable.value) return
  try {
    await navigator.clipboard.writeText(representedDataTableToTsv(selectionDataTable.value))
    showCopyStatus('Selection', selection.value.selectedRowIds.length)
  } catch (reason) {
    handleActionError(reason instanceof Error ? reason.message : String(reason))
  }
}

const jsonTransferMenu = ref<HTMLDetailsElement | null>(null)

function closeJsonTransferMenu(): void {
  if (jsonTransferMenu.value) jsonTransferMenu.value.open = false
}

function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2)
}

function softPasteFailure(reason: unknown): void {
  const message = reason instanceof Error ? reason.message : String(reason)
  showStatus(message ? `Paste failed: ${message}` : 'Paste failed')
}

async function copyActivePlotJson(): Promise<void> {
  if (!state.value) return
  closeJsonTransferMenu()
  const plotIndex = state.value.activePlotIndex
  try {
    await navigator.clipboard.writeText(prettyJson(getState().plots[plotIndex]))
    showStatus(`Copied Plot ${plotIndex + 1} JSON`)
  } catch {
    showStatus('Copy failed')
  }
}

async function pasteActivePlotJson(): Promise<void> {
  if (!state.value) return
  closeJsonTransferMenu()
  const plotIndex = state.value.activePlotIndex
  try {
    const text = await navigator.clipboard.readText()
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      showStatus('Paste failed: clipboard is not valid JSON')
      return
    }
    engine.setPlotState(parsed as PlotState, plotIndex)
    selectedPresetName.value = ''
    refresh()
    emit('state-change', getState())
    showStatus(`Pasted JSON → Plot ${plotIndex + 1}`)
  } catch (reason) {
    softPasteFailure(reason)
  }
}

async function copyLayoutJson(): Promise<void> {
  if (!state.value) return
  closeJsonTransferMenu()
  try {
    await navigator.clipboard.writeText(prettyJson(getState()))
    showStatus('Copied Layout JSON')
  } catch {
    showStatus('Copy failed')
  }
}

async function pasteLayoutJson(): Promise<void> {
  if (!state.value) return
  closeJsonTransferMenu()
  try {
    const text = await navigator.clipboard.readText()
    let parsed: unknown
    try {
      parsed = JSON.parse(text)
    } catch {
      showStatus('Paste failed: clipboard is not valid JSON')
      return
    }
    engine.setState(parsed as NicePoolState)
    selectedPresetName.value = ''
    refresh()
    emit('state-change', getState())
    showStatus('Pasted JSON → Layout')
  } catch (reason) {
    softPasteFailure(reason)
  }
}

function displayStatistic(value: number | null): string {
  return value === null ? '' : new Intl.NumberFormat(undefined, { maximumSignificantDigits: 6 }).format(value)
}

function displaySummaryValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  return typeof value === 'object' ? JSON.stringify(value) : String(value)
}

defineExpose({ setData, initializeData, replaceData, setState, getState, setNicePoolPresets, getNicePoolPresets, applyNicePoolPreset, setShowPresetEditing, getShowPresetEditing, setControlsCollapsed, getControlsCollapsed, setTablesCollapsed, getTablesCollapsed, setSelection, setPrimarySelection, clearSelection, getSelection, getPlotSummary, setTheme, getTheme })
watch(() => props.dataset, (dataset) => { if (dataset) setData(dataset) }, { immediate: true })
watch(() => props.theme, (theme) => setTheme(theme))
watch(() => props.showPresetEditing, (visible) => setShowPresetEditing(visible))
watch(() => props.controlsCollapsed, (collapsed) => setControlsCollapsed(collapsed))
watch(() => props.tablesCollapsed, (collapsed) => setTablesCollapsed(collapsed))
onMounted(() => window.addEventListener('keydown', handleGlobalKeydown))
onBeforeUnmount(() => {
  stopPointerResize?.()
  if (statusTimeout !== null) clearTimeout(statusTimeout)
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <section class="nicepool-shell" :class="`nicepool-theme-${activeTheme}`" :style="{ '--nicepool-controls-width': `${controlsWidth}px`, '--nicepool-tables-height': `${tablesHeight}px` }">
    <aside v-if="state && plotState" class="nicepool-controls" :class="{ 'nicepool-controls-collapsed': controlsWidth === 0 }">
      <div class="nicepool-control-row nicepool-control-row-with-menu">
        <label>Layout<select :value="state.layout" @change="setLayout(($event.target as HTMLSelectElement).value as PlotLayout)">
          <option value="1x1">1×1</option><option value="1x2">1×2</option><option value="2x1">2×1</option><option value="2x2">2×2</option>
        </select></label>
        <label>Edit plot<select :value="state.activePlotIndex" @change="setActivePlot(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="index in visibleIndexes" :key="index" :value="index">Plot {{ index + 1 }}</option>
        </select></label>
        <details ref="jsonTransferMenu" class="nicepool-json-transfer">
          <summary aria-label="Copy or paste plot and workspace JSON"><span aria-hidden="true">☰</span></summary>
          <div class="nicepool-json-transfer-menu" role="menu">
            <button type="button" role="menuitem" @click="copyActivePlotJson">Copy Plot {{ state.activePlotIndex + 1 }} → JSON</button>
            <button type="button" role="menuitem" @click="pasteActivePlotJson">Paste JSON → Plot {{ state.activePlotIndex + 1 }}</button>
            <button type="button" role="menuitem" @click="copyLayoutJson">Copy Layout → JSON</button>
            <button type="button" role="menuitem" @click="pasteLayoutJson">Paste JSON → Layout</button>
          </div>
        </details>
      </div>
      <fieldset v-if="filterColumns.length"><legend>Filters</legend>
        <label v-for="column in filterColumns" :key="column">{{ columnLabel(column) }}<select :value="String(plotState.preFilters[column] ?? '')" @change="updateFilter(column, ($event.target as HTMLSelectElement).value)">
          <option value="">All</option><option v-for="value in engine.dataset.uniqueValues(column)" :key="String(value)" :value="String(value)">{{ value }}</option>
        </select></label>
      </fieldset>
      <label>Plot type<select :value="plotState.plotType" @change="changePlotType(($event.target as HTMLSelectElement).value as PlotState['plotType'])">
        <option value="scatter">Scatter</option><option value="line">Line</option><option value="swarm">Swarm</option><option value="box">Box</option><option value="violin">Violin</option><option value="histogram">Histogram</option><option value="cumulativeHistogram">Cumulative histogram</option>
      </select></label>
      <div class="nicepool-control-row">
        <label :class="{ 'nicepool-control-disabled': !engine.dataset.aggregation || !['scatter', 'swarm', 'box', 'violin'].includes(plotState.plotType) }">Data level<select :value="plotState.dataLevel" :disabled="!engine.dataset.aggregation || !['scatter', 'swarm', 'box', 'violin'].includes(plotState.plotType)" @change="changeDataLevel(($event.target as HTMLSelectElement).value as DataLevel)">
          <option value="source">Source rows</option><option value="aggregate">Aggregated groups</option>
        </select></label>
        <label :class="{ 'nicepool-control-disabled': plotState.dataLevel !== 'aggregate' }">Aggregate value<select :value="plotState.aggregateStatistic" :disabled="plotState.dataLevel !== 'aggregate'" @change="updatePlotState({ aggregateStatistic: ($event.target as HTMLSelectElement).value as AggregateStatistic })">
          <option value="mean">Mean</option><option value="median">Median</option><option value="std">SD</option><option value="sem">SE</option><option value="min">Min</option><option value="max">Max</option><option value="cv">CV</option><option value="count">Count</option><option value="first">First</option><option value="second">Second</option><option value="last">Last</option>
        </select></label>
      </div>
      <div class="nicepool-selector-pair">
        <ColumnSelectionTable title="X column" :columns="availableXColumns" :selected-name="plotState.xColumn" :disabled="isDistribution" :allow-none="false" @select="updatePlotState({ xColumn: $event! })" />
        <ColumnSelectionTable title="Y column" :columns="numericColumns" :selected-name="plotState.yColumn" :disabled="isHistogram" :allow-none="false" @select="updatePlotState({ yColumn: $event! })" />
      </div>
      <div class="nicepool-selector-pair">
        <ColumnSelectionTable title="Group" :columns="availableCategoricalColumns" :selected-name="plotState.groupColumn" :disabled="plotState.plotType === 'scatter'" :allow-none="true" @select="updatePlotState({ groupColumn: $event })" />
        <ColumnSelectionTable title="Color by" :columns="availableCategoricalColumns" :selected-name="plotState.colorColumn" :disabled="false" :allow-none="true" @select="updatePlotState({ colorColumn: $event })" />
      </div>
      <label><span>Absolute values</span><input type="checkbox" :checked="plotState.useAbsoluteValue" @change="updatePlotState({ useAbsoluteValue: ($event.target as HTMLInputElement).checked })" /></label>
      <label>Keep within ±<span class="nicepool-inline-option"><input type="checkbox" aria-label="Exclude extreme values" :checked="plotState.removeValuesThreshold !== null" @change="updatePlotState({ removeValuesThreshold: ($event.target as HTMLInputElement).checked ? 10 : null })" /><input type="number" min="0" step="0.5" aria-label="Extreme-value threshold" :disabled="plotState.removeValuesThreshold === null" :value="plotState.removeValuesThreshold ?? 10" @change="updatePlotState({ removeValuesThreshold: Number(($event.target as HTMLInputElement).value) })" /></span></label>
      <div class="nicepool-control-group">
        <label :class="{ 'nicepool-control-disabled': !isDistribution }"><span>Raw points</span><input type="checkbox" :disabled="!isDistribution" :checked="plotState.showRaw" @change="updatePlotState({ showRaw: ($event.target as HTMLInputElement).checked })" /></label>
        <label :class="{ 'nicepool-control-disabled': plotState.plotType !== 'swarm' }"><span>Show mean</span><input type="checkbox" :disabled="plotState.plotType !== 'swarm'" :checked="plotState.showMean" @change="updatePlotState({ showMean: ($event.target as HTMLInputElement).checked })" /></label>
        <label :class="{ 'nicepool-control-disabled': !supportsErrorBars }">Error type<span class="nicepool-inline-option"><input type="checkbox" aria-label="Show error bars" :disabled="!supportsErrorBars" :checked="plotState.showErrorBars" @change="updatePlotState({ showErrorBars: ($event.target as HTMLInputElement).checked })" /><select aria-label="Error type" :disabled="!supportsErrorBars || !plotState.showErrorBars" :value="plotState.errorBarType" @change="updatePlotState({ errorBarType: ($event.target as HTMLSelectElement).value as PlotState['errorBarType'] })">
          <option value="sem">Standard error (SE)</option><option value="std">Standard deviation (SD)</option>
        </select></span></label>
      </div>
      <details class="nicepool-display-options">
        <summary><span aria-hidden="true">☰</span> Display options</summary>
        <div class="nicepool-display-options-panel">
          <label :class="{ 'nicepool-control-disabled': !supportsPointSize }">Point size<input type="number" min="1" max="30" step="1" :disabled="!supportsPointSize" :value="plotState.pointSize" @change="updatePlotState({ pointSize: Number(($event.target as HTMLInputElement).value) })" /></label>
          <label :class="{ 'nicepool-control-disabled': !isHistogram }">Histogram bins<input type="number" min="1" max="200" step="1" :disabled="!isHistogram" :value="plotState.histogramBins" @change="updatePlotState({ histogramBins: Number(($event.target as HTMLInputElement).value) })" /></label>
          <label>Legend position<span class="nicepool-inline-option"><input type="checkbox" aria-label="Show legend" :checked="plotState.showLegend" @change="updatePlotState({ showLegend: ($event.target as HTMLInputElement).checked })" /><select aria-label="Legend position" :disabled="!plotState.showLegend" :value="plotState.legendPosition" @change="updatePlotState({ legendPosition: ($event.target as HTMLSelectElement).value as PlotState['legendPosition'] })">
            <option value="bottom">Bottom</option><option value="right">Right</option><option value="top">Top</option><option value="left">Left</option>
          </select></span></label>
          <label><span>Plotly toolbar</span><input type="checkbox" :checked="plotState.showPlotlyToolbar" @change="updatePlotState({ showPlotlyToolbar: ($event.target as HTMLInputElement).checked })" /></label>
          <label><span>Hover</span><input type="checkbox" :checked="plotState.showHover" @change="updatePlotState({ showHover: ($event.target as HTMLInputElement).checked })" /></label>
          <label><span>Axes</span><input type="checkbox" :checked="plotState.showAxes" @change="updatePlotState({ showAxes: ($event.target as HTMLInputElement).checked })" /></label>
          <label><span>Horizontal grid</span><input type="checkbox" :checked="plotState.showHorizontalGrid" @change="updatePlotState({ showHorizontalGrid: ($event.target as HTMLInputElement).checked })" /></label>
          <label><span>Vertical grid</span><input type="checkbox" :checked="plotState.showVerticalGrid" @change="updatePlotState({ showVerticalGrid: ($event.target as HTMLInputElement).checked })" /></label>
        </div>
      </details>
      <fieldset v-if="presetEditingVisible"><legend>Saved workspace</legend>
        <label>Name<input v-model="presetName" type="text" placeholder="Preset name" /></label>
        <div class="nicepool-control-row"><button type="button" @click="savePreset">Save</button><button type="button" :disabled="!selectedPresetName" @click="deletePreset">Delete</button></div>
      </fieldset>
      <button type="button" @click="clearSelection(true)">Clear selection (esc)</button>
    </aside>
    <div class="nicepool-splitter nicepool-splitter-vertical" role="separator" aria-label="Resize controls" aria-orientation="vertical" tabindex="0" @pointerdown="startResize('vertical', $event)" @keydown="resizeWithKeyboard('vertical', $event)" />
    <section class="nicepool-plot-region">
      <header v-if="state" class="nicepool-preset-bar">
        <!-- Lucide "panel-left" icon (ISC license), inlined to avoid an icon dependency. -->
        <button type="button" class="nicepool-icon-button" :aria-pressed="controlsWidth > 0" aria-label="Toggle controls panel" title="Toggle controls panel" @click="setControlsCollapsed(controlsWidth > 0)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M9 3v18" /></svg>
        </button>
        <label>Preset<select :value="selectedPresetName" @change="applyPreset(($event.target as HTMLSelectElement).value)"><option v-if="!presets.length" value="">None</option><option v-else-if="!selectedPresetName" value="" disabled hidden>Choose a preset</option><option v-for="preset in presets" :key="preset.name" :value="preset.name">{{ preset.name }}</option></select></label>
        <!-- Lucide "rotate-ccw" icon (ISC license), inlined to avoid an icon dependency. -->
        <button type="button" class="nicepool-icon-button" :disabled="!selectedPresetName" aria-label="Restore plots" title="Undo plot changes and restore this preset" @click="applyPreset(selectedPresetName)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /></svg>
        </button>
      </header>
      <main v-if="state" class="nicepool-main nicepool-grid" :class="`nicepool-layout-${state.layout}`">
        <section v-for="(prepared, index) in preparedPlots" :key="index" class="nicepool-plot-cell" :class="{ 'nicepool-plot-active': index === state.activePlotIndex }" @click="activatePlotFromCell(index)">
          <PlotlyView :data="prepared.data" :selection="selection" :theme="activeTheme" @selection="selectRows" />
          <p v-if="emptyPlotMessage(prepared)" class="nicepool-plot-empty" role="status">{{ emptyPlotMessage(prepared) }}</p>
        </section>
        <p v-if="error" class="nicepool-error">{{ error }}</p>
      </main>
      <main v-else class="nicepool-main"><p class="nicepool-empty">Set a dataset to begin.</p></main>
      <div class="nicepool-splitter nicepool-splitter-horizontal" role="separator" aria-label="Resize tables" aria-orientation="horizontal" tabindex="0" @pointerdown="startResize('horizontal', $event)" @keydown="resizeWithKeyboard('horizontal', $event)" />
      <section v-if="activeSummary" class="nicepool-summary-panel" :class="{ 'nicepool-tables-collapsed': tablesHeight === 0 }" aria-label="Tables">
        <div class="nicepool-summary-content">
          <div class="nicepool-table-tabs" role="tablist" aria-label="NicePool tables">
            <button type="button" role="tab" :aria-selected="visibleTableTab === 'data'" :class="{ 'nicepool-table-tab-active': visibleTableTab === 'data' }" @click="activeTableTab = 'data'">Data</button>
            <button type="button" role="tab" :aria-selected="visibleTableTab === 'columns'" :class="{ 'nicepool-table-tab-active': visibleTableTab === 'columns' }" @click="activeTableTab = 'columns'">Columns</button>
            <button type="button" role="tab" :disabled="!aggregateTable" :aria-selected="visibleTableTab === 'aggregate'" :class="{ 'nicepool-table-tab-active': visibleTableTab === 'aggregate' }" @click="activeTableTab = 'aggregate'">Aggregate</button>
            <button type="button" role="tab" :aria-selected="visibleTableTab === 'selection'" :class="{ 'nicepool-table-tab-active': visibleTableTab === 'selection' }" @click="activeTableTab = 'selection'">Selection</button>
            <button type="button" role="tab" :aria-selected="visibleTableTab === 'summary'" :class="{ 'nicepool-table-tab-active': visibleTableTab === 'summary' }" @click="activeTableTab = 'summary'">Plot {{ state!.activePlotIndex + 1 }} summary</button>
          </div>
          <NicePoolTable v-if="visibleTableTab === 'data'" role="tabpanel" label="Data" :rows="engine.dataset.rows" :columns="rawTableColumns" :row-id-column="engine.dataset.rowIdColumn" @copied="showCopyStatus" @error="handleActionError" />
          <NicePoolTable v-else-if="visibleTableTab === 'columns'" class="nicepool-columns-table" role="tabpanel" label="Columns" :rows="schemaTable.rows" :columns="schemaTable.columns" row-id-column="name" @copied="showCopyStatus" @error="handleActionError" />
          <NicePoolTable v-else-if="visibleTableTab === 'aggregate' && aggregateTable" role="tabpanel" :label="`Plot ${state!.activePlotIndex + 1} aggregate`" :rows="aggregateTable.rows" :columns="aggregateTable.columns" :row-id-column="aggregateTable.rowIdColumn" @copied="showCopyStatus" @error="handleActionError" />
          <div v-else-if="visibleTableTab === 'selection'" class="nicepool-table-view" role="tabpanel">
            <div class="nicepool-table-pagination">
              <span>{{ selectionDataTable ? `Selected ${selection.selectedRowIds.length}` : 'No selection' }}</span>
              <button type="button" :disabled="!selectionDataTable" @click="copySelectionTable">Copy Table</button>
              <button type="button" disabled>Previous</button>
              <button type="button" disabled>Next</button>
            </div>
            <div v-if="selectionDataTable" class="nicepool-summary-table-scroll" tabindex="0" aria-label="Selection table data">
              <table aria-label="Selection">
                <thead><tr><th v-for="(header, headerIndex) in selectionDataTable.headers" :key="headerIndex">{{ header }}</th></tr></thead>
                <tbody><tr v-for="(rawRow, rowIndex) in selectionDataTable.rows" :key="rowIndex"><td v-for="(value, cellIndex) in rawRow" :key="cellIndex">{{ typeof value === 'number' ? displayStatistic(value) : displaySummaryValue(value) }}</td></tr></tbody>
              </table>
            </div>
            <p v-else class="nicepool-plot-empty" role="status">Select points to populate this table.</p>
          </div>
          <div v-else class="nicepool-summary-report" role="tabpanel">
          <div class="nicepool-table-pagination">
            <span>Complete plot report</span>
            <button type="button" @click="copySummary">Copy Table</button>
            <button type="button" disabled>Previous</button>
            <button type="button" disabled>Next</button>
          </div>
          <div class="nicepool-summary-table-scroll" tabindex="0" :aria-label="`Plot ${state!.activePlotIndex + 1} summary data`">
            <h3>Plot State</h3>
            <table><tbody><tr v-for="(value, key) in activeSummary.parameters" :key="key"><th>{{ key }}</th><td>{{ displaySummaryValue(value) }}</td></tr></tbody></table>
            <h3>Summary</h3>
            <table aria-label="Summary">
              <thead><tr><th v-if="summaryGroupColumn">{{ summaryGroupLabel }}</th><th v-if="summaryColorColumn">{{ summaryColorLabel }}</th><th>Count</th><th>Min</th><th v-if="showsQuartiles">Q1</th><th>Median</th><th v-if="showsQuartiles">Q3</th><th>Max</th><th v-if="showsQuartiles">IQR</th><th>Mean</th><th>SD</th><th>SE</th><th>CV</th><th>First</th><th>Second</th><th>Last</th></tr></thead>
              <tbody><tr v-for="(row, index) in activeSummary.aggregateRows" :key="index">
                <td v-if="summaryGroupColumn">{{ row.groupValue ?? '' }}</td><td v-if="summaryColorColumn">{{ row.colorValue ?? '' }}</td><td>{{ row.statistics.count }}</td><td>{{ displayStatistic(row.statistics.min) }}</td><td v-if="showsQuartiles">{{ displayStatistic(row.statistics.q1 ?? null) }}</td><td>{{ displayStatistic(row.statistics.median) }}</td><td v-if="showsQuartiles">{{ displayStatistic(row.statistics.q3 ?? null) }}</td><td>{{ displayStatistic(row.statistics.max) }}</td><td v-if="showsQuartiles">{{ displayStatistic(row.statistics.iqr ?? null) }}</td><td>{{ displayStatistic(row.statistics.mean) }}</td><td>{{ displayStatistic(row.statistics.std) }}</td><td>{{ displayStatistic(row.statistics.sem) }}</td><td>{{ displayStatistic(row.statistics.cv) }}</td><td>{{ displayStatistic(row.statistics.first) }}</td><td>{{ displayStatistic(row.statistics.second) }}</td><td>{{ displayStatistic(row.statistics.last) }}</td>
              </tr></tbody>
            </table>
            <template v-if="activeSummary.bins">
              <h3>Bins</h3>
              <table>
                <thead><tr><th v-if="summaryGroupColumn">{{ summaryGroupLabel }}</th><th v-if="summaryColorColumn">{{ summaryColorLabel }}</th><th>Lower</th><th>Upper</th><th>Center</th><th>Count</th><th>Cumulative count</th><th>Cumulative proportion</th></tr></thead>
                <tbody><tr v-for="(bin, index) in activeSummary.bins" :key="index"><td v-if="summaryGroupColumn">{{ bin.groupValue ?? '' }}</td><td v-if="summaryColorColumn">{{ bin.colorValue ?? '' }}</td><td>{{ displayStatistic(bin.lower) }}</td><td>{{ displayStatistic(bin.upper) }}</td><td>{{ displayStatistic(bin.center) }}</td><td>{{ bin.count }}</td><td>{{ bin.cumulativeCount }}</td><td>{{ displayStatistic(bin.cumulativeProportion) }}</td></tr></tbody>
              </table>
            </template>
            <h3>Raw Data</h3>
            <table v-if="rawDataTable" aria-label="Raw Data">
              <thead><tr><th v-for="(header, headerIndex) in rawDataTable.headers" :key="headerIndex">{{ header }}</th></tr></thead>
              <tbody><tr v-for="(rawRow, rowIndex) in rawDataTable.rows" :key="rowIndex"><td v-for="(value, cellIndex) in rawRow" :key="cellIndex">{{ typeof value === 'number' ? displayStatistic(value) : displaySummaryValue(value) }}</td></tr></tbody>
            </table>
          </div>
          </div>
        </div>
      </section>
    </section>
    <footer class="nicepool-footer">
      <span class="nicepool-footer-status" role="status" aria-live="polite">{{ footerStatus }}</span>
      <!-- Lucide "panel-bottom" icon (ISC license), inlined to avoid an icon dependency. -->
      <button v-if="state" type="button" class="nicepool-icon-button" :aria-pressed="tablesHeight > 0" aria-label="Toggle tables panel" title="Toggle tables panel" @click="setTablesCollapsed(tablesHeight > 0)">
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" /><path d="M3 15h18" /></svg>
      </button>
    </footer>
  </section>
</template>
