<script setup lang="ts">
/**
 * Options for how one plot is drawn. Shown in both the controls panel and Quick
 * options, so they always match. Related options share a row, because Quick
 * options covers the plots.
 */
import { computed } from 'vue'

import type { PlotState, PlotType } from '../core/types'

const props = defineProps<{ plotState: PlotState; applyToAll: boolean }>()
const emit = defineEmits<{ change: [patch: Partial<PlotState>]; 'update:applyToAll': [applyToAll: boolean] }>()

function isType(...types: PlotType[]): boolean {
  return types.includes(props.plotState.plotType)
}

const isHistogram = computed(() => isType('histogram', 'cumulativeHistogram'))
const supportsRaw = computed(() => isType('scatter', 'swarm', 'box', 'violin'))
const supportsMean = computed(() => isType('swarm'))
const supportsErrorBars = computed(() => isType('swarm', 'line'))

function checked(event: Event): boolean {
  return (event.target as HTMLInputElement).checked
}

/** Apply a typed number, or show the value in use again when it is not allowed. */
function changeNumber(option: 'pointSize' | 'histogramBins', event: Event): void {
  const input = event.target as HTMLInputElement
  if (input.value === '' || !input.checkValidity()) input.value = String(props.plotState[option])
  else emit('change', { [option]: Number(input.value) })
}
</script>

<template>
  <div class="nicepool-display-options-panel">
    <label title="Each change you make here also applies to the other visible plots"><input type="checkbox" :checked="applyToAll" @change="emit('update:applyToAll', checked($event))" />Apply to all plots</label>
    <div class="nicepool-option-row">
      <label :class="{ 'nicepool-control-disabled': !supportsRaw }"><input type="checkbox" :disabled="!supportsRaw" :checked="plotState.showRaw" @change="emit('change', { showRaw: checked($event) })" />Raw points</label>
      <label :class="{ 'nicepool-control-disabled': isHistogram }">Point size<input type="number" min="1" max="30" step="1" :disabled="isHistogram" :value="plotState.pointSize" @change="changeNumber('pointSize', $event)" /></label>
    </div>
    <div class="nicepool-option-row">
      <label title="Show mean" :class="{ 'nicepool-control-disabled': !supportsMean }"><input type="checkbox" aria-label="Show mean" :disabled="!supportsMean" :checked="plotState.showMean" @change="emit('change', { showMean: checked($event) })" />Mean</label>
      <span class="nicepool-option-pair" :class="{ 'nicepool-control-disabled': !supportsErrorBars }">
        <label title="Show error bars"><input type="checkbox" aria-label="Show error bars" :disabled="!supportsErrorBars" :checked="plotState.showErrorBars" @change="emit('change', { showErrorBars: checked($event) })" />Error</label>
        <select aria-label="Error type" title="Standard error (SE) or standard deviation (SD)" :disabled="!supportsErrorBars || !plotState.showErrorBars" :value="plotState.errorBarType" @change="emit('change', { errorBarType: ($event.target as HTMLSelectElement).value as PlotState['errorBarType'] })">
          <option value="sem">SE</option><option value="std">SD</option>
        </select>
      </span>
    </div>
    <div class="nicepool-option-row">
      <label title="Show legend"><input type="checkbox" aria-label="Show legend" :checked="plotState.showLegend" @change="emit('change', { showLegend: checked($event) })" />Legend</label>
      <select aria-label="Legend position" title="Legend position" :disabled="!plotState.showLegend" :value="plotState.legendPosition" @change="emit('change', { legendPosition: ($event.target as HTMLSelectElement).value as PlotState['legendPosition'] })">
        <option value="bottom">Bottom</option><option value="right">Right</option><option value="top">Top</option><option value="left">Left</option>
      </select>
    </div>
    <div class="nicepool-option-row">
      <label><input type="checkbox" :checked="plotState.showHorizontalGrid" @change="emit('change', { showHorizontalGrid: checked($event) })" />Horizontal grid</label>
      <label><input type="checkbox" :checked="plotState.showVerticalGrid" @change="emit('change', { showVerticalGrid: checked($event) })" />Vertical grid</label>
    </div>
    <div class="nicepool-option-row nicepool-option-row-three">
      <label><input type="checkbox" :checked="plotState.showAxes" @change="emit('change', { showAxes: checked($event) })" />Axes</label>
      <label><input type="checkbox" :checked="plotState.showHover" @change="emit('change', { showHover: checked($event) })" />Hover</label>
      <label title="Plotly toolbar"><input type="checkbox" aria-label="Plotly toolbar" :checked="plotState.showPlotlyToolbar" @change="emit('change', { showPlotlyToolbar: checked($event) })" />Toolbar</label>
    </div>
    <label v-if="isHistogram" class="nicepool-option-row"><span>Histogram bins</span><input type="number" min="1" max="200" step="1" :value="plotState.histogramBins" @change="changeNumber('histogramBins', $event)" /></label>
  </div>
</template>
