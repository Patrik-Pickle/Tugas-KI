# SecureReport — Aplikasi Pengaduan Aman dengan Enkripsi Simetris, Berbagi Data Asimetris, & Tanda Tangan Elektronik PDF

Aplikasi web untuk **Tugas Mata Kuliah Keamanan Informasi**.

- **Tugas 1** — penyimpanan data pelapor yang dilindungi AES, DES, dan RC4 beserta evaluasi perbandingannya.
- **Tugas 2** — pengembangan skenario yang sama agar pengguna dapat **berbagi data privat** satu sama lain melalui pertukaran kunci simetris yang dibungkus RSA secara *out-of-band*.
- **Tugas 3** — **tanda tangan elektronik PDF** (standar ISO 32000-1 / PKCS#7 Detached + sertifikat X.509) untuk menjamin keaslian (*non-repudiation*) dan keutuhan dokumen bukti maupun surat putusan, yang dapat diverifikasi di dalam aplikasi maupun pembaca PDF pihak ketiga.

## Skenario

**Sistem pengaduan / whistleblowing.** Pelapor menyimpan data yang berisiko tinggi jika bocor: identitas diri, kronologi kejadian, dokumen bukti, dan video bukti. Kebocoran dapat membahayakan keselamatan pelapor, sehingga seluruh data dienkripsi sebelum disimpan dan hanya dapat dibuka oleh pihak yang berwenang.

Aktor:
- **Pelapor** — membuat laporan (opsional langsung menandatangani PDF bukti), memantau status, menyetujui/menolak permintaan akses ke laporannya (Tugas 2), serta mengesahkan & memverifikasi dokumen PDF (Tugas 3).
- **Investigator** — meninjau laporan masuk, memverifikasi keaslian PDF bukti, memberi disposisi/putusan, dan mengesahkan surat putusan PDF resmi.
- **Pengguna peminta** (Tugas 2) — pengguna lain yang meminta akses ke laporan milik pelapor melalui kode akses terenkripsi RSA.
- **Publik / Auditor eksternal** — melacak status aduan memakai nomor tiket CSPRNG dan memverifikasi keaslian PDF bertanda tangan tanpa perlu login.

### Klasifikasi data privat (UU No. 27 Tahun 2022 tentang PDP)

| Data | Contoh | Perlindungan |
| :--- | :--- | :--- |
| Data pribadi | Kronologi, identitas pelapor | DES-CBC + HMAC |
| Pindaian identitas | Scan KTP (JPG/PNG) | AES-128-CBC + HMAC |
| Dokumen perkantoran | Lampiran bukti (PDF) | AES-128-CBC + HMAC (+ opsional PKCS#7 RSA-2048) |
| Video | Rekaman bukti (MP4) | RC4 + HMAC |
| Metadata | Judul laporan | AES-128-CBC + HMAC |
| Kredensial kriptografi | Kunci privat RSA tiap akun | AES-256-CBC + HMAC (`ENCv1:` at-rest di SQLite) |

---

## Tugas 1 — Penyimpanan Terenkripsi

### Arsitektur kriptografi

| Cipher | Mode | Kunci | IV | Dipakai untuk |
| :--- | :--- | :--- | :--- | :--- |
| **AES** | CBC (PKCS7) | 128-bit | 16 byte acak | Scan KTP, PDF, judul |
| **DES** | CBC (PKCS7) | 64-bit (56-bit efektif) | 8 byte acak | Kronologi teks |
| **RC4** | Stream cipher | 128-bit | — | Video |

- **Integritas:** setiap payload memakai **Encrypt-then-MAC** (HMAC-SHA256, 32 byte di akhir payload). Dekripsi menolak data yang diubah atau kunci yang salah sebelum cipher dijalankan. ECB tidak dipakai.
- **Manajemen kunci:** kunci data (DEK) diturunkan dengan **PBKDF2-HMAC-SHA256** (100.000 iterasi) dari `WBS_MASTER_KEY` (environment variable server) dan **salt acak 16 byte unik per komponen** (teks, KTP, dokumen, video). Kunci tidak disimpan di database; hanya salt-nya.
- **Autentikasi & sesi:** kata sandi disimpan sebagai PBKDF2-HMAC-SHA256 dengan salt acak 16 byte. Sesi login memakai JWT HS256 di dalam cookie `HttpOnly` + `SameSite=Lax` (dengan revokasi `jti` saat logout). Pelapor hanya dapat mengambil laporannya sendiri (query dibatasi `user_id`); investigator dapat membuka semua laporan.
- **Kode tiket:** token pelacakan dibangkitkan dengan CSPRNG (`secrets`), format `WBS-XXXX-XXXX-XXXX`.

### Hasil benchmark (`benchmark_results.csv`, `benchmark_charts.png`)

Pengukuran: median 7 kali pengulangan setelah warm-up, `time.perf_counter`, termasuk biaya HMAC, dengan verifikasi hasil dekripsi identik dengan data asli (kolom *Integritas*).

| Cipher | Throughput enkripsi | Waktu enkripsi video 10 MB |
| :--- | :--- | :--- |
| AES-CBC | 322–487 MB/s | 0,031 s |
| RC4 | 187–403 MB/s | 0,034 s |
| DES-CBC | 27–29 MB/s | 0,370 s |

Interpretasi untuk skenario ini:
- DES sekitar **10–15× lebih lambat** dan kuncinya 56-bit sehingga dapat dipatahkan secara brute-force. DES hanya dipertahankan untuk perbandingan akademis dan dipakai pada data kecil (teks) agar biaya waktunya tidak terasa.
- RC4 cepat tetapi tidak memiliki IV (keamanan bergantung pada kunci unik per berkas) dan sudah dilarang untuk TLS (RFC 7465). Dalam pengukuran ini **AES tidak kalah cepat dari RC4**, sehingga untuk sistem sungguhan AES layak dipakai di semua jenis data.
- Untuk data kecil (teks, KTP) selisih waktu tidak terasa oleh pengguna; selisih baru berarti pada video.

---

## Tugas 2 — Berbagi Data Privat

### Alur

```text
Peminta (B)                         Sistem                          Pemilik (A)
    |  1. minta akses laporan #n      |                                 |
    +-------------------------------->|  status = pending               |
    |                                 |<--------------------------------+ 2. setujui
    |                                 |  a. buat share key acak 32 byte |
    |                                 |  b. bungkus bundel 4 kunci      |
    |                                 |     komponen laporan dengan     |
    |                                 |     share key (AES-CBC + HMAC)  |
    |                                 |     -> disimpan di database     |
    |                                 |  c. bungkus share key dengan    |
    |                                 |     RSA public key B (OAEP)     |
    |                                 +-------------------------------->| token Base64
    |<--------------- 3. A mengirim token via WhatsApp / email ---------+ (di luar aplikasi)
    |  4. tempel token; dekripsi      |                                 |
    |     dengan RSA private key B    |                                 |
    |  5. share key -> buka bundel    |                                 |
    |     -> dekripsi teks, KTP,      |                                 |
    |        PDF, dan video (per tab) |                                 |
```

Pada langkah 2c, token hanya ditampilkan satu kali kepada pemilik dan **tidak disimpan** di database. Pemilik diberi tombol salin cepat serta tautan langsung untuk mengirim via WhatsApp atau email. Di sisi peminta, parser token mendukung tempel langsung baik token mentah maupun satu pesan penuh dari WhatsApp/email.

Setelah disetujui, pemilik dapat:
- **Buat Kode Baru (Reissue)**: membuat share key baru dan mengganti kunci terbungkus. Token lama serta sesi klaim aktif langsung dibatalkan.
- **Cabut Akses**: kunci terbungkus dihapus dari database (`NULL`), sesi klaim aktif dibersihkan, dan status menjadi `rejected`.

Untuk menjaga anonimitas pelapor, daftar laporan di menu **Minta Akses** menyamarkan username pemilik (mis. `p***r`) dan menyembunyikan judul laporan sampai pemilik menyetujui permintaan.

### Komponen

| Komponen | Berkas | Fungsi |
| :--- | :--- | :--- |
| Kunci RSA | `backend/asymmetric_utils.py` | Membangkitkan pasangan RSA-2048 (otomatis saat registrasi); enkripsi/dekripsi kunci dengan RSA-OAEP (SHA-256) |
| Layanan berbagi | `backend/sharing_service.py` | `request_report_access`, `approve_access_request`, `reissue_share_key`, `reject_access_request`, `claim_shared_report`, `open_shared_report_summary`, `open_shared_report_file`, `list_shareable_reports` |
| REST API berbagi | `backend/api/routers/sharing.py` | Endpoint `/api/sharing/*` termasuk streaming berkas per komponen (`/files/{ktp\|doc\|video}`) dan penutupan sesi klaim |
| Tabel | `backend/database.py` | `users` (`rsa_public_key`, `rsa_private_key_encrypted` terenkripsi `ENCv1:`) dan `access_requests` (`status`, `wrapped_report_key`) |
| UI berbagi | `frontend/src/pages/pelapor/` | Tiga halaman di Portal Pelapor: `RequestAccessTab.tsx` (Minta Akses), `IncomingRequestsTab.tsx` (Permintaan Masuk), `OutgoingClaimTab.tsx` (Klaim & Buka Laporan) |

### Justifikasi pilihan desain

| Pilihan | Alasan |
| :--- | :--- |
| **Envelope encryption** (DEK dibungkus share key) | Berkas besar (video) tidak perlu dienkripsi ulang per penerima; hanya kunci kecil yang dibungkus. Setiap permintaan memiliki share key sendiri, sehingga akses satu peminta bisa dicabut tanpa memengaruhi yang lain. |
| **Share key acak 256-bit** (`os.urandom`) dibangkitkan oleh pemilik | Sesuai ketentuan tugas (penerima permintaan membangkitkan kunci simetris) dan tidak dapat ditebak/diturunkan dari data lain. |
| **RSA-2048 + OAEP-SHA256** untuk mengirim share key | Token aman dikirim lewat kanal tidak tepercaya (WhatsApp/email): hanya pemegang private key peminta yang bisa membukanya. OAEP tahan terhadap serangan padding oracle. |
| **Token tidak disimpan** di database | Kebocoran database tidak membuka share key; yang tersimpan hanya DEK yang sudah terbungkus. |
| **Enkripsi at-rest kunci privat RSA** (`ENCv1:`) | Kunci privat RSA di kolom `rsa_private_key_encrypted` dienkripsi memakai AES-256-CBC + HMAC-SHA256 dengan kunci turunan `WBS_MASTER_KEY` dan salt acak 16 byte per akun. |
| **Persetujuan hanya oleh pemilik** | Query `approve`/`reject` dibatasi `owner_id` dan status `pending`; satu permintaan aktif per pasangan (laporan, peminta); pemilik tidak bisa meminta aksesnya sendiri. |
| **Distribusi di luar aplikasi** | Memisahkan kanal data (aplikasi) dan kanal kunci (WhatsApp/email) sehingga kompromi satu kanal saja tidak cukup. |

---

## Tugas 3 — Tanda Tangan Elektronik PDF

### Alur & Standar Teknis

```text
Dokumen PDF Asli + RSA-2048 Private Key Akun
    |
    +--> 1. Bangun sertifikat X.509 v3 (self-signed on-the-fly, CN=<username>)
    +--> 2. Tambah PDF Incremental Update via pypdf:
    |       /Catalog -> /AcroForm -> /Fields -> /FT /Sig + /Type /Sig + xref/XRef Stream
    +--> 3. Hitung /ByteRange sesuai ISO 32000-1 (persis di luar '<' dan '>')
    +--> 4. Buat Detached CMS / PKCS#7 SignedData (SHA-256, mode Binary, tanpa double-hash)
    +--> 5. Sisipkan DER hex ke /Contents <...> secara in-place (offset xref tetap 100% valid)
    v
PDF Bertanda Tangan (/SubFilter /adbe.pkcs7.detached)
    +--> Dapat diverifikasi di SecureReport (Portal & Verifikasi Publik)
    +--> Dapat diverifikasi di pihak ketiga (Adobe Acrobat Reader, Foxit, OpenSSL CMS)
```

- **Integrasi di seluruh alur:**
  - **Auto-sign bukti pelapor:** saat pelapor mengirim laporan, dokumen PDF bukti dapat otomatis ditandatangani (toggle aktif secara default) sebelum dienkripsi AES-CBC.
  - **Verifikasi & pengesahan petugas:** di halaman detail kasus, investigator dapat memverifikasi tanda tangan PDF bukti pelapor serta menandatangani **Surat Putusan PDF resmi**.
  - **Workspace Pengesahan & Verifikasi Publik:** tersedia menu khusus tanda tangan/verifikasi/log audit untuk akun login, serta tab **Cek Keaslian Dokumen PDF** tanpa login langsung di halaman depan.
- **Verifikasi ketat:** `verify_pdf_signature()` memastikan `b1 + len1 == len(pdf_bytes)` (menutup celah penyisipan byte setelah tanda tangan), mencocokkan `messageDigest` di `signedAttrs` dengan `SHA-256(ByteRange)`, memverifikasi tanda tangan RSA-PKCS1v15 terhadap kunci publik penanda tangan, serta memastikan kunci publik sertifikat X.509 di dalam PKCS#7 cocok. Mendukung tanda tangan ganda (*incremental re-signing*) maupun fallback format lama.

### Komponen

| Komponen | Berkas | Fungsi |
| :--- | :--- | :--- |
| Mesin tanda tangan PDF | `backend/pdf_signer.py` | `_build_self_signed_cert`, `sign_pdf_document` (PKCS#7 Detached + `pypdf` incremental update), `verify_pdf_signature`, `extract_pdf_signature_metadata` |
| REST API tanda tangan | `backend/api/routers/signatures.py`, `backend/api/routers/public.py` | `POST /api/signatures/sign`, `POST /api/signatures/verify`, `GET /api/signatures/logs`, `POST /api/public/verify-pdf` |
| Audit log DB | `backend/database.py` | Tabel `pdf_signatures` (`report_id`, `document_type`, `signer_id`, `signer_username`, `signature_bytes`, `byte_range`, `timestamp`) |
| UI tanda tangan & verifikasi | `frontend/src/pages/shared/PdfSignatureWorkspace.tsx`, `LandingPage.tsx`, `CaseDetailPage.tsx` | Form pengesahan PDF, pratinjau/unduh, verifikasi publik & internal, riwayat audit |

---

## Penguatan Keamanan & Arsitektur Web

Aplikasi telah dimigrasi dari Streamlit ke arsitektur **FastAPI (REST API) + React/Vite/TypeScript + Tailwind CSS v4** dengan pengamanan tambahan:

- **Keamanan API & Sesi:** cookie sesi `HttpOnly` + `SameSite=Lax` (opsional `WBS_COOKIE_SECURE=true` untuk HTTPS), revokasi JWT (`jti`) saat logout, proteksi CSRF berbasis pemeriksaan `Origin`/`Referer`, *rate limiting* sliding-window (`HTTP 429`) pada login/registrasi/publik, serta header keamanan (`X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`).
- **Validasi Upload & Penyimpanan:** validasi *magic bytes* (JPEG, PNG, `%PDF-`, MP4 `ftyp`), batas ukuran unggahan chunked (`HTTP 413`: KTP 5 MB, PDF 15 MB, Video 50 MB), rollback atomik berkas `.enc` jika gagal simpan DB, sanitasi nama file header `Content-Disposition`, dan *Path Traversal guard* pada SPA fallback.
- **Database & Performa:** SQLite dikonfigurasi dengan `journal_mode = WAL`, `PRAGMA foreign_keys = ON`, dan `busy_timeout = 15000`; pratinjau bukti di frontend (`EvidencePreviewer`) menggunakan *lazy-loading* per tab agar tidak mendekripsi seluruh video sekaligus.

### Batasan yang Diketahui

| # | Batasan | Dampak |
| :--- | :--- | :--- |
| 1 | Kunci server `WBS_MASTER_KEY` adalah titik kepercayaan tunggal (*root of trust*) untuk seluruh DEK laporan dan pembungkusan kunci privat RSA. | Siapa pun yang memegang `WBS_MASTER_KEY` beserta database dan `storage/` dapat mendekripsi data. Lihat panduan manajemen kunci di bawah. |
| 2 | Sertifikat X.509 pada tanda tangan PDF bersifat *self-signed* (bukan dari CA komersial seperti BSrE/DigiCert). | Di Adobe Acrobat Reader, integritas dokumen terbaca valid (*"Document has not been modified"*), tetapi status kepercayaan sertifikat bertanda *Validity Unknown* hingga sertifikat dipercaya secara manual. |

---

## Struktur Direktori

```text
.
+-- backend/
|   +-- api/
|   |   +-- main.py                 # Entry point FastAPI, middleware keamanan/CSRF, SPA static serving
|   |   +-- deps.py                 # JWT cookie HttpOnly, revokasi logout, role guards, cache klaim
|   |   +-- schemas.py              # Validasi payload Pydantic
|   |   +-- security.py             # Rate limiter, batas upload & magic-bytes, sanitasi header, masking
|   |   +-- routers/                # auth.py, public.py, reports.py, investigator.py, sharing.py, signatures.py
|   +-- asymmetric_utils.py         # RSA-2048 OAEP (Tugas 2)
|   +-- auth_utils.py               # Hash & verifikasi kata sandi (PBKDF2)
|   +-- crypto_utils.py             # AES-CBC, DES-CBC, RC4 + HMAC, derivasi kunci, baca WBS_MASTER_KEY
|   +-- csprng_utils.py             # Token tiket pelacakan (CSPRNG)
|   +-- database.py                 # Skema SQLite (WAL + FK), enkripsi RSA at-rest (ENCv1:), CRUD
|   +-- disposition_service.py      # Disposisi, putusan investigasi, & pelacakan tiket
|   +-- forensic_utils.py           # Telemetri forensik (SHA-256, entropi Shannon, visualisasi noise)
|   +-- pdf_signer.py               # Tanda tangan & verifikasi PDF ISO 32000-1 / PKCS#7 + X.509 (Tugas 3)
|   +-- sharing_service.py          # Permintaan akses, approve/reject, reissue, klaim, buka laporan (Tugas 2)
+-- frontend/                       # SPA React 19 + TypeScript + Vite 6 + Tailwind CSS v4
|   +-- index.html
|   +-- package.json
|   +-- vite.config.ts              # Dev proxy /api -> http://127.0.0.1:8000
|   +-- src/
|   |   +-- App.tsx                 # Routing SPA & ProtectedRoute berbasis role
|   |   +-- index.css               # Token warna terpusat (@theme Deep Teal & Soft Slate)
|   |   +-- components/             # AppShell, Navbar, Footer, CustomSelect, FileDropzone, EvidencePreviewer, dll.
|   |   +-- context/                # AuthContext, ToastContext
|   |   +-- hooks/                  # useOverlayControls (Esc + scroll lock)
|   |   +-- lib/                    # api.ts (fetch credentials: include), types.ts
|   |   +-- pages/                  # LandingPage, AuthPage, pelapor/*, investigator/*, shared/PdfSignatureWorkspace
|   +-- dist/                       # Hasil build produksi (dibuat via npm run build, tidak di-commit)
+-- storage/                        # Berkas terenkripsi (.enc), tidak di-commit
+-- sample_data/                    # Sampel benchmark, tidak di-commit
+-- .env                            # Berisi WBS_MASTER_KEY & WBS_JWT_SECRET, dibuat sendiri, tidak di-commit
+-- wbs_data.db                     # Database SQLite, dibuat otomatis, tidak di-commit
+-- benchmark.py                    # Benchmark AES vs DES vs RC4
+-- benchmark_results.csv
+-- benchmark_charts.png
+-- requirements.txt
```

---

## Menjalankan Aplikasi

Prasyarat: **Python 3.10+**, `pip`, dan **Node.js 18+** (`npm`) untuk membangun antarmuka frontend.

Ringkasnya (**Mode 1 Server — direkomendasikan untuk demo**):

```bash
python -m venv venv
# aktifkan venv (lihat bagian 1)
pip install -r requirements.txt
python -c "import secrets; open('.env','w').write('WBS_MASTER_KEY=' + secrets.token_hex(32) + '\nWBS_JWT_SECRET=' + secrets.token_hex(32) + '\n')"
cd frontend
npm install
npm run build
cd ..
python -m uvicorn backend.api.main:app --host 127.0.0.1 --port 8000
```

Aplikasi terbuka di **`http://127.0.0.1:8000`**. Database (`wbs_data.db`) dan folder `storage/encrypted_files/` dibuat otomatis saat server mulai berjalan. Akun investigator bawaan: `admin_investigator` / `AdminWBS2026!` (dapat diubah via environment variable `WBS_ADMIN_PASSWORD` sebelum inisialisasi pertama).

**Mode Development (live-reload 2 terminal):**
- Terminal 1 (Backend): `python -m uvicorn backend.api.main:app --reload --port 8000`
- Terminal 2 (Frontend): `cd frontend && npm run dev` -> buka **`http://localhost:5173`** (semua `/api/*` otomatis diteruskan ke port `8000`).

### 1. Virtual environment (venv) & dependensi

Venv memisahkan paket proyek ini dari Python global agar versi library tidak bentrok dengan proyek lain. Semua perintah dijalankan dari **root proyek** (folder yang berisi `requirements.txt`).

**Membuat venv** (sekali saja):

```bash
python -m venv venv
```

Di Linux/macOS jika `python` tidak dikenali, pakai `python3`. Di Windows boleh juga `py -m venv venv`.

**Mengaktifkan venv** (setiap membuka terminal baru):

| Sistem | Perintah |
| :--- | :--- |
| Windows PowerShell | `venv\Scripts\Activate.ps1` |
| Windows CMD | `venv\Scripts\activate.bat` |
| Linux / macOS | `source venv/bin/activate` |
| Git Bash di Windows | `source venv/Scripts/activate` |

Venv aktif jika prompt diawali `(venv)`. Setelah itu pasang dependency Python:

```bash
pip install -r requirements.txt
```

**Menonaktifkan:** `deactivate`.

**Masalah umum:**

| Gejala | Penyebab dan solusi |
| :--- | :--- |
| PowerShell: `running scripts is disabled on this system` | Jalankan sekali `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, lalu aktifkan ulang. Atau pakai CMD. |
| `ModuleNotFoundError` (misalnya `fastapi`, `pypdf`, `Crypto`, `cryptography`, `dotenv`) | Venv belum aktif atau `pip install -r requirements.txt` belum dijalankan di venv yang aktif. |
| Halaman `http://127.0.0.1:8000` tampil `{"detail":"Not Found"}` | Folder `frontend/dist/` belum dibangun. Jalankan `cd frontend && npm install && npm run build && cd ..`, lalu restart `uvicorn`. |
| `npm` tidak dikenali | Node.js belum terpasang. Pasang Node.js 18+ LTS dari nodejs.org. |
| Error sintaks pada anotasi `str \| None` | Versi Python di bawah 3.10. Cek `python --version`. |

Folder `venv/`, `frontend/node_modules/`, dan `frontend/dist/` sudah ada di `.gitignore`. Jangan di-commit; cukup bagikan `requirements.txt` dan `frontend/package.json`.

### 2. Kunci utama server (`WBS_MASTER_KEY` & `WBS_JWT_SECRET`)

`WBS_MASTER_KEY` adalah rahasia server yang menjadi bahan turunan semua kunci enkripsi data (DEK) lewat PBKDF2-HMAC-SHA256 bersama salt per komponen, sekaligus pembungkus at-rest kunci privat RSA tiap akun (`ENCv1:`). Kunci ini **tidak pernah disimpan di database**, hanya salt-nya. Tanpa kunci ini, laporan yang tersimpan tidak bisa dibuka siapa pun, termasuk investigator. **HARUS SIMPAN KUNCI INI.**

**Membuat kunci dan berkas `.env`** (sekali saja, di root proyek):

```bash
python -c "import secrets; open('.env','w').write('WBS_MASTER_KEY=' + secrets.token_hex(32) + '\nWBS_JWT_SECRET=' + secrets.token_hex(32) + '\n')"
```

Perintah ini menulis berkas `.env` ber-encoding UTF-8 berisi 64 karakter heksadesimal acak, dan berjalan sama di Windows, Linux, dan macOS. Hindari pengalihan `>` di Windows PowerShell versi lama karena menghasilkan berkas UTF-16 yang tidak terbaca oleh `python-dotenv`.

Isi `.env` yang benar (tanpa spasi di sekitar `=`, tanpa tanda kutip):

```text
WBS_MASTER_KEY=3f9c...64 karakter heksadesimal...a1
WBS_JWT_SECRET=8b2e...64 karakter heksadesimal...d4
```

**Cara kerja pemuatan:**
- `backend/crypto_utils.py` dan `backend/api/deps.py` memanggil `load_dotenv(override=True)`, sehingga nilai di `.env` **mengalahkan** environment variable sistem dengan nama yang sama.
- Jika `WBS_MASTER_KEY` kosong, operasi enkripsi/dekripsi mengembalikan galat konfigurasi server.
- Variabel opsional tambahan untuk produksi: `WBS_ENV=production` (menyembunyikan `/docs`), `WBS_COOKIE_SECURE=true` (untuk HTTPS), dan `WBS_ADMIN_PASSWORD` (kata sandi awal akun `admin_investigator`).

**Aturan penting:**

| Aturan | Alasan |
| :--- | :--- |
| Jangan mengubah `WBS_MASTER_KEY` setelah ada data tersimpan | Semua DEK dan kunci privat RSA terenkripsi diturunkan dari kunci ini. Nilai berbeda berarti laporan dan kunci gagal didekripsi. |
| Jangan di-commit | `.env` sudah ada di `.gitignore`. Cek dengan `git status` sebelum push. Jika terlanjur ter-commit, anggap kunci bocor: buat kunci baru dan hapus database serta `storage/` lama. |
| Cadangkan di tempat aman | Simpan salinan di password manager bersama cadangan `wbs_data.db` dan `storage/encrypted_files/` karena ketiganya harus cocok. |
| Setiap instalasi punya kunci sendiri | Jangan memakai kunci yang sama untuk pengujian dan produksi. |

**Bekerja dalam kelompok:** `.env`, `wbs_data.db`, dan `storage/` tidak ikut repository, sehingga setiap anggota memiliki data lokal sendiri dengan kunci sendiri. Itu normal. Hanya jika beberapa orang perlu membuka data yang sama, mereka harus memakai `WBS_MASTER_KEY`, `wbs_data.db`, dan `storage/encrypted_files/` yang identik.

**Memulai ulang dari nol:** hentikan server, hapus `wbs_data.db` (beserta `wbs_data.db-wal`/`-shm`) dan isi `storage/encrypted_files/`, buat `.env` baru, lalu jalankan ulang server.

### 3. Menguji alur Tugas 2 secara lokal (berbagi data)

1. Jalankan aplikasi dan daftar dua akun pelapor, misalnya `pemilik` dan `peminta` (pakai dua browser atau jendela penyamaran agar sesi terpisah). Pasangan RSA-2048 dibuat otomatis saat registrasi.
2. Login sebagai `pemilik`, buat satu laporan di menu **Buat Laporan Baru** (unggah KTP JPG/PNG, bukti PDF, dan video MP4).
3. Login sebagai `peminta`, buka menu **Minta Akses**, lalu ajukan permintaan untuk laporan tersebut.
4. Login sebagai `pemilik`, buka menu **Permintaan Masuk**, klik **Setujui & Buat Kode**, lalu salin kode akses sementara (atau kirim lewat tombol WhatsApp/Email; kode hanya muncul sekali, gunakan **Buat Kode Baru** jika hilang).
5. Login sebagai `peminta`, buka menu **Klaim Akses**, tempelkan kode akses, lalu buka kronologi serta pratinjau Scan KTP, PDF, dan Video MP4.

### 4. Menguji alur Tugas 3 secara lokal (tanda tangan PDF & verifikasi pihak ketiga)

1. Login sebagai pelapor atau investigator, buka menu **Tanda Tangan PDF** (atau langsung dari laporan yang memakai *auto-sign* / tombol pengesahan Surat Putusan di detail kasus).
2. Unggah dokumen PDF atau pilih PDF dari laporan, isi keterangan, lalu klik **Sahkan Dokumen PDF** dan unduh hasilnya (`*_signed.pdf`).
3. Uji verifikasi di **halaman depan (`/` -> tab Cek Keaslian Dokumen PDF)** tanpa login — dokumen harus terbaca **Asli & Utuh**.
4. **Verifikasi pihak ketiga:** buka file `*_signed.pdf` di **Adobe Acrobat Reader** atau **Foxit** (panel Signature akan menampilkan identitas penanda tangan dan status *"Document has not been modified"*). Untuk menguji deteksi modifikasi, ubah 1 byte isi PDF lalu verifikasi ulang — baik SecureReport maupun pembaca PDF eksternal akan langsung menolak dokumen tersebut.

### Benchmark

```bash
python benchmark.py
```

Tidak memerlukan `WBS_MASTER_KEY`. Menghasilkan `benchmark_results.csv` dan `benchmark_charts.png`. Jika `sample_data/` kosong, berkas uji acak (2 KB, 500 KB, 2 MB, 10 MB) dibuat otomatis.

---

*Dikembangkan untuk Tugas Mata Kuliah Keamanan Informasi.*
