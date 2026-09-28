# Skill / SOP 韧性规范（强制）

> 适用：所有 `worker/tasks/<skill>.py` 的批处理 / 下载 / SOP skill（纯前端计算的 skill 豁免）。
>
> 立此规范的代价：一次跨全部 skill 的韧性审计。
> 不立规范的代价：每个新 skill 都有 50% 概率重蹈本次审计暴露的三类实战事故 —— **取消丢数据**、**产物只 zip**、**worker 重建打断进行中任务**。
>
> 这 4 条不变量是 MUST 级契约。新 skill 上线前逐条自查，缺哪条补哪条。
> 本规范是 `.claude/rules/worker-pipeline.md` Stage-aware 模式的下游强约束：**任何「多阶段 + 断点续跑」的批处理 skill 必须用 `worker/stage_runner.StageRunner`**，参考实现 `worker/tasks/example_export.py`。

---

## 评审修订（v2 · codex + gemini 对抗评审 · 2026-06-15）

> 来源：把 v1（4 条不变量）丢给 `omc ask codex` + `omc ask gemini` 做对抗性评审（artifact 在 `.omc/artifacts/ask/`）。两个模型高度互证，戳到 v1 的真盲区。本节是综合结论 + v2 改动；下文正文已据此修订。

**v1 的根本盲区（两模型共识）**：v1 只覆盖了「可恢复性」，漏掉了「数据**正确性**」「**原子发布**（文件↔状态一致）」「**缓存兼容性**（schema/逻辑版本）」「**retry 并发安全**」。最尖锐的一条 —— 触发整个规范化的那个真事故（产物**整片列缺失**）**v1 一条 MUST 都没覆盖**：`is_zipfile()` 只证容器没坏，证不了必需列存在 / 非空 / 行覆盖。

**v2 改动**：
- 新增 **4.5 产物正确性（MUST）** —— 必需列存在 + 关键列非空 + 行覆盖 + 输入输出数量对账。直接堵 MPE 整片列缺失事故。
- 新增 **4.6 原子发布（MUST）** —— artifact + summary + manifest + DB `completed` 必须同属一个 attempt；先临时构建+校验，再原子发布；resume 以**磁盘真实存在**为准，不轻信 `_summary.json`。
- 新增 **4.7 缓存兼容 + retry 并发安全（MUST）** —— 缓存可 merge 的前提是 schema/逻辑版本兼容（改 market/改 schema 必须全失效，加 ASIN 才增量）；retry-failed 必须有 CAS/锁，禁并发覆盖 summary。
- **4.1 取消机制重构**：v1 的「写 summary 再 raise」**不可靠** —— cancel route 走 `terminate=True` **SIGTERM 强杀**（`worker/dispatch_server.py:43`），worker 很可能来不及写；summary 重时还会变成「拖延退出」。**改为「每下好一项就原子落盘」**，让取消 / SIGKILL / 崩溃**三种中断等价**，缺失清单 = 期望 − 盘上已有，`_summary.json` 退化成派生视图。
- **4.2 收窄**：从「任意改参就 merge」改为「**只复用兼容缓存**」；明确 fingerprint「只算用户参数」管的是 **resume 决策**（别 deploy 误重跑，v2.6.120 教训仍成立），而 **artifact 是否可 merge** 由独立的 `artifact_schema_version` 判定 —— 两件事别混。
- **4.4 降级 MUST → SHOULD**：xlsx 直接可见是产品体验，不是韧性不变量。

**评审发现的待修缺陷（已记入 `skill_compliance_matrix.md` 的 P0 重排，连「黄金参考」都中招）**：
1. **StageRunner `invalidate_from()` 不清 per-element 缓存** → 改了「会让缓存失效的参数」（如市场 / 语言）时会**跨市场复用旧文件**。用 `detect_param_change` 的 `cache_invalidating_keys` 显式声明这类键。
2. **retry-failed 无并发事务边界**（`retry-failed/route.ts:336`）→ 两个并发 POST 都通过 → legacy skill 无 task lock → 覆盖 summary/zip。
3. **retry 污染原始请求**：retry-failed 把 `inputParams` 改成失败子集，之后 `?full=1` 不再是原始全量（`retry/route.ts:93`）。
4. **fingerprint 迁移盲区**：旧 manifest 无条件 re-baseline、不比 `input_snapshot`（`stage_runner.py:562`）→ scheme 升级与改参同发会错误复用。

**迁移策略（两模型共识，否决 v1 的 P2#8「全量迁 StageRunner」）**：不强推 13 个 legacy 全迁 —— 抽出更轻的 primitive（`AttemptGuard` / `BatchLedger` / `AtomicPublisher`，或基类 `BaseResilientWorker`，开发者只实现 `process_item(item)`），**机会主义迁移**（只在重大功能更新时强制迁）。强推全量迁移 = 回归海洋，且违背「别打断在用的核心 skill」。

**实现前先做**：①写审计脚本扫 `_summary.json`（`total == success+failed`？）量化哪些 skill 还在丢数；②每个 P0/P1 修复必须附 **`kill -9` 故障注入测试**（下到一半杀进程，重启验证 retry 无缝续跑）。

---

## 标准实现范式（4 条不变量共用同一套机制）

下面 4 条 MUST 全部落到这一套 primitive 上，新 skill 直接抄 reference 实现，不要重新发明：

| 机制 | 落点 | reference |
|---|---|---|
| StageRunner per-element **5 态** | `success / permanent_failed / transient_failed / cancelled / quota_exhausted`，仅前两个 terminal | 见 `.claude/rules/worker-pipeline.md` |
| **原子逐项落盘** | 写 xlsx/json 必须 tmp + rename，落地后 `is_zipfile()` / `json.load()` 校验，半写入视为 `transient_failed` | 见 `worker/tasks/example_export.py::_write_xlsx` |
| **`_summary.json` 含 missing 列表** | 完成 + 取消 + partial 三条路径都要持久化 `failedAsins` / `missing_*`（已下与未下的元素都可枚举） | 见 `.claude/rules/worker-pipeline.md` |
| **retry-failed 只重下缺失** | worker `run()` 必须 **读 `_retry_pending`**，merge 旧成功 + 新重试，按原顺序重排，重写 `_summary.json` 回原 total | 含「records 缺失即硬失败」的 guard |
| **持续 run log** | `task_logger.log_info/log_warn/log_error` 追加写 `data/output/<task_id>/_run.log` + `update_task_progress` 逐元素 `itemDone/itemTotal/itemFailed` | `task_logger.py:41-58` |
| **xlsx 与 zip 双产物** | wide/dedup 合并表必须 `shutil.copy2` 到 task root 作可见产物，**不能只塞进 zip**；`_` 前缀目录会被 outputs API 隐藏 | 合并表写完后 `shutil.copy2` 到 task root |

---

## 不变量 4.1：取消必须保留已下产物 + 落「未下元素」清单（MUST）

**规则**：用户取消、进程崩溃、配额耗尽导致 batch 中断时，已经下载好的逐项 xlsx 必须留在盘上且可被打包/列出，并且 `_summary.json` 必须落「缺失元素清单」（`failedAsins` / `missing_keywords` / `missing_months`），让 retry-failed 能精确定位**尚未下载**的元素。

**为什么**：取消是用户的主动操作，不是异常。审计发现绝大多数 skill 在取消路径上 `raise RuntimeError('Task cancelled')` **早于**写 summary，于是已下载的数据虽然在盘上，却没有缺失清单可对账 → 部分重试无目标可重下，用户只能 `?full=1` 全量重跑，白烧成本。更糟的一类是全程在 `tempfile.mkdtemp()` 里干活、`finally rmtree` —— 取消即 90/100 已完成的工作全丢。

**标准实现（v2 修订）**：核心是「**每下好一项就原子落盘**」（见 4.6）—— 这样取消 / SIGKILL / 崩溃三种中断**等价**，缺失清单永远 = 期望 − 盘上已有，无需在取消瞬间抢着写 summary。取消用 `check_task_alive` / `is_task_cancelled` **逐元素协作式**检查、停止领取新元素；`mark_partial` 写 canonical ledger（manifest 的 per-element 5 态），`_summary.json` 只是派生视图。失败/partial 的 `_workspace` 必须保留供 resume。
> ⚠️ **v1 的「写 summary 再 raise」已废弃**：cancel route 走 `terminate=True` **SIGTERM 强杀**（`worker/dispatch_server.py:43`），summary 又可能很重（merge 数百子任务），取消瞬间根本抢不到落盘窗口。正确姿势是「落盘前置到每个元素完成时」，取消路径只需停止领取 + 标 ledger。

**如何验证**：对一个进行中的多元素 batch 发 cancel，确认 `data/output/<task_id>/` 下有已下 xlsx + `_summary.json.failedAsins` 非空，且 `retry-failed` 能只重下缺失元素（不是全量）。

---

## 不变量 4.2：重参数 / 加新元素必须 merge 旧结果（MUST）

**规则**：用户加 ASIN / 加月份 / 改分析参数重跑时，worker 必须把**已成功的旧结果**与**新元素**合并进同一份输出，而不是丢弃旧结果从零重算。retry-failed 重跑必须 union 旧成功 + 新提升的成功，并把 `_summary.json` 重写回**原始 total**（不是缩成重试子集）。

**为什么**：审计发现两类反模式 ——（1）retry 路径用「重试子集」**覆盖**了原 summary + 删掉旧的合并产物 → 之前已成功的部分凭空消失（路由文档承诺 merge，worker 没实现）；（2）worker 的 `run()` 根本不读重试清单，in-place retry 的正确性全靠工作目录碰巧没被清掉 —— 工作区一旦被清就静默覆盖丢数据。正解是 StageRunner 的参数指纹只 invalidate 受影响的 stage，per-element 缓存命中的元素直接 skip，重建产物时读**全部**缓存 merge。

**标准实现（v2 修订）**：把「resume 决策」和「缓存可 merge」拆成两件事 ——
- **resume 决策**用 param fingerprint，**只算用户参数**（禁耦合 `skill_version` / `logic_hash`，AGENTS.md 规则 3 + v2.6.120 教训仍成立：别因 deploy 误重跑）；`detect_param_change` → `invalidate_from(earliest)` 只重置受影响 stage 状态。
- **缓存可 merge** 由独立的 `artifact_schema_version` 判定：改 market / 改 schema → 缓存**不兼容**，必须全失效重下（不能增量 merge，否则列错位/僵尸数据）；只有「加 ASIN / 加月份」这类同 schema 增量才可复用。
- ⚠️ v1 写「`invalidate_from` 不 wipe per-element 缓存目录」是 bug 温床：评审实测 `stage_runner.py:512` 的 `invalidate_from()` 不清 `asin_results`，改 market 会跨市场复用旧文件（见修订记录待修 #1）。`_rebuild_outputs` 读全量 cache 前必须先校验每项 artifact 仍存在且 schema 兼容。

标准做法：`missing = requested − cached`，只处理 missing，产物阶段读全部缓存 merge。

**如何验证**：先跑 N 个元素，再加 1 个新元素重跑，确认输出含 N+1 个元素（老的没重下、没丢失），且 `_summary.json.total == N+1`。

---

## 不变量 4.3：必须持续写 run log（MUST）

**规则**：worker 全程必须把进度写两处 ——（1）`task_logger` 追加写 `data/output/<task_id>/_run.log`（持久化，供 admin log route 与事后排障）；（2）`update_task_progress` 逐元素更新 `itemDone/itemTotal/itemFailed`（供前端实时 UI）。两者缺一不可。

**为什么**：`_run.log` 是任务死后唯一的取证现场。审计发现有 skill 把子进程的 stderr 临时日志在 run 之后 `unlink`，事后排障只剩被截断的 `error` 串；也有 skill 只打 3-4 个固定 marker 或压根不写 `_run.log`，日志路由期望的 `OUTPUT_DIR/<id>/_run.log` 落空。走子进程的 skill 必须把 stdout/stderr tee 进 `_run.log` 并**保留**。

**标准实现**：`from worker.task_logger import log_info, log_error`，在每个元素的成功/失败点 `log_info(task_id, '[成功] <elem>')` / `log_error(task_id, ...)`；同时 `update_task_progress(task_id, itemDone=i, itemTotal=n, itemFailed=f)`。参考 `worker/task_logger.py` 与 `worker/tasks/example_export.py`。

**如何验证**：跑任意 batch，确认 `data/output/<task_id>/_run.log` 在运行中持续增长、含逐元素成功/失败行，且任务失败后该文件仍在。

---

## 不变量 4.4：合并表 xlsx + zip 双产物（v2 降级 SHOULD）

> v2 修订（codex/gemini 评审）：xlsx 直接可见是**产品体验**，不是韧性不变量 —— 从 MUST 降为 **SHOULD**。仍强烈建议遵守（合并表是主交付物，埋进 zip = 强迫客户解压），但它不再是「未完成」的判定项。

**规则**：产出 wide-table / 去重合并表的 skill，那份合并 xlsx 必须 `shutil.copy2` 到 task root 作**可直接下载**的可见产物，与打包 zip 并列。**不能**只把 xlsx 塞进 zip、或写进 `_` 前缀的隐藏目录（`outputs/route.ts` 过滤掉 `_` 开头的一切，用户根本看不到）。单文档 / 图片 zip 型 skill 不适用本条。

**为什么**：合并表是这类 skill 的**主交付物**，埋进 zip 等于强迫用户每次解压。审计发现有 skill 把合并宽表写进隐藏的 `_wide/` 目录再只打进 zip —— outputs API 的 `_` 前缀过滤直接把它藏死；也有 skill 把 xlsx 写到扁平的 `OUTPUT_DIR/` 而不是 per-task 子目录，结果 UI 只露出 zip。修复通常只是一行 `shutil.copy2(merged_xlsx, task_root)`。

**标准实现**：合并表写完后 `shutil.copy2(merged_xlsx, task_output_dir(task_id) / '<业务名>.xlsx')`，文件名不带 `_` 前缀；zip 仍可保留作「打包下载」。

**如何验证**：跑一个 wide/dedup batch，确认 `/outputs` API 列表里**直接**出现合并 xlsx（不在 zip 内、不在 `_` 目录），点击可下载。

---

## 不变量 4.5：产物正确性校验（v2 新增，MUST）

**规则**：产物落地不止「文件没坏」，还要证「内容对」—— 写出合并/宽表 xlsx 后必须校验：**必需列存在**、**关键列非空率**达标、**行覆盖**（输出行数 ≈ 输入元素数 − 已知失败数）、**输入输出数量对账**。任一不达标 → 标 `transient_failed` / 报错，不静默交付。

**为什么**：这是触发整个规范化的真事故 —— 产物里整片列静默缺失、某个分段字段只有 70% 覆盖，但任务照样标 `completed`、产物照样能下载。`is_zipfile()` / `json.load()` 只证容器完整，**证不了必需列存在 / 非空 / 行数齐**。**静默交付错数据比显式失败更恶劣** —— 用户会拿着缺列的表当真去做决策。

**标准实现**：在 `_rebuild_outputs` / 写 xlsx 后加 `validate_artifact(df, required_cols, key_cols, expected_rows)`：必需列缺失 → 硬失败；关键列非空率 < 阈值或行覆盖缺口过大 → 落 warning 进 `_summary.json.quality`（让前端/用户可见「N 列 / M 行 数据不全」），不要假装完整。数据源本身稀疏（如 sif 接口对部分 ASIN 无包装数据）要在产物里**显式标注缺口**，不是留空让用户以为齐了。

**如何验证**：跑一个已知部分字段稀疏的 batch，确认产物要么补全要么显式标「缺列/缺行」，且必需列全缺时任务**失败**而非 completed。

---

## 不变量 4.6：原子发布 + 磁盘为准（v2 新增，MUST）

**规则**：一次 attempt 的 artifact + `_summary.json` + manifest + DB `completed` 必须**同属一个 attempt 且原子可见** —— 先在临时位置构建并通过 4.5 校验，再 `rename` 原子发布；DB 标 `completed` 必须在产物真正可见**之后**。resume / retry 判定「某元素是否已下」必须以**磁盘真实存在**为准，不能只信 `_summary.json`（可能文件在、记录没写）。

**为什么**：`tmp + rename` 只保单文件原子，保不了「文件↔状态一致」（gemini）。若 xlsx 写成功但随后更新 summary / 回写 DB 时进程被 SIGKILL（部署、OOM）→ 下次 resume 陷入「产物在盘上、记录说没在」→ 要么重下浪费配额、要么以为没产物。还有更糟的反例：先删旧产物**再**生成新的，中间崩溃就两头空。正解是先生成新产物、再用 keep 集合清旧的。

**标准实现**：`_clear_visible_artifacts` / 删旧产物**绝不能**先于新产物成功发布；发布顺序固定为「构建 tmp → 4.5 校验 → rename 上线 → 清旧 → 标 completed」。resume 扫元素状态时 `glob` 实际文件交叉验证 manifest，文件缺失即视为未完成（无论 manifest 怎么说）。summary 全量重写前留 `.bak`，防 IO 抖动写出 0 字节（gemini）。

**如何验证**：在「新文件已生成、summary/DB 未发布」之间 `kill -9` worker，重启后旧可见产物仍完整、且 resume 能正确识别已下元素。

---

## 不变量 4.7：缓存兼容 + retry 并发安全（v2 新增，MUST）

**规则**：(a) 缓存可 merge 的前提是 **schema/逻辑版本兼容**（见 4.2，`artifact_schema_version` 把关；改 market/改 schema 必须全失效）；(b) retry-failed / 重跑必须有**并发事务边界**（DB CAS 或 task lock），同一 task 的并发 retry 最多执行一次、禁覆盖 summary/zip；(c) retry 不得污染原始请求（保留 `base_attempt_id` + 不可变目标清单，别把 `inputParams` 改成失败子集 → `?full=1` 不再是原始全量）。

**为什么**：评审实测三处真缺陷 —— retry-failed route 状态检查后无 CAS，两个并发 POST 都通过（`retry-failed/route.ts:336`），legacy skill 无 task lock → 内容覆盖（lost update）；retry 把 `inputParams` 改成失败子集污染后续全量重跑（`retry/route.ts:93`）；19 个 skill 共享 cookie 池，并发 retry 不同分片会互相覆盖 summary。

**标准实现**：retry 入口加 CAS（`update ... where status in ('failed','partial')` 命中 0 行即 409）或复用 `task_lock`；retry 目标清单不可变、不回写覆盖 `inputParams`；缓存命中前比对 `artifact_schema_version`，不兼容则拒绝 merge 走全量。

**如何验证**：并发发两次 retry-failed，断言一个成功、一个 409、只派发一次；改 `artifact_schema_version` 后旧缓存被拒绝复用。

---

## 上线前 checklist（新 skill 必过）

1. 多阶段 + 断点续传 → 用 StageRunner（AGENTS.md 强制），不要 `mkdtemp + subprocess + finally rmtree`。
2. per-element 5 态齐全，仅 `success/permanent_failed` 算 terminal（否则永久坏元素让 stage 死循环）。
3. 取消路径：**每项完成即原子落盘**，取消只停止领取 + 标 ledger（4.1 v2）—— 不依赖「取消瞬间抢写 summary」（SIGTERM 抢不到）。
4. worker `run()` 读 `_retry_pending`，merge 旧成功 + 新重试，重写回原 total（4.2）。
5. 注册进 `RETRYABLE_SKILLS`（否则 retry-failed route 400）。
6. `_run.log` 全程持续写，失败后保留（4.3）。
7. （SHOULD）合并表 `copy2` 到 task root，不带 `_` 前缀（4.4）。
8. resume 决策 fingerprint 只算用户参数（AGENTS.md 规则 3 / v2.6.120）；缓存可 merge 另由 `artifact_schema_version` 把关（4.2 v2）。
9. **产物正确性**：写出后校验必需列/关键列非空/行覆盖/数量对账；缺口显式标注不静默交付（4.5）。
10. **原子发布**：构建 tmp → 校验 → rename → 清旧 → 标 completed；resume 以磁盘为准；删旧不先于发布新（4.6）。
11. **retry 并发安全**：retry 入口 CAS/锁、目标清单不可变、不污染 `inputParams`；缓存按 schema 版本判兼容（4.7）。
12. **故障注入测试**：P0/P1 修复必须附 `kill -9` 测试（下到一半杀进程，重启验证 retry 无缝续跑）。

违反 1–6 / 8–11 任意一条都算未完成（7 为 SHOULD）。对账表见 本文件。
