import { describe, expect, it, vi } from 'vitest'

import {
  SignalEventOverlayApi,
  hitTestEvent,
  resolveEventDrawStyle,
  SIGNAL_VIEWER_THEMES,
} from '../src/core'

describe('SignalEventOverlayApi', () => {
  it('replaces snapshots, clears selection for removed ids, and copies on get', () => {
    const api = new SignalEventOverlayApi()
    api.setEvents([
      { id: 'a', x0: 1, x1: 2, kind: 'user' },
      { id: 'b', x0: 3, x1: 4 },
    ])
    api.selectEvent('a')
    expect(api.selectedEventId).toBe('a')

    const copy = api.getEvents()
    copy[0]!.x0 = 99
    expect(api.getEvents()[0]?.x0).toBe(1)

    api.setEvents([{ id: 'b', x0: 3, x1: 4 }])
    expect(api.selectedEventId).toBeNull()
    expect(api.getEvents()).toEqual([{ id: 'b', x0: 3, x1: 4 }])
  })

  it('fail-fast validates duplicates, non-finite bounds, and unknown select', () => {
    const api = new SignalEventOverlayApi()
    expect(() => api.setEvents([
      { id: 'a', x0: 1, x1: 2 },
      { id: 'a', x0: 3, x1: 4 },
    ])).toThrow(/duplicate event id/)
    expect(() => api.setEvents([{ id: 'a', x0: Number.NaN, x1: 2 }])).toThrow(/finite/)
    api.setEvents([{ id: 'a', x0: 1, x1: 2 }])
    expect(() => api.selectEvent('missing')).toThrow(/unknown event id/)
  })

  it('clearEvents clears list and selection but not kind styles', () => {
    const api = new SignalEventOverlayApi()
    api.setKindStyles({ user: { fill: 'red' } })
    api.setEvents([{ id: 'a', x0: 1, x1: 2 }])
    api.selectEvent('a')
    api.clearEvents()
    expect(api.getEvents()).toEqual([])
    expect(api.selectedEventId).toBeNull()
    expect(api.getKindStyles()).toEqual({ user: { fill: 'red' } })
  })

  it('resetForSession clears events and keeps kind styles', () => {
    const api = new SignalEventOverlayApi()
    api.setKindStyles({ user: { fill: 'red' } })
    api.setEvents([{ id: 'a', x0: 1, x1: 2 }])
    api.selectEvent('a')
    api.resetForSession()
    expect(api.getEvents()).toEqual([])
    expect(api.selectedEventId).toBeNull()
    expect(api.getKindStyles()).toEqual({ user: { fill: 'red' } })
  })

  it('setVisible retains selection while hidden', () => {
    const onChange = vi.fn()
    const api = new SignalEventOverlayApi(onChange)
    api.setEvents([{ id: 'a', x0: 1, x1: 2 }])
    api.selectEvent('a')
    api.setVisible(false)
    expect(api.visible).toBe(false)
    expect(api.selectedEventId).toBe('a')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({
      visible: false,
      selectedEventId: 'a',
    }))
  })

  it('programmatic select notifies renderer callback but is host-silent at API layer', () => {
    const onChange = vi.fn()
    const api = new SignalEventOverlayApi(onChange)
    api.setEvents([{ id: 'a', x0: 1, x1: 2 }])
    onChange.mockClear()
    api.selectEvent('a')
    expect(onChange).toHaveBeenCalledTimes(1)
    api.selectEvent(null)
    expect(api.selectedEventId).toBeNull()
  })
})

describe('event hit testing and styles', () => {
  it('picks the smallest overlapping width', () => {
    const hit = hitTestEvent([
      { id: 'wide', x0: 0, x1: 10 },
      { id: 'narrow', x0: 4, x1: 6 },
    ], 5)
    expect(hit?.id).toBe('narrow')
  })

  it('resolves kind styles and per-event color with selected stroke emphasis', () => {
    const base = resolveEventDrawStyle(
      { id: 'a', x0: 1, x1: 2, kind: 'user' },
      false,
      'dark',
      { user: { fill: 'rgba(255,0,0,0.2)', stroke: 'rgb(255,0,0)', lineWidth: 3 } },
    )
    expect(base).toMatchObject({
      fill: 'rgba(255,0,0,0.2)',
      stroke: 'rgb(255,0,0)',
      lineWidth: 3,
    })

    const selected = resolveEventDrawStyle(
      { id: 'a', x0: 1, x1: 2, kind: 'user', color: 'rgba(0,255,0,0.3)' },
      true,
      'dark',
      { user: { fill: 'rgba(255,0,0,0.2)' } },
    )
    expect(selected.fill).toBe('rgba(0,255,0,0.3)')
    expect(selected.stroke).toBe(SIGNAL_VIEWER_THEMES.dark.selectionBorder)
    expect(selected.lineWidth).toBe(2)
  })
})
