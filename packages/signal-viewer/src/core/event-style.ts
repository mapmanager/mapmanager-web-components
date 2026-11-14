import type { SignalEvent, SignalEventDrawStyle, SignalEventKindStyle, SignalViewerTheme } from './types'
import { SIGNAL_VIEWER_THEMES } from './theme'

/** Default paint for unselected event bands (CSS pixels for lineWidth). */
export const DEFAULT_EVENT_BASE_STYLE: Readonly<SignalEventDrawStyle> = {
  fill: 'rgba(148, 163, 184, 0.14)',
  stroke: 'rgba(148, 163, 184, 0.45)',
  lineWidth: 1,
}

/** Selected-band defaults derived from the active viewer theme. */
export function defaultEventSelectedStyle(theme: SignalViewerTheme): SignalEventDrawStyle {
  const tokens = SIGNAL_VIEWER_THEMES[theme]
  return {
    fill: tokens.selection,
    stroke: tokens.selectionBorder,
    lineWidth: 2,
  }
}

/**
 * Resolve canvas paint for one event band.
 *
 * Fill: `event.color` ?? kind map fill ?? base/selected default fill.
 * Stroke / width: selected → theme selection border + width 2; else kind map ?? base.
 */
export function resolveEventDrawStyle(
  event: SignalEvent,
  selected: boolean,
  theme: SignalViewerTheme,
  kindStyles: Readonly<Record<string, SignalEventKindStyle>> = {},
): SignalEventDrawStyle {
  const selectedDefaults = defaultEventSelectedStyle(theme)
  const baseDefaults = DEFAULT_EVENT_BASE_STYLE
  const kind = event.kind ? kindStyles[event.kind] : undefined
  const fillDefault = selected ? selectedDefaults.fill : baseDefaults.fill
  const fill = event.color ?? kind?.fill ?? fillDefault
  if (selected) {
    return {
      fill,
      stroke: selectedDefaults.stroke,
      lineWidth: selectedDefaults.lineWidth,
    }
  }
  return {
    fill,
    stroke: kind?.stroke !== undefined ? kind.stroke : baseDefaults.stroke,
    lineWidth: kind?.lineWidth ?? baseDefaults.lineWidth,
  }
}
