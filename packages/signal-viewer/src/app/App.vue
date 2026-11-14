<script setup lang="ts">
import { onMounted, ref } from 'vue'

import {
  signalViewerThemeVariables,
  type SignalCursorChange,
  type SignalEvent,
  type SignalEventsApi,
  type SignalOverlays,
  type SignalSource,
  type SignalSourceInstallOptions,
  type SignalViewerTheme,
  type SignalViewport,
} from '../core'
import SignalViewerWidget from '../vue/SignalViewerWidget.vue'
import {
  SYNTHETIC_DATASETS,
  SYNTHETIC_DURATION,
  SYNTHETIC_PERIOD,
  SyntheticSignalSource,
  type SyntheticDatasetId,
} from './synthetic-source'

interface WidgetApi {
  setSource(source: SignalSource, options?: SignalSourceInstallOptions): Promise<void>
  getViewport(): SignalViewport | null
  setCursor(id: 'a' | 'b' | 'c' | 'd', value: number): void
  resetView(): Promise<void>
  setTheme(theme: SignalViewerTheme): void
  events: SignalEventsApi
}

const widget = ref<WidgetApi | null>(null)
const viewport = ref<SignalViewport | null>(null)
const selected = ref<string | null>(null)
const selectedEvent = ref<string | null>(null)
const lastEventSelect = ref<string>('—')
const cursorDelta = ref<string>('—')
const datasetId = ref<SyntheticDatasetId>('recording-a')
const theme = ref<SignalViewerTheme>('dark')
const renderInput = ref('—')
const eventsVisible = ref(true)

function datasetOverlays(id: SyntheticDatasetId): SignalOverlays {
  const dataset = SYNTHETIC_DATASETS.find((candidate) => candidate.id === id)
  if (!dataset) throw new Error(`unknown synthetic dataset: ${id}`)
  const count = Math.floor(SYNTHETIC_DURATION / SYNTHETIC_PERIOD)
  return {
    scatterSeries: [{
      id: 'peaks',
      label: 'Peaks',
      color: '#22d3ee',
      points: Array.from({ length: count }, (_, index) => ({
        id: `${id}-peak-${index}`,
        x: dataset.phaseSeconds + index * SYNTHETIC_PERIOD,
        y: dataset.baseline + dataset.spikeAmplitude,
        kind: 'peak',
        label: `Peak ${index + 1}`,
      })),
    }],
    regions: [{
      id: `${id}-epoch-1`, xStart: 4, xStop: 8, kind: 'epoch',
      color: 'rgba(168, 85, 247, 0.12)',
    }],
  }
}

function sampleEvents(id: SyntheticDatasetId): SignalEvent[] {
  return [
    { id: `${id}-event-user-1`, x0: 20, x1: 35, kind: 'user', label: 'User interval' },
    { id: `${id}-event-detected-1`, x0: 80, x1: 95, kind: 'detected', label: 'Detected interval' },
    { id: `${id}-event-user-2`, x0: 140, x1: 155, kind: 'user', label: 'User interval 2' },
  ]
}

function installDemoEventStyles(api: SignalEventsApi): void {
  api.setKindStyles({
    user: {
      fill: 'rgba(34, 197, 94, 0.18)',
      stroke: 'rgba(34, 197, 94, 0.65)',
      lineWidth: 1,
    },
    detected: {
      fill: 'rgba(249, 115, 22, 0.18)',
      stroke: 'rgba(249, 115, 22, 0.65)',
      lineWidth: 1,
    },
  })
}

async function loadDataset(): Promise<void> {
  selected.value = null
  selectedEvent.value = null
  lastEventSelect.value = '—'
  cursorDelta.value = '—'
  renderInput.value = 'Loading…'
  const viewer = widget.value
  if (!viewer) return
  await viewer.setSource(
    instrumentSource(new SyntheticSignalSource(datasetId.value)),
    { overlays: datasetOverlays(datasetId.value) },
  )
  viewport.value = viewer.getViewport()
  viewer.setCursor('a', 60)
  viewer.setCursor('b', 120)
  installDemoEventStyles(viewer.events)
  viewer.events.setEvents(sampleEvents(datasetId.value))
  viewer.events.setVisible(eventsVisible.value)
  selectedEvent.value = viewer.events.selectedEventId
}

function instrumentSource(source: SignalSource): SignalSource {
  return {
    describe: () => source.describe(),
    async getRange(request) {
      const result = await source.getRange(request)
      const series = result.series[0]
      if (!series) renderInput.value = 'No visible traces'
      else if (series.kind === 'samples') {
        renderInput.value = `${series.values.length.toLocaleString()} exact samples`
      } else {
        renderInput.value = `${series.minimum.length.toLocaleString()} min/max bins × ${series.factor}`
      }
      return result
    },
  }
}

function toggleTheme(event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) return
  theme.value = event.target.checked ? 'dark' : 'light'
  widget.value?.setTheme(theme.value)
}

function onOverlaySelect(id: string | null): void { selected.value = id }

function onEventSelect(id: string | null): void {
  selectedEvent.value = id
  lastEventSelect.value = id ?? 'null'
}

function setSampleEvents(): void {
  const viewer = widget.value
  if (!viewer) return
  installDemoEventStyles(viewer.events)
  viewer.events.setEvents(sampleEvents(datasetId.value))
  selectedEvent.value = viewer.events.selectedEventId
}

function selectNextEvent(): void {
  const viewer = widget.value
  if (!viewer) return
  const list = viewer.events.getEvents()
  if (list.length === 0) return
  const current = viewer.events.selectedEventId
  const index = list.findIndex((event) => event.id === current)
  const next = list[(index + 1) % list.length]
  if (!next) return
  viewer.events.selectEvent(next.id)
  selectedEvent.value = viewer.events.selectedEventId
}

function clearEventSelection(): void {
  const viewer = widget.value
  if (!viewer) return
  viewer.events.selectEvent(null)
  selectedEvent.value = null
}

function clearEvents(): void {
  const viewer = widget.value
  if (!viewer) return
  viewer.events.clearEvents()
  selectedEvent.value = null
  lastEventSelect.value = '—'
}

function toggleEventsVisible(event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) return
  eventsVisible.value = event.target.checked
  widget.value?.events.setVisible(eventsVisible.value)
}

onMounted(loadDataset)
</script>

<template>
  <main :class="`demo-theme-${theme}`" :style="signalViewerThemeVariables(theme)">
    <header>
      <div>
        <h1>MapManager Signal Viewer</h1>
        <p>
          Lazy three-million-sample recordings with min/max overview, named peak overlays,
          and additive time-interval event rects.
        </p>
      </div>
      <div class="demo-controls">
        <label class="theme-switch">
          <input type="checkbox" :checked="theme === 'dark'" @change="toggleTheme">
          Dark theme
        </label>
        <label>
          Dataset
          <select v-model="datasetId" @change="loadDataset">
            <option v-for="dataset in SYNTHETIC_DATASETS" :key="dataset.id" :value="dataset.id">
              {{ dataset.label }}
            </option>
          </select>
        </label>
        <button type="button" @click="widget?.resetView()">Reset view</button>
      </div>
    </header>
    <div class="demo-controls event-controls">
      <button type="button" @click="setSampleEvents">Set sample events</button>
      <button type="button" @click="selectNextEvent">Select next event</button>
      <button type="button" @click="clearEventSelection">Clear event selection</button>
      <button type="button" @click="clearEvents">Clear events</button>
      <label>
        <input type="checkbox" :checked="eventsVisible" @change="toggleEventsVisible">
        Events visible
      </label>
    </div>
    <SignalViewerWidget
      ref="widget"
      @view-change="viewport = $event"
      @overlay-select="onOverlaySelect"
      @event-select="onEventSelect"
      @cursor-change="cursorDelta = ($event as SignalCursorChange).deltaX?.toFixed(3) ?? '—'"
    />
    <footer>
      <span>Viewport: {{ viewport ? `${viewport.xMin.toFixed(3)}–${viewport.xMax.toFixed(3)} s` : '—' }}</span>
      <span>Render input: {{ renderInput }}</span>
      <span>Point: {{ selected ?? 'none' }}</span>
      <span>Event: {{ selectedEvent ?? 'none' }}</span>
      <span>event-select: {{ lastEventSelect }}</span>
      <span>B − A: {{ cursorDelta }} s</span>
    </footer>
  </main>
</template>

<style>
html, body, #app { height: 100%; margin: 0; }
body { background: #020617; }
main { display: grid; grid-template-rows: auto auto 1fr auto; height: 100%; color: var(--sv-text); background: var(--sv-background); font-family: Inter, system-ui, sans-serif; }
header, footer, .event-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 18px; }
.event-controls { justify-content: flex-start; border-bottom: 1px solid var(--sv-border); }
h1, p { margin: 0; }
p, footer { color: var(--sv-muted); font-size: 13px; }
.demo-controls, .demo-controls label { display: flex; align-items: center; gap: 8px; }
button, select { padding: 6px 10px; color: var(--sv-text); background: var(--sv-input); border: 1px solid var(--sv-border); border-radius: 5px; }
button { cursor: pointer; }
.mm-signal-viewer { min-height: 0; }
</style>
