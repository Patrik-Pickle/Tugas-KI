import base64
import hashlib
import hmac
import logging
import os
import sqlite3
from backend.auth_utils import hash_password, verify_password

logger = logging.getLogger(__name__)

DB_NAME = "wbs_data.db"
_RSA_AT_REST_PREFIX = "ENCv1:"
_RSA_MASTER_WRAP_CACHE: dict[str, bytes] = {}


def _get_rsa_master_wrap_key() -> bytes:
    master = os.environ.get("WBS_MASTER_KEY")
    if not master:
        raise RuntimeError("Environment variable WBS_MASTER_KEY belum di-set.")
    cached = _RSA_MASTER_WRAP_CACHE.get(master)
    if cached is not None:
        return cached
    derived = hashlib.pbkdf2_hmac(
        "sha256",
        master.encode("utf-8"),
        b"SecureReport-RSA-MasterWrap-v1",
        100000,
        dklen=32,
    )
    _RSA_MASTER_WRAP_CACHE.clear()
    _RSA_MASTER_WRAP_CACHE[master] = derived
    return derived


def encrypt_private_key_at_rest(priv_pem: str) -> str:
    """Encrypts a PEM private key with AES-256-CBC + HMAC-SHA256 using a per-key salted HKDF key."""
    if not priv_pem:
        return priv_pem
    if priv_pem.startswith(_RSA_AT_REST_PREFIX):
        return priv_pem
    from backend import crypto_utils

    master_wrap = _get_rsa_master_wrap_key()
    salt = os.urandom(16)
    per_key = hmac.new(master_wrap, b"rsa-priv:" + salt, hashlib.sha256).digest()
    ct, _ = crypto_utils.encrypt_data(priv_pem.encode("utf-8"), "AES", per_key)
    return _RSA_AT_REST_PREFIX + base64.b64encode(salt + ct).decode("ascii")


def decrypt_private_key_at_rest(stored_value: str | None) -> tuple[str | None, bool]:
    """
    Returns (plaintext_pem, was_legacy_plaintext).
    Supports transparent reading of legacy plaintext PEM rows so they can be migrated in-place.
    """
    if not stored_value:
        return stored_value, False
    if not stored_value.startswith(_RSA_AT_REST_PREFIX):
        return stored_value, True
    from backend import crypto_utils

    raw = base64.b64decode(stored_value[len(_RSA_AT_REST_PREFIX):].encode("ascii"))
    if len(raw) <= 16:
        raise ValueError("Format kunci privat terenkripsi tidak valid.")
    salt, ct = raw[:16], raw[16:]
    master_wrap = _get_rsa_master_wrap_key()
    per_key = hmac.new(master_wrap, b"rsa-priv:" + salt, hashlib.sha256).digest()
    pt, _ = crypto_utils.decrypt_data(ct, "AES", per_key)
    return pt.decode("utf-8"), False


def _maybe_encrypt_priv_for_storage(priv_pem: str) -> str:
    if os.environ.get("WBS_MASTER_KEY"):
        return encrypt_private_key_at_rest(priv_pem)
    logger.warning("WBS_MASTER_KEY belum di-set; kunci privat RSA disimpan tanpa enkripsi at-rest.")
    return priv_pem


def get_connection():
    conn = sqlite3.connect(DB_NAME, timeout=15.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA busy_timeout = 15000")
    return conn

def init_db():
    conn = get_connection()
    cursor = conn.cursor()
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'pelapor',
            rsa_public_key TEXT,
            rsa_private_key_encrypted TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
    ''')
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS access_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            report_id INTEGER NOT NULL,
            requester_id INTEGER NOT NULL,
            owner_id INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            wrapped_report_key TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (report_id) REFERENCES reports (id),
            FOREIGN KEY (requester_id) REFERENCES users (id),
            FOREIGN KEY (owner_id) REFERENCES users (id)
        )
    ''')
    
    cursor.execute('''
        CREATE TABLE IF NOT EXISTS reports (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            chronology_encrypted BLOB NOT NULL,
            ktp_filename TEXT NOT NULL,
            doc_filename TEXT NOT NULL,
            video_filename TEXT NOT NULL,
            cipher_used TEXT NOT NULL,
            salt BLOB NOT NULL,
            salt_text BLOB,
            salt_ktp BLOB,
            salt_doc BLOB,
            salt_video BLOB,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users (id)
        )
    ''')

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS pdf_signatures (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            report_id INTEGER,
            document_type TEXT NOT NULL,
            signer_id INTEGER NOT NULL,
            signer_username TEXT NOT NULL,
            signature_bytes BLOB NOT NULL,
            byte_range TEXT NOT NULL,
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (report_id) REFERENCES reports (id),
            FOREIGN KEY (signer_id) REFERENCES users (id)
        )
    ''')

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS supplemental_evidences (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            report_id INTEGER NOT NULL,
            owner_id INTEGER NOT NULL,
            title TEXT NOT NULL,
            filename TEXT NOT NULL,
            file_type TEXT NOT NULL,
            salt BLOB NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (report_id) REFERENCES reports (id),
            FOREIGN KEY (owner_id) REFERENCES users (id)
        )
    ''')

    cursor.execute('''
        CREATE TABLE IF NOT EXISTS supplemental_access_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            evidence_id INTEGER NOT NULL,
            requester_id INTEGER NOT NULL,
            owner_id INTEGER NOT NULL,
            approved_by_id INTEGER,
            status TEXT NOT NULL DEFAULT 'pending',
            wrapped_evidence_key TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (evidence_id) REFERENCES supplemental_evidences (id),
            FOREIGN KEY (requester_id) REFERENCES users (id),
            FOREIGN KEY (owner_id) REFERENCES users (id),
            FOREIGN KEY (approved_by_id) REFERENCES users (id)
        )
    ''')

    # Safe column migrations for pre-existing databases
    cursor.execute("PRAGMA table_info(users)")
    user_cols = {row["name"] for row in cursor.fetchall()}
    if "rsa_public_key" not in user_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN rsa_public_key TEXT")
    if "rsa_private_key_encrypted" not in user_cols:
        cursor.execute("ALTER TABLE users ADD COLUMN rsa_private_key_encrypted TEXT")

    cursor.execute("PRAGMA table_info(reports)")
    report_cols = {row["name"] for row in cursor.fetchall()}
    for col in ("salt", "salt_text", "salt_ktp", "salt_doc", "salt_video"):
        if col not in report_cols:
            cursor.execute(f"ALTER TABLE reports ADD COLUMN {col} BLOB")

    conn.commit()
    
    try:
        seeded_investigators = [
            ("admin_investigator", os.environ.get("WBS_ADMIN_PASSWORD") or "AdminWBS2026!"),
            ("investigator_2", os.environ.get("WBS_INVESTIGATOR2_PASSWORD") or "Investigator2WBS2026!"),
        ]
        for inv_username, inv_pwd in seeded_investigators:
            cursor.execute("SELECT * FROM users WHERE username = ?", (inv_username,))
            inv_user = cursor.fetchone()
            if not inv_user:
                inv_pass_hash = hash_password(inv_pwd)
                from backend.asymmetric_utils import generate_rsa_keypair
                pub_pem, priv_pem = generate_rsa_keypair()
                stored_priv = _maybe_encrypt_priv_for_storage(priv_pem)
                cursor.execute(
                    "INSERT INTO users (username, password_hash, role, rsa_public_key, rsa_private_key_encrypted) VALUES (?, ?, ?, ?, ?)",
                    (inv_username, inv_pass_hash, "investigator", pub_pem, stored_priv)
                )
                conn.commit()
                logger.info("Akun investigator default dibuat: %s", inv_username)
            elif not inv_user['rsa_public_key'] or not inv_user['rsa_private_key_encrypted']:
                from backend.asymmetric_utils import generate_rsa_keypair
                pub_pem, priv_pem = generate_rsa_keypair()
                stored_priv = _maybe_encrypt_priv_for_storage(priv_pem)
                cursor.execute(
                    "UPDATE users SET rsa_public_key = ?, rsa_private_key_encrypted = ? WHERE username = ?",
                    (pub_pem, stored_priv, inv_username)
                )
                conn.commit()
                logger.info("RSA Keypair ditambahkan untuk %s.", inv_username)

        # Transparent migration: encrypt any legacy plaintext PEM private keys at rest
        if os.environ.get("WBS_MASTER_KEY"):
            cursor.execute(
                "SELECT id, rsa_private_key_encrypted FROM users WHERE rsa_private_key_encrypted IS NOT NULL"
            )
            migrated = 0
            for row in cursor.fetchall():
                raw_priv = row["rsa_private_key_encrypted"]
                if raw_priv and not raw_priv.startswith(_RSA_AT_REST_PREFIX):
                    enc_priv = encrypt_private_key_at_rest(raw_priv)
                    cursor.execute(
                        "UPDATE users SET rsa_private_key_encrypted = ? WHERE id = ?",
                        (enc_priv, row["id"]),
                    )
                    migrated += 1
            if migrated:
                conn.commit()
                logger.info("Migrasi enkripsi at-rest selesai untuk %d kunci privat RSA.", migrated)
    finally:
        conn.close()

# Fungsi Authentication

def register_user(username, password, role="pelapor"):
    conn = get_connection()
    cursor = conn.cursor()
    
    hashed_pwd = hash_password(password)
    
    # Generate RSA keypair for the new user (Tugas 2)
    from backend.asymmetric_utils import generate_rsa_keypair
    pub_pem, priv_pem = generate_rsa_keypair()
    stored_priv = _maybe_encrypt_priv_for_storage(priv_pem)
    
    try:
        cursor.execute(
            "INSERT INTO users (username, password_hash, role, rsa_public_key, rsa_private_key_encrypted) VALUES (?, ?, ?, ?, ?)",
            (username, hashed_pwd, role, pub_pem, stored_priv)
        )
        conn.commit()
        return True, "Registrasi berhasil!"
    except sqlite3.IntegrityError:
        return False, "Username sudah digunakan!"
    finally:
        conn.close()

def _hydrate_user_row(row_dict: dict) -> dict:
    """Ensures user has an RSA keypair and decrypts rsa_private_key_encrypted transparently."""
    if not row_dict.get("rsa_public_key") or not row_dict.get("rsa_private_key_encrypted"):
        from backend.asymmetric_utils import generate_rsa_keypair
        pub_pem, priv_pem = generate_rsa_keypair()
        stored_priv = _maybe_encrypt_priv_for_storage(priv_pem)
        conn_fix = get_connection()
        try:
            conn_fix.execute(
                "UPDATE users SET rsa_public_key = ?, rsa_private_key_encrypted = ? WHERE id = ?",
                (pub_pem, stored_priv, row_dict["id"]),
            )
            conn_fix.commit()
        finally:
            conn_fix.close()
        row_dict["rsa_public_key"] = pub_pem
        row_dict["rsa_private_key_encrypted"] = priv_pem
        return row_dict

    priv_pem, was_legacy = decrypt_private_key_at_rest(row_dict["rsa_private_key_encrypted"])
    if was_legacy and priv_pem and os.environ.get("WBS_MASTER_KEY"):
        enc_priv = encrypt_private_key_at_rest(priv_pem)
        conn_mig = get_connection()
        try:
            conn_mig.execute(
                "UPDATE users SET rsa_private_key_encrypted = ? WHERE id = ?",
                (enc_priv, row_dict["id"]),
            )
            conn_mig.commit()
        finally:
            conn_mig.close()
    row_dict["rsa_private_key_encrypted"] = priv_pem
    return row_dict

def authenticate_user(username, password):
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE username = ?", (username,))
        user = cursor.fetchone()
    finally:
        conn.close()
    
    if user and verify_password(user['password_hash'], password):
        hydrated = _hydrate_user_row(dict(user))
        return {
            "id": hydrated['id'],
            "username": hydrated['username'],
            "role": hydrated['role'],
            "rsa_public_key": hydrated['rsa_public_key'],
            "rsa_private_key_encrypted": hydrated['rsa_private_key_encrypted']
        }
    return None

# Fungsi Report Management

def create_report(user_id, title, chronology_encrypted, ktp_filename, doc_filename, video_filename, cipher_used, salt, salt_text=None, salt_ktp=None, salt_doc=None, salt_video=None):
    conn = get_connection()
    cursor = conn.cursor()
    
    # Enkripsi metadata judul (title) menggunakan AES untuk perlindungan privasi GDPR / UU PDP No. 27/2022
    from backend import crypto_utils
    title_salt = os.urandom(16)
    title_key = crypto_utils.get_report_key(title_salt, "AES")
    enc_title, _ = crypto_utils.encrypt_data(title.encode("utf-8"), "AES", title_key)
    
    import base64
    enc_title_b64 = base64.b64encode(title_salt + enc_title).decode('utf-8')

    # Jika salt spesifik komponen tidak diberikan, gunakan salt utama
    s_text = salt_text if salt_text is not None else salt
    s_ktp = salt_ktp if salt_ktp is not None else salt
    s_doc = salt_doc if salt_doc is not None else salt
    s_video = salt_video if salt_video is not None else salt

    cursor.execute('''
        INSERT INTO reports (
            user_id, title, chronology_encrypted, 
            ktp_filename, doc_filename, video_filename, cipher_used, salt,
            salt_text, salt_ktp, salt_doc, salt_video
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ''', (user_id, enc_title_b64, chronology_encrypted, ktp_filename, doc_filename, video_filename, cipher_used, salt, s_text, s_ktp, s_doc, s_video))
    
    report_id = cursor.lastrowid
    conn.commit()
    conn.close()
    return report_id

def decrypt_report_title(title_field):
    if not title_field:
        return "Untitled Report"
    try:
        import base64
        from backend import crypto_utils
        raw = base64.b64decode(title_field.encode('utf-8'))
        if len(raw) <= 16:
            return title_field # fallback jika plain lama
        title_salt = raw[:16]
        enc_data = raw[16:]
        title_key = crypto_utils.get_report_key(title_salt, "AES")
        dec_bytes, _ = crypto_utils.decrypt_data(enc_data, "AES", title_key)
        return dec_bytes.decode('utf-8')
    except Exception:
        return title_field # fallback jika bukan format terenkripsi

def get_reports_by_user(user_id):
    conn = get_connection()
    cursor = conn.cursor()
    
    cursor.execute('''
        SELECT id, title, cipher_used, created_at 
        FROM reports 
        WHERE user_id = ? 
        ORDER BY created_at DESC
    ''', (user_id,))
    
    rows = cursor.fetchall()
    conn.close()
    
    # Decrypt title for each row
    reports = []
    for r in rows:
        d = dict(r)
        d['title'] = decrypt_report_title(d['title'])
        reports.append(d)
    return reports

def get_all_reports():
    conn = get_connection()
    cursor = conn.cursor()
    
    cursor.execute('''
        SELECT r.id, r.title, r.cipher_used, r.created_at, u.username as reporter
        FROM reports r
        JOIN users u ON r.user_id = u.id
        ORDER BY r.created_at DESC
    ''')
    
    rows = cursor.fetchall()
    conn.close()
    
    reports = []
    for r in rows:
        d = dict(r)
        d['title'] = decrypt_report_title(d['title'])
        reports.append(d)
    return reports

def get_report_by_id(report_id, current_user_id=None, is_investigator=False):
    conn = get_connection()
    cursor = conn.cursor()
    
    if is_investigator:
        cursor.execute('''
            SELECT r.*, u.username as reporter
            FROM reports r
            JOIN users u ON r.user_id = u.id
            WHERE r.id = ?
        ''', (report_id,))
    else:
        cursor.execute('''
            SELECT r.*, u.username as reporter
            FROM reports r
            JOIN users u ON r.user_id = u.id
            WHERE r.id = ? AND r.user_id = ?
        ''', (report_id, current_user_id))
        
    row = cursor.fetchone()
    conn.close()
    
    if row:
        d = dict(row)
        d['title'] = decrypt_report_title(d['title'])
        # Fallback jika kolom salt spesifik belum ada (database lama sebelum migrasi)
        if 'salt_text' not in d or d['salt_text'] is None:
            d['salt_text'] = d['salt']
        if 'salt_ktp' not in d or d['salt_ktp'] is None:
            d['salt_ktp'] = d['salt']
        if 'salt_doc' not in d or d['salt_doc'] is None:
            d['salt_doc'] = d['salt']
        if 'salt_video' not in d or d['salt_video'] is None:
            d['salt_video'] = d['salt']
        return d
    return None


def get_user_by_id(user_id: int):
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE id = ?", (user_id,))
        row = cursor.fetchone()
    finally:
        conn.close()
    if not row:
        return None
    return _hydrate_user_row(dict(row))


def get_user_by_username(username: str):
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute("SELECT * FROM users WHERE username = ?", (username,))
        row = cursor.fetchone()
    finally:
        conn.close()
    if not row:
        return None
    return _hydrate_user_row(dict(row))


def list_users_public():
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            "SELECT id, username, role, rsa_public_key, created_at FROM users ORDER BY username ASC"
        )
        rows = [dict(r) for r in cursor.fetchall()]
    finally:
        conn.close()
    return rows


def save_pdf_signature(
    report_id: int | None,
    document_type: str,
    signer_id: int,
    signer_username: str,
    signature_bytes: bytes,
    byte_range: str,
) -> int:
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO pdf_signatures (
                report_id, document_type, signer_id, signer_username, signature_bytes, byte_range
            ) VALUES (?, ?, ?, ?, ?, ?)
            """,
            (report_id, document_type, signer_id, signer_username, signature_bytes, byte_range),
        )
        sig_id = cursor.lastrowid
        conn.commit()
        return sig_id
    finally:
        conn.close()


def get_pdf_signatures(signer_id: int | None = None, report_id: int | None = None):
    conn = get_connection()
    try:
        cursor = conn.cursor()
        clauses = []
        params = []
        if signer_id is not None:
            clauses.append("signer_id = ?")
            params.append(signer_id)
        if report_id is not None:
            clauses.append("report_id = ?")
            params.append(report_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        cursor.execute(
            f"""
            SELECT id, report_id, document_type, signer_id, signer_username,
                   hex(substr(signature_bytes, 1, 16)) as signature_preview,
                   byte_range, timestamp
            FROM pdf_signatures
            {where}
            ORDER BY timestamp DESC, id DESC
            """,
            params,
        )
        rows = [dict(r) for r in cursor.fetchall()]
        return rows
    finally:
        conn.close()


def create_supplemental_evidence(
    report_id: int,
    owner_id: int,
    title: str,
    filename: str,
    file_type: str,
    salt: bytes,
) -> int:
    from backend import crypto_utils

    title_salt = os.urandom(16)
    title_key = crypto_utils.get_report_key(title_salt, "AES")
    enc_title, _ = crypto_utils.encrypt_data(title.encode("utf-8"), "AES", title_key)
    enc_title_b64 = base64.b64encode(title_salt + enc_title).decode("utf-8")

    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            INSERT INTO supplemental_evidences (report_id, owner_id, title, filename, file_type, salt)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (report_id, owner_id, enc_title_b64, filename, file_type, salt),
        )
        ev_id = cursor.lastrowid
        conn.commit()
        return ev_id
    finally:
        conn.close()


def get_supplemental_evidence_by_id(evidence_id: int):
    conn = get_connection()
    try:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT se.*, u.username AS owner_username
            FROM supplemental_evidences se
            JOIN users u ON se.owner_id = u.id
            WHERE se.id = ?
            """,
            (evidence_id,),
        )
        row = cursor.fetchone()
    finally:
        conn.close()
    if not row:
        return None
    d = dict(row)
    d["title"] = decrypt_report_title(d["title"])
    return d


if __name__ == "__main__":
    init_db()