import os
from typing import Optional

from fastapi import FastAPI, Header, HTTPException

from worker.celery_app import app as celery_app
from worker.tasks.dispatch import execute_skill

app = FastAPI()


def _check_token(provided: Optional[str]) -> None:
    expected = os.environ.get('DISPATCH_TOKEN')
    if not expected:
        return
    if provided != expected:
        raise HTTPException(status_code=401, detail='unauthorized')


@app.post('/dispatch')
async def dispatch(
    body: dict,
    x_dispatch_token: Optional[str] = Header(default=None, alias='X-Dispatch-Token'),
):
    """v2.6.8 — no-op endpoint kept for API backward compat. Tasks are
    now picked up by `worker/scheduler.py` (sidecar container) which polls
    the `tasks` table for `status='queued'` rows and applies fairness
    (per-user cap=6 + per-skill cap + priority
    + round-robin + allocation.py owner-affinity) before apply_async.
    See docs/multi_concurrency_plan_20260610.md (v2.6.153).

    The Next.js API still calls this endpoint after writing the task to PG,
    but the actual celery dispatch is the scheduler's responsibility now.
    """
    _check_token(x_dispatch_token)
    task_id = body.get('task_id')
    if not task_id:
        return {'error': 'missing task_id'}, 400
    # Backward compat — accept call, but actual dispatch is scheduler-driven.
    return {'status': 'queued', 'task_id': task_id, 'note': 'scheduler will dispatch'}


@app.post('/cancel')
async def cancel(
    body: dict,
    x_dispatch_token: Optional[str] = Header(default=None, alias='X-Dispatch-Token'),
):
    _check_token(x_dispatch_token)
    task_id = body.get('task_id')
    if not task_id:
        raise HTTPException(status_code=400, detail='missing task_id')
    celery_app.control.revoke(task_id, terminate=True, signal='SIGTERM')
    return {'status': 'revoked', 'task_id': task_id}


@app.get('/health')
async def health():
    return {'status': 'ok'}


if __name__ == '__main__':
    import uvicorn
    port = int(os.environ.get('DISPATCH_PORT', 8001))
    host = os.environ.get('DISPATCH_HOST', '127.0.0.1')
    uvicorn.run(app, host=host, port=port)
