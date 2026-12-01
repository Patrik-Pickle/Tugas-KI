from fastapi import APIRouter, Depends, HTTPException, Request, Response, status

from backend import database
from backend.api.deps import (
    SESSION_COOKIE_NAME,
    clear_session_cookie,
    create_session_token,
    get_current_user,
    public_user_profile,
    purge_claimed_bundles_for_user,
    revoke_session_token,
    set_session_cookie,
)
from backend.api.schemas import LoginRequest, RegisterRequest
from backend.api.security import rate_limit

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.post("/register", dependencies=[Depends(rate_limit("auth_register", max_requests=5, window_seconds=60))])
def register(payload: RegisterRequest, response: Response):
    username = payload.username.strip()
    if not username:
        raise HTTPException(status_code=400, detail="Username tidak boleh kosong.")

    success, message = database.register_user(username, payload.password, role="pelapor")
    if not success:
        raise HTTPException(status_code=400, detail=message)

    user = database.authenticate_user(username, payload.password)
    if not user:
        raise HTTPException(status_code=500, detail="Gagal mengautentikasi akun baru.")

    token = create_session_token(user)
    set_session_cookie(response, token)
    return {
        "message": "Akun pelapor berhasil didaftarkan.",
        "user": public_user_profile(user),
    }


@router.post("/login", dependencies=[Depends(rate_limit("auth_login", max_requests=10, window_seconds=60))])
def login(payload: LoginRequest, response: Response):
    user = database.authenticate_user(payload.username.strip(), payload.password)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Username atau kata sandi tidak valid.",
        )

    if payload.portal == "pelapor" and user.get("role") != "pelapor":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akun ini terdaftar sebagai Petugas Investigator. Silakan masuk melalui Portal Petugas Investigasi.",
        )
    if payload.portal == "investigator" and user.get("role") != "investigator":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Akses ditolak. Kredensial ini tidak memiliki otorisasi Petugas Investigasi.",
        )

    token = create_session_token(user)
    set_session_cookie(response, token)
    return {
        "message": f"Autentikasi berhasil. Selamat datang, {user['username']}.",
        "user": public_user_profile(user),
    }


@router.post("/logout")
def logout(request: Request, response: Response):
    token = request.cookies.get(SESSION_COOKIE_NAME)
    user_id = revoke_session_token(token)
    if user_id is not None:
        purge_claimed_bundles_for_user(user_id)
    clear_session_cookie(response)
    return {"message": "Sesi berhasil diakhiri."}


@router.get("/me")
def me(user: dict = Depends(get_current_user)):
    return {"user": public_user_profile(user)}


@router.get("/users/public")
def list_public_users(user: dict = Depends(get_current_user)):
    """Daftar penanda tangan untuk verifikasi PDF (pelapor hanya melihat akun sendiri & petugas resmi)."""
    users = database.list_users_public()
    is_inv = user.get("role") == "investigator"
    visible = [
        u for u in users
        if is_inv or u["role"] == "investigator" or u["id"] == user["id"]
    ]
    return {
        "users": [
            {
                "id": u["id"],
                "username": u["username"],
                "role": u["role"],
                "has_rsa_key": bool(u.get("rsa_public_key")),
            }
            for u in visible
        ]
    }
