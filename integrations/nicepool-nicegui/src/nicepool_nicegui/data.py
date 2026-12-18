"""Convert pandas DataFrames to NicePool ``DatasetInput`` payloads.

Main entry point: :func:`dataframe_to_dataset`. Conversion only normalizes
Python values to JSON-compatible NicePool scalars; dataset validation (schema
coverage, column types, row-ID uniqueness, prefilters, aggregation) remains
owned by the NicePool TypeScript core.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np
import pandas as pd

NicePoolValue = str | int | float | bool | None


def normalize_value(value: Any, *, row_index: int, column: str) -> NicePoolValue:
    """Return one NicePool-compatible scalar.

    Args:
        value: Raw cell value from a DataFrame.
        row_index: Zero-based row position, used in error messages.
        column: Column name, used in error messages.

    Returns:
        ``None`` for missing values (``None``, ``NaN``, ``pandas.NA``, ``NaT``),
        otherwise a plain Python ``str``, ``bool``, ``int`` or finite ``float``.

    Raises:
        ValueError: If the value is a non-finite number or an unsupported type.
    """
    missing = pd.isna(value)
    if isinstance(missing, (bool, np.bool_)) and bool(missing):
        return None
    if isinstance(value, np.generic):
        value = value.item()
    if isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        if math.isfinite(value):
            return value
        raise ValueError(f"Row {row_index} column {column!r} contains a non-finite number")
    raise ValueError(
        f"Row {row_index} column {column!r} has unsupported value type "
        f"{type(value).__name__}; expected string, finite number, boolean, or missing"
    )


def dataframe_to_dataset(
    dataframe: pd.DataFrame,
    *,
    row_id_column: str,
    schema: Sequence[Mapping[str, Any]] | None = None,
    pre_filter_columns: Sequence[str] | None = None,
    aggregation: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    """Create one NicePool ``DatasetInput`` without modifying the DataFrame.

    An empty DataFrame is allowed; NicePool then needs ``schema`` to know the
    columns.

    Args:
        dataframe: Rectangular table, one NicePool row per DataFrame row.
        row_id_column: Column holding each row's stable, unique identity.
        schema: Optional NicePool column schema entries (``name``, ``type``,
            ``axis_label`` and optional ``category`` / ``categorical``).
        pre_filter_columns: Optional columns offered as NicePool prefilters.
        aggregation: Optional NicePool aggregation recipe
            (``groupByColumn``, ``preserveColumns``).

    Returns:
        JSON-compatible ``DatasetInput`` mapping.

    Raises:
        ValueError: If column names are not unique nonempty strings, the
            row-ID column is missing, or a cell value cannot be converted.
    """
    columns = list(dataframe.columns)
    if dataframe.columns.has_duplicates:
        raise ValueError("NicePool DataFrame columns must be unique")
    if any(not isinstance(column, str) or not column for column in columns):
        raise ValueError("NicePool DataFrame column names must be nonempty strings")
    if row_id_column not in columns:
        raise ValueError(f"DataFrame is missing row-ID column {row_id_column!r}")
    rows = [
        {
            column: normalize_value(value, row_index=row_index, column=column)
            for column, value in zip(columns, values, strict=True)
        }
        for row_index, values in enumerate(dataframe.itertuples(index=False, name=None))
    ]
    dataset: dict[str, Any] = {"rowIdColumn": row_id_column, "rows": rows}
    if schema is not None:
        dataset["schema"] = [dict(column) for column in schema]
    if pre_filter_columns is not None:
        dataset["preFilterColumns"] = list(pre_filter_columns)
    if aggregation is not None:
        dataset["aggregation"] = dict(aggregation)
    return dataset
