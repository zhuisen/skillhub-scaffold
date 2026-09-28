import os
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from worker.models import Base, Task, User  # noqa: F401

DATABASE_URL_SYNC = os.environ.get(
    'DATABASE_URL_SYNC',
    'postgresql+psycopg2://skillhub:skillhub@localhost:5432/skillhub',
)

_engine = create_engine(DATABASE_URL_SYNC, echo=False)
_SessionFactory = sessionmaker(_engine, expire_on_commit=False)


@contextmanager
def get_sync_session() -> Session:
    session = _SessionFactory()
    try:
        yield session
        session.commit()
    except Exception:
        session.rollback()
        raise
    finally:
        session.close()
