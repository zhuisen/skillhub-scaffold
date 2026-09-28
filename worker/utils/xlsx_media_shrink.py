"""交付 zip 打包时压缩 vendor xlsx 内嵌图片（2026-08-07 用户定稿）。

背景：卖家精灵/keepa 导出的 per-ASIN xlsx 里，xl/media/ 占未压缩内容的 ~72%
——1 张 ~396px 主图 + 30-40 张 128px 变体缩略图（.png 后缀实为 JPEG 编码），
而 drawing 锚点实际显示尺寸只有 ~10-20px，数十倍冗余分辨率。19.56MB 的
销量打包下载.zip 里 14MB 是这类图。

原则（与主 zip 去重是两个独立决策，此处只做压缩）：
- **只压交付 zip 里的副本**：workspace/raw 目录的原始文件一律不动——
  sales_ledger 入库、调参重析、对账都读磁盘原件，交付物瘦身不碰数据源。
- zip 级重写，不解析任何 XML：显示尺寸由 drawing 锚点（EMU）决定，替换
  更小的位图不改变版面；sheet/公式/超链/样式字节原样。
- 分级降采样（缩小 only）：原图 max 边 ≥256px 视为主图 → 缩到 128px；
  <256px 视为变体缩略图 → 缩到 64px（显示锚 10-20px 的 3-6 倍富余）。
- 带 alpha → PNG（防透明变黑底）；无 alpha → JPEG q72。
- **≤96px 直接豁免**：skill-hub 自产缩略图管线（90px/q85，xlsx-artifacts
  定稿）的产物不做二压——合并宽表混在交付包里也安全，接线处无需区分。
- **新字节 < 原字节×0.8 才替换**：防小图重编码反而变大；已处理文件带
  zip comment 哨兵，重复 shrink 严格幂等（retry 重打包不累积画质退化）。
- fail-open：单图解码失败原样保留（EMF/WMF 等 PIL 打不开的矢量格式）；
  整文件任何异常返回原字节——瘦身绝不能破坏交付。
"""
from __future__ import annotations

import io
import zipfile
from pathlib import Path

# 分级阈值/目标（定稿参数,调整需同步 docstring）
_MAIN_IMAGE_MIN = 256    # max 边 ≥ 此值按主图处理
_MAIN_TARGET = 128
_THUMB_TARGET = 64
_JPEG_QUALITY = 72
_REPLACE_RATIO = 0.8     # 新字节须小于原字节的 80% 才替换
# 幂等哨兵:处理过的 xlsx 打 zip comment 标记,再进来直接原样返回——
# retry/重打包会把交付 zip 条目读回再打包,没有哨兵会 JPEG 反复二压累积退化
_SHRUNK_MARK = b'SKILLHUB_MEDIA_SHRUNK_V1'


def _shrink_one_image(data: bytes) -> bytes:
    """单张图片降采样重编码;不值得替换/解不开 → 返回原字节。"""
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(data))
        img.load()
    except Exception:
        return data  # EMF/WMF/损坏 → 原样保留
    try:
        w, h = img.size
        # ≤96px 直接豁免:skill-hub 自产缩略图管线(90px/q85,xlsx-artifacts 定稿)
        # 的产物混在交付包里(合并宽表)不做二压,画质规范不受本模块影响
        if max(w, h) <= 96:
            return data
        target = _MAIN_TARGET if max(w, h) >= _MAIN_IMAGE_MIN else _THUMB_TARGET
        if max(w, h) > target:
            ratio = target / max(w, h)
            img = img.resize((max(1, round(w * ratio)), max(1, round(h * ratio))), Image.LANCZOS)
        has_alpha = img.mode in ('RGBA', 'LA') or (img.mode == 'P' and 'transparency' in img.info)
        out = io.BytesIO()
        if has_alpha:
            img.convert('RGBA').save(out, format='PNG', optimize=True)
        else:
            img.convert('RGB').save(out, format='JPEG', quality=_JPEG_QUALITY, optimize=True)
        new = out.getvalue()
        return new if len(new) < len(data) * _REPLACE_RATIO else data
    except Exception:
        return data


def shrink_xlsx_media(data: bytes) -> bytes:
    """返回压缩 xl/media/* 后的 xlsx 字节;无 media/无收益/异常 → 原字节。"""
    try:
        src = zipfile.ZipFile(io.BytesIO(data), 'r')
        if src.comment == _SHRUNK_MARK:
            return data  # 已处理过(哨兵),防重复 JPEG 二压累积退化
        names = src.namelist()
        media = [n for n in names if n.startswith('xl/media/')]
        if not media:
            return data
        out = io.BytesIO()
        changed = False
        with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as dst:
            for info in src.infolist():
                raw = src.read(info.filename)
                if info.filename.startswith('xl/media/'):
                    new = _shrink_one_image(raw)
                    if len(new) < len(raw):
                        changed = True
                    raw = new
                # 保留原文件名(含 .png 后缀装 JPEG 的 vendor 惯例,Excel 按内容解码)
                dst.writestr(info.filename, raw)
            dst.comment = _SHRUNK_MARK
        if not changed:
            return data
        result = out.getvalue()
        return result if len(result) < len(data) else data
    except Exception:
        return data


def write_xlsx_shrunk(zf: zipfile.ZipFile, path: Path, arcname: str) -> tuple[int, int]:
    """把 xlsx 以压缩媒体后的形态写进交付 zip;返回 (原字节, 写入字节) 供打点。"""
    raw = Path(path).read_bytes()
    slim = shrink_xlsx_media(raw)
    zf.writestr(arcname, slim)
    return len(raw), len(slim)
