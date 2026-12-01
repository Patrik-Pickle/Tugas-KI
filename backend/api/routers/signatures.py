import hashlib
import logging
import os
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

from backend import crypto_utils, database, pdf_signer
from backend.api.deps import get_current_user
from backend.api.security import (
    MAX_PDF_BYTES,
    read_upload_limited,
    sanitize_header_filename,
    validate_file_magic,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/signatures", tags=["PDF Digital Signature (Tugas 3)"])

STORAGE_DIR = os.path.join("storage", "encrypted_files")


def _load_report_pdf_bytes(report_id: int, user: dict) -> tuple[bytes, str]:
    is_inv = user.get("role") == "investigator"
    report = database.get_report_by_id(
        report_id, current_user_id=user["id"], is_investigator=is_inv
    )
    if not report:
        raise HTTPException(
            status_code=404, detail="Laporan tidak ditemukan atau Anda tidak memiliki akses."
        )

    doc_filename = report["doc_filename"]
    file_path = os.path.join(STORAGE_DIR, doc_filename)
    if not os.path.exists(file_path):
        raise HTTPException(status_code=404, detail="Berkas PDF laporan tidak ditemukan di server.")

    cipher_used = (report.get("cipher_used") or "").upper()
    if "/" in cipher_used:
        cipher = "AES"
        salt = report.get("salt_doc") or report.get("salt")
    else:
        cipher = "AES" if "AES" in cipher_used else "DES" if "DES" in cipher_used else "RC4"
        salt = report.get("salt")

    if not salt:
        raise HTTPException(
            status_code=422,
            detail="Format berkas laporan lawas tidak kompatibel dengan skema keamanan terbaru.",
        )

    try:
        key = crypto_utils.get_report_key(salt, cipher)
        with open(file_path, "rb") as f:
            enc_bytes = f.read()
        dec_bytes, _ = crypto_utils.decrypt_data(enc_bytes, cipher, key)
    except Exception:
        logger.exception("Gagal mendekripsi PDF laporan %s", report_id)
        raise HTTPException(
            status_code=422, detail="Berkas PDF laporan gagal dibuka atau integritas tidak valid."
        )
    orig_name = doc_filename[:-4] if doc_filename.endswith(".enc") else doc_filename
    return dec_bytes, orig_name


@router.post("/sign")
async def sign_pdf(
    pdf_file: UploadFile | None = File(default=None),
    report_id: int | None = Form(default=None),
    reason: str = Form(default="Verifikasi Keaslian Dokumen Bukti SecureReport"),
    location: str = Form(default="SecureReport System"),
    user: dict = Depends(get_current_user),
):
    priv_pem = user.get("rsa_private_key_encrypted")
    if not priv_pem:
        raise HTTPException(
            status_code=400, detail="Akun Anda belum memiliki kredensial penandatanganan digital."
        )

    if pdf_file is not None:
        pdf_bytes = await read_upload_limited(pdf_file, MAX_PDF_BYTES, "Dokumen PDF")
        orig_name = sanitize_header_filename(pdf_file.filename, fallback="dokumen.pdf")
        doc_type = orig_name
    elif report_id is not None:
        pdf_bytes, orig_name = _load_report_pdf_bytes(report_id, user)
        orig_name = sanitize_header_filename(orig_name, fallback=f"report_{report_id}.pdf")
        doc_type = f"report_{report_id}_doc"
    else:
        raise HTTPException(
            status_code=400,
            detail="Harap unggah file PDF atau pilih ID laporan untuk ditandatangani.",
        )

    validate_file_magic(pdf_bytes, "pdf")

    clean_reason = (reason or "").strip()[:200] or "Verifikasi Keaslian Dokumen Bukti SecureReport"
    clean_location = (location or "").strip()[:120] or "SecureReport System"

    try:
        signed_bytes = pdf_signer.sign_pdf_document(
            pdf_bytes=pdf_bytes,
            private_key_pem=priv_pem,
            signer_name=user["username"],
            reason=clean_reason,
            location=clean_location,
        )
    except Exception:
        logger.exception("Gagal menandatangani PDF untuk user=%s", user["username"])
        raise HTTPException(
            status_code=422, detail="Gagal menandatangani dokumen PDF. Pastikan berkas PDF tidak rusak."
        )

    meta = pdf_signer.extract_pdf_signature_metadata(signed_bytes)
    sig_id = database.save_pdf_signature(
        report_id=report_id,
        document_type=doc_type,
        signer_id=user["id"],
        signer_username=user["username"],
        signature_bytes=meta.get("signature_bytes") or b"",
        byte_range=meta.get("byte_range") or "",
    )

    stem = orig_name[:-4] if orig_name.lower().endswith(".pdf") else orig_name
    signed_name = sanitize_header_filename(f"{stem}_signed.pdf", fallback="dokumen_signed.pdf")
    sha256_hex = hashlib.sha256(signed_bytes).hexdigest()

    return Response(
        content=signed_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="{signed_name}"',
            "X-Signature-Id": str(sig_id),
            "X-Signer-Name": sanitize_header_filename(user["username"], fallback="signer"),
            "X-Byte-Range": meta.get("byte_range", ""),
            "X-Signing-Time": meta.get("signing_time", ""),
            "X-Document-SHA256": sha256_hex,
            "X-Signed-Filename": signed_name,
            "Cache-Control": "no-store",
        },
    )


@router.post("/verify")
async def verify_pdf(
    pdf_file: UploadFile = File(...),
    signer_username: str | None = Form(default=None),
    public_key_pem: str | None = Form(default=None),
    _: dict = Depends(get_current_user),
):
    pdf_bytes = await read_upload_limited(pdf_file, MAX_PDF_BYTES, "Dokumen PDF")
    validate_file_magic(pdf_bytes, "pdf")

    meta = pdf_signer.extract_pdf_signature_metadata(pdf_bytes)
    if not meta.get("has_signature"):
        return {
            "has_signature": False,
            "is_valid": False,
            "integrity_intact": False,
            "signature_valid": False,
            "signer_name": "",
            "signing_time": "",
            "reason": "",
            "byte_range": "",
            "resolved_signer": "",
            "document_sha256": hashlib.sha256(pdf_bytes).hexdigest(),
            "message": "Tidak ditemukan tanda tangan digital pada dokumen PDF ini.",
        }

    pub_pem_to_use = (public_key_pem or "").strip()
    resolved_signer = (signer_username or "").strip() or (meta.get("signer_name") or "").strip()

    if not pub_pem_to_use:
        if not resolved_signer:
            raise HTTPException(
                status_code=400,
                detail="Nama penanda tangan tidak terdeteksi. Pilih akun penanda tangan terlebih dahulu.",
            )
        signer_user = database.get_user_by_username(resolved_signer)
        if not signer_user or not signer_user.get("rsa_public_key"):
            return {
                "has_signature": True,
                "is_valid": False,
                "integrity_intact": False,
                "signature_valid": False,
                "signer_name": meta.get("signer_name", ""),
                "signing_time": meta.get("signing_time", ""),
                "reason": meta.get("reason", ""),
                "byte_range": meta.get("byte_range", ""),
                "resolved_signer": resolved_signer,
                "document_sha256": hashlib.sha256(pdf_bytes).hexdigest(),
                "message": "Tanda tangan tidak dapat diverifikasi dengan akun penanda tangan yang dipilih.",
            }
        pub_pem_to_use = signer_user["rsa_public_key"]

    result = pdf_signer.verify_pdf_signature(pdf_bytes, pub_pem_to_use)
    result["has_signature"] = True
    result["resolved_signer"] = resolved_signer or "Verifikasi Manual"
    result["document_sha256"] = hashlib.sha256(pdf_bytes).hexdigest()
    return result


@router.get("/logs")
def list_signature_logs(user: dict = Depends(get_current_user)):
    if user.get("role") == "investigator":
        logs = database.get_pdf_signatures()
    else:
        logs = database.get_pdf_signatures(signer_id=user["id"])
    return {"logs": logs}
