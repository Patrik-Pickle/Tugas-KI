"""
backend/sharing_service.py
Service handling report access requests, out-of-band key wrapping (RSA-OAEP),
and share key claiming / envelope encryption for SecureReport Tugas 2.
"""

import os
import json
import base64
from backend.database import get_connection
from backend.asymmetric_utils import encrypt_key_with_rsa, decrypt_key_with_rsa
from backend import crypto_utils

def request_report_access(report_id: int, requester_id: int) -> tuple[bool, str]:
    """
    Submits an access request from a user (requester) to a report owner.
    Prevents duplicate pending or approved requests for the same report.
    """
    conn = get_connection()
    cursor = conn.cursor()
    
    # Get report owner and verify report existence
    cursor.execute("SELECT user_id FROM reports WHERE id = ?", (report_id,))
    report = cursor.fetchone()
    if not report:
        conn.close()
        return False, "Laporan tidak ditemukan."
    
    owner_id = report['user_id']
    if owner_id == requester_id:
        conn.close()
        return False, "Anda adalah pemilik laporan ini."
        
    # Check if a pending or approved request already exists
    cursor.execute("""
        SELECT id, status FROM access_requests 
        WHERE report_id = ? AND requester_id = ?
    """, (report_id, requester_id))
    existing = cursor.fetchone()
    
    if existing:
        if existing['status'] == 'approved':
            conn.close()
            return False, "Anda sudah memiliki akses yang disetujui untuk laporan ini."
        elif existing['status'] == 'pending':
            conn.close()
            return False, "Permintaan akses sedang menunggu persetujuan pemilik."
            
    try:
        cursor.execute("""
            INSERT INTO access_requests (report_id, requester_id, owner_id, status)
            VALUES (?, ?, ?, 'pending')
        """, (report_id, requester_id, owner_id))
        conn.commit()
        return True, "Permintaan akses berhasil dikirim ke pemilik laporan."
    except Exception as e:
        return False, f"Gagal mengirim permintaan: {str(e)}"
    finally:
        conn.close()

def get_incoming_access_requests(owner_id: int):
    """
    Retrieves incoming access requests for reports owned by the specified user.
    """
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT ar.id, ar.report_id, ar.status, ar.created_at, 
               u.username as requester_username,
               r.title as report_title_enc
        FROM access_requests ar
        JOIN users u ON ar.requester_id = u.id
        JOIN reports r ON ar.report_id = r.id
        WHERE ar.owner_id = ?
        ORDER BY ar.created_at DESC
    """, (owner_id,))
    rows = cursor.fetchall()
    conn.close()
    
    from backend.database import decrypt_report_title
    requests = []
    for row in rows:
        d = dict(row)
        d['report_title'] = decrypt_report_title(d['report_title_enc'])
        requests.append(d)
    return requests

def get_outgoing_access_requests(requester_id: int):
    """
    Retrieves access requests sent by the specified requester.
    """
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT ar.id, ar.report_id, ar.status, ar.created_at,
               u.username as owner_username,
               r.title as report_title_enc
        FROM access_requests ar
        JOIN users u ON ar.owner_id = u.id
        JOIN reports r ON ar.report_id = r.id
        WHERE ar.requester_id = ?
        ORDER BY ar.created_at DESC
    """, (requester_id,))
    rows = cursor.fetchall()
    conn.close()
    
    from backend.database import decrypt_report_title
    requests = []
    for row in rows:
        d = dict(row)
        d['report_title'] = decrypt_report_title(d['report_title_enc'])
        requests.append(d)
    return requests

STORAGE_DIR = os.path.join("storage", "encrypted_files")


def _component_plan(report: dict) -> dict:
    """
    Maps each encrypted component of a report to (cipher, salt).
    Reports from the multi-cipher form (DES text, AES KTP/PDF, RC4 video) have a
    composite cipher_used string; older single-cipher reports reuse one cipher/salt.
    """
    cipher_used = (report["cipher_used"] or "").upper()
    salt = report["salt"]
    if "/" in cipher_used:
        return {
            "text": ("DES", report["salt_text"] or salt),
            "ktp": ("AES", report["salt_ktp"] or salt),
            "doc": ("AES", report["salt_doc"] or salt),
            "video": ("RC4", report["salt_video"] or salt),
        }
    single = "AES" if "AES" in cipher_used else "DES" if "DES" in cipher_used else "RC4"
    return {k: (single, salt) for k in ("text", "ktp", "doc", "video")}


def _build_key_bundle(report: dict) -> bytes:
    """Derives the four component DEKs of a report and serializes them as a JSON bundle."""
    bundle = {"v": 1}
    for name, (cipher, salt) in _component_plan(report).items():
        key = crypto_utils.get_report_key(salt, cipher)
        bundle[name] = {"cipher": cipher, "key": key.hex()}
    return json.dumps(bundle).encode("utf-8")


def _issue_share_key(report_row, requester_pub_key: str) -> tuple[str, str]:
    """
    Envelope encryption: fresh Share Symmetric Key (32 bytes) wraps the report key bundle
    (AES-256-CBC + HMAC), and RSA-OAEP(SHA-256) wraps the share key for out-of-band delivery.
    Returns (wrapped_report_key_b64 to store, rsa_encrypted_share_key_b64 to hand over).
    """
    bundle_bytes = _build_key_bundle(report_row)
    share_symmetric_key = os.urandom(32)
    wrapped, _ = crypto_utils.encrypt_data(bundle_bytes, "AES", share_symmetric_key)
    wrapped_b64 = base64.b64encode(wrapped).decode("utf-8")
    token_b64 = encrypt_key_with_rsa(requester_pub_key, share_symmetric_key)
    return wrapped_b64, token_b64


def _load_request_for_owner(cursor, request_id: int, owner_id: int):
    cursor.execute("""
        SELECT ar.*, u.rsa_public_key AS requester_rsa_pub, r.cipher_used, r.salt,
               r.salt_text, r.salt_ktp, r.salt_doc, r.salt_video
        FROM access_requests ar
        JOIN users u ON ar.requester_id = u.id
        JOIN reports r ON ar.report_id = r.id
        WHERE ar.id = ? AND ar.owner_id = ?
    """, (request_id, owner_id))
    return cursor.fetchone()


def approve_access_request(request_id: int, owner_id: int) -> tuple[bool, str, str | None]:
    """
    Approves an access request using Envelope Encryption / Key Wrapping.
    1. Derives the report's component DEKs (text, KTP, PDF, video) as a key bundle.
    2. Generates a fresh random Share Symmetric Key (32 bytes) and wraps the bundle with it.
       The wrapped bundle is stored in access_requests.wrapped_report_key.
    3. Wraps the Share Symmetric Key with the requester's RSA public key (RSA-OAEP SHA-256)
       and returns it as a Base64 token for out-of-band delivery. The token is not stored.
    Returns (success, message, rsa_encrypted_share_key_b64_for_out_of_band).
    """
    conn = get_connection()
    cursor = conn.cursor()
    req = _load_request_for_owner(cursor, request_id, owner_id)

    if not req:
        conn.close()
        return False, "Permintaan akses tidak ditemukan atau Anda bukan pemilik laporan.", None
    if req['status'] == 'approved':
        conn.close()
        return False, "Permintaan ini sudah disetujui. Gunakan Terbitkan Ulang Kunci jika token hilang.", None
    if not req['requester_rsa_pub']:
        conn.close()
        return False, "Peminta tidak memiliki kunci publik RSA yang valid.", None

    try:
        wrapped_b64, token_b64 = _issue_share_key(req, req['requester_rsa_pub'])
        cursor.execute("""
            UPDATE access_requests SET status = 'approved', wrapped_report_key = ?
            WHERE id = ?
        """, (wrapped_b64, request_id))
        conn.commit()
        return True, "Akses disetujui. Kunci simetris telah dibungkus dengan kunci publik peminta.", token_b64
    except Exception as e:
        conn.rollback()
        return False, f"Gagal menyetujui akses: {str(e)}", None
    finally:
        conn.close()


def reissue_share_key(request_id: int, owner_id: int) -> tuple[bool, str, str | None]:
    """
    Rotates the share key of an already approved request. The previous token stops
    working because the stored wrapped key bundle is replaced.
    """
    conn = get_connection()
    cursor = conn.cursor()
    req = _load_request_for_owner(cursor, request_id, owner_id)
    if not req or req['status'] != 'approved':
        conn.close()
        return False, "Hanya permintaan yang berstatus approved yang dapat diterbitkan ulang.", None
    try:
        wrapped_b64, token_b64 = _issue_share_key(req, req['requester_rsa_pub'])
        cursor.execute(
            "UPDATE access_requests SET wrapped_report_key = ? WHERE id = ?",
            (wrapped_b64, request_id)
        )
        conn.commit()
        return True, "Kunci baru diterbitkan. Token lama tidak berlaku lagi.", token_b64
    except Exception as e:
        conn.rollback()
        return False, f"Gagal menerbitkan ulang kunci: {str(e)}", None
    finally:
        conn.close()


def reject_access_request(request_id: int, owner_id: int) -> tuple[bool, str]:
    """
    Rejects an incoming request, or revokes an approved one (the stored wrapped key is erased).
    """
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        UPDATE access_requests
        SET status = 'rejected', wrapped_report_key = NULL
        WHERE id = ? AND owner_id = ?
    """, (request_id, owner_id))
    changed = cursor.rowcount
    conn.commit()
    conn.close()
    if not changed:
        return False, "Permintaan akses tidak ditemukan."
    return True, "Permintaan akses ditolak atau dicabut."


def claim_shared_report(request_id: int, requester_id: int, requester_private_key_pem: str, rsa_encrypted_share_key_b64_input: str) -> tuple[bool, str, bytes | None]:
    """
    Claims an approved access request via the out-of-band workflow:
    1. Requester provides the Base64 RSA-encrypted share key received via WhatsApp/Email.
    2. The share key is decrypted with the requester's RSA private key (RSA-OAEP SHA-256).
    3. The stored wrapped key bundle is decrypted with the share key.
    Returns (success, message, key_bundle_bytes). Pass the bundle to open_shared_report().
    """
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT * FROM access_requests WHERE id = ? AND requester_id = ?",
        (request_id, requester_id)
    )
    req = cursor.fetchone()
    conn.close()

    if not req:
        return False, "Permintaan akses tidak ditemukan.", None
    if req['status'] != 'approved':
        return False, f"Permintaan belum disetujui (status: {req['status']}).", None

    wrapped_report_key_b64 = req['wrapped_report_key']
    if not wrapped_report_key_b64:
        return False, "Data kunci terbungkus tidak tersedia pada permintaan ini.", None
    if not rsa_encrypted_share_key_b64_input or not rsa_encrypted_share_key_b64_input.strip():
        return False, "Mohon tempelkan token kunci terenkripsi RSA yang diterima via WhatsApp atau Email.", None

    try:
        token = "".join(rsa_encrypted_share_key_b64_input.split())
        share_symmetric_key = decrypt_key_with_rsa(requester_private_key_pem, token)
        wrapped_ciphertext = base64.b64decode(wrapped_report_key_b64.encode('utf-8'))
        bundle_bytes, _ = crypto_utils.decrypt_data(wrapped_ciphertext, "AES", share_symmetric_key)
        return True, "Kunci laporan berhasil diklaim dan didekripsi.", bundle_bytes
    except Exception:
        return False, "Token tidak valid, bukan untuk akun ini, atau sudah diganti oleh pemilik laporan.", None


def open_shared_report(request_id: int, requester_id: int, key_bundle: bytes) -> tuple[bool, str, dict | None]:
    """
    Decrypts a shared report (narrative + KTP + PDF + video) with the claimed key bundle.
    Requires the request to still be approved for this requester.
    """
    from backend.database import get_report_by_id, decrypt_report_title

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT report_id, status FROM access_requests WHERE id = ? AND requester_id = ?",
        (request_id, requester_id)
    )
    req = cursor.fetchone()
    conn.close()
    if not req or req['status'] != 'approved':
        return False, "Akses tidak lagi berlaku untuk laporan ini.", None

    report = get_report_by_id(req['report_id'], is_investigator=True)
    if not report:
        return False, "Laporan tidak ditemukan.", None

    try:
        bundle = json.loads(key_bundle.decode("utf-8"))
        def dec(name, blob):
            part = bundle[name]
            data, _ = crypto_utils.decrypt_data(blob, part["cipher"], bytes.fromhex(part["key"]))
            return data

        data = {
            "title": report["title"],
            "reporter": report["reporter"],
            "created_at": report["created_at"],
            "chronology": dec("text", report["chronology_encrypted"]).decode("utf-8", errors="replace"),
            "files": {},
        }
        for name, col in (("ktp", "ktp_filename"), ("doc", "doc_filename"), ("video", "video_filename")):
            path = os.path.join(STORAGE_DIR, report[col])
            if not os.path.exists(path):
                return False, f"Berkas terenkripsi tidak ditemukan di server: {report[col]}", None
            with open(path, "rb") as f:
                enc = f.read()
            data["files"][name] = {
                "bytes": dec(name, enc),
                "filename": report[col].replace(".enc", ""),
            }
        return True, "Laporan berhasil didekripsi.", data
    except Exception as e:
        return False, f"Gagal mendekripsi laporan (integritas atau kunci tidak cocok): {str(e)}", None


def list_shareable_reports(user_id: int) -> list[dict]:
    """
    Reports owned by other users, with the caller's latest request status (or None).
    Only metadata is returned; no decrypted narrative or files.
    """
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        SELECT r.id, r.title, r.created_at, r.cipher_used, u.username AS owner_username
        FROM reports r JOIN users u ON r.user_id = u.id
        WHERE r.user_id != ?
        ORDER BY r.created_at DESC, r.id DESC
    """, (user_id,))
    rows = [dict(r) for r in cursor.fetchall()]
    cursor.execute("""
        SELECT report_id, status FROM access_requests
        WHERE requester_id = ? ORDER BY id ASC
    """, (user_id,))
    latest = {r['report_id']: r['status'] for r in cursor.fetchall()}
    conn.close()

    from backend.database import decrypt_report_title
    for d in rows:
        d['title'] = decrypt_report_title(d['title'])
        d['request_status'] = latest.get(d['id'])
    return rows