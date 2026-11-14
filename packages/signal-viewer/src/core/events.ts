import type {
  SignalEvent,
  SignalEventKindStyle,
  SignalEventsViewState,
} from './types'

function cloneEvent(event: SignalEvent): SignalEvent {
  return {
    id: event.id,
    x0: event.x0,
    x1: event.x1,
    ...(event.kind !== undefined ? { kind: event.kind } : {}),
    ...(event.color !== undefined ? { color: event.color } : {}),
    ...(event.label !== undefined ? { label: event.label } : {}),
    ...(event.metadata !== undefined ? { metadata: { ...event.metadata } } : {}),
  }
}

function cloneKindStyles(
  styles: Readonly<Record<string, SignalEventKindStyle>>,
): Record<string, SignalEventKindStyle> {
  const next: Record<string, SignalEventKindStyle> = {}
  for (const [kind, style] of Object.entries(styles)) {
    next[kind] = { ...style }
  }
  return next
}

function validateEvent(event: SignalEvent, seen: Set<string>): void {
  if (!event.id) throw new Error('event id is required')
  if (seen.has(event.id)) throw new Error(`duplicate event id: ${event.id}`)
  if (!Number.isFinite(event.x0) || !Number.isFinite(event.x1)) {
    throw new Error(`event ${event.id} requires finite x0 and x1`)
  }
  seen.add(event.id)
}

/** Public host surface for time-interval event overlays (`viewer.events`). */
export interface SignalEventsApi {
  setEvents(events: readonly SignalEvent[]): void
  clearEvents(): void
  selectEvent(id: string | null): void
  setVisible(visible: boolean): void
  setKindStyles(styles: Readonly<Record<string, SignalEventKindStyle>>): void
  getKindStyles(): Readonly<Record<string, SignalEventKindStyle>>
  clearKindStyles(): void
  getEvents(): readonly SignalEvent[]
  readonly selectedEventId: string | null
  readonly visible: boolean
  getViewState(): SignalEventsViewState
}

/** Framework-free host API for time-interval event overlays. */
export class SignalEventOverlayApi implements SignalEventsApi {
  #events: SignalEvent[] = []
  #selectedEventId: string | null = null
  #visible = true
  #kindStyles: Record<string, SignalEventKindStyle> = {}
  #onChange: (state: SignalEventsViewState) => void

  constructor(onChange: (state: SignalEventsViewState) => void = () => undefined) {
    this.#onChange = onChange
  }

  /** Replace the complete event overlay snapshot. */
  setEvents(events: readonly SignalEvent[]): void {
    const seen = new Set<string>()
    const next = events.map((event) => {
      validateEvent(event, seen)
      return cloneEvent(event)
    })
    this.#events = next
    if (this.#selectedEventId != null && !seen.has(this.#selectedEventId)) {
      this.#selectedEventId = null
    }
    this.#emit()
  }

  /** Clear overlays and selection. Does not clear kind styles. */
  clearEvents(): void {
    this.#events = []
    this.#selectedEventId = null
    this.#emit()
  }

  /**
   * Highlight one event or clear highlight with `null`.
   *
   * Does not emit user-facing selection events; hosts sync tables without feedback loops.
   */
  selectEvent(id: string | null): void {
    if (id == null) {
      this.#selectedEventId = null
      this.#emit()
      return
    }
    if (!this.#events.some((event) => event.id === id)) {
      throw new Error(`unknown event id: ${id}`)
    }
    this.#selectedEventId = id
    this.#emit()
  }

  /** Show or hide all event bands. Retains selection while hidden. */
  setVisible(visible: boolean): void {
    this.#visible = visible
    this.#emit()
  }

  /** Replace the kind→style map. Kind strings are opaque; the library defines none. */
  setKindStyles(styles: Readonly<Record<string, SignalEventKindStyle>>): void {
    this.#kindStyles = cloneKindStyles(styles)
    this.#emit()
  }

  /** Return a defensive copy of the kind→style map. */
  getKindStyles(): Readonly<Record<string, SignalEventKindStyle>> {
    return cloneKindStyles(this.#kindStyles)
  }

  /** Remove all kind style overrides. */
  clearKindStyles(): void {
    this.#kindStyles = {}
    this.#emit()
  }

  /** Return defensive copies of the current event list. */
  getEvents(): readonly SignalEvent[] {
    return this.#events.map(cloneEvent)
  }

  get selectedEventId(): string | null {
    return this.#selectedEventId
  }

  get visible(): boolean {
    return this.#visible
  }

  /** Snapshot for the renderer. */
  getViewState(): SignalEventsViewState {
    return {
      events: this.#events.map(cloneEvent),
      selectedEventId: this.#selectedEventId,
      visible: this.#visible,
      kindStyles: cloneKindStyles(this.#kindStyles),
    }
  }

  /** Reset list + selection for a new source session; keep kind styles. */
  resetForSession(): void {
    this.#events = []
    this.#selectedEventId = null
    this.#emit()
  }

  /**
   * Apply a user click selection without fail-fast on unknown ids.
   *
   * Returns whether `selectedEventId` changed.
   */
  applyClickSelection(id: string | null): boolean {
    const previous = this.#selectedEventId
    if (id == null) {
      this.#selectedEventId = null
    } else if (this.#events.some((event) => event.id === id)) {
      this.#selectedEventId = id
    } else {
      return false
    }
    if (previous === this.#selectedEventId) return false
    this.#emit()
    return true
  }

  #emit(): void {
    this.#onChange(this.getViewState())
  }
}

/** Normalize interval bounds for drawing and hit-testing. */
export function eventBounds(event: Pick<SignalEvent, 'x0' | 'x1'>): { xMin: number; xMax: number } {
  return event.x0 <= event.x1
    ? { xMin: event.x0, xMax: event.x1 }
    : { xMin: event.x1, xMax: event.x0 }
}

/**
 * Pick the hit event under calibrated X: smallest width wins; ties keep later list order.
 */
export function hitTestEvent(
  events: readonly SignalEvent[],
  x: number,
): SignalEvent | null {
  let best: SignalEvent | null = null
  let bestWidth = Number.POSITIVE_INFINITY
  for (const event of events) {
    const { xMin, xMax } = eventBounds(event)
    if (x < xMin || x > xMax) continue
    const width = xMax - xMin
    if (width <= bestWidth) {
      best = event
      bestWidth = width
    }
  }
  return best
}
