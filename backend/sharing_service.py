"""
backend/sharing_service.py
Service handling report access requests, out-of-band key wrapping (RSA-OAEP),
and share key claiming / envelope encryption for SecureReport Tugas 2.
"""

import os
import re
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
    try:
        cursor = conn.cursor()
        
        # Get report owner and verify report existence
        cursor.execute("SELECT user_id FROM reports WHERE id = ?", (report_id,))
        report = cursor.fetchone()
        if not report:
            return False, "Laporan tidak ditemukan."
        
        owner_id = report['user_id']
        if owner_id == requester_id:
            return False, "Anda adalah pemilik laporan ini."
            
        # Check if any active (pending or approved) request already exists
        cursor.execute("""
            SELECT id, status FROM access_requests 
            WHERE report_id = ? AND requester_id = ? AND status IN ('pending', 'approved')
            ORDER BY id DESC
            LIMIT 1
        """, (report_id, requester_id))
        existing = cursor.fetchone()
        
        if existing:
            if existing['status'] == 'approved':
                return False, "Anda sudah memiliki akses yang disetujui untuk laporan ini."
            elif existing['status'] == 'pending':
                return False, "Permintaan akses sedang menunggu persetujuan pemilik."
                
        cursor.execute("""
            INSERT INTO access_requests (report_id, requester_id, owner_id, status)
            VALUES (?, ?, ?, 'pending')
        """, (report_id, requester_id, owner_id))
        conn.commit()
        return True, "Permintaan akses berhasil dikirim ke pemilik laporan."
    except Exception:
        conn.rollback()
        return False, "Gagal mengirim permintaan akses."
    finally:
        conn.close()

def get_incoming_access_requests(owner_id: int):
    """
    Retrieves incoming access requests for reports owned by the specified user.
    """
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT ar.id, ar.report_id, ar.status, ar.created_at, 
                   u.username as requester_username,
                   r.title as report_title_enc
            FROM access_requests ar
            JOIN users u ON ar.requester_id = u.id
            JOIN reports r ON ar.report_id = r.id
            WHERE ar.owner_id = ?
            ORDER BY ar.created_at DESC, ar.id DESC
        """, (owner_id,))
        rows = cursor.fetchall()
    finally:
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
    Masks owner identity and hides report title until the owner approves access.
    """
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("""
            SELECT ar.id, ar.report_id, ar.status, ar.created_at,
                   u.username as owner_username,
                   r.title as report_title_enc
            FROM access_requests ar
            JOIN users u ON ar.owner_id = u.id
            JOIN reports r ON ar.report_id = r.id
            WHERE ar.requester_id = ?
            ORDER BY ar.created_at DESC, ar.id DESC
        """, (requester_id,))
        rows = cursor.fetchall()
    finally:
        conn.close()
    
    from backend.database import decrypt_report_title
    from backend.api.security import mask_username
    requests = []
    for row in rows:
        d = dict(row)
        if d['status'] == 'approved':
            d['report_title'] = decrypt_report_title(d['report_title_enc'])
        else:
            d['owner_username'] = mask_username(d['owner_username'])
            d['report_title'] = "Laporan Terlindungi (Menunggu Persetujuan Pemilik)"
        d.pop('report_title_enc', None)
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
        if not salt:
            raise ValueError("Format laporan lawas tidak mendukung berbagi akses.")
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
        return False, "Permintaan ini sudah disetujui. Gunakan Buat Kode Baru jika kode akses hilang.", None
    if req['status'] != 'pending':
        conn.close()
        return False, f"Permintaan dengan status '{req['status']}' tidak dapat disetujui. Peminta harus mengajukan ulang.", None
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
        return True, "Akses disetujui. Kode akses khusus untuk peminta telah diterbitkan.", token_b64
    except ValueError as e:
        conn.rollback()
        return False, str(e), None
    except Exception:
        conn.rollback()
        return False, "Gagal menyetujui permintaan akses.", None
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
        return True, "Kode akses baru diterbitkan. Kode lama tidak berlaku lagi.", token_b64
    except ValueError as e:
        conn.rollback()
        return False, str(e), None
    except Exception:
        conn.rollback()
        return False, "Gagal menerbitkan ulang kode akses.", None
    finally:
        conn.close()


def reject_access_request(request_id: int, owner_id: int) -> tuple[bool, str]:
    """
    Rejects an incoming request, or revokes an approved one (the stored wrapped key is erased).
    """
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("""
            UPDATE access_requests
            SET status = 'rejected', wrapped_report_key = NULL
            WHERE id = ? AND owner_id = ?
        """, (request_id, owner_id))
        changed = cursor.rowcount
        conn.commit()
    finally:
        conn.close()
    if not changed:
        return False, "Permintaan akses tidak ditemukan."
    return True, "Permintaan akses ditolak atau dicabut."


_B64_TOKEN_RE = re.compile(r"[A-Za-z0-9+/=]{128,}")


def _extract_rsa_token_b64(raw_input: str) -> str:
    """
    Extracts the Base64 RSA-OAEP token cleanly whether the user pasted the raw token
    (possibly line-wrapped) or copied the entire WhatsApp/Email share message bubble.
    """
    collapsed = "".join(raw_input.split())
    if re.fullmatch(r"[A-Za-z0-9+/=]+", collapsed):
        return collapsed

    # Check paragraphs separated by blank lines from bottom up (WA/Email puts token after header)
    for block in reversed(re.split(r"\r?\n\s*\r?\n", raw_input.strip())):
        cand = "".join(block.split())
        if len(cand) >= 128 and re.fullmatch(r"[A-Za-z0-9+/=]+", cand):
            return cand

    # Fallback: longest Base64-like token substring in the pasted text
    matches = _B64_TOKEN_RE.findall(raw_input)
    if matches:
        return max(matches, key=len)
    return collapsed


def claim_shared_report(request_id: int, requester_id: int, requester_private_key_pem: str, rsa_encrypted_share_key_b64_input: str) -> tuple[bool, str, bytes | None]:
    """
    Claims an approved access request via the out-of-band workflow:
    1. Requester provides the Base64 RSA-encrypted share key received via WhatsApp/Email.
    2. The share key is decrypted with the requester's RSA private key (RSA-OAEP SHA-256).
    3. The stored wrapped key bundle is decrypted with the share key.
    Returns (success, message, key_bundle_bytes). Pass the bundle to open_shared_report().
    """
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT * FROM access_requests WHERE id = ? AND requester_id = ?",
            (request_id, requester_id)
        )
        req = cursor.fetchone()
    finally:
        conn.close()

    if not req:
        return False, "Permintaan akses tidak ditemukan.", None
    if req['status'] != 'approved':
        return False, f"Permintaan belum disetujui (status: {req['status']}).", None

    wrapped_report_key_b64 = req['wrapped_report_key']
    if not wrapped_report_key_b64:
        return False, "Data kunci terbungkus tidak tersedia pada permintaan ini.", None
    if not rsa_encrypted_share_key_b64_input or not rsa_encrypted_share_key_b64_input.strip():
        return False, "Mohon tempelkan kode akses yang diterima via WhatsApp atau Email.", None

    try:
        token = _extract_rsa_token_b64(rsa_encrypted_share_key_b64_input)
        share_symmetric_key = decrypt_key_with_rsa(requester_private_key_pem, token)
        wrapped_ciphertext = base64.b64decode(wrapped_report_key_b64.encode('utf-8'))
        bundle_bytes, _ = crypto_utils.decrypt_data(wrapped_ciphertext, "AES", share_symmetric_key)
        return True, "Kunci laporan berhasil diklaim dan didekripsi.", bundle_bytes
    except Exception:
        return False, "Kode akses tidak valid, bukan untuk akun ini, atau sudah diganti oleh pemilik laporan.", None


def _verify_approved_request_and_report(request_id: int, requester_id: int):
    from backend.database import get_report_by_id

    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT report_id, status FROM access_requests WHERE id = ? AND requester_id = ?",
            (request_id, requester_id)
        )
        req = cursor.fetchone()
    finally:
        conn.close()
    if not req or req['status'] != 'approved':
        return None, "Akses tidak lagi berlaku untuk laporan ini."

    report = get_report_by_id(req['report_id'], is_investigator=True)
    if not report:
        return None, "Laporan tidak ditemukan."
    return report, None


def open_shared_report_summary(request_id: int, requester_id: int, key_bundle: bytes) -> tuple[bool, str, dict | None]:
    """
    Decrypts ONLY the shared report narrative and returns file metadata without
    decrypting large media attachments (KTP/PDF/Video are decrypted lazily per file).
    """
    report, err = _verify_approved_request_and_report(request_id, requester_id)
    if err or not report:
        return False, err or "Akses ditolak.", None

    try:
        bundle = json.loads(key_bundle.decode("utf-8"))
        text_part = bundle["text"]
        chrono_bytes, _ = crypto_utils.decrypt_data(
            report["chronology_encrypted"],
            text_part["cipher"],
            bytes.fromhex(text_part["key"]),
        )
        files_meta = {}
        for name, col in (("ktp", "ktp_filename"), ("doc", "doc_filename"), ("video", "video_filename")):
            path = os.path.join(STORAGE_DIR, report[col])
            files_meta[name] = {
                "filename": report[col][:-4] if report[col].endswith(".enc") else report[col],
                "size_bytes": os.path.getsize(path) if os.path.isfile(path) else 0,
            }
        data = {
            "title": report["title"],
            "reporter": report["reporter"],
            "created_at": report["created_at"],
            "chronology": chrono_bytes.decode("utf-8", errors="replace"),
            "files": files_meta,
        }
        return True, "Laporan berhasil dibuka.", data
    except Exception:
        return False, "Gagal membuka laporan (integritas atau kunci tidak cocok).", None


def open_shared_report_file(
    request_id: int,
    requester_id: int,
    key_bundle: bytes,
    file_type: str,
) -> tuple[bool, str, dict | None]:
    """
    Decrypts ONLY a single requested attachment ('ktp', 'doc', or 'video') from a shared report.
    """
    col_map = {"ktp": "ktp_filename", "doc": "doc_filename", "video": "video_filename"}
    if file_type not in col_map:
        return False, "Tipe berkas tidak valid.", None

    report, err = _verify_approved_request_and_report(request_id, requester_id)
    if err or not report:
        return False, err or "Akses ditolak.", None

    col = col_map[file_type]
    path = os.path.join(STORAGE_DIR, report[col])
    if not os.path.isfile(path):
        return False, "Berkas terenkripsi tidak ditemukan di server.", None

    try:
        bundle = json.loads(key_bundle.decode("utf-8"))
        part = bundle[file_type]
        with open(path, "rb") as f:
            enc = f.read()
        dec_bytes, _ = crypto_utils.decrypt_data(enc, part["cipher"], bytes.fromhex(part["key"]))
        orig_name = report[col][:-4] if report[col].endswith(".enc") else report[col]
        return True, "Berkas berhasil didekripsi.", {"bytes": dec_bytes, "filename": orig_name}
    except Exception:
        return False, "Gagal membuka berkas (integritas atau kunci tidak cocok).", None


def open_shared_report(request_id: int, requester_id: int, key_bundle: bytes) -> tuple[bool, str, dict | None]:
    """
    Decrypts a shared report (narrative + KTP + PDF + video) with the claimed key bundle.
    Requires the request to still be approved for this requester.
    """
    report, err = _verify_approved_request_and_report(request_id, requester_id)
    if err or not report:
        return False, err or "Akses ditolak.", None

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
                return False, "Berkas terenkripsi tidak ditemukan di server.", None
            with open(path, "rb") as f:
                enc = f.read()
            data["files"][name] = {
                "bytes": dec(name, enc),
                "filename": report[col][:-4] if report[col].endswith(".enc") else report[col],
            }
        return True, "Laporan berhasil didekripsi.", data
    except Exception:
        return False, "Gagal mendekripsi laporan (integritas atau kunci tidak cocok).", None


def list_shareable_reports(user_id: int) -> list[dict]:
    """
    Reports owned by other users, with the caller's latest request status (or None).
    Option B privacy: masks owner_username and hides decrypted title until access is approved.
    """
    conn = get_connection()
    try:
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
    finally:
        conn.close()

    from backend.database import decrypt_report_title
    from backend.api.security import mask_username
    for d in rows:
        req_status = latest.get(d['id'])
        d['request_status'] = req_status
        d['owner_username'] = mask_username(d['owner_username'])
        if req_status == 'approved':
            d['title'] = decrypt_report_title(d['title'])
        else:
            d['title'] = "Laporan Terlindungi (Memerlukan Izin Pemilik)"
    return rows


# ---------------------------------------------------------------------------
# Supplemental Evidence Sharing (Tim 2 Investigator <-> Pelapor, Tugas 2)
# ---------------------------------------------------------------------------

def list_supplements_for_report(report_id: int, viewer_id: int, viewer_role: str) -> list[dict]:
    """
    Lists supplemental evidences attached to a report along with the viewer's own
    access request status and any pending teammate requests (for forwarding).
    """
    from backend.database import decrypt_report_title

    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT se.id, se.report_id, se.owner_id, se.title, se.filename, se.file_type,
                   se.created_at, u.username AS owner_username
            FROM supplemental_evidences se
            JOIN users u ON se.owner_id = u.id
            WHERE se.report_id = ?
            ORDER BY se.created_at DESC, se.id DESC
            """,
            (report_id,),
        )
        evidences = [dict(r) for r in cursor.fetchall()]

        if not evidences:
            return []

        ev_ids = [e["id"] for e in evidences]
        placeholders = ",".join("?" for _ in ev_ids)

        cursor.execute(
            f"""
            SELECT sar.id, sar.evidence_id, sar.requester_id, sar.status, sar.created_at,
                   u.username AS requester_username,
                   ap.username AS approved_by_username
            FROM supplemental_access_requests sar
            JOIN users u ON sar.requester_id = u.id
            LEFT JOIN users ap ON sar.approved_by_id = ap.id
            WHERE sar.evidence_id IN ({placeholders})
            ORDER BY sar.id ASC
            """,
            ev_ids,
        )
        all_reqs = [dict(r) for r in cursor.fetchall()]
    finally:
        conn.close()

    by_ev: dict[int, list[dict]] = {}
    for req in all_reqs:
        by_ev.setdefault(req["evidence_id"], []).append(req)

    result = []
    for ev in evidences:
        ev["title"] = decrypt_report_title(ev["title"])
        orig_name = ev["filename"][:-4] if ev["filename"].endswith(".enc") else ev["filename"]
        ev["original_filename"] = orig_name
        reqs = by_ev.get(ev["id"], [])

        # Latest request for this viewer
        my_reqs = [r for r in reqs if r["requester_id"] == viewer_id]
        latest_mine = my_reqs[-1] if my_reqs else None
        ev["my_request_id"] = latest_mine["id"] if latest_mine else None
        ev["my_request_status"] = latest_mine["status"] if latest_mine else None
        ev["approved_by_username"] = latest_mine["approved_by_username"] if latest_mine else None

        # Pending requests from other investigators (for owner or authorized teammate forwarding)
        ev["pending_peer_requests"] = [
            {
                "id": r["id"],
                "requester_id": r["requester_id"],
                "requester_username": r["requester_username"],
                "created_at": r["created_at"],
            }
            for r in reqs
            if r["status"] == "pending" and r["requester_id"] != viewer_id
        ]
        ev["approved_peers"] = [
            {
                "id": r["id"],
                "requester_id": r["requester_id"],
                "requester_username": r["requester_username"],
                "approved_by_username": r["approved_by_username"],
            }
            for r in reqs
            if r["status"] == "approved"
        ]
        result.append(ev)
    return result


def request_supplement_access(evidence_id: int, requester_id: int) -> tuple[bool, str, int | None]:
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT id, owner_id FROM supplemental_evidences WHERE id = ?", (evidence_id,))
        ev = cursor.fetchone()
        if not ev:
            return False, "Dokumen tambahan tidak ditemukan.", None
        if ev["owner_id"] == requester_id:
            return False, "Anda adalah pemilik dokumen ini.", None

        cursor.execute(
            """
            SELECT id, status FROM supplemental_access_requests
            WHERE evidence_id = ? AND requester_id = ? AND status IN ('pending', 'approved')
            ORDER BY id DESC LIMIT 1
            """,
            (evidence_id, requester_id),
        )
        existing = cursor.fetchone()
        if existing:
            if existing["status"] == "approved":
                return False, "Anda sudah memiliki izin akses yang disetujui untuk dokumen ini.", existing["id"]
            return False, "Permintaan akses Anda sedang menunggu persetujuan.", existing["id"]

        cursor.execute(
            """
            INSERT INTO supplemental_access_requests (evidence_id, requester_id, owner_id, status)
            VALUES (?, ?, ?, 'pending')
            """,
            (evidence_id, requester_id, ev["owner_id"]),
        )
        req_id = cursor.lastrowid
        conn.commit()
        return True, "Permintaan akses dokumen tambahan berhasil diajukan.", req_id
    except Exception:
        conn.rollback()
        return False, "Gagal mengajukan permintaan akses dokumen tambahan.", None
    finally:
        conn.close()


def get_incoming_supplement_requests(owner_id: int) -> list[dict]:
    from backend.database import decrypt_report_title

    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT sar.id, sar.evidence_id, sar.status, sar.created_at,
                   se.report_id, se.title AS evidence_title_enc, se.file_type,
                   r.title AS report_title_enc,
                   u.username AS requester_username,
                   u.role AS requester_role,
                   ap.username AS approved_by_username
            FROM supplemental_access_requests sar
            JOIN supplemental_evidences se ON sar.evidence_id = se.id
            JOIN reports r ON se.report_id = r.id
            JOIN users u ON sar.requester_id = u.id
            LEFT JOIN users ap ON sar.approved_by_id = ap.id
            WHERE sar.owner_id = ?
            ORDER BY sar.created_at DESC, sar.id DESC
            """,
            (owner_id,),
        )
        rows = [dict(r) for r in cursor.fetchall()]
    finally:
        conn.close()

    for d in rows:
        d["evidence_title"] = decrypt_report_title(d.pop("evidence_title_enc"))
        d["report_title"] = decrypt_report_title(d.pop("report_title_enc"))
    return rows


def get_supplement_request_meta(request_id: int) -> dict | None:
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT sar.*, se.salt, se.filename, se.file_type, se.report_id,
                   u.rsa_public_key AS requester_rsa_pub,
                   u.username AS requester_username
            FROM supplemental_access_requests sar
            JOIN supplemental_evidences se ON sar.evidence_id = se.id
            JOIN users u ON sar.requester_id = u.id
            WHERE sar.id = ?
            """,
            (request_id,),
        )
        row = cursor.fetchone()
    finally:
        conn.close()
    return dict(row) if row else None


def _wrap_supplement_dek(dek_bytes: bytes, requester_pub_pem: str) -> tuple[str, str]:
    share_symmetric_key = os.urandom(32)
    wrapped, _ = crypto_utils.encrypt_data(dek_bytes, "AES", share_symmetric_key)
    wrapped_b64 = base64.b64encode(wrapped).decode("utf-8")
    token_b64 = encrypt_key_with_rsa(requester_pub_pem, share_symmetric_key)
    return wrapped_b64, token_b64


def approve_supplement_request(
    request_id: int,
    approver_id: int,
    delegated_key_bytes: bytes | None = None,
) -> tuple[bool, str, str | None]:
    """
    Approves a pending supplemental evidence request.
    - Pelapor owner derives DEK from evidence salt + WBS_MASTER_KEY.
    - An authorized teammate investigator who already claimed the DEK can also forward/approve
      using their claimed `delegated_key_bytes`.
    """
    req = get_supplement_request_meta(request_id)
    if not req:
        return False, "Permintaan akses dokumen tambahan tidak ditemukan.", None
    if req["status"] == "approved":
        return False, "Permintaan ini sudah disetujui. Gunakan Buat Kode Baru jika kode hilang.", None
    if req["status"] != "pending":
        return False, f"Permintaan dengan status '{req['status']}' tidak dapat disetujui.", None
    if not req["requester_rsa_pub"]:
        return False, "Peminta belum memiliki kunci publik RSA yang valid.", None

    is_owner = approver_id == req["owner_id"]
    if is_owner:
        dek_bytes = crypto_utils.get_report_key(req["salt"], "AES")
    elif delegated_key_bytes is not None:
        dek_bytes = delegated_key_bytes
    else:
        return False, "Anda tidak memiliki izin atau belum membuka dokumen tambahan ini untuk meneruskan akses.", None

    conn = get_connection()
    try:
        wrapped_b64, token_b64 = _wrap_supplement_dek(dek_bytes, req["requester_rsa_pub"])
        conn.execute(
            """
            UPDATE supplemental_access_requests
            SET status = 'approved', wrapped_evidence_key = ?, approved_by_id = ?
            WHERE id = ?
            """,
            (wrapped_b64, approver_id, request_id),
        )
        conn.commit()
        return True, "Akses dokumen tambahan disetujui. Kode akses khusus untuk peminta telah diterbitkan.", token_b64
    except Exception:
        conn.rollback()
        return False, "Gagal menyetujui permintaan akses dokumen tambahan.", None
    finally:
        conn.close()


def reissue_supplement_key(
    request_id: int,
    approver_id: int,
    delegated_key_bytes: bytes | None = None,
) -> tuple[bool, str, str | None]:
    req = get_supplement_request_meta(request_id)
    if not req or req["status"] != "approved":
        return False, "Hanya permintaan berstatus disetujui yang dapat dibuatkan kode baru.", None

    is_owner = approver_id == req["owner_id"]
    if is_owner:
        dek_bytes = crypto_utils.get_report_key(req["salt"], "AES")
    elif delegated_key_bytes is not None:
        dek_bytes = delegated_key_bytes
    else:
        return False, "Anda tidak berwenang menerbitkan ulang kode akses ini.", None

    conn = get_connection()
    try:
        wrapped_b64, token_b64 = _wrap_supplement_dek(dek_bytes, req["requester_rsa_pub"])
        conn.execute(
            "UPDATE supplemental_access_requests SET wrapped_evidence_key = ?, approved_by_id = ? WHERE id = ?",
            (wrapped_b64, approver_id, request_id),
        )
        conn.commit()
        return True, "Kode akses baru diterbitkan. Kode lama tidak berlaku lagi.", token_b64
    except Exception:
        conn.rollback()
        return False, "Gagal menerbitkan ulang kode akses.", None
    finally:
        conn.close()


def reject_supplement_request(request_id: int, actor_id: int) -> tuple[bool, str]:
    req = get_supplement_request_meta(request_id)
    if not req:
        return False, "Permintaan akses tidak ditemukan."
    if actor_id != req["owner_id"] and actor_id != req.get("approved_by_id"):
        return False, "Anda tidak berwenang menolak atau mencabut permintaan akses ini."

    conn = get_connection()
    try:
        conn.execute(
            """
            UPDATE supplemental_access_requests
            SET status = 'rejected', wrapped_evidence_key = NULL
            WHERE id = ?
            """,
            (request_id,),
        )
        conn.commit()
    finally:
        conn.close()
    return True, "Akses dokumen tambahan ditolak atau dicabut."


def claim_supplement_access(
    request_id: int,
    requester_id: int,
    requester_private_key_pem: str,
    token_input: str,
) -> tuple[bool, str, int | None, bytes | None]:
    req = get_supplement_request_meta(request_id)
    if not req or req["requester_id"] != requester_id:
        return False, "Permintaan akses dokumen tambahan tidak ditemukan.", None, None
    if req["status"] != "approved":
        return False, f"Permintaan belum disetujui (status: {req['status']}).", None, None
    if not req.get("wrapped_evidence_key"):
        return False, "Data kunci terbungkus tidak tersedia.", None, None
    if not token_input or not token_input.strip():
        return False, "Mohon tempelkan kode akses yang diterima via WhatsApp atau Email.", None, None

    try:
        token = _extract_rsa_token_b64(token_input)
        share_symmetric_key = decrypt_key_with_rsa(requester_private_key_pem, token)
        wrapped_ct = base64.b64decode(req["wrapped_evidence_key"].encode("utf-8"))
        dek_bytes, _ = crypto_utils.decrypt_data(wrapped_ct, "AES", share_symmetric_key)
        return True, "Dokumen tambahan berhasil dibuka.", req["evidence_id"], dek_bytes
    except Exception:
        return False, "Kode akses tidak valid, bukan untuk akun ini, atau sudah diganti.", None, None


def open_supplement_file(
    request_id: int,
    requester_id: int,
    dek_bytes: bytes,
) -> tuple[bool, str, dict | None]:
    req = get_supplement_request_meta(request_id)
    if not req or req["requester_id"] != requester_id or req["status"] != "approved":
        return False, "Akses dokumen tambahan tidak lagi berlaku.", None

    path = os.path.join(STORAGE_DIR, req["filename"])
    if not os.path.isfile(path):
        return False, "Berkas dokumen tambahan tidak ditemukan di server.", None

    try:
        with open(path, "rb") as f:
            enc = f.read()
        dec_bytes, _ = crypto_utils.decrypt_data(enc, "AES", dek_bytes)
        orig_name = req["filename"][:-4] if req["filename"].endswith(".enc") else req["filename"]
        return True, "OK", {"bytes": dec_bytes, "filename": orig_name, "file_type": req["file_type"]}
    except Exception:
        return False, "Gagal membuka dokumen tambahan (integritas atau kunci tidak cocok).", None