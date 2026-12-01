import base64
import logging
import os
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import Response

from backend import crypto_utils, database, disposition_service, forensic_utils, pdf_signer
from backend.api.deps import require_investigator
from backend.api.schemas import DispositionUpdateRequest
from backend.api.security import sanitize_header_filename

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/investigator", tags=["Investigator (Tugas 1 & 3)"])

STORAGE_DIR = os.path.join("storage", "encrypted_files")


def _component_cipher_and_salt(report: dict, component: str) -> tuple[str, bytes | None]:
    cipher_used = (report.get("cipher_used") or "").upper()
    salt = report.get("salt")
    if "/" in cipher_used:
        mapping = {
            "text": ("DES", report.get("salt_text") or salt),
            "ktp": ("AES", report.get("salt_ktp") or salt),
            "doc": ("AES", report.get("salt_doc") or salt),
            "video": ("RC4", report.get("salt_video") or salt),
        }
        return mapping[component]
    single = "AES" if "AES" in cipher_used else "DES" if "DES" in cipher_used else "RC4"
    return single, salt


def _decrypt_component(blob: bytes, report: dict, component: str) -> tuple[bytes, float, str]:
    cipher, salt = _component_cipher_and_salt(report, component)
    if not salt:
        raise ValueError("Format laporan lawas tidak kompatibel dengan skema keamanan terbaru.")
    key = crypto_utils.get_report_key(salt, cipher)
    plaintext, elapsed = crypto_utils.decrypt_data(blob, cipher, key)
    return plaintext, elapsed, cipher


def _lightweight_file_meta(file_path: str, filename: str, cipher: str) -> dict:
    exists = os.path.isfile(file_path)
    return {
        "exists": exists,
        "size_bytes": os.path.getsize(file_path) if exists else 0,
        "filename": filename,
        "cipher": cipher,
        "path": file_path.replace("\\", "/"),
    }


def _serialize_telemetry(file_path: str, filename: str, cipher: str) -> dict:
    t = forensic_utils.get_file_forensic_telemetry(file_path)
    noise_png = t.pop("noise_png", None)
    t["noise_png_b64"] = base64.b64encode(noise_png).decode("ascii") if noise_png else None
    t["filename"] = filename
    t["cipher"] = cipher
    t["path"] = file_path.replace("\\", "/")
    return t


@router.get("/meta")
def get_investigator_meta(_: dict = Depends(require_investigator)):
    return {
        "status_choices": disposition_service.STATUS_CHOICES,
        "verdict_choices": disposition_service.VERDICT_CHOICES,
    }


@router.get("/reports")
def list_all_reports(_: dict = Depends(require_investigator)):
    rows = database.get_all_reports()
    enriched = []
    status_counts: dict[str, int] = {}
    for r in rows:
        disp = disposition_service.get_report_disposition(r["id"])
        st_val = disp["status"]
        status_counts[st_val] = status_counts.get(st_val, 0) + 1
        enriched.append(
            {
                "id": r["id"],
                "ticket_code": disp.get("tracking_token", f"WBS-{r['id']:05d}"),
                "title": r["title"],
                "reporter": r["reporter"],
                "cipher_used": r["cipher_used"],
                "created_at": r["created_at"],
                "status": st_val,
                "verdict_category": disp.get("verdict_category", ""),
                "updated_at": disp.get("updated_at", ""),
            }
        )

    total_enc_bytes = 0
    enc_file_count = 0
    if os.path.exists(STORAGE_DIR):
        for fname in os.listdir(STORAGE_DIR):
            fpath = os.path.join(STORAGE_DIR, fname)
            if os.path.isfile(fpath) and fname.endswith(".enc"):
                total_enc_bytes += os.path.getsize(fpath)
                enc_file_count += 1

    return {
        "reports": enriched,
        "stats": {
            "total_reports": len(enriched),
            "pending": status_counts.get(disposition_service.STATUS_PENDING, 0),
            "investigating": status_counts.get(disposition_service.STATUS_INVESTIGATING, 0),
            "need_evidence": status_counts.get(disposition_service.STATUS_NEED_EVIDENCE, 0),
            "completed": status_counts.get(disposition_service.STATUS_COMPLETED, 0),
            "rejected": status_counts.get(disposition_service.STATUS_REJECTED, 0),
            "encrypted_file_count": enc_file_count,
            "total_storage_mb": round(total_enc_bytes / (1024 * 1024), 2),
        },
    }


@router.get("/reports/{report_id}")
def get_case_detail(
    report_id: int,
    include_telemetry: bool = Query(default=False),
    _: dict = Depends(require_investigator),
):
    report = database.get_report_by_id(report_id, is_investigator=True)
    if not report:
        raise HTTPException(status_code=404, detail="Laporan tidak ditemukan.")

    disp = disposition_service.get_report_disposition(report_id)
    chrono_blob = report["chronology_encrypted"]
    if isinstance(chrono_blob, str):
        chrono_blob = chrono_blob.encode("utf-8")

    ktp_cipher, _ = _component_cipher_and_salt(report, "ktp")
    doc_cipher, _ = _component_cipher_and_salt(report, "doc")
    vid_cipher, _ = _component_cipher_and_salt(report, "video")
    text_cipher, _ = _component_cipher_and_salt(report, "text")

    ktp_path = os.path.join(STORAGE_DIR, report["ktp_filename"])
    doc_path = os.path.join(STORAGE_DIR, report["doc_filename"])
    vid_path = os.path.join(STORAGE_DIR, report["video_filename"])

    if include_telemetry:
        chrono_hex_preview = " ".join(f"{b:02X}" for b in chrono_blob[:96])
        if len(chrono_blob) > 96:
            chrono_hex_preview += " ..."
        chrono_entropy = forensic_utils.calculate_shannon_entropy(chrono_blob)
        telemetry_payload = {
            "ktp": _serialize_telemetry(ktp_path, report["ktp_filename"], ktp_cipher),
            "doc": _serialize_telemetry(doc_path, report["doc_filename"], doc_cipher),
            "video": _serialize_telemetry(vid_path, report["video_filename"], vid_cipher),
        }
    else:
        chrono_hex_preview = ""
        chrono_entropy = 0.0
        telemetry_payload = {
            "ktp": _lightweight_file_meta(ktp_path, report["ktp_filename"], ktp_cipher),
            "doc": _lightweight_file_meta(doc_path, report["doc_filename"], doc_cipher),
            "video": _lightweight_file_meta(vid_path, report["video_filename"], vid_cipher),
        }

    signatures = database.get_pdf_signatures(report_id=report_id)

    return {
        "id": report["id"],
        "ticket_code": disp.get("tracking_token", f"WBS-{report['id']:05d}"),
        "title": report["title"],
        "reporter": report["reporter"],
        "cipher_used": report["cipher_used"],
        "created_at": report["created_at"],
        "disposition": disp,
        "chronology_meta": {
            "cipher": text_cipher,
            "encrypted_size_bytes": len(chrono_blob),
            "entropy": chrono_entropy,
            "hex_preview": chrono_hex_preview,
        },
        "telemetry": telemetry_payload,
        "pdf_signatures": signatures,
    }


@router.post("/reports/{report_id}/decrypt-chronology")
def decrypt_chronology(report_id: int, _: dict = Depends(require_investigator)):
    report = database.get_report_by_id(report_id, is_investigator=True)
    if not report:
        raise HTTPException(status_code=404, detail="Laporan tidak ditemukan.")

    try:
        plaintext_bytes, dec_time, cipher = _decrypt_component(
            report["chronology_encrypted"], report, "text"
        )
        return {
            "chronology": plaintext_bytes.decode("utf-8", errors="replace"),
            "cipher": cipher,
            "decrypt_time_ms": round(dec_time * 1000, 3),
            "hmac_verified": True,
        }
    except RuntimeError:
        logger.exception("Kesalahan kunci master saat membuka kronologi report_id=%s", report_id)
        raise HTTPException(
            status_code=500, detail="Konfigurasi keamanan server belum siap. Hubungi administrator."
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception:
        logger.exception("Gagal membuka kronologi report_id=%s", report_id)
        raise HTTPException(status_code=500, detail="Kronologi laporan gagal dibuka.")


@router.get("/reports/{report_id}/files/{file_type}")
def decrypt_report_file(
    report_id: int,
    file_type: str,
    download: bool = Query(default=False),
    _: dict = Depends(require_investigator),
):
    if file_type not in ("ktp", "doc", "video"):
        raise HTTPException(status_code=400, detail="Tipe berkas tidak valid (ktp/doc/video).")

    report = database.get_report_by_id(report_id, is_investigator=True)
    if not report:
        raise HTTPException(status_code=404, detail="Laporan tidak ditemukan.")

    col_map = {"ktp": "ktp_filename", "doc": "doc_filename", "video": "video_filename"}
    enc_filename = report[col_map[file_type]]
    file_path = os.path.join(STORAGE_DIR, enc_filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Berkas lampiran tidak ditemukan di server.")

    try:
        with open(file_path, "rb") as f:
            enc_bytes = f.read()
        dec_bytes, dec_time, cipher = _decrypt_component(enc_bytes, report, file_type)
    except RuntimeError:
        logger.exception("Kesalahan kunci master saat membuka berkas report_id=%s", report_id)
        raise HTTPException(
            status_code=500, detail="Konfigurasi keamanan server belum siap. Hubungi administrator."
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception:
        logger.exception("Gagal membuka berkas %s untuk report_id=%s", file_type, report_id)
        raise HTTPException(status_code=500, detail="Berkas lampiran gagal dibuka.")

    raw_orig = enc_filename[:-4] if enc_filename.endswith(".enc") else enc_filename
    fallback_map = {"ktp": "scan_ktp.jpg", "doc": "dokumen_bukti.pdf", "video": "video_bukti.mp4"}
    orig_name = sanitize_header_filename(raw_orig, fallback=fallback_map[file_type])

    if file_type == "ktp":
        media_type = "image/png" if orig_name.lower().endswith(".png") else "image/jpeg"
    elif file_type == "doc":
        media_type = "application/pdf"
    else:
        media_type = "video/mp4"

    disp_mode = "attachment" if download else "inline"
    headers = {
        "Content-Disposition": f'{disp_mode}; filename="{orig_name}"',
        "X-Decrypt-Time-Ms": str(round(dec_time * 1000, 3)),
        "X-Cipher-Used": cipher,
        "X-Original-Filename": orig_name,
        "Cache-Control": "no-store",
    }
    return Response(content=dec_bytes, media_type=media_type, headers=headers)


@router.get("/reports/{report_id}/verify-doc-signature")
def verify_report_doc_signature(report_id: int, _: dict = Depends(require_investigator)):
    """Memeriksa apakah PDF bukti pada laporan memiliki tanda tangan digital RSA (Tugas 3)."""
    report = database.get_report_by_id(report_id, is_investigator=True)
    if not report:
        raise HTTPException(status_code=404, detail="Laporan tidak ditemukan.")

    file_path = os.path.join(STORAGE_DIR, report["doc_filename"])
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Berkas PDF tidak ditemukan di server.")

    try:
        with open(file_path, "rb") as f:
            enc_bytes = f.read()
        pdf_bytes, _, _ = _decrypt_component(enc_bytes, report, "doc")
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e))
    except Exception:
        logger.exception("Gagal membuka PDF laporan %s untuk verifikasi", report_id)
        raise HTTPException(status_code=500, detail="Berkas PDF laporan gagal dibuka untuk verifikasi.")

    meta = pdf_signer.extract_pdf_signature_metadata(pdf_bytes)
    if not meta.get("has_signature"):
        return {
            "has_signature": False,
            "is_valid": False,
            "message": "Dokumen PDF bukti ini belum memiliki tanda tangan digital tersemat.",
        }

    signer_name = meta.get("signer_name") or report["reporter"]
    signer_user = database.get_user_by_username(signer_name)
    if not signer_user or not signer_user.get("rsa_public_key"):
        return {
            "has_signature": True,
            "is_valid": False,
            "signer_name": signer_name,
            "byte_range": meta.get("byte_range", ""),
            "message": f"Tanda tangan ditemukan atas nama '{signer_name}', tetapi kunci publik RSA akun tidak ditemukan di database.",
        }

    result = pdf_signer.verify_pdf_signature(pdf_bytes, signer_user["rsa_public_key"])
    result["has_signature"] = True
    return result


@router.put("/reports/{report_id}/disposition")
def update_disposition(
    report_id: int,
    payload: DispositionUpdateRequest,
    _: dict = Depends(require_investigator),
):
    report = database.get_report_by_id(report_id, is_investigator=True)
    if not report:
        raise HTTPException(status_code=404, detail="Laporan tidak ditemukan.")

    if payload.status not in disposition_service.STATUS_CHOICES:
        raise HTTPException(status_code=400, detail="Status disposisi tidak valid.")

    disposition_service.update_report_disposition(
        report_id=report_id,
        status=payload.status,
        notes=payload.notes.strip(),
        decision_number=payload.decision_number.strip(),
        verdict_category=payload.verdict_category.strip(),
    )
    updated = disposition_service.get_report_disposition(report_id)
    return {
        "message": "Putusan resmi dan disposisi investigasi berhasil disahkan.",
        "disposition": updated,
    }
