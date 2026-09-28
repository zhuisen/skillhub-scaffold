"""AES-256-GCM 密文解密 —— 对应 Node 侧 src/lib/secret-box.ts 的 Python 版。

Format: `v1:` + base64url( 12-byte IV || 16-byte tag || ciphertext )
Key: SHA-256(SECRET_ENCRYPTION_KEY or AUTH_SECRET)

Reads encrypted secrets from DB without going
through the Next.js API.
"""

from __future__ import annotations

import base64
import hashlib
import os

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

PREFIX = "v1:"


def _get_key() -> bytes:
    raw = os.environ.get("SECRET_ENCRYPTION_KEY") or os.environ.get("AUTH_SECRET")
    if not raw:
        raise RuntimeError(
            "SECRET_ENCRYPTION_KEY (or AUTH_SECRET) is required for secret decryption"
        )
    return hashlib.sha256(raw.encode("utf-8")).digest()


def decrypt_secret(value: str) -> str:
    """解密一段密文；不是 v1: 前缀（未加密）时原样返回。"""
    if not value.startswith(PREFIX):
        return value
    body = value[len(PREFIX):]
    # base64url has no padding in the TS encoder; restore for decoder
    pad = "=" * (-len(body) % 4)
    data = base64.urlsafe_b64decode(body + pad)
    iv, tag, ciphertext = data[:12], data[12:28], data[28:]
    aesgcm = AESGCM(_get_key())
    plaintext = aesgcm.decrypt(iv, ciphertext + tag, None)
    return plaintext.decode("utf-8")
