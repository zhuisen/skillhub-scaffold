---
paths: ["src/**", "next.config.ts"]
---

# 前端 / UI 工程规范

> 编辑 `src/**` 时自动注入。设计语言部分是**用户逐条拍板过的**，改之前先确认。

## Next.js 版本提醒

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

<!-- BEGIN:cache-headers-rule -->

## 缓存头规则 —— 不要回退

CDN 和浏览器会激进缓存 HTML。部署之后，被缓存的旧 HTML 仍然引用已经不存在的 chunk hash，
用户看到的就是白屏或者「卡在旧版本」。

`src/middleware.ts` enforces:
- HTML pages, API routes, RSC payloads → `Cache-Control: no-store, must-revalidate`
- `_next/static/*` and `_next/image*` → unchanged (Next.js's default `immutable` long-cache; safe because filename has content hash)

**When you change any of the following, re-verify the rule still works:**
- Bump `next` major version → check `middleware.ts` matcher syntax (Next.js sometimes changes config schema)
- Add a new top-level static path (e.g., `/sw.js`, `/manifest.json`) → exempt it in middleware OR confirm it doesn't need long cache
- Change `next.config.ts` `headers()` function → ensure it doesn't accidentally re-enable cache for HTML
- Switch dev server (turbopack ↔ webpack) → both honor middleware but verify with `curl -I http://localhost:3000/dashboard` — must show `Cache-Control: no-store`
  - **本地开发已知问题（v2.6.42 实测）**：Next.js 16 Turbopack 在快速大改组件时偶发 chunk graph desync → 所有路由 404。本项目本地 `docker-compose.override.yml`（未提交）用 `npx next dev --webpack` 规避。生产 build 不受影响（始终 webpack）。
- Modify `output:` mode in `next.config.ts` (standalone ↔ default) → standalone server.js handles middleware fine, but verify

**Verification one-liner**:
```bash
curl --noproxy '*' -sI http://127.0.0.1:3000/dashboard | grep -i cache
# Expected: cache-control: no-store, must-revalidate

curl --noproxy '*' -sI http://127.0.0.1:3000/_next/static/chunks/<some>.js | grep -i cache
# Expected: cache-control: public, max-age=31536000, immutable
```

If either is wrong, `scripts/health-check.sh` will flag it. Run it after every deploy or major refactor.
<!-- END:cache-headers-rule -->

<!-- BEGIN:version-consistency-rule -->

## Skill form layout 规范（v2.5.7+）

新 skill 的 `/skill/<name>` 表单**默认走 split layout**，列宽固定 `550px / 1fr`。

### 工作区两栏比例（强制）

`src/app/globals.css` 的 `.skill-form-split` 在 `≥1024px` viewport 下：

```css
grid-template-columns: minmax(0, 550px) minmax(360px, 1fr);
```

不允许 inline 改 grid 比例。需要改全站比例 → 改 globals.css 这一处（单一来源）。

### 注册新 skill 走 split layout

在 `src/app/(app)/skill/[name]/page.tsx` 三个 set 加 entry：

| set | 作用 |
|---|---|
| `SPLIT_LAYOUT_SKILLS` | 启用 split layout（必填） |
| `splitTextareaName[skill]` | 大 textarea 字段名（必填，否则 split 退化）|
| `FILES_RIGHT_ONLY_SKILLS` | 选 files-right 变体时加（可选）|

### 两种变体

- **classic split**（默认）：左 textarea，右剩余字段 + 文件
- **files-right**（多文件 + 长中文标签场景）：左 textarea + 全部其它非 file 字段，右**只放文件上传**

新 skill 选哪种：长中文标签的多文件场景用 files-right；其它用 classic split。

详见 `skills/README.md` 「新 skill UI 约定」章节。
<!-- END:skill-form-layout-rule -->

<!-- BEGIN:design-language-consistency-rule -->

## 设计语言一致性 —— 新 SOP / skill UI 必须匹配平台本身的风格

新增任何 SOP wizard 页（`src/app/(app)/sop/<name>/page.tsx`）或 skill 表单 UI，**必须复用现有设计系统与范式，不得自造样式**。先照现有组件 + design token 对齐，再提交。

### 1. 表单字段一律用 `@/components/ui/forms` 组件

`Input` / `Select` / `Textarea` / `Switch` / `Checkbox` —— **禁手写 `<input>` / `<select>`** 或自造 inline 样式字段。它们封装了统一 token：

| 元素 | token（真值源 `src/components/ui/forms.tsx`）|
|---|---|
| label | `fontSize 12 · fontWeight 500 · color var(--text) · marginBottom 6` |
| 字段框 | `height 34 · border 1px var(--border-strong) · borderRadius var(--radius-sm) · background var(--surface) · fontSize 13` |
| hint | `fontSize 11 · color var(--text-subtle) · marginTop 4` |

**确需自造控件（自定义 picker / 段控）时必须复刻上述 token**——尤其边框 `var(--border-strong)`（非 `var(--border)`）、label `fontSize 12`（非 12.5）。

### 2. 二选一 / 枚举模式切换 → segmented 段控，**不用 `<Select>` 下拉**

范式见 skill 页 `[name]/page.tsx` 的 `case 'radio'`：inline-flex pill 按钮，选中 = `border var(--primary)` + `background var(--primary-soft)` + `color var(--primary)` + `fontWeight 600`，未选 = `border var(--border-strong)`；`height 34` / `radius-sm`。

**★可选「选项框」配色统一（2026-07-03 用户定稿·**彩色描边法**）**：段控二选一、多选 chip、月份/类目/尺寸格、勾选项等一切「可点选项」——**未选 = 干净底(`--surface`) + 琥珀粗描边 `var(--option-border)`**（试过淡/深填充底色用户都嫌深浅不对，最终定「靠边框颜色表达可点、底色保持干净」）、**选中 = `--primary-soft` + `--primary` 蓝框蓝字加粗**（多选格保留自己的绿/蓝选中色）。
- 段控二选一/勾选类走 helper `src/lib/option-style.ts::optionColors(selected, disabled)`（spread 返回值，尺寸自定）。
- 月份/类目/尺寸等多选**格**是内联样式，未选边框直接用 `var(--option-border)`、未选底 `var(--surface)`。
- **改整站选项边框色只动 globals.css 的 `--option-border` 一处**（暗色有对应值）。
- **例外**：下拉 picker 的列表行（带 `onMouseLeave→transparent` hover）不是「选项框」，保持 `transparent` 底 + 灰边，别套。

### 3. 挑选资源（历史任务 / 库项，需展示「名称 / id · 元信息」多字段）→ 自定义 styled picker，**不用原生 select**

原生 `<select>` 的选项弹窗由 OS 渲染、无法样式化、只能单行。范式：skill 页的 `ReplayPicker`——trigger 用 `var(--border-strong)` 边框 + 两行内容（title / mono sub）+ `chevron-down`；弹层 `var(--surface)` + `var(--border)` + `var(--shadow-lg)` + `.slide-up`，选中项 `var(--primary-soft)`、hover `var(--surface-3)`；click-outside 关闭。

### 4. SOP wizard 页 → 标准壳

- `PageHeader` 带 `tabs`：**运行 SOP / 历史任务(badge) / 配置 / 关于**。
  ★这是**硬性四件套 checklist**（原项目有 SOP 只做了 run 区，被用户打回）：
  ①四 tab 齐（历史任务 badge=任务数；配置无内容也要 EmptyState 占位；关于=SOP 说明卡）
  ②run 区内容必须包在 `tab === 'run'` 条件内 ③历史表格按 §9 体例（表头灰字/mono id/
  StatusPill/hover 行，点行进向导内任务视图或任务详情）④新 SOP 支持 `?task=` 就登记
  `sops-registry.WIZARD_VIEW_SOPS`。缺任何一件 = 结构不完整。
- **进度 rail = 顶部横向 stepper（唯一标准，2026-07-05 三个 SOP 全部迁移完）**：所有 SOP 向导
  统一走**共享组件**
  `src/components/sop/sop-stepper.tsx::SopStepperHorizontal`——**单一视觉真源，禁再各写一份**。
  - 版式：rail 全宽置顶（step1→step2→step3 + chevron 分隔），工作区在下方全宽单栏（裸 `flex column` +
    `.sop-run-content` `minWidth:0`，**不再用 `.sop-run-split` 两栏**）。26px 圆点 / 正在查看步有定位框 /
    `overflowX:auto` 防窄屏溢出 / 门 `👤` badge / lock。状态色统一 done✓绿 / current橙 / await🟠 / failed✕红 / pending灰。
  - 各向导只算出自己的 `steps: SopStepItem[]`（`{title,status,gateLabel?,metric?,reached}`）传进共享组件；
    可达性/门/metric 逻辑留在各自 `SopRail`（manifest per-stage 或 `sopRailModel`）。任务详情页横向 rail 仍是
    `src/components/task/sop-step-rail.tsx`（`sopRailModel` 驱动，几何一致）。
- ⚠️ 向导 `STEP_TITLES` 必须与 `src/lib/sops-registry.ts` 的 `stepLabels` 逐字一致（同一步在向导 stepper 与任务详情 rail 不能异名）。
- **面包屑三段式（2026-07-10 用户定稿，三 SOP 已统一）**：`SOPs(pill·href) > SOP名(纯文字) > SOP名(pill·onClick=清空工作区新开一单)`，对齐任务详情页「任务 > 任务名 > skill名pill」结构。动作 pill 用 `BreadcrumbItem.onClick`（§6 crumbPillStyle 单一来源）。
  **载入任务后的末段 = 任务名优先（2026-08-05 用户定稿）**：`task.title?.trim() || task.id`——有命名显示命名（如「墓地花架」），未命名才落回任务 id，与任务详情页/历史表同规。裸 id 末段 = 打回。
- **SOP 全状态可调参重析（2026-08-01 用户定稿，含 completed）**：pdp 成功后 `_workspace` 特意
  保留 → 每个 step 都能改参数同任务重跑（Step1 组合级跳过已下载 / 门#1 按 ASIN 缓存复用 /
  resume schema 收 keywords/months）；completed 走 explicit resume_from + confirm。
- **SOP 失败态可重新分析（2026-08-01 用户定稿）**：SOP 向导的人工门在任务 failed 时保持可编辑
  （pdp 门#1 = 错误横幅 + 筛选面板照常，resume route mode-A 放行 failed）——「前置 step 已成功、
  后置 step 失败」的任务必须能改参数重提而非只有原参数重试；已下载数据按元素粒度缓存复用。
- **SOP 任务「内容优先」路由（2026-07-31 用户定稿）**：任务列表 / 面板 / ⌘K 点开 SOP 任务走
  `sops-registry.taskViewHref` → 有「向导内任务视图」的 SOP 直达 `/sop/<name>?task=<id>`（向导挂载后
  消费 URL 参数复用 resumeFromTask），日志入口 = 向导内「查看详细日志 / 排错」。**新增 SOP 若支持
  向导内任务视图，必须登记 `sops-registry.ts` 的 `WIZARD_VIEW_SOPS` 并实现 `?task=` 消费 effect**；
  不支持的不登记，默认跳任务详情页。


### 5. 列表填写框必须显示「已识别 N 个 X」蓝色实时计数（2026-07-03 用户定稿）

凡列表填写框（关键词 / ASIN 等多值 textarea），hint 里**必须实时显示「已识别 N 个 &lt;单位&gt;」**，且 **N + 单位用主色蓝 `var(--primary)` 加粗**（count=0 时灰 `--text-subtle`）。统一走共享组件 `@/components/ui/identified-count::IdentifiedCount`（`count` / `unit` / 可选 `suffix`），**别手写**内联蓝字。

- **单位随输入方式切换、不写死**：有 `input_type` 段控的 skill，单位跟着模式走；skill 页大 textarea 由 `SkillFormField` 的 `inputType` prop 控制。无段控时按字段名 / 标签走 `field-count.inferCountUnit`。
- **计数口径单一来源** `src/lib/field-count.ts::countByUnit`（ASIN 用正则去重、其余按行/逗号/分号去重），别各处自己 split。
- 接入点：skill 页的 textarea 分支已内置；新 skill / SOP / 弹窗照此。
- **★错配前置拦截（2026-07-30 用户定稿，硬规则）**：凡列表输入框，提交 handler 必须在发请求前调
  `src/lib/field-count.ts::validateListInput(text, unit)`——**ASIN 框粘了关键词（0 个可提取 ASIN）/
  关键词框粘了 ASIN（裸 ASIN 行占比 ≥50%）→ 硬拦 + 指向性错误文案，禁止建任务**。
  动机：错配任务要跑一段时间才报错 = 浪费时间和配额，错误必须前置到提交按钮。
  - 单位判定与蓝色计数同源：有 `input_type` 段控的 `keywords` 框跟段控走（asin→ASIN），
    其余走 `inferCountUnit`；判不出单位的框不拦（不误伤）。
  - **新增任何列表输入框（skill 字段 / SOP 向导 / 弹窗）必须接这条**，校验逻辑只写在
    `validateListInput` 一处（回归测试 `src/lib/field-count.test.ts`），禁止各页自写正则。

### 5.5 上传入口必须支持拖拽（2026-07-31 用户定稿，硬规则）

凡需要上传文件/图片的入口（skill 文件字段 / 自定义上传面板 / 弹窗），**必须支持拖拽上传**，
且**支持拖入整个文件夹**（目录树递归遍历，macOS 垃圾 `._*`/`__MACOSX` 统一跳过）：

- 视觉范式 = `FileFieldDrop`：虚线框，拖入时 `var(--primary)` 边框 + `var(--primary-soft)` 底。
- 遍历逻辑 SSOT = `src/lib/file-drop.ts`（`filesFromEntry` 平铺展开 /
  `filesFromEntryWithPaths` 保内部路径 / `entriesFromDragEvent`），**禁止各处自写
  webkitGetAsEntry 递归**。文件夹语义按业务选：通用表单=展开成散文件；
  AI 合规标记=保结构（客户端 fflate 打包 zip）。
- 新上传 UI 只做「按钮选择」不做拖拽 = 打回。已接入：通用 `FileFieldDrop`（全 skill 文件字段）、

### 6. 通用不变量

- 一律用 `var(--*)` design token，**禁硬编码颜色**（`#fff` / `#333` 等）；间距/圆角走 `var(--radius-sm/xs)`。
- 先在 `src/components/ui/` 与现有 SOP/skill 页找同款范式复用，没有再自造并复刻 token。
- **面包屑 pill 是 header 级链接/动作的唯一范式（2026-07-10 用户定稿）**：`PageHeader` 的 `breadcrumb` 项
  `href`（链接，如任务详情回 skill/SOP 表单）与 `onClick`（动作，如 SOP 向导「＋ 新开 SOP」）共用同一份
  `crumbPillStyle`（`--primary-soft` 底 + `--primary` 字 + hover 反色，`src/components/ui/card.tsx` 单一来源）。
  header/面包屑行的动作**禁**塞异构 `Button` 或自造样式——加一个带 `onClick` 的面包屑项即可。
- **确认弹窗一律 `appConfirm`，禁原生 `confirm()/alert()`**（2026-08-07 用户定稿）：
  `@/lib/app-confirm` 的 `await appConfirm({title, body, confirmText, cancelText, danger})`——
  删除/清空/不可逆动作必须 `danger: true`（红色主按钮）；双动作语义用自定义按钮文案
  （如「转为重试（省配额）」/「仍然新建」），别用默认确定/取消。新增任何浏览器原生
  弹窗 = 打回（2026-08-07 全站 13 处已清零）。
- **日期/日历控件同样必须 skillhub 风格**（2026-08-07 用户定稿）：禁原生
  `<input type="date">` 裸用与 OS 弹出日历——月份/日期选择照既有范式复用：多选月份格
  `MonthMultiSelectField`、单选月 `MonthSingleSelectField`、日历网格照 dashboard
  `GvCalendar` 体例（token 化格子 + 自绘 tooltip）；**单日选择 =
  `@/components/ui/day-picker::DayPickerInput`**（手填 mono + 日历弹出双模式，
  支持 maxDay 禁未来，2026-08-08 销量库导入首用）。新日期控件先找这四个范式复用。
- **长任务等待位统一用 `ThinkingIndicator`**（2026-08-07 demo 选型定稿）：分钟级等待卡
  （趋势门/出核心词等）用 `@/components/ui/thinking-indicator`（thinking-orbs 点阵球，
  nextDynamic 不进首包），**态映射表在组件 docstring（单一来源），新等待位照表选 state
  禁自造**；秒级瞬时加载仍用 `.spin`/`.pulse-dot`。侧栏图标 hover（A1 上浮+放大）与
  logo 光泽（C1）在 globals.css「图标微动效」节，动效只许 transform/opacity。
- **自查**：新页面截图与任一既有 skill 表单并排比对——边框粗细 / label 字号 / 行高 / 控件高度须一致，再提交。

### 7. UI 改动验证闸（2026-07-10 复盘新增——「新开 SOP」按钮三连返工的根因）

- **tsc / eslint / health-check / HTTP 200 都不算 UI 验证**——它们全是编译级，看不见像素。任何用户可见的
  UI 改动（新按钮 / chip / 布局 / 头部元素 / 文案），交付前必须**渲染比对**：打开页面把新元素与同类既有控件
  并排看（字号 / 字重 / 行高 / 等高 / 边框），做不到就明说「未做视觉验证」，不得把 health 17/17 当作「长得对」汇报。
- **同视觉位复用优先于发明**：同屏 / 同文件已有同款视觉元素（如面包屑 pill、选项 chip）时，一律扩展既有实现
  （加 prop / 抽共享 style const），**禁**为同一视觉位新增异构组件或第二套样式入口
  （观察案例：面包屑行塞通用 `Button` 被用户打回，正解是给 `BreadcrumbItem` 加 `onClick` 复用 `crumbPillStyle`）。
- **紧凑 UI 元素里的符号一律半角**：按钮 / chip / label / pill 中的 `+ × ~ - /` 等符号禁用全角（＋ × ～ －）——
  全角符号走 CJK 字体，字形宽、竖直度量高，会撑破 pill/chip 的等高对齐
  （观察案例：全角「＋」把「新开 SOP」pill 撑高、字形跑偏）。中文正文/句子里的中文标点不受此限。

### 8. 页头副标题语义（2026-07-14 用户定稿）—— skill / SOP / 任务详情三处同一朴素副标题，按上下文二选一

`PageHeader` 的 subtitle（标题正下方、tabs 之上，默认样式 `fontSize 13 · color var(--text-muted) · maxWidth 720`）是
**skill 页 / SOP 页 / 任务详情页**统一的一行朴素说明位。**同一槽位按上下文二选一填充，禁并列显示、禁做成卡片/banner**：

- **无具体任务**（skill/SOP landing 首页）→ subtitle = 该 skill/SOP 的**功能说明**（一句话工作流描述）。
- **载入了某个具体任务**（任务详情页 / SOP 点击历史任务 resume / 进行中 / 未完成子任务）→ subtitle =
  **`{taskId} · 由 {提交人} 提交于 {fullFmt(createdAt)}`** 元信息行（mono id + muted 文字），与任务详情页
  `src/app/(app)/tasks/[taskId]/page.tsx` 的 `headerSubtitle` 逐字一致。
- **单一实现**：元信息行用共享组件 `src/components/sop/sop-task-meta-line.tsx::SopTaskMetaLine`（根为 `<span>`，因
  subtitle 渲染在 `<p>` 内，`<div>` 会非法嵌套）；时间统一 `@/lib/format::fullFmt`（`toLocaleString('zh-CN')`）。
- **禁**（均为 2026-07-14 返工的根因）：① 把任务元信息做成带底色/图标/边框的 info 卡片或 banner（要朴素 subtitle 行）；
  ② 把功能说明与任务元信息同时显示（二选一，不并列）；③ 把它塞进工作区 body 而非头部 subtitle（位置必须在标题正下方）。
### 9. 数据版块 UI 细节自查清单（2026-07-17 用户定稿）—— 交付前逐条过，不要等用户指出

凡新增 / 改动**数据浏览类版块**（列表页、带表格的卡片），交付前按此清单自查。
每一条都是用户实际打回过的案例，再犯视为回归：

1. **紧凑元素永不折行**：badge / pill / chip / 计数 / 表格里的枚举值一律 `whiteSpace: 'nowrap'`——
   两个字的徽章折成两行是版式事故。列宽不够 → 让内容列
   `maxWidth`+省略，不是让徽章折行。
2. **打开即浏览**：列表页默认加载全量分页数据（合理排序 + 50/页 + 上下页），搜索框是
   **过滤器**（清空=恢复全量），不是显示数据的开关。打开是空白等着用户搜 = 打回
   。
3. **列表无重复行**：展示数据必须先去重（同名+同大小/同内容 hash）；写入/登记方必须幂等判重，
   别把去重推给 UI。
4. **全量内容，禁肉眼可见截断**：明细/详情单元格展示完整内容，只允许技术硬限截断
   （Excel 单元格 32k 等），100/300 字这类"看着像没分析完"的截断禁止
   。
5. **表格统一体例**：表头 = 灰字规范行（`fontSize 11 · var(--text-muted) · borderBottom var(--border)`）；
   id/时间戳 = `className="mono"`；数字列 = 右对齐 + `fontVariantNumeric: 'tabular-nums'`；
   状态/判定 = `*-soft` 底色徽章（禁裸文字红绿）。历史/记录列表**必须是这套表格**，
   不是白底圆角长条 + 文字链接。
6. **功能分区**：主操作区（批量判定/提交类）置顶 + `--info-soft` 底 + `--info` 描边与浏览区区分；
   历史/审批/管理类收进次级折叠面板（按钮组切换），不平铺占屏。
7. **范围/归属标识用最轻方式**：共享 vs 个人这类语义用**一个符号**（🌐）+ 副标题一句话 + 统计行小注，
   **禁**大横幅/前缀长标签。
8. **操作入口用标准组件**：行内操作 = `Button variant="ghost|secondary" size="sm"` + icon，
   行内编辑 = 共享 `Input` + 保存/取消按钮；禁裸 `<button>` 文字链接、禁自造样式（§1/§6 同源）。

**自查方式**：交付前截图渲染页面，对照本清单逐条看一遍（§7 渲染比对闸的数据版块特化）。
以上任何一条拿不准 → 找同页/同类 tab 的既有实现照抄，不发明第二套。

<!-- END:design-language-consistency-rule -->

<!-- BEGIN:price-column-naming-rule -->

## 查看文档·完成效果预览规范（v2.9.x+）—— chart-overview skill 硬约束

凡「任务概览（任务详情页 `OverviewTab`）渲染**富概览组件 / 图表**」的 skill，其「查看文档」(`HowToModal`) **必须**在底部同步展示「📊 完成后的效果（示例）」—— 嵌入该 skill 一个**典型完成任务**的同款概览组件，让用户开任务前就预览「做完长什么样」。

**不变量**：`OverviewTab` 里凡按 skill 渲染了富概览组件（`<XxxOverview taskId={taskId} />`），**必须**在 `src/components/skill/skill-overview-preview.tsx` 的 `OVERVIEW_MAP` 注册同一个组件。两处同步——新增 chart-overview skill 只加 OverviewTab 一处 = 查看文档无效果预览。初始为空。

**xlsx-only skill 的概览数据来源**：图表数据**必须由 worker 写进 summary.json**（前端无 Node xlsx 解析库）。产物只有 xlsx 的 skill，worker 要在完成时用 openpyxl **解析自己下载的 xlsx → 把图表所需数值塞进 summary**（按列头名定位、抗列序漂移）；老任务无此数据，需重跑一个才出图。

**典型任务口径**：= 该 skill 的 completed 任务里**输入 ASIN 最多**的那个（最能展示完整效果，**不是最近一次**——最近的常是小批量测试；ASIN 数并列取较新）。选取逻辑在 `src/app/(app)/skill/[name]/page.tsx` 的 `exampleTask`。

**HowToModal 版式（固定顺序）**：① 操作步骤置顶（intro + steps + tips）→ ② 「📊 完成后的效果（示例）」（弹窗自动加宽 980 + `maxHeight` 滚动）。无 completed 任务 → 优雅不显示，跑出首个任务后自动出现。

**★效果示例双轨（2026-07-30 用户定稿）**：② 的内容按 skill 分两轨——
- **富概览轨**：skill ∈ `OVERVIEW_MAP` → 渲染任务详情页同款图表组件（上面的不变量照旧）；
- **通用兜底轨**：skill ∉ `OVERVIEW_MAP` → `GenericArtifactPreview`（示例任务的 summary 关键数字卡 +
  交付产物清单，自取 `/api/tasks/<id>/outputs`）。否则大量有产物的 skill 会因为「没做富概览」而完全没有效果示例。
  **每个有产物的 skill 都必须有效果示例**；唯一豁免是登记进 `NO_PREVIEW_SKILLS` 的（纯前端无产物，
  与任务详情页 `NO_ARTIFACT_SKILLS` 同口径）。新 skill 什么都不用做即有兜底；做了富概览再进 OVERVIEW_MAP。

**新增 chart-overview skill 自查**：
```bash
grep -nE "<skill>" "src/app/(app)/tasks/[taskId]/page.tsx"           # OverviewTab 是否有富概览分支
grep -nE "<skill>" src/components/skill/skill-overview-preview.tsx   # OVERVIEW_MAP 必须同步注册
```
