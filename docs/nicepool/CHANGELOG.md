# NicePool changelog

## Unreleased

- Added a **Columns** tab to the tables panel. It lists the dataset's column
  schema, one row per column, with every key the caller supplied.
- Added a button beside the preset list that restores the chosen preset's plots.
- The preset list no longer offers **None** when there are presets. It asks for
  a choice while none is applied.
- Fixed the Aggregate tab showing the plot summary when the active plot has no
  aggregate. It now shows Data.
- Fixed a Plotly page error when an element is removed while its plots load, and
  release WebGL contexts as soon as they are not needed.
- Added `setTablesCollapsed` / `getTablesCollapsed` (and Vue prop /
  PyQt5 `tables_collapsed`) for the bottom tables panel. Default is collapsed
  on init; expanding restores the last nonzero tables height. Presentation-only;
  not part of plot state or presets.
- Added `replaceData()` to the engine, Vue component, and Custom Element for
  atomic table replacement that preserves compatible plot state and presets.
- Added `nicepool-data-replaced` and selection pruning for state-preserving
  replacements.
- Added PyQt5 `replace_dataframe()` / `replace_records()` methods with
  per-command success and error callbacks and a `data_replaced` signal.
- Added anywidget `replace_data()` with synchronized replacement errors.
- Documented and tested host-owned persistence through the existing complete
  `presets_changed` collection emitted by user Save, overwrite, and Delete.
