"""worker/utils/xlsx_font.py — v2.6.88 (Refactor 1/4): force all xlsx outputs
to use 等线 (Dengxian) font for consistent customer readability.

Why: customer reads xlsx mostly in Windows + WPS + Excel. openpyxl's default
Calibri renders as 宋体 (SimSun) under Chinese locale — readable but not the
font the customer prefers. There is no global default-font API in openpyxl,
so we post-process every output xlsx: walk every cell in every worksheet and
override ``cell.font.name`` while preserving size / bold / italic / color /
underline / strike / vertAlign. Idempotent: safe to call multiple times.

Apply as the LAST step of any xlsx write (after wb.save / pandas.to_excel):

    >>> wb.save(path)
    >>> enforce_dengxian(path)

    >>> df.to_excel(path, engine='openpyxl')
    >>> enforce_dengxian(path)

    >>> enforce_dengxian(wb)        # before save, mutate Workbook in place
    >>> wb.save(path)
"""
from __future__ import annotations

from pathlib import Path
from typing import Union

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font

DEFAULT_FONT_NAME = '等线'


def enforce_dengxian(
    target: Union[str, Path, Workbook],
    *,
    font_name: str = DEFAULT_FONT_NAME,
) -> None:
    """Override ``font.name`` for every cell in ``target`` xlsx.

    Accepts either a filesystem path (str/Path) — opens, mutates, saves —
    or an already-loaded openpyxl Workbook (mutates in place, caller saves).
    """
    own_handle = not isinstance(target, Workbook)
    wb: Workbook = load_workbook(target) if own_handle else target

    for ws in wb.worksheets:
        for row in ws.iter_rows():
            for cell in row:
                cur = cell.font
                if cur is None or cur.name == font_name:
                    continue
                cell.font = Font(
                    name=font_name,
                    size=cur.size,
                    bold=cur.bold,
                    italic=cur.italic,
                    color=cur.color,
                    underline=cur.underline,
                    strike=cur.strike,
                    vertAlign=cur.vertAlign,
                )

    if own_handle:
        wb.save(target)
