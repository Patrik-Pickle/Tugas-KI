import hashlib
import os
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from dotenv import load_dotenv
from fastapi import Depends, HTTPException, Request, Response, status

from backend import database

load_dotenv(override=True)

SESSION_COOKIE_NAME = "wbs_session"
SESSION_TTL_SECONDS = 60 * 60 * 12  # 12 hours
_EPHEMERAL_FALLBACK_SECRET = secrets.token_hex(32)

# In-memory JWT revocation blocklist: jti -> exp_unix_timestamp
_REVOKED_JTIS: dict[str, float] = {}

# In-memory ephemeral store for claimed Tugas 2 shared key bundles:
# key: (user_id, request_id) -> {"bundle": bytes, "expires_at": float}
_CLAIMED_BUNDLES: dict[tuple[int, int], dict[str, Any]] = {}
# key: (user_id, evidence_id) -> {"key": bytes, "request_id": int, "expires_at": float}
_CLAIMED_SUPPLEMENTS: dict[tuple[int, int], dict[str, Any]] = {}
CLAIM_TTL_SECONDS = 60 * 30  # 30 minutes
MAX_CLAIMED_BUNDLES = 500


def _get_jwt_secret() -> str:
    env_secret = os.environ.get("WBS_JWT_SECRET")
    if env_secret:
        return env_secret
    master = os.environ.get("WBS_MASTER_KEY")
    if master:
        return hashlib.sha256((master + ":wbs_jwt_v1").encode("utf-8")).hexdigest()
    return _EPHEMERAL_FALLBACK_SECRET


def _prune_revoked_jtis() -> None:
    now = time.time()
    expired = [jti for jti, exp in _REVOKED_JTIS.items() if exp <= now]
    for jti in expired:
        _REVOKED_JTIS.pop(jti, None)


def _prune_claimed_bundles() -> None:
    now = time.time()
    expired = [k for k, v in _CLAIMED_BUNDLES.items() if v["expires_at"] <= now]
    for k in expired:
        _CLAIMED_BUNDLES.pop(k, None)
    if len(_CLAIMED_BUNDLES) > MAX_CLAIMED_BUNDLES:
        # Evict entries closest to expiration first
        by_exp = sorted(_CLAIMED_BUNDLES.items(), key=lambda kv: kv[1]["expires_at"])
        for k, _ in by_exp[: len(_CLAIMED_BUNDLES) - MAX_CLAIMED_BUNDLES]:
            _CLAIMED_BUNDLES.pop(k, None)


def create_session_token(user: dict) -> str:
    now = datetime.now(timezone.utc)
    payload = {
        "jti": uuid.uuid4().hex,
        "sub": str(user["id"]),
        "username": user["username"],
        "role": user["role"],
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(seconds=SESSION_TTL_SECONDS)).timestamp()),
    }
    return jwt.encode(payload, _get_jwt_secret(), algorithm="HS256")


def revoke_session_token(token: str | None) -> int | None:
    """Adds the token's jti to the revocation blocklist and returns user_id if valid."""
    if not token:
        return None
    _prune_revoked_jtis()
    try:
        payload = jwt.decode(token, _get_jwt_secret(), algorithms=["HS256"])
        jti = payload.get("jti")
        exp = float(payload.get("exp") or (time.time() + SESSION_TTL_SECONDS))
        if jti:
            _REVOKED_JTIS[jti] = exp
        return int(payload["sub"])
    except Exception:
        return None


def set_session_cookie(response: Response, token: str) -> None:
    cookie_secure = os.environ.get("WBS_COOKIE_SECURE", "").lower() in ("1", "true", "yes")
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        secure=cookie_secure,
        max_age=SESSION_TTL_SECONDS,
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


def public_user_profile(user: dict) -> dict:
    pub_pem = user.get("rsa_public_key") or ""
    fingerprint = (
        hashlib.sha256(pub_pem.encode("utf-8")).hexdigest()[:16].upper()
        if pub_pem
        else ""
    )
    return {
        "id": user["id"],
        "username": user["username"],
        "role": user["role"],
        "has_rsa_key": bool(pub_pem),
        "rsa_public_key": pub_pem,
        "rsa_fingerprint": fingerprint,
    }


def get_current_user(request: Request) -> dict:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi tidak ditemukan. Silakan masuk terlebih dahulu.",
        )
    try:
        payload = jwt.decode(token, _get_jwt_secret(), algorithms=["HS256"])
        jti = payload.get("jti")
        if jti and jti in _REVOKED_JTIS:
            raise ValueError("revoked")
        user_id = int(payload["sub"])
    except Exception:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Sesi tidak valid atau telah kedaluwarsa. Silakan masuk kembali.",
        )

    user = database.get_user_by_id(user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Akun tidak ditemukan.",
        )
    return user


def require_pelapor(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") != "pelapor":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akses ditolak. Fitur ini khusus akun pelapor.",
        )
    return user


def require_investigator(user: dict = Depends(get_current_user)) -> dict:
    if user.get("role") != "investigator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akses ditolak. Fitur ini khusus petugas investigator.",
        )
    return user


def store_claimed_bundle(user_id: int, request_id: int, bundle: bytes) -> None:
    _prune_claimed_bundles()
    _CLAIMED_BUNDLES[(user_id, request_id)] = {
        "bundle": bundle,
        "expires_at": time.time() + CLAIM_TTL_SECONDS,
    }


def get_claimed_bundle(user_id: int, request_id: int) -> bytes | None:
    entry = _CLAIMED_BUNDLES.get((user_id, request_id))
    if not entry:
        return None
    if time.time() > entry["expires_at"]:
        _CLAIMED_BUNDLES.pop((user_id, request_id), None)
        return None
    return entry["bundle"]


def purge_claimed_bundle(user_id: int, request_id: int) -> None:
    _CLAIMED_BUNDLES.pop((user_id, request_id), None)


def purge_claimed_bundles_for_user(user_id: int) -> None:
    keys = [k for k in _CLAIMED_BUNDLES if k[0] == user_id]
    for k in keys:
        _CLAIMED_BUNDLES.pop(k, None)
    sup_keys = [k for k in _CLAIMED_SUPPLEMENTS if k[0] == user_id]
    for k in sup_keys:
        _CLAIMED_SUPPLEMENTS.pop(k, None)


def purge_claimed_bundles_for_request(request_id: int) -> None:
    keys = [k for k in _CLAIMED_BUNDLES if k[1] == request_id]
    for k in keys:
        _CLAIMED_BUNDLES.pop(k, None)


def store_claimed_supplement(user_id: int, evidence_id: int, request_id: int, key_bytes: bytes) -> None:
    now = time.time()
    expired = [k for k, v in _CLAIMED_SUPPLEMENTS.items() if v["expires_at"] <= now]
    for k in expired:
        _CLAIMED_SUPPLEMENTS.pop(k, None)
    _CLAIMED_SUPPLEMENTS[(user_id, evidence_id)] = {
        "key": key_bytes,
        "request_id": request_id,
        "expires_at": now + CLAIM_TTL_SECONDS,
    }


def get_claimed_supplement(user_id: int, evidence_id: int) -> bytes | None:
    entry = _CLAIMED_SUPPLEMENTS.get((user_id, evidence_id))
    if not entry:
        return None
    if time.time() > entry["expires_at"]:
        _CLAIMED_SUPPLEMENTS.pop((user_id, evidence_id), None)
        return None
    return entry["key"]


def purge_claimed_supplement(user_id: int, evidence_id: int) -> None:
    _CLAIMED_SUPPLEMENTS.pop((user_id, evidence_id), None)


def purge_claimed_supplement_for_request(request_id: int) -> None:
    keys = [k for k, v in _CLAIMED_SUPPLEMENTS.items() if v.get("request_id") == request_id]
    for k in keys:
        _CLAIMED_SUPPLEMENTS.pop(k, None)
