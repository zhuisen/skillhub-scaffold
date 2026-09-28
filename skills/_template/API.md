# `<skill_name>` API Specification

严格的 input / output schema。客户做 API 集成时只读这一份，不读 README。

## Endpoint

| 方法 | 路径 | 用途 |
|---|---|---|
| `POST` | `/api/tasks` | 创建任务（`{skill: '<skill_name>', inputParams, inputFiles}`）|
| `POST` | `/api/upload` | 上传 input 文件（之前/之后调用都行）|
| `GET` | `/api/tasks/{taskId}` | 查询单个任务 |
| `GET` | `/api/tasks/{taskId}/status` | 仅返回状态 + 进度（轻量轮询用）|
| `GET` | `/api/tasks/{taskId}/outputs` | 列产物文件 |
| `GET` | `/api/tasks/{taskId}/download/{filename}` | 下载具体产物 |

## Input

### params (JSON)

```json
{
  "skill": "<skill_name>",
  "inputParams": {
    "<key>": "<type>"
  },
  "inputFiles": {
    "<key>": ["<filename1>", "<filename2>"]
  }
}
```

### inputParams 字段

| 字段 | 类型 | 必填 | 默认 | 取值范围 / 校验 |
|---|---|---|---|---|
| `<param>` | string | ✅ | — | … |

### inputFiles 字段

| 字段 | 类型 | 数量 | 大小上限 |
|---|---|---|---|
| `<key>` | jpg / png / xlsx / zip | N | 25MB / 文件 |

## Output

### tasks 表中的写回

| 列 | 内容 |
|---|---|
| `status` | `processing` → `completed` / `failed` / `cancelled` |
| `progress` | JSON: `{step, total, detail, stepLabel, percent}` |
| `output_file` | 主产物文件名（相对 `data/output/`）|
| `error` | 失败时填，500 字符截断 |

### 产物文件结构

| 文件名格式 | 类型 | 说明 |
|---|---|---|
| `<skill>_<task_id>.zip` | zip | Layer 2: 打包 |
| `<task_id>__<file>` | 原格式 | Layer 1: 单独可下载 |
| `<skill>_<task_id>.manifest.json` | json | 任务元数据 + 中间结果 |

### manifest.json schema

```json
{
  "outputs": {
    "xlsx": "<path>",
    "manifest": "<path>"
  },
  "inputs": {
    "...": "..."
  },
  "results": {
    "...": "..."
  }
}
```

## 错误码

| HTTP | 场景 | 客户端处理 |
|---|---|---|
| 400 | 参数不合法 | 修参数后重试 |
| 401 | 未登录 / cookie 过期 | 重新登录拿 cookie |
| 403 | 权限不足 / 不是自己的任务 | 不重试 |
| 413 | 文件超大 | 分批上传 |
| 500 | 服务端 / skill 内部错误 | 看 `tasks.error` 字段拿详细信息 |

## 调用示例

详见 [examples/](examples/) 目录。

```bash
# 1. 上传文件
curl --noproxy '*' -X POST http://localhost:3000/api/upload \
  -b cookies.txt \
  -F "skill=<skill_name>" \
  -F "files=@./input.xlsx"

# 2. 创建 task
TASK_ID=$(curl --noproxy '*' -X POST http://localhost:3000/api/tasks \
  -b cookies.txt \
  -H "Content-Type: application/json" \
  -d '{"skill":"<skill_name>","inputParams":{...},"inputFiles":{"input_file":["input.xlsx"]}}' \
  | jq -r .id)

# 3. 等完成
while true; do
  STATUS=$(curl -s --noproxy '*' "http://localhost:3000/api/tasks/$TASK_ID" -b cookies.txt | jq -r .status)
  echo "$STATUS"
  [ "$STATUS" = "completed" ] || [ "$STATUS" = "failed" ] && break
  sleep 3
done

# 4. 下载产物
curl --noproxy '*' "http://localhost:3000/api/tasks/$TASK_ID/outputs" -b cookies.txt | jq
```
