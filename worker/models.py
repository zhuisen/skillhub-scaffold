"""Worker 侧 SQLAlchemy 模型 —— 只镜像框架必需的表。

⚠️ **真值源是 `src/lib/db/schema.ts`（drizzle）**：建表 / 迁移都由 Node 侧的 migrator 跑。
这里只是 worker 读写时的映射，新增业务表时按需在两边同步（Python 侧只需要 worker 真正
用到的表，不必全量镜像）。
"""
from sqlalchemy import Column, DateTime, Integer, String, Text, func
from sqlalchemy.orm import DeclarativeBase


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = 'users'
    id = Column(Integer, primary_key=True)
    username = Column(String(50), unique=True, nullable=False)
    password_hash = Column(String(255), nullable=False)
    role = Column(String(20), default='user')
    status = Column(String(20), default='active')
    created_at = Column(DateTime, server_default=func.now())


class Task(Base):
    __tablename__ = 'tasks'
    id = Column(String(30), primary_key=True)
    skill = Column(String(50), nullable=False)
    status = Column(String(20), default='queued')
    user_id = Column(Integer, nullable=False)
    input_params = Column(Text)
    input_files = Column(Text)
    output_file = Column(String(255))
    error = Column(Text)
    progress = Column(Text)
    created_at = Column(DateTime, server_default=func.now())
    started_at = Column(DateTime)
    finished_at = Column(DateTime)
    title = Column(String(200))
    priority = Column(String(10), default='normal', nullable=False)
    assigned_to = Column(Integer)
    deleted_at = Column(DateTime)
