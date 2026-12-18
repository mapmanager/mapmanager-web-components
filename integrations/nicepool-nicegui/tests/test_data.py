"""Tests for DataFrame to NicePool dataset conversion."""

from __future__ import annotations

import math

import numpy as np
import pandas as pd
import pytest

from nicepool_nicegui.data import dataframe_to_dataset, normalize_value


def test_dataframe_to_dataset_normalizes_values_and_options() -> None:
    """Missing values become None, numpy scalars become Python scalars."""
    df = pd.DataFrame(
        {
            "row_id": ["a", "b"],
            "count": pd.array([1, None], dtype="Int64"),
            "value": [np.float64(1.5), np.nan],
            "flag": [True, pd.NA],
        }
    )
    schema = [{"name": "row_id", "type": "string", "axis_label": "Row"}]

    dataset = dataframe_to_dataset(
        df,
        row_id_column="row_id",
        schema=schema,
        pre_filter_columns=["flag"],
        aggregation={"groupByColumn": "flag", "preserveColumns": []},
    )

    assert dataset["rowIdColumn"] == "row_id"
    assert dataset["rows"] == [
        {"row_id": "a", "count": 1, "value": 1.5, "flag": True},
        {"row_id": "b", "count": None, "value": None, "flag": None},
    ]
    assert type(dataset["rows"][0]["count"]) is int
    assert dataset["schema"] == schema
    assert dataset["schema"][0] is not schema[0]
    assert dataset["preFilterColumns"] == ["flag"]
    assert dataset["aggregation"] == {"groupByColumn": "flag", "preserveColumns": []}


def test_dataframe_to_dataset_allows_empty_table() -> None:
    """An empty pool is valid input; NicePool relies on the schema."""
    dataset = dataframe_to_dataset(pd.DataFrame(columns=["row_id", "x"]), row_id_column="row_id")
    assert dataset == {"rowIdColumn": "row_id", "rows": []}


@pytest.mark.parametrize(
    ("df", "message"),
    [
        (pd.DataFrame({"x": [1]}), "missing row-ID column"),
        (pd.DataFrame([[1, 2]], columns=["a", "a"]), "must be unique"),
        (pd.DataFrame({0: [1]}), "nonempty strings"),
    ],
)
def test_dataframe_to_dataset_rejects_bad_columns(df: pd.DataFrame, message: str) -> None:
    """Column problems fail before anything is sent to the browser."""
    with pytest.raises(ValueError, match=message):
        dataframe_to_dataset(df, row_id_column="row_id" if "a" not in df.columns else "a")


@pytest.mark.parametrize("value", [math.inf, -math.inf])
def test_normalize_value_rejects_non_finite_numbers(value: float) -> None:
    """NicePool only accepts finite numbers."""
    with pytest.raises(ValueError, match="non-finite"):
        normalize_value(value, row_index=3, column="snr")


def test_normalize_value_rejects_unsupported_types() -> None:
    """Objects other than scalars fail with row and column context."""
    with pytest.raises(ValueError, match="Row 0 column 'c'"):
        normalize_value([1, 2], row_index=0, column="c")
