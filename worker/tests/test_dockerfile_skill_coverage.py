"""Invariant: every skill the worker imports in-process from /app/skills/<name>
must be COPY'd into the worker image by Dockerfile.worker.

背景：Dockerfile.worker 里烘进镜像的是一份 skill 目录**白名单**。新增的 skill 若把引擎
以「进程内 import」的方式加载（从 APP_ROOT/'skills'/<name>/... 解析，而不是走 *_SCRIPTS
bind-mount），一旦忘了加对应的 COPY 行，worker 就会在运行时报 "<name> code missing" ——
代码明明提交了、路径也对，就是镜像里没有。这个坑在原项目里踩过两次，所以用测试守住。

Pure stdlib (pathlib + re). No worker imports, no DB, no network.

走 `*_SCRIPTS` env bind-mount 的 skill（引擎在仓外，见 worker/config.py）不落在
/app/skills 下，所以下面的模式**故意不匹配**它们 —— 它们不需要进 COPY 白名单。
"""
import re
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]

# COPY skills/<name>/ /app/skills/<name>/  -> baked into the worker image
_COPY_RE = re.compile(r'^\s*COPY\s+skills/([A-Za-z0-9_]+)/')

# In-process import via APP_ROOT/'skills'/<name>/...:
#   _import_skill_module('<name>', ...)
_IMPORT_HELPER_RE = re.compile(r"_import_skill_module\(\s*['\"]([A-Za-z0-9_]+)['\"]")
#   ... 'skills' / '<name>' / ...
_SKILLS_PATH_RE = re.compile(r"['\"]skills['\"]\s*/\s*['\"]([A-Za-z0-9_]+)['\"]")


def _copied_skills() -> set[str]:
    dockerfile = REPO_ROOT / 'Dockerfile.worker'
    text = dockerfile.read_text(encoding='utf-8')
    copied: set[str] = set()
    for line in text.splitlines():
        m = _COPY_RE.match(line)
        if m:
            copied.add(m.group(1))
    return copied


def _imported_skills() -> set[str]:
    tasks_dir = REPO_ROOT / 'worker' / 'tasks'
    imported: set[str] = set()
    for py in sorted(tasks_dir.glob('*.py')):
        text = py.read_text(encoding='utf-8')
        imported.update(_IMPORT_HELPER_RE.findall(text))
        imported.update(_SKILLS_PATH_RE.findall(text))
    return imported


def test_worker_imported_skills_are_baked_into_image():
    copied = _copied_skills()
    imported = _imported_skills()

    # 模板初始状态：一个 in-process skill 都还没有 → 没什么可校验，直接过。
    # 一旦有了（imported 非空），下面的不变量就开始生效。
    if not imported:
        return

    missing = imported - copied
    assert not missing, (
        f"worker imports {sorted(missing)} in-process but Dockerfile.worker does not "
        f"COPY them into the image -> runtime 'code missing'"
    )
