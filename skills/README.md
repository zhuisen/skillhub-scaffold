# Skills Catalog

skillhub-framework 的 skill 模块化归档。每个 skill 是一个**自给自足的文档单元**：版本号 / 升级历史 / bug 日志 / API 规格 / 运维手册全部归一处。

## 目录结构约定

```
skills/
├── README.md                    ← 本文件，skill 总览
├── _template/                   ← 起手模板，新 skill 复制即用
└── <skill_name>/
    ├── SKILL.md                 ← ⭐ 业务定位 + 反误用 brief（frontmatter + 60s 可读）
    ├── README.md                ← 用途 + I/O + 关键能力（技术向）
    ├── RUNBOOK.md               ← 部署、排错、回归测试
    ├── API.md                   ← input/output JSON schema 严格规格
    ├── CHANGELOG.md             ← 版本历史（独立 SemVer）
    ├── BUGLOG.md                ← 已知 bug + 修复记录
    ├── VERSION                  ← 当前版本号纯文本
    ├── examples/                ← 真实 fixture + 期望输出
    ├── tests/                   ← skill 自身回归测试
    └── code/                    ← 实际代码 symlink (worker / ui / api)
```

## SKILL.md — 业务定位规范（v2.6.30+ 起强制）

每个 skill **必须**有 `SKILL.md`，给 LLM agent + 新人看的 60 秒 brief。
README.md 是技术规格（输入输出/坑），SKILL.md 是业务定位（服务谁/不干什么）。

**为什么单独搞这个文件**：原项目里出过一次事——某个 skill 被 LLM agent 按字面意思
理解成了完全不同的东西并「顺手改进」，因为没有任何文档写明它到底服务谁、不干什么。
SKILL.md 用 frontmatter + 明确的 `what_it_is_NOT` 段堵这个洞。

### Frontmatter 字段（必填）

| 字段 | 含义 | 反例 |
|---|---|---|
| `target_user` | 谁真会点这个 skill 跑任务 | ❌ "用户"<br>✅ "客户的 Amazon 运营团队（艾诺科运营）" |
| `business_context` | 客户业务背景一句话 | ❌ "处理图片"<br>✅ "客户在 Amazon 卖 3D 打印物理产品，上架前批量准备产品图" |
| `purpose` | 在业务流里做什么具体动作 | ❌ "标记图片"<br>✅ "给产品图写 EXIF + 二进制尾巴关键词，配合 Amazon 图片搜索算法" |
| `what_it_is_NOT` | 3-5 个"听起来像但其实不干"的反误用 | ❌ 留空<br>✅ "不是数字资产管理 / 防盗印<br>不是给 3D 模型文件用（卖家不卖模型）<br>不是给 Etsy / 独立站用" |
| `upstream_systems` | 输入从哪来 | "无" 也写出来 |
| `downstream_systems` | 产物去哪 | "客户手动下载" 也算 |
| `stability` | `stable` / `flaky` / `wip` / `deprecated` | — |
| `freshness` | 最后一次 review 日期 YYYY-MM-DD | — |

模板：[`_template/SKILL.md`](_template/SKILL.md)。

### 新 skill 必交付

```bash
cp -r skills/_template skills/<new_skill_name>
# 1. ⭐ 改 SKILL.md frontmatter（business_context + what_it_is_NOT 最重要）
# 2. 改 README/RUNBOOK/API 占位符
# 3. ln -sf ../../../worker/tasks/<new>.py code/worker
# 4. 在 worker/skills.py 注册 skill
# 5. 编辑本 README 表格加一行
# 6. echo "0.1.0" > VERSION
```

## Skill 速查表（全量 · 一行一个）

> ★这是「某个 skill 是干什么的」的**第一查找处**（agent 动某 skill 前先扫此表，再读该
> skill 的 SKILL.md 60 秒 brief）。**新增 skill 必须同步本表**（接线清单追加项）；
> 表内一句话与 SKILL.md frontmatter `purpose` 保持同源。

| Skill | 中文名 | 版本 | 状态 | 一句话（干什么 · 关键依赖） |
|---|---|---|---|---|
| [`example_export`](example_export/) | 示例导出 | 1.0.0 | stable | 框架示例：粘条目 → 三阶段处理（可断点续跑）→ xlsx · 零外部依赖 |

## 平台版本 vs Skill 版本

| 维度 | 含义 | 来源 |
|---|---|---|
| 平台版本 | Skill-Hub 整体的运行时 + UI 框架版本 | `package.json` 的 `version`（当前 2.6.163）|
| Skill 版本 | 单个 skill 的功能演进 | `skills/<name>/VERSION` |

**两者完全解耦**：某个 skill 升 2.1.0 不影响平台主版本；不同客户可以停在不同的 skill 版本上。

## 为什么 skill 版本独立

- skill 演进节奏远快于平台（worker 改一行代码 vs Next.js 升级）
- 客户视角是「我用的 <skill> 是 2.x」，不是「我用的平台是 1.x」
- bug 修复 + 回归测试以 skill 为单位最自然

## 添加新 skill

```bash
cd ~/Projects/active/skill-hub
cp -r skills/_template skills/<new_skill_name>
cd skills/<new_skill_name>
# 1. 改 README/RUNBOOK/API 占位符
# 2. ln -sf ../../../worker/tasks/<new>.py code/worker
# 3. 在 worker/skills.py 注册 skill
# 4. 编辑本 README 表格加一行
# 5. echo "0.1.0" > VERSION
```

## 新 skill UI 约定（v2.5.7+ 起强制）

新 skill 的 `/skill/<name>` 表单页**默认走 split layout**（左侧大字段 + 右侧文件上传），除非该 skill 真的没有大文本输入或文件上传。规范如下：

### 列宽固定 `550px / 1fr`

`.skill-form-split` 在 `≥1024px` viewport 下统一为：

```css
grid-template-columns: minmax(0, 550px) minmax(360px, 1fr);
```

不允许在新 skill 里 inline 改 grid 比例。两个例外：
1. 整体 form 没有大 textarea + 文件上传 → 可以不用 split layout
2. 比例需要全站调整，统一改 `src/app/globals.css` 里的 `.skill-form-split` 规则

### 两种 layout 变体

- **classic split**（默认，示例 `example_export` 即此种）：
  - 左：大 textarea（关键词 / ASIN）
  - 右：剩余非 file 字段 + 文件上传
- **files-right**（多文件 + 长中文标签场景）：
  - 左：大 textarea + 全部其它非 file 字段
  - 右：**只放文件上传卡**

新 skill 选哪种：长标签的多文件场景用 files-right；其它用 classic split。

### 注册位置

- `src/app/(app)/skill/[name]/page.tsx` 三个 set：
  - `SPLIT_LAYOUT_SKILLS` — 启用 split layout
  - `splitTextareaName[skill]` — 大 textarea 字段名
  - `FILES_RIGHT_ONLY_SKILLS` — 只在选 files-right 变体时加


### 列表填写框自动计数（v2.6.135+）

列表型 textarea（ASIN / 关键词）自动显示「已识别 N 个 X」实时计数，**零配置**：

- 字段 `name` 取 `asins`/`keywords`，或 `label` 含 `ASIN`/`关键词` → 自动推断单位并计数（`SkillFormField` textarea 分支）。
- 计数逻辑单一来源 `src/lib/field-count.ts`（`extractAsins` / `countByUnit` / `inferCountUnit`）：ASIN 用 `B0[A-Z0-9]{8}` 正则去重，关键词按行/逗号去重。
- 同一套也用于 SOP 表单 / 任务概览「关键参数」/ reanalyze 弹窗。改计数规则只动 `field-count.ts`，不要在各处复制。

### 查看文档·完成效果预览（v2.9.x+）

凡任务概览（`OverviewTab`）渲染**富概览组件 / 图表**的 skill，其「查看文档」(`HowToModal`) 必须同步在底部展示「📊 完成后的效果（示例）」——嵌入一个**典型完成任务**（输入 ASIN 最多的那个，非最近一次）的同款概览组件。

- 在 `src/components/skill/skill-overview-preview.tsx` 的 `OVERVIEW_MAP` 注册（与 `OverviewTab` 的富概览分支一一对应）。初始为空；做了富概览组件才登记。
- 产物只有 xlsx 的 skill：图表数据须由 **worker 用 openpyxl 解析自己的 xlsx → 写进 summary.json**（前端无 Node xlsx 库）；老任务无数据要重跑。
- 版式：操作步骤置顶 → tips → 「📊 完成后的效果（示例）」。无 completed 任务自动不显示。
- 完整不变量见 `AGENTS.md`「查看文档·完成效果预览规范」。

## 修改既有 skill 的强制 checklist

每次改 skill 必触：

- [ ] `worker/tasks/<skill>.py` 或对应代码文件
- [ ] `skills/<skill>/CHANGELOG.md` 写一条 entry（≥2 行）
- [ ] `skills/<skill>/BUGLOG.md` 如果是修 bug
- [ ] `skills/<skill>/VERSION` bump SemVer
- [ ] `skills/<skill>/API.md` 如果改了 input/output schema
- [ ] **本文件**表格的 version + status 列
- [ ] 仓根 `docs/CHANGELOG.md` 平台级条目（仅当 user-visible）

## skill 状态字段含义

| 标记 | 含义 |
|---|---|
| ✅ stable | 主流程跑通且有客户在用 |
| ⚠️ flaky | 已知有 P2 bug 但未阻断使用 |
| 🚧 WIP | 在开发，不要给客户 |
| 🚫 deprecated | 即将下线，不接受新需求 |

## 文档遵循

- [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/) — CHANGELOG 格式
- [SemVer 2.0.0](https://semver.org/) — 版本号规则
- 业务流程（部署 / 故障）走 RUNBOOK，技术规格（schema / 字段）走 API

## 与 docs/skills/* 的关系

仓根 `docs/skills/<name>.md` 是**老路径**，已迁移到本目录。老路径保留 stub 重定向，不立即删（外部文档链接缓冲期）。新文档**只看本目录**。
