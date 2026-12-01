from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from backend import disposition_service, sharing_service
from backend.api.deps import (
    get_claimed_bundle,
    get_claimed_supplement,
    get_current_user,
    purge_claimed_bundle,
    purge_claimed_bundles_for_request,
    purge_claimed_supplement,
    purge_claimed_supplement_for_request,
    require_investigator,
    require_pelapor,
    store_claimed_bundle,
    store_claimed_supplement,
)
from backend.api.schemas import AccessRequestCreate, ClaimShareRequest
from backend.api.security import sanitize_header_filename

router = APIRouter(prefix="/api/sharing", tags=["Sharing (Tugas 2)"])


def _ticket_for(report_id: int) -> str:
    try:
        return disposition_service.get_report_disposition(report_id).get(
            "tracking_token", f"WBS-{report_id:05d}"
        )
    except Exception:
        return f"WBS-{report_id:05d}"


@router.get("/discover")
def discover_reports(user: dict = Depends(require_pelapor)):
    rows = sharing_service.list_shareable_reports(user["id"])
    for r in rows:
        r["ticket_code"] = _ticket_for(r["id"])
    return {"reports": rows}


@router.post("/requests")
def create_access_request(
    payload: AccessRequestCreate, user: dict = Depends(require_pelapor)
):
    ok, msg = sharing_service.request_report_access(payload.report_id, user["id"])
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    return {"message": msg}


@router.get("/incoming")
def list_incoming_requests(user: dict = Depends(require_pelapor)):
    rows = sharing_service.get_incoming_access_requests(user["id"])
    for r in rows:
        r["ticket_code"] = _ticket_for(r["report_id"])
    return {"requests": rows}


@router.post("/requests/{request_id}/approve")
def approve_request(request_id: int, user: dict = Depends(require_pelapor)):
    ok, msg, token_b64 = sharing_service.approve_access_request(request_id, user["id"])
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    return {"message": msg, "token_b64": token_b64}


@router.post("/requests/{request_id}/reissue")
def reissue_request_key(request_id: int, user: dict = Depends(require_pelapor)):
    ok, msg, token_b64 = sharing_service.reissue_share_key(request_id, user["id"])
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    purge_claimed_bundles_for_request(request_id)
    return {"message": msg, "token_b64": token_b64}


@router.post("/requests/{request_id}/reject")
def reject_or_revoke_request(request_id: int, user: dict = Depends(require_pelapor)):
    ok, msg = sharing_service.reject_access_request(request_id, user["id"])
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    purge_claimed_bundles_for_request(request_id)
    return {"message": msg}


@router.get("/outgoing")
def list_outgoing_requests(user: dict = Depends(require_pelapor)):
    rows = sharing_service.get_outgoing_access_requests(user["id"])
    for r in rows:
        r["ticket_code"] = _ticket_for(r["report_id"])
        r["is_claimed_in_session"] = get_claimed_bundle(user["id"], r["id"]) is not None
    return {"requests": rows}


@router.post("/requests/{request_id}/claim")
def claim_request(
    request_id: int,
    payload: ClaimShareRequest,
    user: dict = Depends(require_pelapor),
):
    priv_pem = user.get("rsa_private_key_encrypted") or ""
    ok, msg, bundle = sharing_service.claim_shared_report(
        request_id, user["id"], priv_pem, payload.token_b64
    )
    if not ok or not bundle:
        raise HTTPException(status_code=400, detail=msg)

    ok_open, msg_open, data = sharing_service.open_shared_report_summary(
        request_id, user["id"], bundle
    )
    if not ok_open or not data:
        raise HTTPException(status_code=422, detail=msg_open)

    store_claimed_bundle(user["id"], request_id, bundle)
    return {
        "message": msg_open,
        "report": {
            "title": data["title"],
            "reporter": data["reporter"],
            "created_at": data["created_at"],
            "chronology": data["chronology"],
            "files": data["files"],
        },
    }


@router.get("/requests/{request_id}/files/{file_type}")
def stream_shared_file(
    request_id: int,
    file_type: str,
    download: bool = Query(default=False),
    user: dict = Depends(require_pelapor),
):
    if file_type not in ("ktp", "doc", "video"):
        raise HTTPException(status_code=400, detail="Tipe berkas tidak valid (ktp/doc/video).")

    bundle = get_claimed_bundle(user["id"], request_id)
    if not bundle:
        raise HTTPException(
            status_code=401,
            detail="Sesi laporan terbagi belum aktif atau sudah ditutup. Silakan masukkan kode akses untuk membuka.",
        )

    ok, msg, file_obj = sharing_service.open_shared_report_file(
        request_id, user["id"], bundle, file_type
    )
    if not ok or not file_obj:
        purge_claimed_bundle(user["id"], request_id)
        raise HTTPException(status_code=403, detail=msg)

    fallback_map = {"ktp": "scan_ktp.jpg", "doc": "dokumen_bukti.pdf", "video": "video_bukti.mp4"}
    fname = sanitize_header_filename(file_obj["filename"], fallback=fallback_map[file_type])
    if file_type == "ktp":
        media_type = "image/png" if fname.lower().endswith(".png") else "image/jpeg"
    elif file_type == "doc":
        media_type = "application/pdf"
    else:
        media_type = "video/mp4"

    disp_mode = "attachment" if download else "inline"
    return Response(
        content=file_obj["bytes"],
        media_type=media_type,
        headers={
            "Content-Disposition": f'{disp_mode}; filename="{fname}"',
            "X-Original-Filename": fname,
            "Cache-Control": "no-store",
        },
    )


@router.delete("/requests/{request_id}/close")
def close_claimed_report(request_id: int, user: dict = Depends(require_pelapor)):
    purge_claimed_bundle(user["id"], request_id)
    return {"message": "Laporan terbagi telah dikunci kembali dan dibersihkan dari memori sesi."}


# ---------------------------------------------------------------------------
# Supplemental Evidence Sharing (Tim 2 Investigator <-> Pelapor, Tugas 2)
# ---------------------------------------------------------------------------

@router.post("/supplements/{evidence_id}/request")
def request_supplement(evidence_id: int, user: dict = Depends(require_investigator)):
    ok, msg, req_id = sharing_service.request_supplement_access(evidence_id, user["id"])
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    return {"message": msg, "request_id": req_id}


@router.get("/supplements/incoming")
def list_incoming_supplements(user: dict = Depends(require_pelapor)):
    rows = sharing_service.get_incoming_supplement_requests(user["id"])
    for r in rows:
        r["ticket_code"] = _ticket_for(r["report_id"])
    return {"requests": rows}


@router.post("/supplements/requests/{request_id}/approve")
def approve_supplement(request_id: int, user: dict = Depends(get_current_user)):
    req_meta = sharing_service.get_supplement_request_meta(request_id)
    if not req_meta:
        raise HTTPException(status_code=404, detail="Permintaan akses dokumen tambahan tidak ditemukan.")

    delegated_key = None
    if user["id"] != req_meta["owner_id"]:
        if user.get("role") != "investigator":
            raise HTTPException(status_code=403, detail="Anda tidak berwenang menyetujui permintaan ini.")
        delegated_key = get_claimed_supplement(user["id"], req_meta["evidence_id"])
        if delegated_key is None:
            raise HTTPException(
                status_code=403,
                detail="Anda harus membuka dokumen tambahan ini terlebih dahulu sebelum meneruskan akses ke rekan petugas.",
            )

    ok, msg, token_b64 = sharing_service.approve_supplement_request(
        request_id, user["id"], delegated_key_bytes=delegated_key
    )
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    return {"message": msg, "token_b64": token_b64}


@router.post("/supplements/requests/{request_id}/reissue")
def reissue_supplement(request_id: int, user: dict = Depends(get_current_user)):
    req_meta = sharing_service.get_supplement_request_meta(request_id)
    if not req_meta:
        raise HTTPException(status_code=404, detail="Permintaan akses tidak ditemukan.")

    delegated_key = None
    if user["id"] != req_meta["owner_id"]:
        delegated_key = get_claimed_supplement(user["id"], req_meta["evidence_id"])

    ok, msg, token_b64 = sharing_service.reissue_supplement_key(
        request_id, user["id"], delegated_key_bytes=delegated_key
    )
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    purge_claimed_supplement_for_request(request_id)
    return {"message": msg, "token_b64": token_b64}


@router.post("/supplements/requests/{request_id}/reject")
def reject_supplement(request_id: int, user: dict = Depends(get_current_user)):
    ok, msg = sharing_service.reject_supplement_request(request_id, user["id"])
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    purge_claimed_supplement_for_request(request_id)
    return {"message": msg}


@router.post("/supplements/requests/{request_id}/claim")
def claim_supplement(
    request_id: int,
    payload: ClaimShareRequest,
    user: dict = Depends(require_investigator),
):
    priv_pem = user.get("rsa_private_key_encrypted") or ""
    ok, msg, evidence_id, dek_bytes = sharing_service.claim_supplement_access(
        request_id, user["id"], priv_pem, payload.token_b64
    )
    if not ok or evidence_id is None or dek_bytes is None:
        raise HTTPException(status_code=400, detail=msg)

    store_claimed_supplement(user["id"], evidence_id, request_id, dek_bytes)
    return {"message": msg, "evidence_id": evidence_id, "request_id": request_id}


@router.get("/supplements/requests/{request_id}/file")
def stream_supplement_file(
    request_id: int,
    download: bool = Query(default=False),
    user: dict = Depends(require_investigator),
):
    req_meta = sharing_service.get_supplement_request_meta(request_id)
    if not req_meta or req_meta["requester_id"] != user["id"]:
        raise HTTPException(status_code=404, detail="Permintaan akses tidak ditemukan.")

    dek_bytes = get_claimed_supplement(user["id"], req_meta["evidence_id"])
    if not dek_bytes:
        raise HTTPException(
            status_code=401,
            detail="Dokumen tambahan belum dibuka di sesi ini. Silakan tempelkan kode akses terlebih dahulu.",
        )

    ok, msg, file_obj = sharing_service.open_supplement_file(request_id, user["id"], dek_bytes)
    if not ok or not file_obj:
        purge_claimed_supplement(user["id"], req_meta["evidence_id"])
        raise HTTPException(status_code=403, detail=msg)

    fallback = "bukti_tambahan.pdf" if file_obj["file_type"] == "pdf" else "bukti_tambahan.jpg"
    fname = sanitize_header_filename(file_obj["filename"], fallback=fallback)
    if file_obj["file_type"] == "pdf":
        media_type = "application/pdf"
    else:
        media_type = "image/png" if fname.lower().endswith(".png") else "image/jpeg"

    disp_mode = "attachment" if download else "inline"
    return Response(
        content=file_obj["bytes"],
        media_type=media_type,
        headers={
            "Content-Disposition": f'{disp_mode}; filename="{fname}"',
            "X-Original-Filename": fname,
            "Cache-Control": "no-store",
        },
    )


@router.delete("/supplements/requests/{request_id}/close")
def close_claimed_supplement(request_id: int, user: dict = Depends(require_investigator)):
    req_meta = sharing_service.get_supplement_request_meta(request_id)
    if req_meta:
        purge_claimed_supplement(user["id"], req_meta["evidence_id"])
    return {"message": "Dokumen tambahan telah dikunci kembali dari memori sesi."}
