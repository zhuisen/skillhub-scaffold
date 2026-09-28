"""Stage-aware resumable task runner (v2.3.0 T1+T2).

A reusable engine for multi-stage skills. example_export is the reference
caller; future skills (Listing AI, market research, feedback loop) will use
the same primitives.

Core ideas
----------
- Manifest as source of truth: ``_workspace/manifest.json`` records every
  stage's status, per-ASIN result, params fingerprint, generation. Empty
  ``.stage_X.done`` files are kept as human-readable commit flags but the
  manifest is what code reads.
- Per-ASIN terminal status: a stage is "done" when every input element
  reaches a *terminal* status (success / permanent_failed). Non-terminal
  states (transient_failed / quota_exhausted / cancelled) keep the stage
  open for the next retry. Solves the "dead ASIN forever stalls retry" bug.
- Param fingerprint with skill_version + logic_hash: detects code changes
  too, not just user-facing param changes.
- Redis distributed lock: prevents double-dispatch race between worker
  containers and between API "force_full_rerun" and an in-flight worker.
- Atomic JSON writes: tmp file + os.replace so a partial write can never
  corrupt the manifest.
- Generation counter: "force_full_rerun" doesn't rmtree the active
  workspace (which a still-running worker might write into); it renames to
  an archive dir + bumps generation. The cron cleaner removes archives.
"""
from __future__ import annotations

import contextlib
import hashlib
import json
import os
import shutil
import threading
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Iterator

import redis

from worker.celery_app import REDIS_URL
from worker.task_logger import log_info, log_warn

SCHEMA_VERSION = 1
DEFAULT_LOCK_TTL_SEC = 3600
HEARTBEAT_INTERVAL_SEC = 30


# ─────────────────────────── Per-element status ────────────────────────────

# Terminal: stage can call mark_done once every element reaches one of these.
TERMINAL_STATUSES = frozenset({'success', 'permanent_failed'})

# Non-terminal: stage stays in 'partial' status; next retry will pick these up.
RETRYABLE_STATUSES = frozenset({
    'transient_failed', 'quota_exhausted', 'cancelled', 'pending',
})


def _now_iso() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


# ─────────────────────────── Logic hash ────────────────────────────────────

_LOGIC_HASH_CACHE: str | None = None


def compute_logic_hash() -> str:
    """SHA-256 over the relevant Python source files. Cached at module level
    since files don't change at runtime within a worker process. Bumps
    automatically on rebuild → forces invalidation of stale workspaces from
    older code revisions.
    """
    global _LOGIC_HASH_CACHE
    if _LOGIC_HASH_CACHE is not None:
        return _LOGIC_HASH_CACHE
    here = Path(__file__).resolve().parent
    # 参与哈希的源文件：改动它们即认为「阶段逻辑变了」。
    # 新项目按需把自己的核心 worker 模块加进来。
    sources = [
        here / 'stage_runner.py',
    ]
    h = hashlib.sha256()
    for src in sorted(sources):
        try:
            h.update(src.read_bytes())
        except OSError:
            pass  # missing file is OK — hash differs, that's the point
    _LOGIC_HASH_CACHE = h.hexdigest()[:16]
    return _LOGIC_HASH_CACHE


# ─────────────────────────── Param fingerprint ─────────────────────────────

def compute_fingerprint(
    normalised_params: dict,
    keys: set[str],
    *,
    skill_version: str,
    logic_hash: str,
) -> str:
    """SHA-256 over a deterministic projection of params + version + logic.

    `normalised_params` should already be normalised (sorted, lowercased,
    parsed) by the caller. This function only does the projection + JSON
    canonicalisation.
    """
    relevant = {k: normalised_params[k] for k in sorted(keys) if k in normalised_params}
    payload = {
        'skill_version': skill_version,
        'logic_hash': logic_hash,
        'params': relevant,
    }
    blob = json.dumps(payload, sort_keys=True, ensure_ascii=False, default=str).encode()
    return hashlib.sha256(blob).hexdigest()


# Fingerprint scheme marker stored in the manifest. The params-only scheme
# (v1) deliberately excludes skill_version + logic_hash so a deploy never
# invalidates a paused task's completed stages. Manifests written before this
# scheme stored version-baked fingerprints; detect_*() re-baselines them once
# (without invalidating) when it sees a missing/old marker.
FP_SCHEME = 'params-only-v1'


def compute_param_fingerprint(normalised_params: dict, keys: set[str]) -> str:
    """Params-only fingerprint used for resume/invalidation decisions.

    Deliberately EXCLUDES skill_version and logic_hash: a deploy (version bump
    or source edit) must never invalidate an in-progress task's already-completed
    stages. Re-running stages because the *code* changed is an explicit action
    (force_full_rerun / resume_from), not an implicit side effect of shipping.

    Note: failed/partial stages are not `done`, so they re-run on retry
    regardless of fingerprint — picking up new logic naturally. Only completed
    stages are protected by dropping version-coupling here.
    """
    return compute_fingerprint(normalised_params, keys, skill_version='', logic_hash='')


# ─────────────────────────── Distributed lock (T2) ─────────────────────────

_RELEASE_SCRIPT = """
if redis.call('get', KEYS[1]) == ARGV[1] then
    return redis.call('del', KEYS[1])
else
    return 0
end
"""


class TaskLockBusy(RuntimeError):
    """Raised when another worker holds the task lock."""


class TaskLock:
    """Redis-backed task-level distributed lock.

    `SET key token NX EX ttl` for acquire; Lua script for safe release that
    only deletes if our token still owns the key (prevents removing a lock
    another holder acquired after our TTL expired).

    Heartbeat thread refreshes TTL every HEARTBEAT_INTERVAL_SEC so a
    long-running task (a 500-element batch can take 30+ min) doesn't
    have its lock expire mid-flight.
    """

    def __init__(self, task_id: str, ttl_sec: int = DEFAULT_LOCK_TTL_SEC) -> None:
        self.key = f'skillhub:task_lock:{task_id}'
        self.ttl = ttl_sec
        self.token = uuid.uuid4().hex
        # 2026-08-06：补 socket 超时（cross-review #1 同类缺口）——半开 redis 时
        # acquire/heartbeat/release 快速抛 RedisError 走既有分支，而非无限 hang。
        self._client = redis.Redis.from_url(REDIS_URL, decode_responses=True,
                                            socket_timeout=5, socket_connect_timeout=3)
        self._heartbeat_thread: threading.Thread | None = None
        self._stop_heartbeat = threading.Event()

    def acquire(self) -> None:
        ok = self._client.set(self.key, self.token, nx=True, ex=self.ttl)
        if not ok:
            current = self._client.get(self.key)
            raise TaskLockBusy(
                f'task lock {self.key} held by another worker (token={current})',
            )
        # Start heartbeat thread to keep TTL fresh
        self._stop_heartbeat.clear()
        self._heartbeat_thread = threading.Thread(
            target=self._heartbeat_loop, daemon=True,
        )
        self._heartbeat_thread.start()

    def release(self) -> None:
        self._stop_heartbeat.set()
        if self._heartbeat_thread is not None:
            self._heartbeat_thread.join(timeout=2)
        try:
            self._client.eval(_RELEASE_SCRIPT, 1, self.key, self.token)
        except redis.RedisError:
            pass  # lock will eventually expire via TTL

    def _heartbeat_loop(self) -> None:
        # Refresh TTL until release() flips the event. Lua to refresh only
        # when we still own the key (defensive — if another holder took over,
        # we don't want to hijack their TTL).
        refresh_script = """
        if redis.call('get', KEYS[1]) == ARGV[1] then
            return redis.call('expire', KEYS[1], ARGV[2])
        else
            return 0
        end
        """
        while not self._stop_heartbeat.wait(HEARTBEAT_INTERVAL_SEC):
            try:
                self._client.eval(refresh_script, 1, self.key, self.token, str(self.ttl))
            except redis.RedisError:
                # transient redis hiccup — keep trying
                pass


@contextlib.contextmanager
def task_lock(task_id: str, ttl_sec: int = DEFAULT_LOCK_TTL_SEC) -> Iterator[TaskLock]:
    lock = TaskLock(task_id, ttl_sec)
    lock.acquire()
    try:
        yield lock
    finally:
        lock.release()


# ─────────────────────────── Manifest model ────────────────────────────────

@dataclass
class StageSpec:
    """Static description of a stage. Held in skill code; immutable per run."""
    name: str
    depends_on: list[str] = field(default_factory=list)
    # Which subset of normalised params determines whether this stage's cache
    # is still valid. None means "any param change invalidates this stage".
    fingerprint_keys: set[str] | None = None


@dataclass
class StageStatus:
    name: str
    status: str = 'pending'  # pending / running / done / partial / failed
    started_at: str | None = None
    completed_at: str | None = None
    asin_results: dict[str, dict] | None = None  # {asin: {sales: 'success', keepa: ...}}
    extras: dict[str, Any] = field(default_factory=dict)


# ─────────────────────────── Manifest IO ───────────────────────────────────

class Manifest:
    """In-memory representation of `_workspace/manifest.json`. Mutations go
    through the explicit setter methods; `save()` writes atomically (tmp +
    os.replace).
    """

    def __init__(self, path: Path, data: dict) -> None:
        self.path = path
        self.data = data

    @classmethod
    def empty(
        cls,
        *,
        path: Path,
        task_id: str,
        skill: str,
        skill_version: str,
        logic_hash: str,
        stages: list[StageSpec],
        generation: int = 1,
    ) -> 'Manifest':
        return cls(path, {
            'schema_version': SCHEMA_VERSION,
            'task_id': task_id,
            'skill': skill,
            'skill_version': skill_version,
            'logic_hash': logic_hash,
            'generation': generation,
            'input_fingerprint': {},
            'input_snapshot': {},
            'stages': {s.name: {'status': 'pending'} for s in stages},
            'created_at': _now_iso(),
            'updated_at': _now_iso(),
        })

    @classmethod
    def load(cls, path: Path) -> 'Manifest | None':
        try:
            with open(path, 'r', encoding='utf-8') as f:
                data = json.load(f)
        except (OSError, json.JSONDecodeError):
            return None
        if not isinstance(data, dict) or data.get('schema_version') != SCHEMA_VERSION:
            return None
        return cls(path, data)

    def save(self) -> None:
        """Atomic JSON write — tmp file + os.replace. POSIX rename(2) is
        atomic so concurrent readers see either the old version or the new
        version, never a half-written file."""
        self.data['updated_at'] = _now_iso()
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(self.path.suffix + '.tmp')
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(self.data, f, ensure_ascii=False, indent=2)
        os.replace(tmp, self.path)

    # ── Accessors ──

    @property
    def generation(self) -> int:
        return int(self.data.get('generation', 1))

    def get_stage(self, name: str) -> dict:
        return self.data.setdefault('stages', {}).setdefault(name, {'status': 'pending'})

    def is_done(self, stage: str) -> bool:
        return self.get_stage(stage).get('status') == 'done'

    def is_partial(self, stage: str) -> bool:
        return self.get_stage(stage).get('status') == 'partial'

    def mark_started(self, stage: str) -> None:
        s = self.get_stage(stage)
        s['status'] = 'running'
        s['started_at'] = _now_iso()
        self.save()

    def mark_done(self, stage: str, *, extras: dict | None = None) -> None:
        s = self.get_stage(stage)
        s['status'] = 'done'
        s['completed_at'] = _now_iso()
        if extras:
            s.setdefault('extras', {}).update(extras)
        self.save()

    def mark_partial(self, stage: str, *, extras: dict | None = None) -> None:
        s = self.get_stage(stage)
        s['status'] = 'partial'
        s['completed_at'] = _now_iso()
        if extras:
            s.setdefault('extras', {}).update(extras)
        self.save()

    def mark_failed(self, stage: str, error: str) -> None:
        s = self.get_stage(stage)
        s['status'] = 'failed'
        s['completed_at'] = _now_iso()
        s['error'] = error[:500]
        self.save()

    def update_asin_results(
        self,
        stage: str,
        results: dict[str, dict],
    ) -> None:
        """Merge per-ASIN results into the stage record. `results` keyed by
        ASIN, each value a dict like {'sales': 'success', 'keepa': 'transient_failed', ...}.
        Existing entries get .update()'d so partial info from earlier rounds
        carries forward.
        """
        s = self.get_stage(stage)
        bucket = s.setdefault('asin_results', {})
        for asin, info in results.items():
            existing = bucket.setdefault(asin, {})
            existing.update(info)
        self.save()

    def all_asins_terminal(
        self, stage: str, lanes: list[str], expected_asins: list[str],
    ) -> bool:
        """A stage is fully done when every expected ASIN has a terminal
        status on every lane. Returns False if any ASIN is missing from the
        results bucket, even if all the recorded ones are terminal.
        """
        bucket = self.get_stage(stage).get('asin_results') or {}
        for asin in expected_asins:
            row = bucket.get(asin)
            if row is None:
                return False
            for lane in lanes:
                if row.get(lane) not in TERMINAL_STATUSES:
                    return False
        return True

    def set_input_fingerprint(self, level: str, value: str) -> None:
        self.data.setdefault('input_fingerprint', {})[level] = value
        self.save()

    def set_input_snapshot(self, snapshot: dict) -> None:
        self.data['input_snapshot'] = snapshot
        self.save()

    def bump_generation(self) -> int:
        self.data['generation'] = int(self.data.get('generation', 1)) + 1
        self.save()
        return self.data['generation']

    def fp_scheme_is_current(self) -> bool:
        """True if stored fingerprints use the current params-only scheme."""
        return self.data.get('fp_scheme') == FP_SCHEME

    def mark_fp_scheme_current(self) -> None:
        self.data['fp_scheme'] = FP_SCHEME
        self.save()


# ─────────────────────────── StageRunner ───────────────────────────────────

class StageRunner:
    """Coordinates the workspace, manifest, lock, and stage transitions for a
    single skill task. One instance per task run.
    """

    def __init__(
        self,
        *,
        task_id: str,
        skill: str,
        skill_version: str,
        stages: list[StageSpec],
        output_root: Path,
    ) -> None:
        self.task_id = task_id
        self.skill = skill
        self.skill_version = skill_version
        self.stages = stages
        self._stage_by_name = {s.name: s for s in stages}
        self.workspace = output_root / task_id / '_workspace'
        self.manifest_path = self.workspace / 'manifest.json'
        self._manifest: Manifest | None = None

    # ── Workspace lifecycle ──

    def workspace_exists(self) -> bool:
        return self.workspace.exists()

    def ensure_workspace(self) -> None:
        self.workspace.mkdir(parents=True, exist_ok=True)
        for s in self.stages:
            (self.workspace / f'.stage_{s.name}.done').unlink(missing_ok=True)

    def init_manifest_if_absent(self) -> None:
        if self._manifest is None:
            existing = Manifest.load(self.manifest_path)
            if existing:
                self._manifest = existing
                return
        if self._manifest is None:
            self._manifest = Manifest.empty(
                path=self.manifest_path,
                task_id=self.task_id,
                skill=self.skill,
                skill_version=self.skill_version,
                logic_hash=compute_logic_hash(),
                stages=self.stages,
            )
            self.workspace.mkdir(parents=True, exist_ok=True)
            self._manifest.save()

    @property
    def manifest(self) -> Manifest:
        if self._manifest is None:
            self.init_manifest_if_absent()
        assert self._manifest is not None
        return self._manifest

    def wipe_workspace(self) -> None:
        """Remove the workspace dir entirely. Used for corruption recovery
        and for `force_full_rerun` (after archiving the old one)."""
        if self.workspace.exists():
            shutil.rmtree(self.workspace, ignore_errors=True)
        self._manifest = None

    def archive_and_reset(self) -> None:
        """Used by force_full_rerun: rename current workspace to an archive
        dir (so the cron cleaner can delete it later), then start fresh.

        Why not rmtree directly: a worker that's still in the middle of
        writing to ``_workspace/2_sales/X.xlsx`` would crash messily. Rename
        is a cheap, atomic redirect that doesn't disturb open file handles
        on POSIX (handles point at inodes, not paths).
        """
        if not self.workspace.exists():
            return
        ts = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')
        gen = self.manifest.generation if self._manifest else 0
        archive = self.workspace.parent / f'_workspace_archive_gen{gen}_{ts}'
        os.rename(self.workspace, archive)
        self._manifest = None

    def cleanup_workspace(self) -> None:
        """Called only after a successful task completion (output zips already
        rebuilt). Removes the entire `_workspace/` to free disk."""
        self.wipe_workspace()

    # ── Stage state ──

    def is_done(self, stage: str) -> bool:
        return self.manifest.is_done(stage)

    def get_status(self, stage: str) -> str:
        return self.manifest.get_stage(stage).get('status', 'pending')

    def invalidate_from(self, stage: str, *, clear_element_cache: bool = False) -> None:
        """Reset the given stage and every stage whose `depends_on` chain
        transitively contains it.

        clear_element_cache=True ALSO drops each affected stage's per-element
        ``asin_results`` cache. Use it when the param change is **cache-incompatible**
        (market / lang / country / schema changed) so the re-run re-downloads from
        scratch instead of skipping over stale per-element results (the cross-market
        stale-reuse bug — `skill_conventions.md` 4.7 / P0 #6). Leave False for
        **incremental-compatible** changes (only the ASIN list grew) where the cache
        stays valid and the re-run should fetch only the new elements.
        """
        affected = self._transitive_dependents(stage) | {stage}
        for name in affected:
            s = self.manifest.get_stage(name)
            s['status'] = 'pending'
            s.pop('completed_at', None)
            if clear_element_cache:
                s.pop('asin_results', None)
            (self.workspace / f'.stage_{name}.done').unlink(missing_ok=True)
        self.manifest.save()

    def _drop_element_cache(self, stage: str) -> None:
        """Drop the per-element ``asin_results`` cache for a stage + its transitive
        dependents (used on a cache-incompatible param change so the re-run
        re-downloads from scratch). Status is left untouched — the caller's
        ``invalidate_from`` resets it."""
        for name in self._transitive_dependents(stage) | {stage}:
            self.manifest.get_stage(name).pop('asin_results', None)
        self.manifest.save()

    def _transitive_dependents(self, root: str) -> set[str]:
        out: set[str] = set()
        for s in self.stages:
            if root in s.depends_on:
                out.add(s.name)
                out.update(self._transitive_dependents(s.name))
        return out

    def mark_done(self, stage: str, *, extras: dict | None = None) -> None:
        self.manifest.mark_done(stage, extras=extras)
        (self.workspace / f'.stage_{stage}.done').touch()

    def mark_partial(self, stage: str, *, extras: dict | None = None) -> None:
        self.manifest.mark_partial(stage, extras=extras)
        (self.workspace / f'.stage_{stage}.done').unlink(missing_ok=True)

    # ── Param fingerprint detection ──

    def detect_param_change(
        self,
        normalised: dict,
        *,
        download_keys: set[str],
        analysis_keys: set[str],
        cache_invalidating_keys: set[str] | None = None,
    ) -> str | None:
        """Compare new normalised params against the manifest's stored
        fingerprints. Returns the highest-impact stage that needs to be
        invalidated, or None if nothing changed.

        Returns one of: 'downloads', 'analysis', None.
        Caller invalidates from the returned stage onward.

        cache_invalidating_keys: subset of ``download_keys`` whose change makes the
        per-element CACHE incompatible (e.g. {'market', 'lang'}). When such a key
        changes, the downloads-chain ``asin_results`` is dropped here so the re-run
        re-downloads from scratch — fixes the cross-market stale-reuse bug where a
        re-run skipped over per-element 'success' and served old-market files
        (`skill_conventions.md` 4.7 / P0 #6). A change that touches ONLY
        non-cache-invalidating download keys (e.g. 'asins' grew) keeps the cache for
        incremental resume. None disables the check (legacy behaviour: never clears).
        """
        if self._manifest is None:
            self.init_manifest_if_absent()
        prev_fp = self.manifest.data.get('input_fingerprint', {})

        new_dl = compute_param_fingerprint(normalised, download_keys)
        new_an = compute_param_fingerprint(normalised, analysis_keys)
        new_cache = (
            compute_param_fingerprint(normalised, cache_invalidating_keys)
            if cache_invalidating_keys else None
        )

        # Migration: manifests written before the params-only scheme stored
        # version-baked fingerprints (or none). Re-baseline them once WITHOUT
        # invalidating — a scheme migration is not a user param change and must
        # not wipe completed work. Fresh manifests also land here (prev_fp empty).
        if not self.manifest.fp_scheme_is_current():
            self.manifest.set_input_fingerprint('downloads', new_dl)
            self.manifest.set_input_fingerprint('analysis', new_an)
            if new_cache is not None:
                self.manifest.set_input_fingerprint('cache', new_cache)
            self.manifest.mark_fp_scheme_current()
            return None

        if prev_fp.get('downloads') and prev_fp['downloads'] != new_dl:
            self.manifest.set_input_fingerprint('downloads', new_dl)
            self.manifest.set_input_fingerprint('analysis', new_an)
            # Cache-compat: only an incompatible key (market/lang/…) change drops
            # the per-element cache. An 'asins'-only change keeps it (incremental).
            if new_cache is not None:
                cache_incompatible = (
                    prev_fp.get('cache') is not None and prev_fp['cache'] != new_cache
                )
                self.manifest.set_input_fingerprint('cache', new_cache)
                if cache_incompatible:
                    self._drop_element_cache('downloads')
            return 'downloads'
        if prev_fp.get('analysis') and prev_fp['analysis'] != new_an:
            self.manifest.set_input_fingerprint('analysis', new_an)
            return 'analysis'
        # First run or no change: persist the fingerprints regardless
        if not prev_fp:
            self.manifest.set_input_fingerprint('downloads', new_dl)
            self.manifest.set_input_fingerprint('analysis', new_an)
            if new_cache is not None:
                self.manifest.set_input_fingerprint('cache', new_cache)
        return None

    # ── Convenience ──

    def update_asin_results(self, stage: str, results: dict[str, dict]) -> None:
        self.manifest.update_asin_results(stage, results)

    def all_asins_terminal(
        self, stage: str, lanes: list[str], expected_asins: list[str],
    ) -> bool:
        return self.manifest.all_asins_terminal(stage, lanes, expected_asins)

    def set_input_snapshot(self, snapshot: dict) -> None:
        self.manifest.set_input_snapshot(snapshot)

    def all_done(self) -> bool:
        return all(self.is_done(s.name) for s in self.stages)


# ─────────────────────────── Public helpers ────────────────────────────────

def force_full_rerun(task_id: str, output_root: Path) -> int:
    """Called by the API endpoint when user clicks "全量重跑". Acquires the
    task lock, archives the existing workspace, returns the new generation.

    Caller is expected to flip task.status='queued' and re-dispatch the
    celery task after this returns.
    """
    log_info(task_id, '收到全量重跑请求 — archive 旧 workspace 并递增 generation')
    with task_lock(task_id, ttl_sec=60):  # short TTL — this is a quick op
        old_workspace = output_root / task_id / '_workspace'
        if not old_workspace.exists():
            log_warn(task_id, '_workspace 不存在，全量重跑等同于首次运行')
            return 1
        manifest = Manifest.load(old_workspace / 'manifest.json')
        old_gen = manifest.generation if manifest else 0
        ts = datetime.now(timezone.utc).strftime('%Y%m%d_%H%M%S')
        archive = old_workspace.parent / f'_workspace_archive_gen{old_gen}_{ts}'
        os.rename(old_workspace, archive)
        log_info(task_id, f'旧 workspace 归档到 {archive.name}，新 generation={old_gen + 1}')
        return old_gen + 1
