"""Tests for the NicePool NiceGUI element (user simulation, no browser)."""

from __future__ import annotations

import logging
from typing import Any

import pandas as pd
import pytest
from nicegui import ui
from nicegui.testing import User

from nicepool_nicegui import NicePool, NicePoolSelection


async def _open_pool(user: User, **kwargs: Any) -> tuple[NicePool, list[tuple[str, tuple[Any, ...]]]]:
    """Open a page with one NicePool and record its forwarded calls."""
    pools: list[NicePool] = []

    @ui.page("/")
    def page() -> None:
        pools.append(NicePool(**kwargs))

    await user.open("/")
    pool = pools[0]
    calls: list[tuple[str, tuple[Any, ...]]] = []
    pool.run_method = lambda name, *args, **_: calls.append((name, args))  # type: ignore[method-assign]
    return pool, calls


async def test_initial_display_options_are_props(user: User) -> None:
    """Display options reach the browser component as props for first render."""
    pool, _ = await _open_pool(user, theme="light", controls_collapsed=True, tables_collapsed=False)
    assert pool.props["theme"] == "light"
    assert pool.props["controls-collapsed"] is True
    assert pool.props["tables-collapsed"] is False
    assert pool.props["show-preset-editing"] is True


async def test_calls_before_ready_are_buffered_and_replayed_in_order(user: User) -> None:
    """run_method on an unmounted component is dropped, so calls wait for ready."""
    pool, calls = await _open_pool(user)
    df = pd.DataFrame({"row_id": ["a"], "x": [1.0]})

    pool.set_dataframe(df, row_id_column="row_id")
    pool.set_theme("light")
    assert calls == []
    assert not pool.is_ready

    user.find(NicePool).trigger("ready")

    assert pool.is_ready
    assert [name for name, _ in calls] == ["setData", "setTheme"]
    assert calls[0][1][0]["rows"] == [{"row_id": "a", "x": 1.0}]

    pool.set_selection(["a"], primary_row_id="a")
    pool.set_primary_selection(None)
    pool.clear_selection()
    pool.replace_dataframe(df, row_id_column="row_id")
    assert calls[2:] == [
        ("setSelection", ({"primaryRowId": "a", "selectedRowIds": ["a"]},)),
        ("setPrimarySelection", (None,)),
        ("clearSelection", ()),
        ("replaceData", ({"rowIdColumn": "row_id", "rows": [{"row_id": "a", "x": 1.0}]},)),
    ]


async def test_simple_commands_forward_element_methods(user: User) -> None:
    """Thin commands map one-to-one onto public element methods."""
    pool, calls = await _open_pool(user)
    user.find(NicePool).trigger("ready")

    pool.set_state({"layout": "1x1"})
    pool.set_presets([{"name": "p"}])
    pool.apply_preset("p")
    pool.set_controls_collapsed(True)
    pool.set_tables_collapsed(False)

    assert calls == [
        ("setState", ({"layout": "1x1"},)),
        ("setNicePoolPresets", ([{"name": "p"}],)),
        ("applyNicePoolPreset", ("p",)),
        ("setControlsCollapsed", (True,)),
        ("setTablesCollapsed", (False,)),
    ]


async def test_set_theme_rejects_unknown_theme(user: User) -> None:
    """Invalid themes fail in Python instead of in the browser."""
    pool, _ = await _open_pool(user)
    with pytest.raises(ValueError, match="Unsupported"):
        pool.set_theme("blue")  # type: ignore[arg-type]


async def test_selection_change_event_calls_back_with_selection(user: User) -> None:
    """Browser selection payloads are delivered as NicePoolSelection."""
    received: list[NicePoolSelection] = []
    await _open_pool(user, on_selection_change=received.append)

    user.find(NicePool).trigger("selection_change", {"primaryRowId": "b", "selectedRowIds": ["b", "c"]})
    user.find(NicePool).trigger("selection_change", None)

    assert received == [
        NicePoolSelection(primary_row_id="b", selected_row_ids=("b", "c")),
        NicePoolSelection(primary_row_id=None, selected_row_ids=()),
    ]


async def test_browser_errors_go_to_callback(user: User) -> None:
    """Errors raised by forwarded calls in the browser reach on_error."""
    errors: list[tuple[str, str]] = []
    await _open_pool(user, on_error=lambda method, message: errors.append((method, message)))

    user.find(NicePool).trigger("error", {"method": "setData", "message": "Schema does not declare column"})

    assert errors == [("setData", "Schema does not declare column")]


async def test_browser_errors_are_logged_without_callback(user: User, caplog: pytest.LogCaptureFixture) -> None:
    """Without on_error, browser errors are logged rather than lost."""
    await _open_pool(user)

    user.find(NicePool).trigger("error", {"method": "replaceData", "message": "not connected"})

    assert any(
        record.levelno == logging.ERROR and "replaceData" in record.getMessage() for record in caplog.records
    )
    caplog.clear()  # the user fixture fails tests that leave ERROR logs behind


async def test_getters_wait_for_ready_then_return_browser_values(user: User) -> None:
    """Getters await readiness and parse the browser response."""
    pool, _ = await _open_pool(user)

    async def fake_run_method(name: str, *args: Any, **_: Any) -> Any:
        return {"getState": {"layout": "2x2"}, "getSelection": {"primaryRowId": "a", "selectedRowIds": ["a"]}}[name]

    pool.run_method = fake_run_method  # type: ignore[method-assign]
    user.find(NicePool).trigger("ready")

    assert await pool.get_state() == {"layout": "2x2"}
    assert await pool.get_selection() == NicePoolSelection(primary_row_id="a", selected_row_ids=("a",))
