"""Run a small standalone NicePool NiceGUI demonstration.

Build the frontend first (see README.md), then run
``uv run python examples/demo.py`` and open the printed URL.
"""

from __future__ import annotations

import numpy as np
import pandas as pd
from nicegui import ui

from nicepool_nicegui import NicePool, NicePoolSelection

_SCHEMA = [
    {"name": "row_id", "type": "string", "axis_label": "Row"},
    {"name": "group", "type": "categorical", "axis_label": "Group"},
    {"name": "x", "type": "number", "axis_label": "X"},
    {"name": "y", "type": "number", "axis_label": "Y"},
]


def _dataframe(rows: int, seed: int) -> pd.DataFrame:
    """Return a deterministic synthetic table."""
    rng = np.random.default_rng(seed)
    x = rng.normal(size=rows)
    return pd.DataFrame(
        {
            "row_id": [f"r{index}" for index in range(rows)],
            "group": rng.choice(["a", "b", "c"], size=rows),
            "x": x,
            "y": 2.0 * x + rng.normal(scale=0.5, size=rows),
        }
    )


@ui.page("/")
def index() -> None:
    """Render the demo page."""
    label = ui.label("Selection: none")

    def show_selection(selection: NicePoolSelection) -> None:
        label.text = f"Selection: primary={selection.primary_row_id} n={len(selection.selected_row_ids)}"

    pool = NicePool(theme="dark", on_selection_change=show_selection).classes("w-full h-[640px]")
    # Called before the browser mounts the element: buffered until ready.
    pool.set_dataframe(_dataframe(300, seed=0), row_id_column="row_id", schema=_SCHEMA)
    with ui.row():
        ui.button("Replace data", on_click=lambda: pool.replace_dataframe(
            _dataframe(200, seed=1), row_id_column="row_id", schema=_SCHEMA))
        ui.button("Select r0..r4", on_click=lambda: pool.set_selection(
            [f"r{index}" for index in range(5)], primary_row_id="r0"))
        ui.button("Light", on_click=lambda: pool.set_theme("light"))
        ui.button("Dark", on_click=lambda: pool.set_theme("dark"))


ui.run(title="NicePool NiceGUI demo", reload=False, show=False)
