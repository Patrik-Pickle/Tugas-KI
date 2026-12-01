import os
import sys
from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
if ROOT_DIR not in sys.path:
    sys.path.insert(0, ROOT_DIR)
os.chdir(ROOT_DIR)

from backend import database, disposition_service
from backend.api.routers import auth, investigator, public, reports, sharing, signatures
from backend.api.security import get_allowed_origins

STORAGE_DIR = os.path.join(ROOT_DIR, "storage", "encrypted_files")
FRONTEND_DIST = os.path.join(ROOT_DIR, "frontend", "dist")
_IS_PRODUCTION = os.environ.get("WBS_ENV", "").lower() == "production"


@asynccontextmanager
async def lifespan(_: FastAPI):
    os.makedirs(STORAGE_DIR, exist_ok=True)
    database.init_db()
    disposition_service.init_tracking_db()
    yield


app = FastAPI(
    title="SecureReport API",
    description="REST API Kriptografi untuk Sistem Pengaduan Aman (Tugas 1 Multi-Cipher, Tugas 2 RSA-OAEP Sharing, Tugas 3 PDF Digital Signature).",
    version="2.0.0",
    lifespan=lifespan,
    docs_url=None if _IS_PRODUCTION else "/docs",
    redoc_url=None if _IS_PRODUCTION else "/redoc",
    openapi_url=None if _IS_PRODUCTION else "/openapi.json",
)

_ALLOWED_ORIGINS = get_allowed_origins()

app.add_middleware(
    CORSMiddleware,
    allow_origins=_ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Accept", "Authorization", "X-Requested-With"],
    expose_headers=[
        "Content-Disposition",
        "X-Decrypt-Time-Ms",
        "X-Cipher-Used",
        "X-Original-Filename",
        "X-Signature-Id",
        "X-Signer-Name",
        "X-Byte-Range",
        "X-Signing-Time",
        "X-Document-SHA256",
        "X-Signed-Filename",
    ],
)


@app.middleware("http")
async def security_and_csrf_middleware(request: Request, call_next):
    # CSRF Origin / Referer verification for state-changing API requests
    if request.method in ("POST", "PUT", "PATCH", "DELETE") and request.url.path.startswith("/api/"):
        allowed = set(get_allowed_origins())
        host = request.headers.get("host")
        if host:
            allowed.add(f"http://{host}")
            allowed.add(f"https://{host}")

        origin = request.headers.get("origin")
        if origin:
            if origin.rstrip("/") not in allowed:
                return JSONResponse(
                    status_code=403,
                    content={"detail": "Permintaan lintas asal (Origin) tidak diizinkan."},
                )
        else:
            referer = request.headers.get("referer")
            if referer:
                parsed = urlparse(referer)
                ref_origin = f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme and parsed.netloc else ""
                if ref_origin and ref_origin not in allowed:
                    return JSONResponse(
                        status_code=403,
                        content={"detail": "Permintaan lintas asal (Referer) tidak diizinkan."},
                    )

    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
    if request.url.path.startswith("/api/"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


app.include_router(auth.router)
app.include_router(public.router)
app.include_router(reports.router)
app.include_router(investigator.router)
app.include_router(sharing.router)
app.include_router(signatures.router)


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "master_key_configured": bool(os.environ.get("WBS_MASTER_KEY")),
    }


# Serve production React/Vite build when available (Single-Server mode)
if os.path.isdir(FRONTEND_DIST):
    _DIST_ROOT = os.path.realpath(FRONTEND_DIST)
    assets_dir = os.path.join(_DIST_ROOT, "assets")
    if os.path.isdir(assets_dir):
        app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            return JSONResponse(status_code=404, content={"detail": "Not Found"})
        if full_path:
            candidate = os.path.realpath(os.path.join(_DIST_ROOT, full_path))
            try:
                within_dist = os.path.commonpath([_DIST_ROOT, candidate]) == _DIST_ROOT
            except ValueError:
                within_dist = False
            if within_dist and os.path.isfile(candidate):
                return FileResponse(candidate)
        return FileResponse(os.path.join(_DIST_ROOT, "index.html"))
