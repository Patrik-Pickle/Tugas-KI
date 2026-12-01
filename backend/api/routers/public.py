import csv
import hashlib
import os

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from backend import csprng_utils, database, disposition_service, pdf_signer
from backend.api.security import (
    MAX_PDF_BYTES,
    rate_limit,
    read_upload_limited,
    validate_file_magic,
)

router = APIRouter(prefix="/api/public", tags=["Public"])


@router.get("/track/{ticket_code}", dependencies=[Depends(rate_limit("public_track", max_requests=20, window_seconds=60))])
def track_report(ticket_code: str):
    code = ticket_code.strip().upper()
    if not code:
        raise HTTPException(status_code=400, detail="Kode tiket wajib diisi.")

    # Validasi format CSPRNG atau format legacy WBS-00001
    is_csprng = csprng_utils.validate_ticket_format(code)
    result = disposition_service.find_report_for_tracking(code)
    if not result:
        hint = (
            " Pastikan format kode tiket benar (contoh: WBS-XXXX-XXXX-XXXX)."
            if not is_csprng
            else ""
        )
        raise HTTPException(
            status_code=404,
            detail=f"Laporan dengan kode tiket '{code}' tidak ditemukan.{hint}",
        )
    return {
        "ticket_code": result.get("ticket_code") or code,
        "cipher_used": result.get("cipher_used", ""),
        "created_at": result.get("created_at", ""),
        "status": result.get("status", disposition_service.STATUS_PENDING),
        "notes": result.get("notes", ""),
        "decision_number": result.get("decision_number", ""),
        "verdict_category": result.get("verdict_category", ""),
        "updated_at": result.get("updated_at", ""),
    }


@router.get("/benchmark")
def get_benchmark_summary():
    csv_path = "benchmark_results.csv"
    rows = []
    if os.path.exists(csv_path):
        try:
            with open(csv_path, "r", encoding="utf-8") as f:
                reader = csv.DictReader(f)
                for row in reader:
                    rows.append(row)
        except Exception:
            rows = []
    return {
        "available": len(rows) > 0,
        "rows": rows,
        "highlights": [
            {
                "cipher": "AES-128-CBC + HMAC",
                "role": "Scan KTP, Dokumen PDF, Metadata Judul",
                "badge": "NIST Standard (Direkomendasikan)",
                "throughput": "322–487 MB/s",
                "video_10mb_sec": "0.031 s",
                "security_note": "Enkripsi blok 128-bit dengan IV acak unik per berkas dan verifikasi integritas HMAC-SHA256.",
            },
            {
                "cipher": "DES-64-CBC + HMAC",
                "role": "Kronologi Teks Narasi",
                "badge": "Komparasi Akademis 64-bit",
                "throughput": "27–29 MB/s",
                "video_10mb_sec": "0.370 s",
                "security_note": "Algoritma klasik 56-bit efektif dipertahankan khusus untuk data teks kecil & studi komparasi.",
            },
            {
                "cipher": "RC4 Stream + HMAC",
                "role": "Rekaman Video Bukti (MP4)",
                "badge": "High-Throughput Stream",
                "throughput": "187–403 MB/s",
                "video_10mb_sec": "0.034 s",
                "security_note": "Stream cipher berkecepatan tinggi dengan salt PBKDF2 unik per video untuk isolasi keystream.",
            },
        ],
    }


@router.post("/verify-pdf", dependencies=[Depends(rate_limit("public_verify_pdf", max_requests=15, window_seconds=60))])
async def public_verify_pdf(
    pdf_file: UploadFile = File(...),
    public_key_pem: str | None = Form(default=None),
):
    """Universal PDF Signature Verifier untuk publik & auditor eksternal (Tugas 3)."""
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
    signer_name = (meta.get("signer_name") or "").strip()
    if not pub_pem_to_use:
        signer_user = database.get_user_by_username(signer_name) if signer_name else None
        if not signer_user or not signer_user.get("rsa_public_key"):
            return {
                "has_signature": True,
                "is_valid": False,
                "integrity_intact": False,
                "signature_valid": False,
                "signer_name": signer_name,
                "signing_time": meta.get("signing_time", ""),
                "reason": meta.get("reason", ""),
                "byte_range": meta.get("byte_range", ""),
                "resolved_signer": signer_name,
                "document_sha256": hashlib.sha256(pdf_bytes).hexdigest(),
                "message": "Tanda tangan tidak dapat diverifikasi dengan kunci yang terdaftar di sistem.",
            }
        pub_pem_to_use = signer_user["rsa_public_key"]

    result = pdf_signer.verify_pdf_signature(pdf_bytes, pub_pem_to_use)
    result["has_signature"] = True
    result["resolved_signer"] = signer_name or "Verifikasi Manual"
    result["document_sha256"] = hashlib.sha256(pdf_bytes).hexdigest()
    return result
