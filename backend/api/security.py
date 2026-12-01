import os
import re
import time
from collections import defaultdict, deque
from typing import Callable

from fastapi import HTTPException, Request, UploadFile, status

# Upload size limits (bytes)
MAX_KTP_BYTES = 5 * 1024 * 1024      # 5 MB
MAX_PDF_BYTES = 15 * 1024 * 1024     # 15 MB
MAX_VIDEO_BYTES = 50 * 1024 * 1024   # 50 MB
UPLOAD_CHUNK_SIZE = 1024 * 256       # 256 KB

# Allowed browser origins (configurable via WBS_ALLOWED_ORIGINS comma-separated)
_DEFAULT_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:8000",
    "http://127.0.0.1:8000",
]


def get_allowed_origins() -> list[str]:
    raw = os.environ.get("WBS_ALLOWED_ORIGINS", "").strip()
    if not raw:
        return list(_DEFAULT_ORIGINS)
    origins = [o.strip().rstrip("/") for o in raw.split(",") if o.strip()]
    return origins or list(_DEFAULT_ORIGINS)


# ---------------------------------------------------------------------------
# In-memory sliding-window rate limiter
# ---------------------------------------------------------------------------
_RATE_BUCKETS: dict[tuple[str, str], deque[float]] = defaultdict(deque)
_LAST_SWEEP = 0.0


def _client_ip(request: Request) -> str:
    # Prefer direct client host to prevent X-Forwarded-For spoofing unless explicitly configured
    if os.environ.get("WBS_TRUST_PROXY", "").lower() in ("1", "true", "yes"):
        xff = request.headers.get("x-forwarded-for")
        if xff:
            return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _sweep_rate_buckets(now: float) -> None:
    global _LAST_SWEEP
    if now - _LAST_SWEEP < 120.0:
        return
    _LAST_SWEEP = now
    stale = [k for k, dq in _RATE_BUCKETS.items() if not dq or now - dq[-1] > 3600.0]
    for k in stale:
        _RATE_BUCKETS.pop(k, None)


def reset_rate_limits() -> None:
    """Helper for automated tests to clear rate-limit counters cleanly."""
    _RATE_BUCKETS.clear()


def rate_limit(bucket: str, max_requests: int, window_seconds: int = 60) -> Callable:
    """FastAPI dependency enforcing an IP-based sliding-window rate limit."""

    def _dependency(request: Request) -> None:
        if os.environ.get("WBS_DISABLE_RATE_LIMIT", "").lower() in ("1", "true", "yes"):
            return
        now = time.monotonic()
        _sweep_rate_buckets(now)

        key = (bucket, _client_ip(request))
        dq = _RATE_BUCKETS[key]
        cutoff = now - window_seconds
        while dq and dq[0] <= cutoff:
            dq.popleft()

        if len(dq) >= max_requests:
            retry_after = max(1, int(window_seconds - (now - dq[0])) + 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Terlalu banyak permintaan dalam waktu singkat. Silakan coba lagi beberapa saat lagi.",
                headers={"Retry-After": str(retry_after)},
            )
        dq.append(now)

    return _dependency


# ---------------------------------------------------------------------------
# Upload size limit & magic-byte validation
# ---------------------------------------------------------------------------
async def read_upload_limited(
    upload: UploadFile,
    max_bytes: int,
    label: str = "Berkas",
) -> bytes:
    """Reads an UploadFile in bounded chunks and raises HTTP 413 if it exceeds max_bytes."""
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(UPLOAD_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            limit_mb = max_bytes / (1024 * 1024)
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=f"Ukuran {label} melebihi batas maksimum ({limit_mb:.0f} MB).",
            )
        chunks.append(chunk)
    return b"".join(chunks)


def validate_file_magic(data: bytes, kind: str) -> None:
    """Validates binary magic bytes to block extension spoofing."""
    if not data:
        raise HTTPException(status_code=400, detail="Berkas yang diunggah kosong.")

    if kind == "ktp":
        is_jpeg = data.startswith(b"\xff\xd8\xff")
        is_png = data.startswith(b"\x89PNG\r\n\x1a\n")
        if not (is_jpeg or is_png):
            raise HTTPException(
                status_code=400,
                detail="Isi berkas Scan KTP bukan gambar JPG/PNG yang valid.",
            )
    elif kind == "pdf":
        # Allow optional UTF-8 BOM or leading whitespace before %PDF-
        head = data[:16].lstrip(b"\xef\xbb\xbf \t\r\n")
        if not head.startswith(b"%PDF-"):
            raise HTTPException(
                status_code=400,
                detail="Isi berkas bukan dokumen PDF yang valid.",
            )
    elif kind == "video":
        # ISO Base Media File Format (MP4) contains 'ftyp' box at bytes 4..8
        if len(data) < 12 or data[4:8] != b"ftyp":
            raise HTTPException(
                status_code=400,
                detail="Isi berkas video bukan format MP4 yang valid.",
            )


# ---------------------------------------------------------------------------
# Header filename sanitization & username masking
# ---------------------------------------------------------------------------
_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._\- ()]+")


def sanitize_header_filename(name: str | None, fallback: str = "berkas") -> str:
    """Strips control chars, quotes, path separators, and unsafe chars for HTTP headers."""
    base = os.path.basename((name or "").replace("\\", "/")).strip()
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip(". ")
    if not cleaned:
        cleaned = fallback
    return cleaned[:150]


def mask_username(username: str | None) -> str:
    """Masks a username for privacy while keeping it recognizable for demos (e.g. budi_01 -> b***1)."""
    u = (username or "").strip()
    if not u:
        return "p***r"
    if len(u) <= 2:
        return u[0] + "*"
    if len(u) <= 4:
        return u[0] + ("*" * (len(u) - 2)) + u[-1]
    return u[0] + "***" + u[-1]
