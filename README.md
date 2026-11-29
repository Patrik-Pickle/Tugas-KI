# SecureReport — Aplikasi Pengaduan Aman dengan Enkripsi Simetris & Berbagi Data Berbasis Kriptografi Asimetris

Aplikasi web untuk **Tugas Mata Kuliah Keamanan Informasi**.

- **Tugas 1** — penyimpanan data pelapor yang dilindungi AES, DES, dan RC4 beserta evaluasi perbandingannya.
- **Tugas 2** — pengembangan skenario yang sama agar pengguna dapat **berbagi data privat** satu sama lain melalui pertukaran kunci simetris yang dibungkus RSA.

## Skenario

**Sistem pengaduan / whistleblowing.** Pelapor menyimpan data yang berisiko tinggi jika bocor: identitas diri, kronologi kejadian, dokumen bukti, dan video bukti. Kebocoran dapat membahayakan keselamatan pelapor, sehingga seluruh data dienkripsi sebelum disimpan dan hanya dapat dibuka oleh pihak yang berwenang.

Aktor:
- **Pelapor** — membuat laporan, memantau status, dan (Tugas 2) menyetujui/menolak permintaan akses ke laporannya.
- **Investigator** — meninjau laporan masuk dan memberi disposisi.
- **Pengguna peminta** (Tugas 2) — pengguna lain yang meminta akses ke laporan milik pelapor.

### Klasifikasi data privat (UU No. 27 Tahun 2022 tentang PDP)

| Data | Contoh | Perlindungan |
| :--- | :--- | :--- |
| Data pribadi | Kronologi, identitas pelapor | DES-CBC + HMAC |
| Pindaian identitas | Scan KTP (JPG/PNG) | AES-128-CBC + HMAC |
| Dokumen perkantoran | Lampiran bukti (PDF) | AES-128-CBC + HMAC |
| Video | Rekaman bukti (MP4) | RC4 + HMAC |
| Metadata | Judul laporan | AES-128-CBC + HMAC |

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
- **Autentikasi:** kata sandi disimpan sebagai PBKDF2-HMAC-SHA256 dengan salt acak 16 byte. Pelapor hanya dapat mengambil laporannya sendiri (query dibatasi `user_id`); investigator dapat membuka semua laporan.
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
    │  1. minta akses laporan #n      │                                 │
    ├────────────────────────────────►│  status = pending               │
    │                                 │◄────────────────────────────────┤ 2. setujui
    │                                 │  a. buat share key acak 32 byte │
    │                                 │  b. bungkus DEK laporan dengan  │
    │                                 │     share key (AES-CBC + HMAC)  │
    │                                 │     → disimpan di database      │
    │                                 │  c. bungkus share key dengan    │
    │                                 │     RSA public key B (OAEP)     │
    │                                 ├────────────────────────────────►│ token Base64
    │◄──────────────── 3. A mengirim token via WhatsApp / email ────────┤ (di luar aplikasi)
    │  4. tempel token; dekripsi      │                                 │
    │     dengan RSA private key B    │                                 │
    │  5. share key → buka DEK       │                                 │
```

Pada langkah 2c, token hanya ditampilkan kepada pemilik dan **tidak disimpan** di database.

### Komponen

| Komponen | Berkas | Fungsi |
| :--- | :--- | :--- |
| Kunci RSA | `backend/asymmetric_utils.py` | Membangkitkan pasangan RSA-2048 (dibuat saat registrasi); enkripsi/dekripsi kunci dengan RSA-OAEP (SHA-256) |
| Layanan berbagi | `backend/sharing_service.py` | `request_report_access`, `approve_access_request`, `reject_access_request`, `claim_shared_report`, daftar permintaan masuk/keluar |
| Tabel | `backend/database.py` | `users` (kolom `rsa_public_key`, `rsa_private_key_encrypted`) dan `access_requests` (`status`, `wrapped_report_key`) |

### Justifikasi pilihan desain

| Pilihan | Alasan |
| :--- | :--- |
| **Envelope encryption** (DEK dibungkus share key) | Berkas besar (video) tidak perlu dienkripsi ulang per penerima; hanya kunci kecil yang dibungkus. Setiap permintaan memiliki share key sendiri, sehingga akses satu peminta bisa dicabut tanpa memengaruhi yang lain. |
| **Share key acak 256-bit** (`os.urandom`) dibangkitkan oleh pemilik | Sesuai ketentuan tugas (penerima permintaan membangkitkan kunci simetris) dan tidak dapat ditebak/diturunkan dari data lain. |
| **RSA-2048 + OAEP-SHA256** untuk mengirim share key | Token aman dikirim lewat kanal tidak tepercaya (WhatsApp/email): hanya pemegang private key peminta yang bisa membukanya. OAEP dipilih dibanding PKCS#1 v1.5 karena tahan terhadap serangan padding oracle. |
| **Token tidak disimpan** di database | Kebocoran database tidak membuka share key; yang tersimpan hanya DEK yang sudah terbungkus. |
| **Pembungkusan dengan AES-CBC + HMAC** | Memakai primitif Tugas 1; perubahan pada kunci terbungkus atau share key yang salah terdeteksi lewat HMAC. |
| **Persetujuan hanya oleh pemilik** | Query `approve`/`reject` dibatasi `owner_id`; satu permintaan aktif per pasangan (laporan, peminta); pemilik tidak bisa meminta aksesnya sendiri. |
| **Distribusi di luar aplikasi** | Sesuai ketentuan; memisahkan kanal data (aplikasi) dan kanal kunci (WhatsApp/email) sehingga kompromi satu kanal saja tidak cukup. |

### Status implementasi dan batasan

Diverifikasi dengan menjalankan alur di backend (request → duplikat/self-request ditolak → approve oleh pemilik → approve oleh non-pemilik ditolak → klaim dengan private key benar berhasil → klaim dengan private key salah ditolak).

| # | Batasan | Dampak |
| :--- | :--- | :--- |
| 1 | **Belum ada halaman UI** untuk meminta, menyetujui, dan mengklaim akses; `sharing_service` belum dipanggil dari `frontend/`. | Alur berbagi saat ini hanya dapat dijalankan lewat pemanggilan backend. |
| 2 | Yang dibungkus saat *approve* adalah satu kunci turunan dari salt utama laporan (salt KTP) dan string `cipher_used`, bukan kunci tiap komponen (teks/KTP/dokumen/video punya salt dan cipher sendiri). | Kunci hasil klaim **belum dapat membuka** komponen laporan; perlu membungkus keempat kunci komponen. |
| 3 | Private key RSA disimpan sebagai PEM tanpa enkripsi di kolom `rsa_private_key_encrypted` (nama kolom menyesatkan). | Siapa pun yang membaca database dapat membuka token milik pengguna; sebaiknya dibungkus dengan kunci turunan kata sandi pengguna. |
| 4 | Token tidak dapat ditampilkan ulang setelah *approve*. | Jika pemilik kehilangan token, permintaan harus diproses ulang. |

---

## Struktur Direktori

```text
.
├── backend/
│   ├── asymmetric_utils.py    # RSA-2048 OAEP (Tugas 2)
│   ├── sharing_service.py     # Permintaan akses, approve/reject, klaim kunci (Tugas 2)
│   ├── auth_utils.py          # Hash & verifikasi kata sandi (PBKDF2)
│   ├── crypto_utils.py        # AES-CBC, DES-CBC, RC4 + HMAC, derivasi kunci
│   ├── csprng_utils.py        # Token tiket (CSPRNG)
│   ├── database.py            # Skema SQLite, user, laporan
│   ├── disposition_service.py # Disposisi laporan
│   └── forensic_utils.py      # Verifikasi integritas
├── frontend/                  # UI Streamlit
│   ├── app.py                 # Entry point
│   ├── assets/style.css
│   ├── components/            # Header, sidebar, kartu, previewer, dll.
│   └── views/                 # landing, auth, pelapor, investigator
├── storage/                   # Berkas terenkripsi (.enc), tidak di-commit
├── sample_data/               # Sampel benchmark, tidak di-commit
├── benchmark.py               # Benchmark AES vs DES vs RC4
├── benchmark_results.csv
├── benchmark_charts.png
└── requirements.txt
```

---

## Menjalankan Aplikasi

Prasyarat: Python 3.9+.

```bash
# 1. Environment (opsional tapi disarankan)
python -m venv venv
venv\Scripts\activate          # Windows
source venv/bin/activate       # Linux/macOS

# 2. Dependencies
pip install -r requirements.txt

# 3. Kunci utama server — buat berkas .env di root proyek
python -c "import secrets; print('WBS_MASTER_KEY=' + secrets.token_hex(32))" > .env

# 4. Jalankan (database dibuat otomatis saat start)
streamlit run frontend/app.py
```

Aplikasi terbuka di `http://localhost:8501`.

- `WBS_MASTER_KEY` **wajib** diisi. Jika nilainya berubah, data yang sudah tersimpan tidak dapat didekripsi lagi.
- Akun investigator bawaan dibuat otomatis: `admin_investigator` / `AdminWBS2026!` — ganti sebelum dipakai di luar pengujian.
- Inisialisasi database manual (opsional): `python -m backend.database` (jalankan dari root proyek).

### Benchmark

```bash
python benchmark.py
```

Menghasilkan `benchmark_results.csv` dan `benchmark_charts.png`. Jika `sample_data/` kosong, berkas uji acak (2 KB, 500 KB, 2 MB, 10 MB) dibuat otomatis.

---

*Dikembangkan untuk Tugas Mata Kuliah Keamanan Informasi.*
   - Melihat daftar laporan masuk yang terenkripsi.
   - Mendekripsi data laporan dan mengunduh berkas fisik secara utuh untuk kebutuhan investigasi.
   - Memberikan amar putusan dan status disposisi laporan.

---
*Dikembangkan untuk Tugas Mata Kuliah Keamanan Informasi.*
