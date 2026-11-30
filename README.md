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
    |        PDF, dan video           |                                 |
```

Pada langkah 2c, token hanya ditampilkan kepada pemilik dan **tidak disimpan** di database.

Setelah disetujui, pemilik dapat:
- **Terbitkan Ulang Kunci**: membuat share key baru dan mengganti kunci terbungkus. Token lama langsung tidak berlaku. Dipakai jika token hilang atau diduga bocor.
- **Cabut Akses**: kunci terbungkus dihapus dari database dan status menjadi `rejected`. Peminta dapat mengajukan permintaan baru.

Bundel kunci berisi empat kunci komponen (teks, KTP, dokumen, video) beserta cipher masing-masing, sehingga hasil klaim dapat membuka seluruh isi laporan.

### Komponen

| Komponen | Berkas | Fungsi |
| :--- | :--- | :--- |
| Kunci RSA | `backend/asymmetric_utils.py` | Membangkitkan pasangan RSA-2048 (dibuat saat registrasi); enkripsi/dekripsi kunci dengan RSA-OAEP (SHA-256) |
| Layanan berbagi | `backend/sharing_service.py` | `request_report_access`, `approve_access_request`, `reissue_share_key`, `reject_access_request` (juga untuk mencabut), `claim_shared_report`, `open_shared_report`, `list_shareable_reports`, daftar permintaan masuk/keluar |
| Tabel | `backend/database.py` | `users` (kolom `rsa_public_key`, `rsa_private_key_encrypted`) dan `access_requests` (`status`, `wrapped_report_key`) |
| UI berbagi | `frontend/views/sharing.py` | Tiga tab di ruang kerja pelapor: Minta Akses Laporan, Permintaan Masuk (setujui, tolak, terbitkan ulang, cabut), Status dan Klaim Akses (tempel token, buka laporan) |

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

Alur lengkap tersedia lewat UI: permintaan akses, persetujuan pemilik, token out-of-band, klaim dengan private key, dan dekripsi seluruh komponen laporan (teks, KTP, PDF, video). Penolakan yang diverifikasi: permintaan duplikat, permintaan ke laporan sendiri, persetujuan oleh non-pemilik, klaim dengan private key yang salah, dan token lama setelah diterbitkan ulang.

| # | Batasan | Dampak |
| :--- | :--- | :--- |
| 1 | Private key RSA disimpan sebagai PEM tanpa enkripsi di kolom `rsa_private_key_encrypted` (nama kolom menyesatkan). | Siapa pun yang membaca database dapat membuka token milik pengguna; sebaiknya dibungkus dengan kunci turunan kata sandi pengguna. |
| 2 | Kunci server `WBS_MASTER_KEY` adalah titik kepercayaan tunggal untuk seluruh DEK. | Siapa pun yang memegang master key dan database dapat mendekripsi semua laporan. Lihat bagian panduan di bawah. |

---

## Struktur Direktori

```text
.
+-- backend/
|   +-- asymmetric_utils.py    # RSA-2048 OAEP (Tugas 2)
|   +-- sharing_service.py     # Permintaan akses, approve/reject, reissue, klaim, buka laporan (Tugas 2)
|   +-- auth_utils.py          # Hash & verifikasi kata sandi (PBKDF2)
|   +-- crypto_utils.py        # AES-CBC, DES-CBC, RC4 + HMAC, derivasi kunci, baca WBS_MASTER_KEY
|   +-- csprng_utils.py        # Token tiket (CSPRNG)
|   +-- database.py            # Skema SQLite, user, laporan
|   +-- disposition_service.py # Disposisi laporan
|   +-- forensic_utils.py      # Verifikasi integritas
+-- frontend/                  # UI Streamlit
|   +-- app.py                 # Entry point
|   +-- assets/style.css
|   +-- components/            # Header, sidebar, kartu, previewer, ikon, dll.
|   +-- views/                 # landing, auth, pelapor, sharing, investigator
+-- .streamlit/config.toml     # Tema Streamlit
+-- storage/                   # Berkas terenkripsi (.enc), tidak di-commit
+-- sample_data/               # Sampel benchmark, tidak di-commit
+-- .env                       # Berisi WBS_MASTER_KEY, dibuat sendiri, tidak di-commit
+-- wbs_data.db                # Database SQLite, dibuat otomatis, tidak di-commit
+-- benchmark.py               # Benchmark AES vs DES vs RC4
+-- benchmark_results.csv
+-- benchmark_charts.png
+-- requirements.txt
```

---

## Menjalankan Aplikasi

Prasyarat: **Python 3.10+** (kode memakai anotasi tipe `str | None`) dan `pip`.

Ringkasnya:

```bash
python -m venv venv
# aktifkan venv (lihat bagian 1)
pip install -r requirements.txt
python -c "import secrets; open('.env','w').write('WBS_MASTER_KEY=' + secrets.token_hex(32) + '\n')"
streamlit run frontend/app.py
```

Aplikasi terbuka di `http://localhost:8501`. Database dan folder `storage/encrypted_files/` dibuat otomatis saat start. Akun investigator bawaan: `admin_investigator` / `AdminWBS2026!` (ganti sebelum dipakai di luar pengujian). Inisialisasi database manual (opsional): `python -m backend.database` dari root proyek.

### 1. Virtual environment (venv)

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

Venv aktif jika prompt diawali `(venv)`. Setelah itu pasang dependency:

```bash
pip install -r requirements.txt
```

**Menonaktifkan:** `deactivate`.

**Masalah umum:**

| Gejala | Penyebab dan solusi |
| :--- | :--- |
| PowerShell: `running scripts is disabled on this system` | Jalankan sekali `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, lalu aktifkan ulang. Atau pakai CMD. |
| `ModuleNotFoundError` (misalnya `streamlit`, `Crypto`, `dotenv`) | Venv belum aktif atau `pip install -r requirements.txt` belum dijalankan di venv yang aktif. |
| `streamlit` tidak dikenali | Venv belum aktif. Alternatifnya `python -m streamlit run frontend/app.py`. |
| Error sintaks pada anotasi `str \| None` | Versi Python di bawah 3.10. Cek `python --version`. |

Folder `venv/` sudah ada di `.gitignore`. Jangan di-commit dan jangan dikirim ke anggota kelompok; cukup bagikan `requirements.txt`.

### 2. Kunci utama server (`WBS_MASTER_KEY`)

`WBS_MASTER_KEY` adalah rahasia server yang menjadi bahan turunan semua kunci enkripsi data (DEK) lewat PBKDF2-HMAC-SHA256 bersama salt per komponen. Kunci ini **tidak pernah disimpan di database**, hanya salt-nya. Tanpa kunci ini, laporan yang tersimpan tidak bisa dibuka siapa pun, termasuk investigator.

**Membuat kunci dan berkas `.env`** (sekali saja, di root proyek):

```bash
python -c "import secrets; open('.env','w').write('WBS_MASTER_KEY=' + secrets.token_hex(32) + '\n')"
```

Perintah ini menulis berkas `.env` berisi 64 karakter heksadesimal acak, dan berjalan sama di Windows, Linux, dan macOS. Hindari pengalihan `>` di Windows PowerShell versi lama karena menghasilkan berkas UTF-16 yang tidak terbaca oleh `python-dotenv`.

Isi `.env` yang benar (satu baris, tanpa spasi di sekitar `=`, tanpa tanda kutip):

```text
WBS_MASTER_KEY=3f9c...64 karakter heksadesimal...a1
```

**Cara kerja pemuatan:**
- `backend/crypto_utils.py` memanggil `load_dotenv(override=True)`, sehingga nilai di `.env` **mengalahkan** environment variable sistem dengan nama yang sama.
- Kunci dibaca setiap kali enkripsi atau dekripsi dilakukan. Jika kosong, aplikasi melempar `RuntimeError: Environment variable WBS_MASTER_KEY belum di-set.` dan halaman investigator menampilkan pesan Kesalahan Kunci Master.
- Alternatif tanpa `.env` (misalnya di server): set environment variable sebelum menjalankan aplikasi dan jangan buat `.env`.
  - Linux/macOS: `export WBS_MASTER_KEY=<nilai>`
  - PowerShell: `$env:WBS_MASTER_KEY = "<nilai>"`
  - CMD: `set WBS_MASTER_KEY=<nilai>`

**Aturan penting:**

| Aturan | Alasan |
| :--- | :--- |
| Jangan mengubah nilai setelah ada data tersimpan | Semua DEK diturunkan dari kunci ini. Nilai berbeda berarti semua laporan dan judul gagal didekripsi (`Integritas gagal: data telah diubah atau kunci salah`). Laporan lama tidak bisa dipulihkan. |
| Jangan di-commit | `.env` sudah ada di `.gitignore`. Cek dengan `git status` sebelum push. Jika terlanjur ter-commit, anggap kunci bocor: buat kunci baru dan hapus database serta `storage/` lama. |
| Cadangkan di tempat aman | Simpan salinan di password manager. Cadangkan juga `wbs_data.db` dan `storage/encrypted_files/` karena ketiganya harus cocok. |
| Setiap instalasi punya kunci sendiri | Jangan memakai kunci yang sama untuk pengujian dan produksi. |

**Bekerja dalam kelompok:** `.env`, `wbs_data.db`, dan `storage/` tidak ikut repository, sehingga setiap anggota memiliki data lokal sendiri dengan kunci sendiri. Itu normal. Hanya jika beberapa orang perlu membuka data yang sama, mereka harus memakai `WBS_MASTER_KEY`, `wbs_data.db`, dan `storage/encrypted_files/` yang identik, dan kunci dikirim lewat kanal aman (jangan lewat grup chat terbuka atau repository).

**Memulai ulang dari nol** (misalnya kunci hilang atau berganti): hentikan aplikasi, hapus `wbs_data.db` dan isi `storage/encrypted_files/`, buat `.env` baru, lalu jalankan lagi. Akun dan laporan harus dibuat ulang.

### 3. Menjalankan Tugas 2 secara lokal (uji alur berbagi)

1. Jalankan aplikasi dan daftar dua akun pelapor, misalnya `pemilik` dan `peminta` (pakai dua browser atau jendela penyamaran agar sesi terpisah). Pasangan RSA dibuat otomatis saat registrasi.
2. Login sebagai `pemilik`, buat satu laporan di tab pembuatan laporan.
3. Login sebagai `peminta`, buka tab **Minta Akses Laporan**, ajukan permintaan untuk laporan tersebut.
4. Login sebagai `pemilik`, buka tab **Permintaan Masuk**, klik **Setujui**, lalu salin token Base64 yang tampil (token hanya muncul sekali; jika hilang pakai **Terbitkan Ulang Kunci**).
5. Login sebagai `peminta`, buka tab **Status dan Klaim Akses**, tempelkan token, lalu buka laporan.

### Benchmark

```bash
python benchmark.py
```

Tidak memerlukan `WBS_MASTER_KEY`. Menghasilkan `benchmark_results.csv` dan `benchmark_charts.png`. Jika `sample_data/` kosong, berkas uji acak (2 KB, 500 KB, 2 MB, 10 MB) dibuat otomatis.

---

*Dikembangkan untuk Tugas Mata Kuliah Keamanan Informasi.*bangkan untuk Tugas Mata Kuliah Keamanan Informasi.*
   - Melihat daftar laporan masuk yang terenkripsi.
   - Mendekripsi data laporan dan mengunduh berkas fisik secara utuh untuk kebutuhan investigasi.
   - Memberikan amar putusan dan status disposisi laporan.

---
