"""Tests for worker.utils.xlsx_font.enforce_dengxian (v2.6.88)."""
from __future__ import annotations

from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font

from worker.utils.xlsx_font import DEFAULT_FONT_NAME, enforce_dengxian


def test_enforce_dengxian_overrides_font_name_and_preserves_attrs(tmp_path: Path) -> None:
    path = tmp_path / "test.xlsx"
    wb = Workbook()
    ws = wb.active
    ws["A1"] = "header"
    ws["A1"].font = Font(name="Calibri", size=12, bold=True, color="FF0000", underline="single")
    ws["B1"] = 100
    ws["A2"] = "data row"
    wb.save(path)

    enforce_dengxian(path)

    wb2 = load_workbook(path)
    ws2 = wb2.active
    assert ws2["A1"].font.name == DEFAULT_FONT_NAME
    # preserved attributes
    assert ws2["A1"].font.size == 12
    assert ws2["A1"].font.bold is True
    assert ws2["A1"].font.underline == "single"
    # default-styled cells get the new font too
    assert ws2["B1"].font.name == DEFAULT_FONT_NAME
    assert ws2["A2"].font.name == DEFAULT_FONT_NAME


def test_enforce_dengxian_is_idempotent(tmp_path: Path) -> None:
    path = tmp_path / "idem.xlsx"
    wb = Workbook()
    wb.active["A1"] = "hello"
    wb.save(path)

    enforce_dengxian(path)
    mtime_after_first = path.stat().st_mtime_ns
    enforce_dengxian(path)
    # Second call still writes (we re-save), but the result is stable.

    wb2 = load_workbook(path)
    assert wb2.active["A1"].font.name == DEFAULT_FONT_NAME
    # File is still a valid xlsx after two passes
    assert wb2.active["A1"].value == "hello"
    # mtime check is informational; helper always re-saves (acceptable cost).
    _ = mtime_after_first


def test_enforce_dengxian_accepts_workbook_in_memory() -> None:
    wb = Workbook()
    wb.active["A1"] = "hello"
    wb.active["A1"].font = Font(name="Times New Roman", size=14)

    enforce_dengxian(wb)

    assert wb.active["A1"].font.name == DEFAULT_FONT_NAME
    assert wb.active["A1"].font.size == 14


def test_enforce_dengxian_multi_sheet(tmp_path: Path) -> None:
    path = tmp_path / "multi.xlsx"
    wb = Workbook()
    wb.active["A1"] = "sheet1"
    ws2 = wb.create_sheet("sheet2")
    ws2["A1"] = "sheet2 cell"
    wb.save(path)

    enforce_dengxian(path)

    wb2 = load_workbook(path)
    assert wb2["Sheet"]["A1"].font.name == DEFAULT_FONT_NAME
    assert wb2["sheet2"]["A1"].font.name == DEFAULT_FONT_NAME
