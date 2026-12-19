# skillhub-scaffold (v3.9.80)

A pure Next.js UI framework aligned with **SkillHub v3.9.80** so teammates can run the live interface shell locally, connect their own read-only Open API keys via `.env.local`, and prototype or land new features without touching private backends, databases, or production credentials.

> **仓库定位**：本仓库仅提供与线上 `v3.9.80` 视觉和交互一致的前端 UI 壳层与通用只读代理骨架，不包含任何私有后端源码、数据库或内部业务接口清单。同事在本地配置自己申请的个人只读密钥与接口路径后，即可在对应版块的真实数据环境下开展需求实践与功能落地。

MIT license.

---

## 核心特性（对齐 v3.9.80）

| 模块 | 能力说明 |
|---|---|
| 免登录工作台 | 打开即直达 `/workbench`，零登录墙拦截；左下角支持切换「超级管理员 / 成员」演示视角 |
| v3.9.80 应用壳层 | 渐变 `layers` Logo 与 `v3.9.80` 标识、可拖拽吸附/收起侧栏、顶栏胶囊多标签（`WorkspaceTabs`）、带字「刷新（`R`）」、命令面板（`⌘K`）、浅色/深色/跟随系统三态主题 |
| 高密度记录工作台（`/workbench`） | 复刻线上列表视图：`titleInCrumb` 页头 + 上标计数页签、分段状态进度条 + 优先级分布卡、多选筛选 + 琥珀描边快筛、双月弹簧日期范围器（`DateRangeInput`）、列表 / 进度板双视图、详情抽屉、CSV 导出与本地沙盒新建 |
| API 数据浏览器（`/explorer`） | 通过本机服务端只读代理查询已配置的开放接口路径，支持结构化表格、行详情抽屉与原始 JSON 实时联调 |
| 通用组件原语（`src/components/ui/`） | Portal 模糊搜索下拉（`Dropdown`/`Select`）、多选+「只看」筛选（`MultiFilter`）、表头吸顶、底栏冻结横滑代理（`StickyHScroll`）、行高对齐骨架（`SkeletonTbody`/`list-stale`）、`DotGrid` 画布 |
| 同步设备令牌（`/profile`） | 保留「同步设备」UI 与本地沙盒令牌管理协议（纯内存存储） |

## 快速开始（同事自助 4 步跑通）

### 第 1 步：克隆并安装依赖

```bash
git clone https://github.com/zhuisen/skillhub-scaffold.git && cd skillhub-scaffold && npm install
```

- 直接运行 `npm run dev` 即可在离线 **Mock 沙盒模式**下预览完整 UI（零数据库、零后端依赖）。

### 第 2 步：在开放接口管理后台申请个人只读密钥

1. 登录你的系统后台，进入开放接口管理页面新建一把个人密钥。
2. 遵循最小权限原则：**仅勾选你本次需要复现或联调的只读权限**，并建议启用本机出口白名单。
3. 妥善保存仅展示一次的个人密钥（切勿写入代码或提交到任何 Git 仓库）。

### 第 3 步：配置本地 `.env.local`（已被 `.gitignore` 忽略，绝不提交）

```bash
cp .env.example .env.local
```

编辑 `.env.local`，按你实际开通的接口路径填写：

```env
DATA_SOURCE=skillhub-api
UPSTREAM_API_BASE=https://your-upstream.example.com
UPSTREAM_API_KEY=<your-personal-readonly-api-key>
UPSTREAM_WORKBENCH_PATH=/api/v1/<your-resource-path>
UPSTREAM_PROBE_PATHS=/api/v1/<your-resource-path>
```

> 所有具体业务接口路径均由开发者在各自本机 `.env.local` 中配置；未配置或无权限的模块会自动回退离线 Mock 示例数据。

### 第 4 步：启动并验证数据已接通

```bash
npm run dev
```

- 打开首页自动进入 **`/workbench`**：配置了 `UPSTREAM_WORKBENCH_PATH` 且密钥有权限时，自动拉取只读实时数据渲染列表、状态/优先级统计与详情抽屉；未配置时自动展示 Mock 示例。
- 打开 **`/explorer`（API 数据浏览器）**：可直接输入你已开通的相对接口路径（或点击 `.env.local` 中配置的 `UPSTREAM_PROBE_PATHS` 快捷卡片）实时查看表格与 JSON 结构。

---

## 如何新增一个 API 对接模块或自定义后端（标准做法）

当你需要把某个只读接口复现成独立页面，或基于真实数据叠加自己的后端/算法能力时，按以下 3 处接线即可：

1. **新增服务端数据路由**：在 `src/app/api/<module>/route.ts` 中调用 `fetchSkillHubGet(endpointPath, query)`（来自 `src/lib/data-source/skillhub-api.ts`）。
   - 保持严格只读：不要向上游生产环境发起写操作；本地调试写入请落内存沙盒或你自己的本地服务。
   - 建议将具体路径放到本地 `.env.local` 读取，并在未配置/403 时回退脱敏 Mock 数据，保证团队其他人零配置也能运行。
2. **新增前端页面**：复制 `src/app/(app)/workbench/page.tsx` 与 `workbench.module.css` 到 `src/app/(app)/<module>/page.tsx`，直接复用 `@/components/ui` 全套 v3.9.80 原语（`PageHeader`、`MultiFilterButton`、`DateRangeInput`、`Drawer`、`Modal`、`StickyHScroll`、`SkeletonTbody`）。
3. **注册导航与顶栏标签**：
   - 在 `src/components/chrome/sidebar.tsx` 添加菜单入口。
   - 在 `src/components/chrome/workspace-tabs.tsx` 的 `ROUTE_META` 添加路由标题与图标映射。

---

## 给 AI 助手直接复现 / 扩展的标准话术模板（复制即用）

把下面话术直接发给你的 AI 编程助手（Claude Code / Codex / Antigravity 等），可减少沟通成本并保持风格一致：

### 话术 1：接入只读接口并复现对应版块 UI

```text
我已经在本地 .env.local 配好了 DATA_SOURCE=skillhub-api、UPSTREAM_API_BASE、UPSTREAM_API_KEY 以及对应版块的路径环境变量（请勿读取打印或提交任何密钥与具体路径）。
请基于 skillhub-scaffold v3.9.80 的 UI 规范，帮我复现「<版块名称>」的本地版本：
1. 在服务端路由 src/app/api/<module>/route.ts 中通过 src/lib/data-source/skillhub-api.ts 的 fetchSkillHubGet 读取环境变量指定的只读接口（未配置或离线时自动回退脱敏 Mock）。
2. 新建页面 src/app/(app)/<module>/page.tsx，样式严格对齐 src/app/(app)/workbench/ 与 src/components/ui/ 原语（保持表头、筛选条、胶囊标签、详情抽屉风格一致）。
3. 把入口注册到 sidebar.tsx 和 workspace-tabs.tsx。
4. 完成后运行 npm run typecheck && npm run test:ts && npm run build，并在本地启动服务验证无横向溢出与控制台报错。
```

### 话术 2：结合真实只读数据，新增我自己的后端功能 / 算法验证

```text
请保留当前只读数据代理链路（不要向上游生产环境发任何写请求），在本地为「<模块名>」新增一个自定义后端能力：
1. 在 src/app/api/<feature>/route.ts 中通过 fetchSkillHubGet 读取真实只读数据作为输入，再执行我的新逻辑：<描述你的计算/筛选/导出/外部服务逻辑>。
2. 在前端页面通过 v3.9.80 的 Modal / Drawer / Table 展示对比结果，支持在 Mock 与真实数据之间切换验证效果。
3. 为新逻辑补单元测试，最后运行 npm run typecheck && npm run test:ts && npm run build 确保全部通过。
```

### 话术 3：提交代码前的公开仓安全自检

```text
我要把改动推回共享仓库，请帮我执行 npm run test:safety 和 git diff --stat，确认没有包含任何真实 API 密钥、个人 .env.local、私有域名、IP 地址、内部接口路径或私有业务字段，并给出显式路径的 git add 清单。
```

---

## 目录结构

```text
src/
├── app/
│   ├── (app)/
│   │   ├── workbench/         # v3.9.80 高密度记录工作台（默认首页）
│   │   ├── explorer/          # 通用只读 API 数据浏览器
│   │   ├── dashboard/         # 概览页
│   │   ├── skills/ & skill/   # Skills 目录与动态表单
│   │   ├── sops/              # SOP 目录
│   │   ├── tasks/             # 任务列表与任务详情
│   │   ├── settings/          # 系统设置（主题 / 布局 / 数据源安全说明）
│   │   ├── profile/           # 个人资料与同步设备令牌
│   │   └── admin/             # 管理员演示视图（用户 / 权限 / 队列 / 审计）
│   └── api/
│       ├── data-source/       # 数据源模式与只读探测状态
│       ├── skillhub-proxy/    # 严格 GET 只读代理（写方法固定 405）
│       ├── workbench/         # 记录工作台双模式路由（只读代理 + Mock）
│       └── ...                # 本地沙盒 auth / skills / tasks / upload / devices
├── components/
│   ├── chrome/                # v3.9.80 侧栏、顶栏、多标签、命令面板、骨架屏
│   └── ui/                    # 通用设计系统原语
└── lib/
    ├── data-source/           # config.ts · skillhub-api.ts · mock-store.ts
    └── __tests__/             # 公开仓安全门禁测试
```

## 安全红线（由自动化门禁守护）

- **严格只读代理**：本地代理路由仅开放 `GET`，`POST`/`PUT`/`PATCH`/`DELETE` 固定返回 `405`；本地「新建 / 取消 / 重试」仅写本机内存沙盒，永不修改上游生产数据。
- **凭据不出服务端**：`UPSTREAM_API_KEY` 仅在服务端读取，禁止 `NEXT_PUBLIC_*` 凭据变量，上游报错自动脱敏。
- **路径安全校验**：仅允许版本化只读路径，禁止路径遍历、查询注入与管理前缀，并支持通过本机 `UPSTREAM_DENY_PREFIXES` 追加屏蔽。
- **公开仓安全门禁**：`npm run test:safety` 扫描全仓源码，检出密钥格式、私有域名、字面 IP、内部接口路径或后端/私有依赖即失败。

## 验证命令

```bash
npm run typecheck      # next typegen + tsc --noEmit
npm run test:ts        # 单元测试 + 公开仓安全门禁
npm run test:safety    # 仅运行公开仓安全扫描
npm run build          # Next.js 生产构建
```
