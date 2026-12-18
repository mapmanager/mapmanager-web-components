# NicePool NiceGUI integration

NiceGUI adapter for the framework-neutral NicePool Custom Element. NicePool
owns data validation, filtering, statistics, plots, state, presets, and
selection. The adapter converts pandas DataFrames, forwards calls to the
element's public methods with NiceGUI's `run_method`, and turns element events
into Python callbacks. It uses only NiceGUI's public `Element` API
(`component=`, `esm=`, `run_method`, `on`).

## Build the frontend

From the repository root:

```bash
npm ci
npm run build --workspace @mapmanager/nicepool-nicegui-frontend
```

This writes `src/nicepool_nicegui/static/index.js`, a single self-contained ES
module (Vue and Plotly included) that is intentionally not tracked. Importing
`nicepool_nicegui` without it raises `FileNotFoundError` with this command.

## Use

```python
from nicegui import ui
from nicepool_nicegui import NicePool

pool = NicePool(theme="dark", on_selection_change=print).classes("w-full h-[600px]")
pool.set_dataframe(df, row_id_column="row_id", schema=schema)
```

- Command methods (`set_dataframe`, `replace_dataframe`, `set_selection`,
  `set_primary_selection`, `clear_selection`, `set_theme`, `set_state`,
  `set_presets`, `apply_preset`, `set_controls_collapsed`,
  `set_tables_collapsed`) are synchronous and ordered. Calls made before the
  browser component mounts are buffered and replayed when it reports `ready`.
- `get_state()` and `get_selection()` are `async`.
- Browser-side errors from forwarded calls (for example an invalid dataset)
  go to `on_error(method, message)`, or are logged when no callback is given.
- Other element events (`state_change`, `presets_change`, `data_reset`,
  `data_replaced`) are available with `pool.on(...)`.
- Give the element a height; NicePool fills its host.

## Demo and tests

```bash
cd integrations/nicepool-nicegui
uv run python examples/demo.py
uv run pytest
```
