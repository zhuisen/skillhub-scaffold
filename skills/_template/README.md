# Skill: `<skill_name>`

> **Display name**: 中文名
> **Type**: `async` / `static`
> **Status**: ✅ stable / ⚠️ flaky / 🚧 WIP / 🚫 deprecated
> **Owner**: `<github-handle>` 或 `team@example.com`

## 一句话定位

<这个 skill 解决什么具体问题，谁是它的用户，什么时候用>

## 关键能力

- …
- …
- …

## 输入

| 字段 | 类型 | 必填 | 默认 | 说明 |
|---|---|---|---|---|
| `xxx` | string | ✅ | — | … |

文件上传（如有）：

| 字段 | 接受类型 | 数量 | 大小上限 |
|---|---|---|---|
| `xxx` | xlsx / jpg | N | 25MB |

详细 schema 见 [API.md](API.md)。

## 输出

| 产物 | 类型 | 说明 |
|---|---|---|
| 主报告 | xlsx / zip / json | … |

详细 schema 见 [API.md](API.md)。

## 路径依赖

| 来源 | 容器内路径 | 宿主机路径 | 备注 |
|---|---|---|---|
| 主入口 | `/app/...` | `<repo>/...` | 仓内代码 / bind-mount 的外部引擎 |
| 输入 | `/app/data/uploads/<skill>/` | `./data/uploads/<skill>/` | 自动创建 |
| 输出 | `/app/data/output/` | `./data/output/` | 文件名 `<skill>_<task_id>.<ext>` |

## 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `<KEY>` | `<value>` | … |

## Python 依赖

需在 `requirements-worker.txt` 列出（引擎在仓外 bind-mount 的话两边同步）：
```
package>=version
```

## 跑通最小验证

```bash
docker compose exec -T worker python3.12 \
  /app/.../<entrypoint>.py \
  /app/data/uploads/<skill>/<test-input> \
  ...
```

期望输出在 `/app/data/output/`。详见 [examples/](examples/) 内的 fixture。

## 文档导航

| 文件 | 用途 |
|---|---|
| `README.md`（本文件）| 用途 + 输入输出 + 关键能力 |
| `RUNBOOK.md` | 部署、排错、回归测试、监控 |
| `API.md` | 输入输出 JSON schema 严格规格 |
| `CHANGELOG.md` | 版本历史（SemVer）|
| `BUGLOG.md` | 已知 bug + 修复记录（含 commit ref / 日期）|
| `VERSION` | 当前版本号纯文本 |
| `examples/` | 真实 fixture，验证部署用 |
| `tests/` | skill 自身的回归测试 |
| `code/` | 实际代码 symlink（worker / ui / api / route）|

## 修改 skill 时**必须**同步更新的清单

- [ ] 实际代码（worker / UI / API route）
- [ ] `CHANGELOG.md` （任何 user-visible 行为变化）
- [ ] `BUGLOG.md` （fix 记录）
- [ ] `VERSION` （bump SemVer）
- [ ] `API.md` （input/output schema 变化时）
- [ ] `examples/` （新参数 / 新输出）
- [ ] 仓根 `docs/CHANGELOG.md` （平台级 changelog 也要写一行）
- [ ] 仓根 `skills/README.md` 表格里的 version + status 列
