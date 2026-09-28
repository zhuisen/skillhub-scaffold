# `<skill_name>` Changelog

格式遵循 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) + 独立 SemVer。

skill 版本独立于 skill-hub 平台主版本（`package.json` 里的 version）。

## [Unreleased]

_(空 — 上次发版后未有改动)_

## [1.0.0] - YYYY-MM-DD

### Added
- 首次发布

### Changed
- —

### Fixed
- —

### Removed
- —

### Security
- —

### Operator — Action required
- —

---

## SemVer 准则

- **Major (X.0.0)**: input/output schema 不向后兼容、env var 删除、行为破坏性变化
- **Minor (1.X.0)**: 新功能、新 input 字段（向后兼容）、新输出字段
- **Patch (1.0.X)**: bug 修复、性能改进、文档完善（用户体验无变化）

写一条 entry 必填的 4 项：
1. **类别**：Added / Changed / Fixed / Removed / Security / Operator
2. **范围**：影响哪个文件 / 配置 / 行为
3. **commit ref**: 关联 commit hash / PR
4. **Action required**: 客户升级是否需要做什么（改 .env / 重启 / 重做数据）
