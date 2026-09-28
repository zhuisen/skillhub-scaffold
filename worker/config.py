import os
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent

UPLOAD_DIR = Path(os.environ.get('UPLOAD_DIR', str(PROJECT_ROOT / 'data' / 'uploads')))
OUTPUT_DIR = Path(os.environ.get('OUTPUT_DIR', str(PROJECT_ROOT / 'data' / 'output')))

# skill 引擎放在仓外（独立仓 / bind-mount）时，在这里加路径常量并用 env 覆盖，例：
#   MY_ENGINE_SCRIPTS = Path(os.environ.get(
#       'MY_ENGINE_SCRIPTS',
#       str(Path.home() / 'Projects/active/my-engine/scripts'),
#   ))
# 走 env bind-mount 的 skill **不需要**进 Dockerfile.worker 的 COPY 白名单。
