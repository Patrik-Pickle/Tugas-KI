import logging
import os
import time
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from backend import crypto_utils, database, disposition_service, pdf_signer, sharing_service
from backend.api.deps import get_claimed_supplement, get_current_user, require_pelapor
from backend.api.security import (
    MAX_KTP_BYTES,
    MAX_PDF_BYTES,
    MAX_VIDEO_BYTES,
    read_upload_limited,
    sanitize_header_filename,
    validate_file_magic,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/reports", tags=["Reports (Tugas 1)"])

STORAGE_DIR = os.path.join("storage", "encrypted_files")

ALLOWED_KTP_EXTS = (".jpg", ".jpeg", ".png")
ALLOWED_DOC_EXTS = (".pdf",)
ALLOWED_VIDEO_EXTS = (".mp4",)


def _safe_filename(name: str, fallback: str) -> str:
    return sanitize_header_filename(name, fallback=fallback)


@router.post("")
async def create_report(
    title: str = Form(...),
    chronology: str = Form(...),
    ktp: UploadFile = File(...),
    doc: UploadFile = File(...),
    video: UploadFile = File(...),
    sign_pdf: bool = Form(default=True),
    user: dict = Depends(require_pelapor),
):
    title_clean = title.strip()
    chrono_clean = chronology.strip()
    if not title_clean or not chrono_clean:
        raise HTTPException(
            status_code=400, detail="Judul laporan dan narasi kronologi wajib diisi."
        )
    if len(title_clean) > 250:
        raise HTTPException(status_code=400, detail="Judul laporan maksimal 250 karakter.")
    if len(chrono_clean) > 50000:
        raise HTTPException(status_code=400, detail="Narasi kronologi melebihi batas panjang maksimum.")

    ktp_name = _safe_filename(ktp.filename or "ktp.jpg", "ktp.jpg")
    doc_name = _safe_filename(doc.filename or "dokumen.pdf", "dokumen.pdf")
    video_name = _safe_filename(video.filename or "video.mp4", "video.mp4")

    if not ktp_name.lower().endswith(ALLOWED_KTP_EXTS):
        raise HTTPException(status_code=400, detail="Scan KTP harus berformat JPG atau PNG.")
    if not doc_name.lower().endswith(ALLOWED_DOC_EXTS):
        raise HTTPException(status_code=400, detail="Dokumen bukti harus berformat PDF.")
    if not video_name.lower().endswith(ALLOWED_VIDEO_EXTS):
        raise HTTPException(status_code=400, detail="Rekaman video bukti harus berformat MP4.")

    ktp_bytes = await read_upload_limited(ktp, MAX_KTP_BYTES, "Scan KTP")
    doc_bytes = await read_upload_limited(doc, MAX_PDF_BYTES, "Dokumen Bukti PDF")
    video_bytes = await read_upload_limited(video, MAX_VIDEO_BYTES, "Rekaman Video MP4")

    validate_file_magic(ktp_bytes, "ktp")
    validate_file_magic(doc_bytes, "pdf")
    validate_file_magic(video_bytes, "video")

    written_paths: list[str] = []
    try:
        os.makedirs(STORAGE_DIR, exist_ok=True)
        total_bytes = 0
        timestamp_str = str(int(time.time() * 1000))

        # 1. Kronologi Teks -> DES-64-CBC + HMAC-SHA256
        salt_text = os.urandom(16)
        key_text = crypto_utils.get_report_key(salt_text, "DES")
        chrono_bytes = chrono_clean.encode("utf-8")
        total_bytes += len(chrono_bytes)
        enc_chrono, text_time = crypto_utils.encrypt_data(chrono_bytes, "DES", key_text)

        # 2. Scan KTP -> AES-128-CBC + HMAC-SHA256
        salt_ktp = os.urandom(16)
        key_ktp = crypto_utils.get_report_key(salt_ktp, "AES")
        total_bytes += len(ktp_bytes)
        enc_ktp, ktp_time = crypto_utils.encrypt_data(ktp_bytes, "AES", key_ktp)
        ktp_enc_filename = f"ktp_{timestamp_str}_{ktp_name}.enc"
        ktp_path = os.path.join(STORAGE_DIR, ktp_enc_filename)
        with open(ktp_path, "wb") as f:
            f.write(enc_ktp)
        written_paths.append(ktp_path)

        # 3. Dokumen PDF -> (Opsional Tugas 3: Tanda Tangan Digital RSA-2048 sebelum AES-128-CBC)
        pdf_signed = False
        pdf_sig_meta: dict = {}
        if sign_pdf and user.get("rsa_private_key_encrypted"):
            try:
                doc_bytes = pdf_signer.sign_pdf_document(
                    pdf_bytes=doc_bytes,
                    private_key_pem=user["rsa_private_key_encrypted"],
                    signer_name=user["username"],
                    reason="Non-Repudiation Bukti Laporan SecureReport",
                    location="SecureReport Portal Pelapor",
                )
            except Exception:
                logger.exception("Gagal menandatangani PDF bukti saat kirim laporan")
                raise HTTPException(
                    status_code=400,
                    detail="Dokumen PDF bukti rusak atau tidak memiliki struktur PDF yang valid.",
                )
            pdf_signed = True
            pdf_sig_meta = pdf_signer.extract_pdf_signature_metadata(doc_bytes)

        salt_doc = os.urandom(16)
        key_doc = crypto_utils.get_report_key(salt_doc, "AES")
        total_bytes += len(doc_bytes)
        enc_doc, doc_time = crypto_utils.encrypt_data(doc_bytes, "AES", key_doc)
        doc_enc_filename = f"doc_{timestamp_str}_{doc_name}.enc"
        doc_path = os.path.join(STORAGE_DIR, doc_enc_filename)
        with open(doc_path, "wb") as f:
            f.write(enc_doc)
        written_paths.append(doc_path)

        # 4. Video MP4 -> RC4 Stream + HMAC-SHA256 (salt unik per file)
        salt_video = os.urandom(16)
        key_video = crypto_utils.get_report_key(salt_video, "RC4")
        total_bytes += len(video_bytes)
        enc_video, video_time = crypto_utils.encrypt_data(video_bytes, "RC4", key_video)
        video_enc_filename = f"vid_{timestamp_str}_{video_name}.enc"
        video_path = os.path.join(STORAGE_DIR, video_enc_filename)
        with open(video_path, "wb") as f:
            f.write(enc_video)
        written_paths.append(video_path)

        cipher_label = "AES-128-CBC / DES-64-CBC / RC4"
        report_id = database.create_report(
            user_id=user["id"],
            title=title_clean,
            chronology_encrypted=enc_chrono,
            ktp_filename=ktp_enc_filename,
            doc_filename=doc_enc_filename,
            video_filename=video_enc_filename,
            cipher_used=cipher_label,
            salt=salt_ktp,
            salt_text=salt_text,
            salt_ktp=salt_ktp,
            salt_doc=salt_doc,
            salt_video=salt_video,
        )

        if pdf_signed:
            database.save_pdf_signature(
                report_id=report_id,
                document_type=f"report_{report_id}_evidence_pdf",
                signer_id=user["id"],
                signer_username=user["username"],
                signature_bytes=pdf_sig_meta.get("signature_bytes") or b"",
                byte_range=pdf_sig_meta.get("byte_range") or "",
            )

        disp = disposition_service.get_report_disposition(report_id)
        ticket_code = disp.get("tracking_token", f"WBS-{report_id:05d}")
        total_time = text_time + ktp_time + doc_time + video_time
        total_mb = total_bytes / (1024 * 1024)
        speed_mb_s = (total_mb / total_time) if total_time > 0 else 0.0

        return {
            "report_id": report_id,
            "ticket_code": ticket_code,
            "cipher_used": cipher_label,
            "pdf_signed": pdf_signed,
            "message": "Laporan berhasil dikirim dan diamankan.",
            "benchmark": {
                "report_id": report_id,
                "ticket_code": ticket_code,
                "cipher": cipher_label,
                "text_time_ms": round(text_time * 1000, 3),
                "ktp_time_ms": round(ktp_time * 1000, 3),
                "doc_time_ms": round(doc_time * 1000, 3),
                "video_time_ms": round(video_time * 1000, 3),
                "total_time_s": round(total_time, 4),
                "total_bytes": total_bytes,
                "throughput_mb_s": round(speed_mb_s, 2),
            },
        }
    except HTTPException:
        for p in written_paths:
            try:
                if os.path.exists(p):
                    os.remove(p)
            except OSError:
                pass
        raise
    except RuntimeError:
        for p in written_paths:
            try:
                if os.path.exists(p):
                    os.remove(p)
            except OSError:
                pass
        logger.exception("Kesalahan konfigurasi kunci master saat menyimpan laporan")
        raise HTTPException(
            status_code=500, detail="Konfigurasi keamanan server belum siap. Hubungi administrator."
        )
    except Exception:
        for p in written_paths:
            try:
                if os.path.exists(p):
                    os.remove(p)
            except OSError:
                pass
        logger.exception("Gagal menyimpan laporan untuk user_id=%s", user["id"])
        raise HTTPException(
            status_code=500, detail="Terjadi kegagalan saat memproses dan menyimpan laporan."
        )


@router.get("/mine")
def list_my_reports(user: dict = Depends(require_pelapor)):
    reports = database.get_reports_by_user(user["id"])
    enriched = []
    for rep in reports:
        disp = disposition_service.get_report_disposition(rep["id"])
        enriched.append(
            {
                "id": rep["id"],
                "ticket_code": disp.get("tracking_token", f"WBS-{rep['id']:05d}"),
                "title": rep["title"],
                "cipher_used": rep["cipher_used"],
                "created_at": rep["created_at"],
                "disposition": disp,
            }
        )
    return {"reports": enriched}


@router.post("/{report_id}/supplements")
async def upload_supplemental_evidence(
    report_id: int,
    title: str = Form(...),
    file: UploadFile = File(...),
    user: dict = Depends(require_pelapor),
):
    """Pelapor mengunggah dokumen/gambar bukti tambahan terenkripsi (akses terbatas via Tugas 2)."""
    report = database.get_report_by_id(report_id, current_user_id=user["id"], is_investigator=False)
    if not report:
        raise HTTPException(
            status_code=404, detail="Laporan tidak ditemukan atau Anda bukan pemilik laporan ini."
        )

    title_clean = title.strip()
    if not title_clean or len(title_clean) > 200:
        raise HTTPException(status_code=400, detail="Judul dokumen tambahan wajib diisi (maks 200 karakter).")

    orig_name = _safe_filename(file.filename or "bukti_tambahan.pdf", "bukti_tambahan.pdf")
    lower = orig_name.lower()
    if lower.endswith(ALLOWED_KTP_EXTS):
        file_type = "image"
        raw_bytes = await read_upload_limited(file, MAX_KTP_BYTES, "Gambar Bukti Tambahan")
        validate_file_magic(raw_bytes, "ktp")
    elif lower.endswith(ALLOWED_DOC_EXTS):
        file_type = "pdf"
        raw_bytes = await read_upload_limited(file, MAX_PDF_BYTES, "Dokumen PDF Tambahan")
        validate_file_magic(raw_bytes, "pdf")
    else:
        raise HTTPException(
            status_code=400, detail="Dokumen bukti tambahan harus berformat JPG, PNG, atau PDF."
        )

    written_path: str | None = None
    try:
        os.makedirs(STORAGE_DIR, exist_ok=True)
        salt = os.urandom(16)
        dek = crypto_utils.get_report_key(salt, "AES")
        enc_bytes, _ = crypto_utils.encrypt_data(raw_bytes, "AES", dek)
        enc_filename = f"sup_{report_id}_{int(time.time() * 1000)}_{orig_name}.enc"
        written_path = os.path.join(STORAGE_DIR, enc_filename)
        with open(written_path, "wb") as f:
            f.write(enc_bytes)

        ev_id = database.create_supplemental_evidence(
            report_id=report_id,
            owner_id=user["id"],
            title=title_clean,
            filename=enc_filename,
            file_type=file_type,
            salt=salt,
        )
        return {
            "id": ev_id,
            "report_id": report_id,
            "title": title_clean,
            "file_type": file_type,
            "message": "Dokumen bukti tambahan berhasil diunggah dan diamankan.",
        }
    except HTTPException:
        if written_path and os.path.exists(written_path):
            try:
                os.remove(written_path)
            except OSError:
                pass
        raise
    except Exception:
        if written_path and os.path.exists(written_path):
            try:
                os.remove(written_path)
            except OSError:
                pass
        logger.exception("Gagal menyimpan bukti tambahan untuk report_id=%s", report_id)
        raise HTTPException(status_code=500, detail="Gagal menyimpan dokumen bukti tambahan.")


@router.get("/{report_id}/supplements")
def list_report_supplements(report_id: int, user: dict = Depends(get_current_user)):
    is_inv = user.get("role") == "investigator"
    report = database.get_report_by_id(report_id, current_user_id=user["id"], is_investigator=is_inv)
    if not report:
        raise HTTPException(status_code=404, detail="Laporan tidak ditemukan atau akses ditolak.")

    items = sharing_service.list_supplements_for_report(report_id, user["id"], user["role"])
    for item in items:
        claimed = get_claimed_supplement(user["id"], item["id"]) is not None
        item["is_claimed_in_session"] = claimed
        # Only expose pending peer requests to owner or an investigator who already unlocked this file
        if user["id"] != item["owner_id"] and not claimed:
            item["pending_peer_requests"] = []
    return {"supplements": items}
