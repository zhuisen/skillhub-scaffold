# `<skill_name>` Runbook

_面向：on-call / 部署 / 测试。完整跑通一次的步骤 + 排错。_

## 部署前置

| 必须项 | 怎么验 |
|---|---|
| 外部引擎 bind-mount（如适用）| `docker compose exec worker ls <mount 路径>` |
| 第三方 cookie（如适用）| `docker compose exec postgres psql -U skillhub -d skillhub -c "SELECT service, count(*) FROM cookies GROUP BY service"` |
| Python 依赖 | `docker compose exec worker python3.12 -c "import pandas, ..."` |
| 二进制依赖（exiftool / curl）| `docker compose exec worker which <bin>` |

## 完整跑一次

```bash
# 1. 上传文件
curl -sS --noproxy '*' -X POST http://127.0.0.1:3000/api/upload \
  -b /tmp/sh-c.txt \
  -F "skill=<skill_name>" \
  -F "files=@./skills/<skill_name>/examples/<test-fixture>"

# 2. 创建 task
curl -sS --noproxy '*' -X POST http://127.0.0.1:3000/api/tasks \
  -b /tmp/sh-c.txt \
  -H "Content-Type: application/json" \
  -d '{
    "skill": "<skill_name>",
    "inputParams": { ... },
    "inputFiles": { ... }
  }'

# 3. 看任务状态
docker compose exec -T postgres psql -U skillhub -d skillhub -c \
  "SELECT id, status, error, output_file FROM tasks WHERE skill='<skill_name>' ORDER BY created_at DESC LIMIT 1"

# 4. 下载产物
curl -sS --noproxy '*' "http://127.0.0.1:3000/api/tasks/<task_id>/download/<filename>" \
  -b /tmp/sh-c.txt -o ./local-out
```

## 直跑 skill 脚本（绕过 task 调度）

调试用，看完整 stderr：

```bash
docker compose exec -T worker bash -c "
cd /app && python3.12 -m worker.tasks.<skill_name> ...
"
```

## 排错速查

### 错误 X
**症状**：`...`
**根因**：`...`
**修法**：`...`

### 错误 Y
**症状**：`...`
**根因**：`...`
**修法**：`...`

## 监控指标

| 指标 | 健康值 | 红线 |
|---|---|---|
| 任务成功率（过去 24h）| ≥ 95% | < 80% |
| 平均执行时长 | … | … |
| 残留率 / 失败率 | … | … |

## 回归测试

每次改动后跑：

```bash
cd skills/<skill_name>/tests
pytest
```

或集成测试：

```bash
./skills/<skill_name>/tests/run_smoke.sh
```
