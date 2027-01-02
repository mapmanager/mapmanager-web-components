<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

import { formatTableToTsv } from '../core/table-format'
import type { ColumnSchema, NicePoolRow, NicePoolSelection, RowId } from '../core/types'

const props = withDefaults(defineProps<{
  rows: readonly NicePoolRow[]
  columns: readonly ColumnSchema[]
  rowIdColumn: string
  pageSize?: number
  label: string
  /** Shared selection to highlight. Rows can be clicked only when this is given. */
  selection?: NicePoolSelection
}>(), { pageSize: 100 })

const emit = defineEmits<{
  copied: [label: string, rowCount: number]
  error: [message: string]
  /** Same arguments as a click on a plotted point. */
  selection: [rowIds: RowId[], primaryRowId: RowId | null, additive: boolean]
}>()
const page = ref(0)
const pageCount = computed(() => Math.max(1, Math.ceil(props.rows.length / props.pageSize)))
const visibleRows = computed(() => {
  const start = page.value * props.pageSize
  return props.rows.slice(start, start + props.pageSize)
})
const firstVisibleRow = computed(() => props.rows.length ? page.value * props.pageSize + 1 : 0)
const lastVisibleRow = computed(() => Math.min((page.value + 1) * props.pageSize, props.rows.length))

watch(() => props.rows, () => { page.value = 0 })
watch(pageCount, (count) => { page.value = Math.min(page.value, count - 1) })

const scroller = ref<HTMLElement | null>(null)
const selectedIds = computed(() => new Set(props.selection?.selectedRowIds))

function rowId(row: NicePoolRow): RowId { return String(row[props.rowIdColumn]) }

function clickRow(row: NicePoolRow, event: MouseEvent): void {
  if (props.selection) emit('selection', [rowId(row)], rowId(row), event.shiftKey)
}

/** Keep Shift+click from also selecting the text between two clicks. */
function preventTextSelection(event: MouseEvent): void {
  if (props.selection && event.shiftKey) event.preventDefault()
}

/** Scroll only this table. `scrollIntoView` would also scroll the page that embeds it. */
function scrollToPrimary(): void {
  const container = scroller.value
  const row = container?.querySelector<HTMLElement>('.nicepool-row-primary')
  if (!container || !row) return
  const view = container.getBoundingClientRect()
  const { top, bottom } = row.getBoundingClientRect()
  const visibleTop = view.top + (container.querySelector('thead')?.offsetHeight ?? 0)
  const visibleBottom = view.top + container.clientHeight
  if (top < visibleTop) container.scrollTop -= visibleTop - top
  else if (bottom > visibleBottom) container.scrollTop += bottom - visibleBottom
}

/** Show the page holding the primary row, and scroll to that row. */
async function revealPrimary(): Promise<void> {
  const primary = props.selection?.primaryRowId ?? null
  if (primary === null) return
  const index = props.rows.findIndex((row) => rowId(row) === primary)
  if (index < 0) return
  page.value = Math.floor(index / props.pageSize)
  await nextTick()
  scrollToPrimary()
}

// Every selection is a new object, so selecting the same row again also returns to it.
watch(() => [props.selection, props.rows], () => void revealPrimary())

let resizeObserver: ResizeObserver | null = null
onMounted(() => {
  if (!props.selection || !scroller.value) return
  void revealPrimary()
  // A collapsed panel has no height to scroll within, so reveal the row once it opens.
  let wasCollapsed = scroller.value.clientHeight === 0
  resizeObserver = new ResizeObserver(() => {
    const collapsed = !scroller.value?.clientHeight
    if (wasCollapsed && !collapsed) void revealPrimary()
    wasCollapsed = collapsed
  })
  resizeObserver.observe(scroller.value)
})
onBeforeUnmount(() => resizeObserver?.disconnect())

function displayValue(value: unknown): string {
  return value === null || value === undefined ? '' : String(value)
}

async function copyTable(): Promise<void> {
  try {
    await navigator.clipboard.writeText(formatTableToTsv(props.rows, props.columns))
    emit('copied', props.label, props.rows.length)
  } catch (reason) {
    emit('error', reason instanceof Error ? reason.message : String(reason))
  }
}
</script>

<template>
  <div class="nicepool-table-view">
    <div class="nicepool-table-pagination">
      <span>Rows {{ firstVisibleRow }}–{{ lastVisibleRow }} of {{ rows.length }}</span>
      <button type="button" @click="copyTable">Copy Table</button>
      <button type="button" :disabled="page === 0" @click="page -= 1">Previous</button>
      <button type="button" :disabled="page + 1 >= pageCount" @click="page += 1">Next</button>
    </div>
    <div ref="scroller" class="nicepool-summary-table-scroll" tabindex="0" :aria-label="`${label} table data`">
      <table :aria-label="label" :class="{ 'nicepool-table-selectable': selection }">
        <thead><tr><th>#</th><th v-for="column in columns" :key="column.name">{{ column.axis_label }}</th></tr></thead>
        <tbody><tr
          v-for="(row, rowIndex) in visibleRows"
          :key="String(row[rowIdColumn] ?? rowIndex)"
          :class="{ 'nicepool-row-selected': selectedIds.has(rowId(row)), 'nicepool-row-primary': selection?.primaryRowId === rowId(row) }"
          :aria-selected="selection ? selectedIds.has(rowId(row)) : undefined"
          @mousedown="preventTextSelection"
          @click="clickRow(row, $event)"
        >
          <td>{{ page * pageSize + rowIndex + 1 }}</td>
          <td v-for="column in columns" :key="column.name">{{ displayValue(row[column.name]) }}</td>
        </tr></tbody>
      </table>
    </div>
  </div>
</template>
