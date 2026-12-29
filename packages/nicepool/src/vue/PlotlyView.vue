<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

import type { NicePoolSelection, NicePoolTheme, RowId } from '../core/types'
import { buildPlotlySpecification, isSelectionOverlayEvent, rowIdsFromPlotlyEvent, type PointTraceType } from '../plots/plotly'
import type { PreparedPlotData } from '../plots/types'
import { dataUrlToBlob } from './plotImage'

const props = defineProps<{ data: PreparedPlotData; selection: NicePoolSelection; theme: NicePoolTheme }>()
const emit = defineEmits<{ selection: [rowIds: RowId[], primaryRowId: RowId | null, additive: boolean] }>()
const host = ref<HTMLDivElement | null>(null)
let plotly: typeof import('plotly.js') | null = null
let resizeObserver: ResizeObserver | null = null
let specificationUpdates = 0
let shiftPressed = false
let pendingClear: ReturnType<typeof setTimeout> | null = null
let boundHost: (HTMLDivElement & {
  on: (name: string, callback: (event: unknown) => void) => void
  removeAllListeners: (name: string) => void
}) | null = null

/** Free a context now. Browsers keep only a few, and take others' away until garbage collection. */
function loseContext(context: WebGLRenderingContext): void {
  context.getExtension('WEBGL_lose_context')?.loseContext()
}

function glCanvases(): HTMLCanvasElement[] {
  return [...host.value?.querySelectorAll<HTMLCanvasElement>('canvas.gl-canvas') ?? []]
}

/** Free the context of a canvas that Plotly no longer shows. */
function releaseCanvas(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('webgl')
  if (context) loseContext(context)
}

function detectPointTraceType(): PointTraceType {
  try {
    const canvas = document.createElement('canvas')
    const context = (canvas.getContext('webgl2')
      ?? canvas.getContext('webgl')
      ?? canvas.getContext('experimental-webgl')) as WebGLRenderingContext | null
    if (context) loseContext(context)
    return context ? 'scattergl' : 'scatter'
  } catch {
    return 'scatter'
  }
}

const pointTraceType = detectPointTraceType()

/** Make Plotly's document-level runtime CSS available inside a Custom Element shadow root. */
function installPlotlyShadowStyles(): void {
  const root = host.value?.getRootNode()
  if (!(root instanceof ShadowRoot) || root.querySelector('style[data-nicepool-plotly]')) return
  const source = [...document.styleSheets].find((sheet) => (sheet.ownerNode as HTMLElement | null)?.id === 'plotly.js-style-global')
  if (!source) return
  const style = document.createElement('style')
  style.dataset.nicepoolPlotly = ''
  style.textContent = [...source.cssRules].map((rule) => rule.cssText).join('\n')
  root.prepend(style)
}

function selectionHandler(event: unknown): void {
  if (specificationUpdates > 0) return
  if (isSelectionOverlayEvent(event as never)) return
  const rowIds = rowIdsFromPlotlyEvent(event as never)
  if (!rowIds.length) {
    if (pendingClear !== null) clearTimeout(pendingClear)
    const additive = shiftPressed
    pendingClear = setTimeout(() => {
      pendingClear = null
      emit('selection', [], null, additive)
    }, 0)
    return
  }
  if (pendingClear !== null) {
    clearTimeout(pendingClear)
    pendingClear = null
  }
  emit('selection', rowIds, rowIds[0] ?? null, shiftPressed)
}

function clickHandler(event: unknown): void {
  if (pendingClear !== null) {
    clearTimeout(pendingClear)
    pendingClear = null
  }
  if (isSelectionOverlayEvent(event as never)) return
  const rowIds = rowIdsFromPlotlyEvent(event as never)
  const primary = rowIds[0] ?? null
  emit('selection', primary ? [primary] : [], primary, shiftPressed)
}

function keyChanged(event: KeyboardEvent): void {
  if (event.key === 'Shift') shiftPressed = event.type === 'keydown'
}

function resetModifiers(): void {
  shiftPressed = false
}

async function render(): Promise<void> {
  if (!host.value) return
  plotly ??= (await import('plotly.js-dist-min')).default
  if (!host.value) return // Removed while Plotly was loading.
  installPlotlyShadowStyles()
  const specification = buildPlotlySpecification(props.data, props.selection, props.theme, pointTraceType)
  const canvases = glCanvases()
  specificationUpdates += 1
  try {
    await plotly.react(host.value, specification.traces, specification.layout, specification.config)
  } finally {
    specificationUpdates -= 1
  }
  // Plotly drops these canvases when a plot stops using WebGL, such as scatter to box.
  canvases.filter((canvas) => !canvas.isConnected).forEach(releaseCanvas)
  const nextHost = host.value as typeof boundHost
  if (boundHost !== nextHost) {
    boundHost?.removeAllListeners('plotly_selected')
    boundHost?.removeAllListeners('plotly_click')
    nextHost?.on('plotly_selected', selectionHandler)
    nextHost?.on('plotly_click', clickHandler)
    boundHost = nextHost
  }
}

/** Draw the plot as shown into a PNG image, at twice its size on screen. */
async function toPng(): Promise<Blob> {
  if (!plotly || !host.value) throw new Error('The plot is not drawn yet')
  const { clientWidth: width, clientHeight: height } = host.value
  return dataUrlToBlob(await plotly.toImage(host.value, { format: 'png', width, height, scale: 2 }))
}

defineExpose({ toPng })

onMounted(() => {
  window.addEventListener('keydown', keyChanged)
  window.addEventListener('keyup', keyChanged)
  window.addEventListener('blur', resetModifiers)
  resizeObserver = new ResizeObserver(() => {
    if (plotly && host.value) {
      plotly.Plots.resize(host.value)
    }
  })
  if (host.value) resizeObserver.observe(host.value)
  void render()
})
watch(() => [props.data, props.selection, props.theme] as const, () => void render(), { deep: true })
onBeforeUnmount(() => {
  window.removeEventListener('keydown', keyChanged)
  window.removeEventListener('keyup', keyChanged)
  window.removeEventListener('blur', resetModifiers)
  resizeObserver?.disconnect()
  if (pendingClear !== null) clearTimeout(pendingClear)
  boundHost?.removeAllListeners('plotly_selected')
  boundHost?.removeAllListeners('plotly_click')
  if (!host.value) return
  const canvases = glCanvases()
  plotly?.purge(host.value)
  canvases.forEach(releaseCanvas)
})
</script>

<template><div ref="host" class="nicepool-plot" /></template>
