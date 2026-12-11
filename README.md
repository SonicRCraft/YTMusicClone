# YTMusic Downloader (Monorepo)

Aplikasi pemutar musik & pengunduh audio (**audio-only**, tanpa video) bergaya **YouTube Music** yang berjalan di Web/PWA, Windows Desktop (Electron), serta Android & iOS (Capacitor). Mendukung integrasi akun YouTube Music / Google OAuth, penyimpanan object storage **MinIO**, pemutaran **AutoPlay Radio ("BERIKUTNYA")**, lirik lagu, dan mode **Offline** penuh di perangkat (IndexedDB).

---

## Fitur Utama

1. **Pencarian & Eksplorasi YouTube Music**
   - Cari lagu, album, artis, dan playlist langsung dari katalog YouTube Music (`ytmusicapi`) tanpa *copy-paste* link.
   - Halaman **Beranda** terpersonalisasi (*Dengarkan Lagi*, *Pilihan Cepat*, *Favorit yang Terlupakan*, serta chip suasana/mood), **Liked Music (`LM`)**, dan **My Playlists**.
2. **Audio-Only Downloader + Metadata Lengkap**
   - Mengunduh hanya stream audio terbaik (**tanpa video**), mendukung format **MP3**, **M4A**, **Opus**, dan **FLAC** (`320` / `256` / `192` / `128` kbps).
   - Otomatis menanamkan metadata (artis, album, judul, tahun, nomor trek), *cover art* resolusi tinggi, dan lirik lagu (`mutagen` + `FFmpeg`).
3. **Penyimpanan Ringan dengan MinIO Object Storage**
   - Hasil unduhan langsung diunggah ke server **MinIO / S3** agar folder repository tidak membengkak oleh file audio.
   - Mendukung streaming langsung dari MinIO maupun ekspor ZIP per batch/playlist.
4. **Koneksi Akun Fleksibel (Connection Wizard)**
   - Mendukung **Google OAuth** (*TVs and Limited Input devices* via YouTube Data API v3), **`cookies.txt`** (`music.youtube.com`), **Paste Request Headers**, dan **Import Browser Lokal**.
5. **Pemutar Layar Penuh, Lirik & AutoPlay Radio**
   - Putar 1 lagu apa saja untuk otomatis menyusun antrean **`Mix <Judul Lagu>`** di tab **BERIKUTNYA** dengan tombol **Putar otomatis** dan filter suasana (**Semua**, **Musik Populer**, **Temukan Baru**, **Santai**, **Enerjik**).
   - Saat queue hampir habis atau lagu terakhir selesai, aplikasi otomatis menambahkan lagu serupa (saat online) atau memutar acak dari koleksi offline (saat offline).
6. **True Offline Mode (IndexedDB) & Background Playback**
   - Simpan lagu langsung ke penyimpanan lokal browser/aplikasi (**Offline Library** & **Playlist Offline**) agar bisa diputar tanpa koneksi internet.
   - Terintegrasi dengan **Media Session API** untuk kontrol putar/jeda/next/previous dari *lock screen* HP & sistem latar belakang desktop.
7. **Multi-Platform (Web PWA, Windows Desktop, Android & iOS)**
   - PWA dapat diinstal langsung dari browser Android/iOS melalui menu LAN, tersedia proyek Electron Windows di `apps/desktop/`, dan proyek native Capacitor di `apps/mobile/`.

---

## Struktur Monorepo

```text
YoutubeDownload/
├── apps/
│   ├── api/            # Backend FastAPI (Python 3.11+, ytmusicapi, yt-dlp, mutagen, minio, SQLite)
│   ├── web/            # Frontend React + Vite + TypeScript + Tailwind CSS + PWA
│   ├── desktop/        # Aplikasi Desktop Windows (Electron + System Tray + auto-start backend)
│   └── mobile/         # Proyek Native Mobile Android & iOS (Capacitor)
├── data/               # Data runtime lokal: app.db, auth/, bin/ffmpeg.exe (di-ignore Git)
├── scripts/            # Skrip helper PowerShell (dev.ps1, start.ps1) & migrate_to_minio.py
├── .github/workflows/  # Workflow GitHub Actions (build-apps.yml) untuk Windows, Android & iOS
├── .env.example        # Template konfigurasi MinIO (salin ke .env)
├── package.json        # Root scripts untuk dev, build, start, desktop & mobile
└── .gitignore          # Mengecualikan node_modules, .venv, build, data/, .env, dll.
```

---

## Prasyarat

- **Python** `3.11+`
- **Node.js** `20+` (disarankan `22+`) dan **npm**
- **MinIO Server** *(opsional, direkomendasikan agar file musik tidak menumpuk di disk lokal)*
- **FFmpeg**: tidak perlu instal manual — backend akan memeriksa sistem atau otomatis menyiapkan binary di `data/bin/ffmpeg.exe` saat dibutuhkan.

---

## Instalasi & Konfigurasi Awal

### 1. Siapkan Konfigurasi Environment (MinIO)
Salin `.env.example` menjadi `.env` di root repository, lalu isi sesuai server MinIO Anda:

```powershell
Copy-Item .env.example .env
```

Isi contoh `.env`:
```env
MINIO_ENDPOINT=http://10.0.50.20:30900
MINIO_CONSOLE_URL=http://10.0.50.20:30901
MINIO_ACCESS_KEY=your-access-key
MINIO_SECRET_KEY=your-secret-key
MINIO_BUCKET=yt-music
```

### 2. Instalasi Dependensi Backend (`apps/api`)
```powershell
python -m venv apps/api/.venv
apps/api/.venv/Scripts/pip.exe install -r apps/api/requirements.txt
```

### 3. Instalasi Dependensi Frontend (`apps/web`)
```powershell
npm --prefix apps/web install
```

---

## Cara Menjalankan (Run)

Semua perintah dijalankan dari **root folder** (`YoutubeDownload/`):

### A. Mode Development (Hot-Reload)
Menjalankan backend FastAPI (`http://127.0.0.1:8000`) dan frontend Vite dev server (`http://127.0.0.1:5173`) sekaligus:
```powershell
npm run dev
```
Buka browser ke **`http://127.0.0.1:5173`**.

### B. Mode Produksi Lokal (1 Proses, 1 Port)
Mem-build bundle web ke `apps/web/dist/` lalu menyajikan API + Web dalam satu server FastAPI:
```powershell
npm run build
npm run start
```
Buka browser ke **`http://127.0.0.1:8000`**.

### C. Mode LAN (Akses dari HP Android / iOS via Wi-Fi)
Menjalankan server pada semua antarmuka jaringan (`0.0.0.0:8000`):
```powershell
npm run build
npm run start:lan
```
1. Cek IP lokal PC (mis. `192.168.0.100`).
2. Buka **`http://<IP-LOKAL-PC>:8000`** dari Safari (iOS) atau Chrome (Android).
3. Untuk pengalaman seperti aplikasi native + pemutaran latar belakang, gunakan tombol **Install di HP (iOS / Android)** atau pilih **Add to Home Screen** / **Install App** di browser HP.

> Catatan: Anda juga bisa menjalankan backend secara langsung dengan `npm run api:dev` atau frontend saja dengan `npm run web:dev`.

---

## Panduan Penggunaan

### 1. Menghubungkan Akun YouTube Music
1. Klik **Hubungkan Akun** pada sidebar/header aplikasi.
2. Pilih metode koneksi di **Connection Wizard**:
   - **Google (OAuth)**: Masukkan *Client ID* & *Client Secret* bertipe **TVs and Limited Input devices** dari Google Cloud Console (*YouTube Data API v3*), lalu klik **Login dengan Google** untuk mengakses **Liked Music (`LM`)** dan playlist pribadi.
   - **`cookies.txt` (Direkomendasikan untuk fitur akun YT Music penuh)**: Ekspor cookie `music.youtube.com` dalam format Netscape lalu unggah atau tempel ke wizard.
   - **Headers**: Salin *Request Headers* dari DevTools (`F12` → tab Network pada `music.youtube.com`).
   - **Browser**: Impor otomatis dari Chrome, Edge, Firefox, atau Brave lokal *(tutup browser lebih dulu di Windows jika database cookie terkunci)*.

### 2. Memutar Lagu & Fitur AutoPlay Radio
- Klik lagu mana saja dari **Beranda** atau **Pencarian** untuk langsung memutarnya.
- Aplikasi otomatis membuat antrean **`Mix <Judul Lagu>`** berisi ~20 lagu serupa dan terus mengisi antrean secara otomatis saat sisa lagu < 2.
- Buka pemutar layar penuh (klik bar lagu di bawah) → tab **BERIKUTNYA**:
  - Gunakan sakelar **Putar otomatis** (atau tombol **Auto** di bar bawah) untuk mengaktifkan/menonaktifkan AutoPlay.
  - Pilih filter suasana (**Semua**, **Musik Populer**, **Temukan Baru**, **Santai**, **Enerjik**) untuk menyesuaikan arah lagu berikutnya.

### 3. Download ke MinIO vs Simpan Offline di Perangkat
- **Download ke MinIO / Antrean Server**: Klik ikon **Download** pada lagu/playlist/album untuk memproses konversi audio-only + tagging metadata + upload otomatis ke bucket MinIO. Pantau progresnya di menu **Queue & History**.
- **Simpan Offline (IndexedDB)**: Klik tombol **Offline / Cloud** di pemutar atau daftar lagu untuk menyimpan file audio, sampul, dan lirik langsung ke perangkat agar tetap dapat diputar saat internet mati melalui menu **Offline**.

### 4. Pengaturan (Settings)
Di menu **Settings**, Anda dapat mengatur:
- **Format Audio & Bitrate**: `mp3`, `m4a`, `opus`, `flac` dan `320` / `256` / `192` / `128` kbps.
- **Storage Backend**: `minio` (rekomendasi) atau penyimpanan lokal.
- **Template Penamaan & Metadata**: Template nama file, *skip duplicates*, dan penanaman lirik.
- **URL Server Mobile**: Alamat backend (mis. `http://192.168.0.100:8000`) saat menjalankan aplikasi Android/iOS Capacitor.

---

## Build Aplikasi Desktop (Windows) & Mobile (Android / iOS)

Dependensi `apps/desktop` dan `apps/mobile` bersifat opsional dan dapat diinstal kapan saja saat Anda ingin menjalankan atau mem-build paket aplikasi native:

### Windows Desktop App (`apps/desktop`)
```powershell
npm --prefix apps/desktop install
npm run desktop:dev       # Jalankan jendela desktop (auto-start backend & system tray)
npm run desktop:build     # Build folder unpacked di apps/desktop/release/win-unpacked/
npm run desktop:portable  # Build executable portabel (.exe)
```

### Mobile App Android & iOS (`apps/mobile`)
```powershell
npm --prefix apps/mobile install
npm run mobile:sync       # Build web + sync asset ke proyek Android & iOS Capacitor
npm run mobile:android    # Buka proyek di Android Studio untuk build APK/AAB
npm run mobile:ios        # Buka proyek di Xcode (khusus macOS) untuk build IPA
```
- Alternatif build otomatis tanpa Android Studio / macOS lokal tersedia melalui workflow GitHub Actions di `.github/workflows/build-apps.yml` (mendukung build Windows `.exe`, Android Debug `.apk`, dan iOS `.app`).

---

## Pengujian & Utilitas

- **Jalankan Unit Test Backend (`pytest`)**:
  ```powershell
  npm run api:test
  ```
- **Migrasi Download Lokal Lama ke MinIO**:
  ```powershell
  apps/api/.venv/Scripts/python.exe scripts/migrate_to_minio.py
  ```
