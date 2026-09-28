"""Regression tests for the params-only fingerprint scheme (v2.6.122).

Bug being locked down: a deploy that bumps SKILL_VERSION (or edits a hashed
source file) used to change every stored stage fingerprint, so the next resume
of a paused task saw a "param change" at the earliest stage and called
invalidate_from() — wiping completed work. This is what made task 0005 rerun
step1 the moment step2 was submitted across a 0.8.6→0.8.7 deploy.

Invariant: only a genuine USER-PARAM change may invalidate a completed stage.
A version/logic bump must not. See worker.stage_runner.compute_param_fingerprint.
"""
from __future__ import annotations

import sys
import types

import pytest


def _import_stage_runner(monkeypatch):
    """Import the REAL stage_runner, stubbing only celery_app (which would
    otherwise drag in worker.tasks → <skill> → stage_runner,
    a circular import). stage_runner only needs REDIS_URL from it.
    """
    monkeypatch.setitem(
        sys.modules, "worker.celery_app",
        types.SimpleNamespace(REDIS_URL="redis://localhost:6379/0"),
    )
    sys.modules.pop("worker.stage_runner", None)
    import worker.stage_runner as sr_mod
    return sr_mod


def _runner(sr_mod, tmp_path, *, skill_version: str):
    return sr_mod.StageRunner(
        task_id="t1",
        skill="example_export",
        skill_version=skill_version,
        stages=[
            sr_mod.StageSpec(name="input"),
            sr_mod.StageSpec(name="downloads", depends_on=["input"]),
            sr_mod.StageSpec(name="analysis", depends_on=["downloads"]),
        ],
        output_root=tmp_path,
    )


_DL_KEYS = {"asins", "market"}
_AN_KEYS = {"rank_year"}
_PARAMS = {"asins": ["B0AAA", "B0BBB"], "market": "US", "rank_year": 2025}


# ─────────────────────────── contract ───────────────────────────

def test_param_fingerprint_excludes_version_and_logic(monkeypatch):
    sr_mod = _import_stage_runner(monkeypatch)
    fp = sr_mod.compute_param_fingerprint(_PARAMS, _DL_KEYS)
    # stable across calls
    assert fp == sr_mod.compute_param_fingerprint(_PARAMS, _DL_KEYS)
    # equals the version-neutral compute_fingerprint contract
    assert fp == sr_mod.compute_fingerprint(
        _PARAMS, _DL_KEYS, skill_version="", logic_hash="",
    )
    # a version-baked fingerprint is a DIFFERENT value — proving the deploy
    # version no longer leaks into the resume decision
    assert fp != sr_mod.compute_fingerprint(
        _PARAMS, _DL_KEYS, skill_version="0.8.6", logic_hash="deadbeef",
    )


# ─────────────────── the actual task-0005 regression ───────────────────

def test_version_bump_does_not_invalidate_completed_stage(monkeypatch, tmp_path):
    """Deploy 0.8.6 → 0.8.7 with identical user params must NOT invalidate."""
    sr_mod = _import_stage_runner(monkeypatch)

    # ── before deploy: v0.8.6 establishes fps + scheme marker, completes work
    sr = _runner(sr_mod, tmp_path, skill_version="0.8.6")
    sr.init_manifest_if_absent()
    assert sr.detect_param_change(
        _PARAMS, download_keys=_DL_KEYS, analysis_keys=_AN_KEYS,
    ) is None
    sr.manifest.mark_done("input")
    sr.manifest.mark_done("downloads")
    sr.manifest.mark_done("analysis")
    assert sr.manifest.fp_scheme_is_current()

    # ── after deploy: v0.8.7 reattaches to the SAME workspace, same params
    sr2 = _runner(sr_mod, tmp_path, skill_version="0.8.7")
    sr2.init_manifest_if_absent()
    changed = sr2.detect_param_change(
        _PARAMS, download_keys=_DL_KEYS, analysis_keys=_AN_KEYS,
    )
    assert changed is None, "version bump must not look like a param change"
    assert sr2.manifest.is_done("downloads")
    assert sr2.manifest.is_done("analysis")


def test_legacy_manifest_migrates_without_invalidating(monkeypatch, tmp_path):
    """A manifest written by the OLD version-baked scheme (differing stored
    fingerprints, no fp_scheme marker) must re-baseline silently, not invalidate.
    """
    sr_mod = _import_stage_runner(monkeypatch)
    sr = _runner(sr_mod, tmp_path, skill_version="0.8.7")
    sr.init_manifest_if_absent()

    # inject legacy state: version-baked fps that DIFFER from params-only, no marker
    sr.manifest.data["input_fingerprint"] = {
        "downloads": sr_mod.compute_fingerprint(
            _PARAMS, _DL_KEYS, skill_version="0.8.6", logic_hash="old"),
        "analysis": sr_mod.compute_fingerprint(
            _PARAMS, _AN_KEYS, skill_version="0.8.6", logic_hash="old"),
    }
    sr.manifest.data.pop("fp_scheme", None)
    sr.manifest.save()
    sr.manifest.mark_done("input")
    sr.manifest.mark_done("downloads")
    sr.manifest.mark_done("analysis")
    assert not sr.manifest.fp_scheme_is_current()

    changed = sr.detect_param_change(
        _PARAMS, download_keys=_DL_KEYS, analysis_keys=_AN_KEYS,
    )
    assert changed is None, "scheme migration must not invalidate completed work"
    assert sr.manifest.is_done("downloads")
    assert sr.manifest.fp_scheme_is_current()
    # re-baselined to params-only
    assert sr.manifest.data["input_fingerprint"]["downloads"] == \
        sr_mod.compute_param_fingerprint(_PARAMS, _DL_KEYS)


# ─────────────────── genuine param changes still invalidate ───────────────────

def test_real_download_param_change_invalidates(monkeypatch, tmp_path):
    sr_mod = _import_stage_runner(monkeypatch)
    sr = _runner(sr_mod, tmp_path, skill_version="0.8.7")
    sr.init_manifest_if_absent()
    sr.detect_param_change(_PARAMS, download_keys=_DL_KEYS, analysis_keys=_AN_KEYS)
    assert sr.manifest.fp_scheme_is_current()

    changed = sr.detect_param_change(
        {**_PARAMS, "market": "DE"},  # download-affecting change
        download_keys=_DL_KEYS, analysis_keys=_AN_KEYS,
    )
    assert changed == "downloads"


def test_real_analysis_only_param_change_invalidates_analysis(monkeypatch, tmp_path):
    sr_mod = _import_stage_runner(monkeypatch)
    sr = _runner(sr_mod, tmp_path, skill_version="0.8.7")
    sr.init_manifest_if_absent()
    sr.detect_param_change(_PARAMS, download_keys=_DL_KEYS, analysis_keys=_AN_KEYS)

    changed = sr.detect_param_change(
        {**_PARAMS, "rank_year": 2024},  # analysis-only change
        download_keys=_DL_KEYS, analysis_keys=_AN_KEYS,
    )
    assert changed == "analysis"


# ─────────── P0 #6: cache-incompatible invalidation (cross-market stale reuse) ───────────
# invalidate_from used to reset stage STATUS but keep the per-element asin_results cache,
# so changing market re-ran 'downloads' but skipped over per-ASIN 'success' → served
# OLD-MARKET files. Fix: a cache-incompatible key (market/lang) clears asin_results; an
# 'asins'-only change keeps it (incremental). See skill_conventions.md 4.7.

_CACHE_KEYS = {"market"}


def _asin_results(r):
    return r.manifest.get_stage("downloads").get("asin_results") or {}


def _baseline_with_downloads(sr_mod, tmp_path, *, cache_keys=_CACHE_KEYS):
    r = _runner(sr_mod, tmp_path, skill_version="2.3.0")
    r.init_manifest_if_absent()
    # first call baselines fingerprints (incl 'cache' when cache_keys given), returns None
    assert r.detect_param_change(_PARAMS, download_keys=_DL_KEYS, analysis_keys=_AN_KEYS,
                                 cache_invalidating_keys=cache_keys) is None
    r.mark_done("downloads")
    r.update_asin_results("downloads", {
        "B0AAA": {"sales": "success", "keepa": "success"},
        "B0BBB": {"sales": "success", "keepa": "success"},
    })
    return r


def test_market_change_clears_element_cache(monkeypatch, tmp_path):
    sr_mod = _import_stage_runner(monkeypatch)
    r = _baseline_with_downloads(sr_mod, tmp_path)
    assert len(_asin_results(r)) == 2
    changed = r.detect_param_change(
        {**_PARAMS, "market": "DE"},  # cache-INCOMPATIBLE
        download_keys=_DL_KEYS, analysis_keys=_AN_KEYS, cache_invalidating_keys=_CACHE_KEYS,
    )
    assert changed == "downloads"
    assert _asin_results(r) == {}  # cleared → re-run re-downloads (no stale DE-vs-US reuse)


def test_add_asin_keeps_element_cache(monkeypatch, tmp_path):
    sr_mod = _import_stage_runner(monkeypatch)
    r = _baseline_with_downloads(sr_mod, tmp_path)
    changed = r.detect_param_change(
        {**_PARAMS, "asins": ["B0AAA", "B0BBB", "B0CCC"]},  # compatible (only grew)
        download_keys=_DL_KEYS, analysis_keys=_AN_KEYS, cache_invalidating_keys=_CACHE_KEYS,
    )
    assert changed == "downloads"
    assert set(_asin_results(r)) == {"B0AAA", "B0BBB"}  # kept → only new ASIN re-downloads


def test_no_cache_keys_legacy_behaviour_unchanged(monkeypatch, tmp_path):
    """Legacy callers (no cache_invalidating_keys) keep the old behaviour: cache NOT cleared."""
    sr_mod = _import_stage_runner(monkeypatch)
    r = _baseline_with_downloads(sr_mod, tmp_path, cache_keys=None)
    changed = r.detect_param_change(
        {**_PARAMS, "market": "DE"},
        download_keys=_DL_KEYS, analysis_keys=_AN_KEYS,  # no cache_invalidating_keys
    )
    assert changed == "downloads"
    assert set(_asin_results(r)) == {"B0AAA", "B0BBB"}  # unchanged from v1


def test_invalidate_from_clear_element_cache_flag(monkeypatch, tmp_path):
    sr_mod = _import_stage_runner(monkeypatch)
    r = _baseline_with_downloads(sr_mod, tmp_path)
    r.invalidate_from("downloads")  # default: keep cache
    assert len(_asin_results(r)) == 2
    r.invalidate_from("downloads", clear_element_cache=True)  # explicit clear
    assert _asin_results(r) == {}
