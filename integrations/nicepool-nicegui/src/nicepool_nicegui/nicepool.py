"""NiceGUI element hosting the NicePool browser component.

Main entry points:

- :class:`NicePool`: NiceGUI element wrapping the ``<nice-pool>`` Custom Element.
- :class:`NicePoolSelection`: selection payload delivered to Python.

NicePool owns data validation, filtering, statistics, plots, state, presets,
and selection. This adapter converts DataFrames, forwards calls to the
element's public methods with :meth:`nicegui.element.Element.run_method`, and
turns element events into Python callbacks.
"""

from __future__ import annotations

import asyncio
import logging
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Literal

import pandas as pd
from nicegui.element import Element
from nicegui.events import GenericEventArguments

from .data import dataframe_to_dataset

logger = logging.getLogger(__name__)

NicePoolTheme = Literal["dark", "light"]

_STATIC_DIRECTORY = Path(__file__).parent / "static"
_BUNDLE = _STATIC_DIRECTORY / "index.js"
if not _BUNDLE.is_file():
    # Fail at import: without the bundle the element would render nothing and
    # every call would be silently dropped in the browser.
    raise FileNotFoundError(
        f"NicePool NiceGUI frontend bundle is missing: {_BUNDLE}. Build it from the "
        "mapmanager-web-components repository root with: npm ci && "
        "npm run build --workspace @mapmanager/nicepool-nicegui-frontend"
    )


@dataclass(frozen=True, slots=True)
class NicePoolSelection:
    """NicePool primary and multi-row selection.

    Attributes:
        primary_row_id: Row ID of the primary selected row, or ``None``.
        selected_row_ids: Row IDs of all selected rows, in NicePool order.
    """

    primary_row_id: str | None
    selected_row_ids: tuple[str, ...]

    @classmethod
    def from_payload(cls, payload: Mapping[str, Any] | None) -> NicePoolSelection:
        """Build a selection from a NicePool ``NicePoolSelection`` payload.

        Args:
            payload: Browser payload with ``primaryRowId`` and
                ``selectedRowIds``; ``None`` means an empty selection.

        Returns:
            Parsed selection.
        """
        payload = payload or {}
        primary = payload.get("primaryRowId")
        return cls(
            primary_row_id=None if primary is None else str(primary),
            selected_row_ids=tuple(str(row_id) for row_id in payload.get("selectedRowIds") or ()),
        )


class NicePool(Element, component="nicepool.js", esm={"mapmanager-nicepool": "static"}):
    """NiceGUI element for the NicePool data-exploration component.

    Command methods are synchronous and ordered: calls made before the browser
    component is mounted are buffered and replayed in order once it reports
    ``ready``. Getter methods are ``async`` and wait for readiness.

    Other element events (``state_change``, ``presets_change``,
    ``data_reset``, ``data_replaced``) can be subscribed with
    :meth:`nicegui.element.Element.on`; their ``args`` carry the NicePool
    payload unchanged.

    Args:
        theme: Initial NicePool theme.
        controls_collapsed: Whether the controls column starts collapsed.
        tables_collapsed: Whether the tables panel starts collapsed.
        show_preset_editing: Whether preset editing controls are shown.
        on_selection_change: Called with the new selection after NicePool
            selection changes (user or programmatic).
        on_error: Called with ``(method, message)`` when a forwarded call
            raises in the browser. Defaults to logging an error.
    """

    def __init__(
        self,
        *,
        theme: NicePoolTheme = "dark",
        controls_collapsed: bool = False,
        tables_collapsed: bool = True,
        show_preset_editing: bool = True,
        on_selection_change: Callable[[NicePoolSelection], None] | None = None,
        on_error: Callable[[str, str], None] | None = None,
    ) -> None:
        super().__init__()
        self._props["theme"] = theme
        self._props["controls-collapsed"] = controls_collapsed
        self._props["tables-collapsed"] = tables_collapsed
        self._props["show-preset-editing"] = show_preset_editing
        self._is_ready = False
        self._ready_event = asyncio.Event()
        self._pending: list[tuple[str, tuple[Any, ...]]] = []
        self._on_selection_change = on_selection_change
        self._on_error = on_error
        self.on("ready", self._handle_ready)
        self.on("selection_change", self._handle_selection_change)
        self.on("error", self._handle_error)

    @property
    def is_ready(self) -> bool:
        """Return whether the browser component has mounted.

        Returns:
            True once the ``ready`` event has been received.
        """
        return self._is_ready

    def set_dataframe(
        self,
        dataframe: pd.DataFrame,
        *,
        row_id_column: str,
        schema: Sequence[Mapping[str, Any]] | None = None,
        pre_filter_columns: Sequence[str] | None = None,
        aggregation: Mapping[str, Any] | None = None,
    ) -> None:
        """Replace all data and reset selection, plot state, and filters.

        Args:
            dataframe: Table with one NicePool row per DataFrame row.
            row_id_column: Column with each row's stable unique identity.
            schema: Optional NicePool column schema.
            pre_filter_columns: Optional NicePool prefilter columns.
            aggregation: Optional NicePool aggregation recipe.

        Raises:
            ValueError: If the DataFrame cannot be converted.
        """
        dataset = dataframe_to_dataset(
            dataframe,
            row_id_column=row_id_column,
            schema=schema,
            pre_filter_columns=pre_filter_columns,
            aggregation=aggregation,
        )
        self._call("setData", dataset)

    def replace_dataframe(
        self,
        dataframe: pd.DataFrame,
        *,
        row_id_column: str,
        schema: Sequence[Mapping[str, Any]] | None = None,
        pre_filter_columns: Sequence[str] | None = None,
        aggregation: Mapping[str, Any] | None = None,
    ) -> None:
        """Replace rows while keeping valid plot state and presets.

        Must follow an earlier :meth:`set_dataframe`.

        Args:
            dataframe: Table with one NicePool row per DataFrame row.
            row_id_column: Column with each row's stable unique identity.
            schema: Optional NicePool column schema.
            pre_filter_columns: Optional NicePool prefilter columns.
            aggregation: Optional NicePool aggregation recipe.

        Raises:
            ValueError: If the DataFrame cannot be converted.
        """
        dataset = dataframe_to_dataset(
            dataframe,
            row_id_column=row_id_column,
            schema=schema,
            pre_filter_columns=pre_filter_columns,
            aggregation=aggregation,
        )
        self._call("replaceData", dataset)

    def set_selection(self, selected_row_ids: Sequence[str], *, primary_row_id: str | None = None) -> None:
        """Select rows programmatically.

        Args:
            selected_row_ids: Row IDs to select.
            primary_row_id: Optional primary row among the selection.
        """
        self._call(
            "setSelection",
            {"primaryRowId": primary_row_id, "selectedRowIds": [str(row_id) for row_id in selected_row_ids]},
        )

    def set_primary_selection(self, row_id: str | None) -> None:
        """Select one primary row, or clear the primary row with ``None``.

        Args:
            row_id: Row ID to make primary.
        """
        self._call("setPrimarySelection", row_id)

    def clear_selection(self) -> None:
        """Clear the primary and multi-row selection."""
        self._call("clearSelection")

    def set_theme(self, theme: NicePoolTheme) -> None:
        """Set the NicePool theme.

        Args:
            theme: ``"dark"`` or ``"light"``.

        Raises:
            ValueError: If ``theme`` is not a supported theme.
        """
        if theme not in ("dark", "light"):
            raise ValueError(f"Unsupported NicePool theme: {theme!r}")
        self._call("setTheme", theme)

    def set_state(self, state: Mapping[str, Any]) -> None:
        """Apply a complete NicePool workspace state.

        Args:
            state: NicePool ``NicePoolState`` payload.
        """
        self._call("setState", dict(state))

    def set_presets(self, presets: Sequence[Mapping[str, Any]]) -> None:
        """Replace the saved NicePool presets.

        Args:
            presets: NicePool ``NicePoolPreset`` payloads.
        """
        self._call("setNicePoolPresets", [dict(preset) for preset in presets])

    def apply_preset(self, name: str) -> None:
        """Apply one saved NicePool preset by name.

        Args:
            name: Preset name.
        """
        self._call("applyNicePoolPreset", name)

    def set_controls_collapsed(self, collapsed: bool) -> None:
        """Collapse or expand the controls column.

        Args:
            collapsed: True to collapse.
        """
        self._call("setControlsCollapsed", bool(collapsed))

    def set_tables_collapsed(self, collapsed: bool) -> None:
        """Collapse or expand the tables panel.

        Args:
            collapsed: True to collapse.
        """
        self._call("setTablesCollapsed", bool(collapsed))

    async def get_state(self, *, timeout: float = 5.0) -> dict[str, Any]:
        """Return the current NicePool workspace state.

        Args:
            timeout: Seconds to wait for the browser response.

        Returns:
            NicePool ``NicePoolState`` payload.
        """
        await self._ready_event.wait()
        return await self.run_method("getState", timeout=timeout)

    async def get_selection(self, *, timeout: float = 5.0) -> NicePoolSelection:
        """Return the current NicePool selection.

        Args:
            timeout: Seconds to wait for the browser response.

        Returns:
            Current selection.
        """
        await self._ready_event.wait()
        return NicePoolSelection.from_payload(await self.run_method("getSelection", timeout=timeout))

    def _call(self, method: str, *args: Any) -> None:
        """Forward one element method call, buffering it until ready.

        Un-awaited ``run_method`` calls are delivered in call order, so calls
        made after readiness need no extra queue.

        Args:
            method: Wrapper method name from the allowlist in ``nicepool.js``.
            *args: JSON-compatible arguments.
        """
        if not self._is_ready:
            self._pending.append((method, args))
            return
        self.run_method(method, *args)

    def _handle_ready(self, _event: GenericEventArguments) -> None:
        """Mark the component mounted and replay buffered calls in order.

        Args:
            _event: NiceGUI event arguments (unused).
        """
        self._is_ready = True
        self._ready_event.set()
        pending, self._pending = self._pending, []
        for method, args in pending:
            self.run_method(method, *args)

    def _handle_selection_change(self, event: GenericEventArguments) -> None:
        """Deliver a NicePool selection change to the Python callback.

        Args:
            event: NiceGUI event whose ``args`` is the NicePool selection.
        """
        if self._on_selection_change is not None:
            self._on_selection_change(NicePoolSelection.from_payload(event.args))

    def _handle_error(self, event: GenericEventArguments) -> None:
        """Report a browser-side error from a forwarded call.

        Args:
            event: NiceGUI event whose ``args`` has ``method`` and ``message``.
        """
        payload = event.args or {}
        method = str(payload.get("method", ""))
        message = str(payload.get("message", ""))
        if self._on_error is not None:
            self._on_error(method, message)
            return
        logger.error("NicePool %s failed: %s", method, message)
