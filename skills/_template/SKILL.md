---
target_user: <谁会真正点这个 skill 跑任务，运营 / 老板 / 客服>
business_context: <客户业务背景一句话；为什么这个 skill 存在>
purpose: <这个 skill 在客户业务流里做什么具体动作>
what_it_is_NOT:
  - <典型误解 1>
  - <典型误解 2>
upstream_systems: <数据 / 文件 / 触发来自哪里。"无" 也写明>
downstream_systems: <产物喂给谁 / 下一步是什么。"客户手动下载" 也算>
stability: stable | flaky | wip | deprecated
freshness: YYYY-MM-DD
---

# Skill identity: `<skill_name>`

> 给 LLM agent + 新接手的人看的「业务定位 + 反误用」快速 brief。
> 60 秒能读完。技术细节 → `README.md` / `API.md` / `RUNBOOK.md`。

## 服务谁

<具体到团队 / 角色，不要写"用户"这种模糊词>

## 解决什么具体问题

<场景：他平时怎么干这事的；不用这工具会怎样；用了之后省什么时间 / 准什么事>

## 不是用来干什么

<列出"听起来像但其实不干"的 3-5 个场景；这部分是写给未来 LLM agent 看的反误用清单>

- 不是 ...
- 不是 ...
- 不是 ...

## 上下游

- 上游：<谁喂数据 / 用户怎么准备输入>
- 下游：<产物去哪里 / 是否触发别的 skill>

## 历史背景（可选）

<为什么是现在这个形态；任何"看起来奇怪但有原因"的设计；曾经走过的弯路 1-2 句>
