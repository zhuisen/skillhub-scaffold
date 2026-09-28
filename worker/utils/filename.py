"""Worker-side filename sanitization — parity with `src/lib/safe-path.ts`.

`sanitize_filename` 用于把客户填的 form 输入（batch_name 等）转成安全的
basename，**禁止包含路径分隔符 / 父目录引用 / 控制字符**。worker 把它拼到
output 文件 / 目录名前必须先过这个函数，避免恶意 batch_name `../../etc/passwd`
之类逃出 per-task output 目录。

行为：
- 只保留 Unicode 字母 / 数字 / `. _ - 空格`
- 其它字符（含 `/`, `\\`, `:`, control chars）合并为单个 `_`
- 去前后空格；拒绝 `''` / `'.'` / `'..'`（返回空字符串，调用方判断后用默认值）
- 截断到 MAX_FILENAME_LEN 字符
- 与 `src/lib/safe-path.ts:sanitizeFilename` 等价
"""
import os
import re

MAX_FILENAME_LEN = 200

# Unicode letters/numbers + dot/underscore/hyphen/space. 与 TS 端 UNSAFE_CHARS 同义。
# Python `re` 默认 `\w` = `[a-zA-Z0-9_]`；要支持中文等 Unicode 字符必须用 `\u` 或开 `re.UNICODE`。
# 这里用显式 Unicode 属性 `\p{L}\p{N}` 的等价表达（Python 不直接支持 `\p`，要装 regex）
# —— 直接用 char class 比较稳：基本 ASCII + Unicode word chars。
_UNSAFE_RE = re.compile(r'[^\w.\- ]+', re.UNICODE)


def sanitize_filename(raw: str) -> str:
    """把客户输入的字符串变成安全的 basename。无效输入返回 ''。

    调用方：
        bn = sanitize_filename(params.get('batch_name') or '')
        if not bn:
            bn = '默认名'  # 业务默认值
    """
    if not isinstance(raw, str):
        return ''
    # 先 strip 任何路径分量 — `os.path.basename` 处理 `/a/b` → `b`、`a\\b` → 视平台
    # 而 worker 部署在 Linux，但 Windows 风格 `..\\` 也要挡。手动剥两套：
    base = raw.replace('\\', '/').rsplit('/', 1)[-1]
    base = os.path.basename(base)
    cleaned = _UNSAFE_RE.sub('_', base).strip()
    if not cleaned or cleaned in ('.', '..'):
        return ''
    return cleaned[:MAX_FILENAME_LEN]
