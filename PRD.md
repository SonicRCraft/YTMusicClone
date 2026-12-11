# Product Requirements Document (PRD): YTMusic Web Downloader

| Atribut | Detail |
| :--- | :--- |
| **Nama Produk** | **YTMusic Web Downloader** *(sementara)* |
| **Versi Dokumen** | `1.0 (Draft)` |
| **Status** | Menunggu Review |
| **Tanggal** | 2026-12-10 |
| **Bahasa** | Bahasa Indonesia |

---

## 1. Ringkasan Eksekutif & Latar Belakang (Overview & Problem Statement)

### Latar Belakang Masalah
Saat ini, mengunduh lagu dari YouTube Music umumnya membutuhkan proses manual yang repetitif:
1. Membuka situs atau aplikasi YouTube Music.
2. Mencari lagu satu per satu.
3. Menyalin tautan (copy link) lagu atau playlist.
4. Membuka aplikasi downloader pihak ketiga atau mengetik perintah CLI.
5. Menempel tautan (paste link), memilih format audio, lalu mengulang proses yang sama untuk setiap lagu berikutnya.

Selain melelahkan, pendekatan berbasis copy-paste link menyulitkan pengguna untuk:
- Mengakses koleksi pribadi akun YouTube Music seperti **Liked Songs** dan **Private Playlists**.
- Memanfaatkan kualitas audio yang lebih tinggi jika pengguna memiliki akun **YouTube Music Premium** (misalnya stream AAC 256 kbps).
- Mengunduh banyak lagu sekaligus dengan metadata musik dan *cover art* yang konsisten.

### Solusi
**YTMusic Web Downloader** adalah aplikasi web *local-first / self-hosted* yang terhubung langsung ke akun YouTube Music milik pengguna. Pengguna dapat mencari lagu melalui fitur **Search** bawaan, menelusuri album/artist, mengakses **Library pribadi**, serta mengunduh lagu secara **1-klik** (satuan maupun *batch/playlist*) lengkap dengan metadata dan *cover art* resolusi tinggi—tanpa pernah menyalin tautan secara manual.

---

## 2. Tujuan & Batasan (Goals & Non-Goals)

### Tujuan (Goals)
1. **Zero Copy-Paste Workflow**: Seluruh proses pencarian, penelusuran katalog, hingga unduhan dilakukan di dalam satu antarmuka web.
2. **Integrasi Akun YouTube Music Pribadi**: Mendukung autentikasi akun agar pengguna bisa mendapatkan hasil pencarian yang terpersonalisasi, mengakses *Liked Songs* & *My Playlists* (termasuk *Private*), serta memanfaatkan kualitas stream akun Premium bila tersedia.
3. **1-Click & Bulk Download dengan Antrean Real-Time**: Mengunduh satu lagu dengan satu klik atau mengunduh seluruh isi album/playlist sekaligus dengan pemantauan progres secara *real-time*.
4. **Output Audio Rapi & Siap Putar**: Menghasilkan file audio dengan format pilihan pengguna serta *embedded metadata* lengkap (`Title`, `Artist`, `Album`, `Track #`, `Year`, dan `Cover Art`).
5. **Privasi & Penyimpanan Lokal Aman**: Kredensial akun dan file hasil unduhan tetap berada di perangkat/jaringan milik pengguna sendiri.

### Batasan (Non-Goals)
1. **Bukan Layanan SaaS Publik Multi-Tenant**: Aplikasi tidak dirancang untuk di-hosting sebagai layanan publik bagi banyak akun pengguna secara bersamaan.
2. **Tidak Menyediakan Distribusi/Sharing Publik**: Tidak ada fitur berbagi tautan unduhan ke publik atau katalog musik publik.
3. **Audio-Only (Tanpa Download Video)**: Aplikasi **hanya mengunduh lagu/audio saja** dan **tidak mendukung pengunduhan file video** dalam format apa pun (MP4 video, MKV, WEBM video, dll.).
4. **Bukan Pengganti Penuh Aplikasi Streaming**: Tidak menyertakan pemutar musik penuh dengan fitur *radio/autoplay* berkelanjutan seperti aplikasi YouTube Music resmi (hanya menyediakan pemutar *preview* singkat pada fase lanjutan).

---

## 3. Target Pengguna & Model Deployment

- **Target Pengguna**: Pengguna tunggal (*single-user / personal use*) yang ingin membangun koleksi musik *offline* pribadi dari akun YouTube Music miliknya secara cepat dan terorganisir.
- **Model Deployment**:
  - Dijalankan secara lokal di PC pengguna (`localhost` / `127.0.0.1`) sebagai server ringan, sehingga kredensial akun tidak pernah keluar ke server pihak ketiga.
  - Mendukung opsi *bind* ke jaringan lokal (LAN) secara *opt-in* agar aplikasi web dapat dibuka dari browser desktop maupun ponsel dalam jaringan Wi-Fi yang sama.

---

## 4. Alur Pengguna Utama (Core User Flows)

### Flow 1: Koneksi Akun YouTube Music
1. Pengguna membuka aplikasi web dan masuk ke halaman **Onboarding / Settings → Account**.
2. Pengguna mengikuti panduan pada **Connection Wizard** untuk memasukkan *Browser Headers / Cookies* (`cookies.txt` format Netscape atau *raw request headers* dari `music.youtube.com`), atau memilih impor langsung dari profil browser lokal (Chrome/Edge/Firefox).
3. Backend memvalidasi sesi ke YouTube Music melalui `ytmusicapi`.
4. Jika valid, UI menampilkan indikator akun aktif (nama/avatar akun dan status sesi). Jika belum ingin login, pengguna tetap dapat memakai mode *Guest/Anonymous* dengan keterbatasan fitur.

### Flow 2: Search & 1-Click Download
1. Pengguna mengetik judul lagu, nama artis, atau album pada **Global Search Bar**.
2. Aplikasi menampilkan saran pencarian (*autocomplete suggestions*) saat mengetik *(P1)*.
3. Pengguna memilih tab filter kategori (**All / Top Results, Songs, Albums, Artists, Playlists**).
4. Pada daftar lagu hasil pencarian, pengguna langsung menekan tombol **Download** (ikon unduh).
5. Lagu langsung masuk ke **Download Queue** menggunakan preset format & kualitas default tanpa popup tambahan, progres berjalan *real-time*, dan file tersimpan otomatis dengan metadata lengkap.

### Flow 3: Browse Library / Album / Playlist & Bulk Download
1. Pengguna membuka menu **Liked Songs** atau **My Playlists** di sidebar (atau mengklik salah satu **Album/Artist** dari hasil pencarian).
2. Pengguna meninjau daftar lagu, lalu:
   - Mencentang beberapa lagu tertentu (*multi-select*) dan menekan **Download Selected**, atau
   - Menekan tombol **Download All** untuk mengunduh seluruh daftar.
3. Sistem memasukkan seluruh lagu terpilih ke antrean dengan kontrol *concurrency* serta melewatkan lagu duplikat (bila opsi *Skip Duplicates* aktif).
4. Pengguna memilih menyimpan ke folder lokal terstruktur atau mengunduh sebagai arsip `.zip` lewat browser.

### Flow 4: Monitor Queue & Kelola Hasil Unduhan
1. Pengguna membuka panel/drawer **Queue** atau bar status di bagian bawah layar.
2. Pengguna memantau progres persentase (`%`), tahap proses (`Queued` → `Downloading` → `Converting` → `Tagging` → `Completed`), kecepatan unduh, dan estimasi waktu (*ETA*).
3. Jika ada item gagal, pengguna dapat menekan **Retry**, atau menekan **Cancel** untuk membatalkan unduhan yang sedang berjalan.
4. Pengguna dapat membuka halaman **History** untuk melihat daftar lagu yang sudah berhasil diunduh beserta lokasi penyimpanannya.

---

## 5. Kebutuhan Fungsional (Functional Requirements)

Prioritas fitur dibagi menjadi:
- **`[P0]` MVP**: Wajib tersedia pada rilis pertama agar alur utama berjalan penuh.
- **`[P1]` Enhanced**: Peningkatan pengalaman pengguna dan efisiensi lanjutan.
- **`[P2]` Nice-to-Have**: Fitur pelengkap setelah inti aplikasi stabil.

### 5.1 Manajemen Akun & Autentikasi YouTube Music
- **`[P0]` Browser Auth Berbasis Headers & Cookies**: Mendukung autentikasi melalui file `cookies.txt` (format Netscape) dan/atau *Browser Headers* sehingga satu sesi dapat dipakai bersama oleh `ytmusicapi` (search & library) dan `yt-dlp` (ekstraksi stream audio).
- **`[P0]` Connection Wizard di UI**: Panduan langkah demi langkah yang mudah dipahami untuk mengambil *cookies/headers* dari `music.youtube.com` serta opsi impor dari browser lokal (Chrome, Edge, Firefox) jika berjalan di mesin yang sama.
- **`[P0]` Indikator Status Akun**: Menampilkan status koneksi pada header/sidebar (Nama/Avatar akun jika tersedia, status `Connected` / `Expired`), tombol **Reconnect**, dan tombol **Disconnect / Clear Credentials**.
- **`[P0]` Mode Guest / Anonymous Fallback**: Pengguna tetap dapat melakukan pencarian dan mengunduh lagu publik tanpa login akun, dengan batasan tidak dapat mengakses *Library* pribadi dan hanya mendapat kualitas stream standar non-Premium.

### 5.2 Pencarian (Search) & Navigasi Katalog
- **`[P0]` Global Search Bar + Filter Kategori**: Mendukung pencarian dengan tab filter **Top Results / All, Songs, Albums, Artists, Playlists** (difokuskan pada katalog lagu/musik).
- **`[P0]` Kartu/Baris Hasil Pencarian Informatif**: Menampilkan thumbnail/cover art, judul lagu, nama artis, nama album, durasi, badge `Explicit` (jika ada), status `Downloaded` (jika sudah pernah diunduh), dan tombol aksi **Download (1-klik)**.
- **`[P0]` Halaman Detail Album, Playlist, & Artist**: Klik pada Album, Playlist, atau Artist membuka halaman detail lengkap (daftar track, top songs, daftar album & singles) sehingga pengguna bisa langsung mengunduh dari halaman tersebut.
- **`[P1]` Search Suggestions & Riwayat Pencarian**: Menampilkan saran kata kunci *real-time* saat pengguna mengetik serta daftar pencarian terakhir secara lokal.

### 5.3 Integrasi Library Akun Pribadi
- **`[P0]` Akses Liked Songs & My Playlists**: Menampilkan daftar lagu yang disukai dan seluruh playlist milik akun pengguna, termasuk playlist berstatus **Private** dan **Unlisted**.
- **`[P1]` Akses Koleksi Tambahan**: Menampilkan **Saved Albums**, **Subscribed Artists**, serta **Recently Played / Home Recommendations**.
- **`[P1]` Filter Lokal dalam Daftar Panjang**: Kolom pencarian/filter cepat di dalam halaman *Liked Songs* atau playlist berjumlah ratusan lagu.

### 5.4 Download Engine & Antrean (Queue Management)
- **`[P0]` 1-Click Download**: Menekan tombol download pada satu lagu langsung memasukkannya ke antrean menggunakan preset default tanpa dialog konfirmasi berulang.
- **`[P0]` Bulk / Batch Download**: Mendukung *multi-select* via checkbox serta tombol **Download All** pada halaman Album, Playlist, maupun Liked Songs.
- **`[P0]` Real-Time Download Queue Panel**: Menampilkan status detail per item (`Queued`, `Downloading XX%`, `Converting`, `Tagging`, `Completed`, `Failed`), kecepatan unduh & ETA, serta aksi `Cancel`, `Retry`, `Remove`, dan `Clear Completed`.
- **`[P0]` Kontrol Concurrency & Throttling**: Membatasi jumlah unduhan paralel (default **2**, dapat diatur **1–3**) ditambah jeda singkat antar-request untuk meminimalkan risiko *rate-limit* atau pemblokiran sementara dari YouTube.
- **`[P1]` Per-Item Format Override**: Opsi melalui menu `...` (*Download As*) untuk memilih format/kualitas berbeda khusus untuk lagu tertentu sebelum diunduh.

### 5.5 Format Audio, Kualitas & Metadata Tagging
- **`[P0]` Audio-Only Extraction (Tanpa Video)**: Mesin unduh (`yt-dlp`) dikonfigurasi secara ketat untuk hanya mengekstrak stream audio (`bestaudio`), tanpa pernah mengunduh stream video maupun menghasilkan file video.
- **`[P0]` Pilihan Format Output**:
  - **`MP3`**: `320 kbps` / `192 kbps` / `128 kbps` (kompatibilitas universal).
  - **`M4A / AAC`**: Kualitas terbaik yang tersedia (mendukung stream hingga `256 kbps` untuk akun YouTube Music Premium).
  - **`OPUS`**: Kualitas asli (*native best quality*) langsung dari stream YouTube tanpa *transcode* ulang.
  - **`FLAC`** *(opsional)*: Tersedia dengan keterangan jelas di UI bahwa sumber asli YouTube Music tetap bersifat *lossy* (bukan *true lossless*).
- **`[P0]` Auto-Embedding Metadata Lengkap**: Menyematkan tag `Title`, `Artist`, `Album`, `Album Artist`, `Track Number`, `Release Year`, dan **High-Resolution Square Cover Art** (mengambil varian resolusi tinggi dari `lh3.googleusercontent.com`).
- **`[P0]` Dua Mode Tujuan Penyimpanan (Output Mode)**:
  1. **Save to Local Folder**: Menyimpan langsung ke direktori lokal di PC (contoh: `D:\Music`) mengikuti template struktur folder/nama file yang dapat dikustomisasi (misalnya `{Artist}/{Album}/{Track} - {Title}.{ext}` atau *flat* `{Artist} - {Title}.{ext}`).
  2. **Browser Download**: Mengirimkan file langsung ke browser pengguna (atau paket `.zip` untuk unduhan *batch/playlist*), ideal saat aplikasi diakses dari perangkat lain di jaringan LAN.
- **`[P1]` Auto-Embed Lirik**: Mengambil lirik dari YouTube Music (bila tersedia) dan menyematkannya ke dalam tag audio atau menyimpannya sebagai file `.lrc` pendamping.

### 5.6 Download History & Deteksi Duplikat
- **`[P0]` Pencatatan Riwayat Unduhan**: Menyimpan log unduhan (judul, artis, `videoId`, format, ukuran file, jalur penyimpanan, dan *timestamp*).
- **`[P0]` Deteksi Duplikat Berbasis `videoId`**: Menandai lagu yang sudah pernah diunduh dengan badge `Downloaded` pada hasil search/playlist, serta menyediakan opsi *skip* otomatis saat menjalankan **Download All**.

### 5.7 Audio Preview Player
- **`[P1]` Mini Audio Player**: Pemutar audio ringkas di bagian bawah layar untuk mendengarkan *preview* lagu sebelum mengunduh, guna memastikan versi lagu tepat (misalnya versi Studio vs Live vs Cover).

### 5.8 Pengaturan (Settings)
- **`[P0]` Halaman Pengaturan Terpusat**: Mengatur format & bitrate default, lokasi folder penyimpanan lokal, template penamaan file/folder, jumlah *concurrent downloads* (1–3), kebijakan *skip* duplikat, dan manajemen koneksi akun.

---

## 6. Kebutuhan Non-Fungsional (Non-Functional Requirements)

| Kategori | Kebutuhan |
| :--- | :--- |
| **Performa** | - Hasil pencarian tampil dalam **< 2 detik** (bergantung pada koneksi internet).<br>- Antarmuka tetap responsif saat antrean berisi puluhan hingga ratusan lagu.<br>- Pembaruan progres antrean dikirim secara *real-time* minimal setiap **500 ms** via SSE atau WebSocket. |
| **Keamanan & Privasi** | - Kredensial/cookie akun hanya disimpan di mesin lokal dan tidak pernah dikirim ke server pihak ketiga.<br>- File kredensial dimasukkan ke `.gitignore`, dilindungi hak akses OS (atau enkripsi *at-rest*).<br>- Server default hanya *bind* ke `127.0.0.1`; akses LAN (`0.0.0.0`) hanya aktif jika diaktifkan secara eksplisit oleh pengguna. |
| **Reliabilitas & Anti-Throttling** | - Mekanisme *auto-retry* dengan *exponential backoff* untuk gangguan jaringan sementara.<br>- Sanitasi otomatis karakter ilegal pada sistem file Windows (`\ / : * ? " < > |`) agar penulisan file tidak gagal.<br>- Pembaruan `yt-dlp` mudah dilakukan (`pip install -U yt-dlp` atau indikator versi di Settings) untuk menghadapi perubahan skema stream YouTube. |
| **Usability (UI/UX)** | - Tema *dark mode* modern yang familier bagi pengguna YouTube Music.<br>- Tata letak responsif untuk browser desktop dan ponsel.<br>- Mendukung *keyboard shortcut* (seperti menekan `/` untuk langsung fokus ke kolom Search). |

---

## 7. Rekomendasi Arsitektur Teknis & Tech Stack

### Tech Stack yang Direkomendasikan
- **Struktur Repositori**: **Monorepo** (satu repositori yang menyatukan frontend `apps/web`, backend `apps/api`, data runtime lokal, dan skrip orkestrasi `dev`/`build` dalam satu tempat).
- **Frontend**: **React + Vite + TypeScript + Tailwind CSS**
  - Antarmuka *Single Page Application* (SPA) yang cepat dan ringan. Pada mode produksi, hasil *build* statis dapat langsung disajikan oleh FastAPI sehingga pengguna cukup menjalankan **1 proses service**.
- **Backend**: **Python 3.11+ dengan FastAPI + Uvicorn**
  - Pemilihan Python memberikan akses *native* terbaik ke ekosistem pustaka YouTube Music dan audio processing tanpa pembungkus eksternal yang rapuh.
- **Core Libraries**:
  - `ytmusicapi`: Autentikasi sesi browser, pencarian lagu/album/artist/playlist, *autocomplete suggestions*, akses *Liked Songs* & *My Playlists*, serta pengambilan lirik.
  - `yt-dlp`: Ekstraksi stream audio beresolusi tinggi dengan dukungan file cookies akun pengguna.
  - `FFmpeg`: Konversi format audio (`MP3`, `M4A`, `OPUS`, `FLAC`) dan pemrosesan *container*.
  - `mutagen`: Penulisan metadata lengkap (`ID3v2.4`, `MP4 atoms`, `Vorbis/Opus comments`) termasuk menyematkan *cover art* resolusi tinggi.
- **Database**: **SQLite** (menggunakan SQLModel atau SQLAlchemy) untuk menyimpan tabel `settings`, `downloads` (status antrean & riwayat), dan `auth_state`.
- **Real-Time Communication**: **Server-Sent Events (SSE)** atau **WebSocket** (`/api/ws/queue` atau `/api/events/downloads`) untuk mendorong pembaruan progres unduhan ke UI.
- **Background Task Runner**: **Asyncio worker pool + `ThreadPoolExecutor`** yang dikendalikan dengan `asyncio.Semaphore` — ringan, tanpa ketergantungan eksternal seperti Redis atau Celery.

### Diagram Arsitektur Sistem

```mermaid
flowchart LR
    UI["Browser UI (React + Vite + Tailwind)"] <-->|"REST API + SSE / WebSocket"| API["FastAPI Backend (Uvicorn)"]
    API <-->|"Metadata, Search, Library"| YTMAPI["ytmusicapi"]
    API -->|"Download Queue Worker"| YTDLP["yt-dlp + FFmpeg + mutagen"]
    API <-->|"State & History"| DB[("SQLite Database")]
    YTMAPI <-->|"Authenticated Session / Cookies"| YTM["YouTube Music"]
    YTDLP <-->|"Audio Stream + Cover Art"| YTM
    YTDLP -->|"Audio + Metadata Tags"| FS[("Local Music Folder / ZIP Export")]
```

### Struktur Direktori Monorepo

```text
YoutubeDownload/
├── apps/
│   ├── api/                 # Backend FastAPI (Python 3.11+, ytmusicapi, yt-dlp, FFmpeg, mutagen)
│   │   ├── app/
│   │   │   ├── api/         # Endpoints (auth, search, browse, library, downloads, settings)
│   │   │   ├── core/        # Konfigurasi, SQLite DB, manajemen sesi/kredensial
│   │   │   ├── models/      # Model DB & skema Pydantic
│   │   │   ├── services/    # Wrapper ytmusicapi, worker yt-dlp, tagger FFmpeg/mutagen
│   │   │   └── main.py
│   │   ├── pyproject.toml
│   │   └── tests/
│   └── web/                 # Frontend SPA (React + Vite + TypeScript + Tailwind CSS)
│       ├── src/
│       │   ├── components/  # SearchBar, TrackRow, QueueDrawer, ConnectionWizard
│       │   ├── pages/       # Search, Album, Playlist, Artist, Library, History, Settings
│       │   ├── hooks/       # Listener SSE/WebSocket queue & API hooks
│       │   ├── lib/         # API client & tipe data
│       │   └── main.tsx
│       └── package.json
├── data/                    # Data runtime lokal (SQLite DB, cookies/auth — masuk .gitignore)
├── scripts/                 # Skrip helper (1-command dev runner & production build)
├── .gitignore
├── PRD.md
└── README.md
```

- **Mode Development**: Menjalankan `apps/api` (`uvicorn --reload`) dan `apps/web` (`vite` dengan proxy `/api`) secara paralel lewat 1 perintah dari root.
- **Mode Pemakaian Harian (Production Lokal)**: Hasil build statis `apps/web/dist` disajikan langsung oleh FastAPI (`apps/api`) sehingga cukup menjalankan 1 proses & 1 port lokal.

### Ringkasan API Endpoints Utama

| Kelompok | Endpoint | Fungsi |
| :--- | :--- | :--- |
| **Auth** | `GET /api/auth/status` | Memeriksa status sesi akun aktif dan profil terhubung. |
| | `POST /api/auth/connect` | Menyimpan dan memvalidasi cookies/headers dari Connection Wizard. |
| | `POST /api/auth/import-browser` | Mengimpor cookies langsung dari browser lokal *(opsional)*. |
| | `DELETE /api/auth/disconnect` | Menghapus kredensial lokal dan memutus koneksi akun. |
| **Search & Browse** | `GET /api/search` | Mencari konten dengan parameter `q` dan `filter` (`songs`, `albums`, `artists`, `playlists`). |
| | `GET /api/search/suggestions` | Mengambil saran kata kunci *autocomplete* *(P1)*. |
| | `GET /api/browse/album/{id}` | Mengambil detail dan daftar lagu dalam sebuah album. |
| | `GET /api/browse/playlist/{id}` | Mengambil detail dan daftar lagu dalam sebuah playlist. |
| | `GET /api/browse/artist/{id}` | Mengambil profil artist, top songs, album, dan singles. |
| **Library** | `GET /api/library/liked` | Mengambil daftar *Liked Songs* akun pengguna. |
| | `GET /api/library/playlists` | Mengambil daftar playlist milik akun pengguna. |
| | `GET /api/library/albums` | Mengambil daftar album tersimpan *(P1)*. |
| **Downloads & Queue** | `POST /api/downloads` | Menambahkan satu atau banyak lagu (*batch*) ke antrean unduhan. |
| | `GET /api/downloads/queue` | Mengambil status antrean aktif dan riwayat terbaru. |
| | `GET /api/events/downloads` | Stream SSE/WebSocket untuk progres unduhan *real-time*. |
| | `POST /api/downloads/{id}/retry` | Mengulangi unduhan yang gagal. |
| | `DELETE /api/downloads/{id}` | Membatalkan atau menghapus item dari antrean. |
| | `GET /api/downloads/{id}/file` | Mengirimkan file audio (atau `.zip` untuk batch) ke browser pengguna. |
| **Settings** | `GET /api/settings` | Mengambil konfigurasi aplikasi saat ini. |
| | `PUT /api/settings` | Memperbarui format default, direktori output, template nama file, dan batas concurrency. |

---

## 8. Panduan UI/UX & Struktur Halaman (Sitemap)

Antarmuka mengadopsi tata letak **3 area utama** yang intuitif dan responsif:

1. **Sidebar Kiri (Navigasi & Akun)**:
   - Menu utama: **Search / Home**, **Liked Songs**, **My Playlists**, **History**, **Settings**.
   - Kartu status akun di bagian bawah/atas sidebar (menampilkan status *Connected/Guest* serta pintasan *Reconnect*).
2. **Area Utama (Main Content)**:
   - **Top Bar**: Global Search Bar (dengan shortcut `/`) + status antrean ringkas.
   - **Konten Dinamis**:
     - Halaman Search dengan tab filter kategori dan daftar hasil lengkap tombol 1-klik Download.
     - Halaman Detail Album / Playlist / Artist dengan tombol **Download All** dan kotak centang *multi-select*.
     - Halaman **History** dan **Settings**.
3. **Queue Drawer / Bottom Bar**:
   - Bar ringkas di bagian bawah layar (menunjukkan lagu yang sedang diunduh, progres `%`, dan jumlah sisa antrean) yang dapat diperluas (*expand*) menjadi panel daftar antrean penuh.
   - *(Pada Phase 3)* Mini Audio Preview Player terintegrasi di bar bawah.

---

## 9. Roadmap Implementasi (Milestones)

### Phase 1 — MVP Core
- Setup struktur **Monorepo** (`apps/api` FastAPI + `apps/web` React/Vite/Tailwind + `SQLite` + skrip runner root).
- Fitur autentikasi akun via **Cookies / Headers** + **Connection Wizard** + mode *Guest fallback*.
- Fitur **Global Search** dengan filter kategori + halaman detail **Album & Playlist**.
- Mesin unduh 1-klik (`yt-dlp` + `FFmpeg` + `mutagen`) dengan *embedded metadata* & *cover art*.
- **Real-time Download Queue** (SSE/WebSocket), penyimpanan ke **Local Folder**, dan halaman **Settings** dasar.

### Phase 2 — Library & Batch Power Features
- Integrasi penuh **Library Pribadi** (*Liked Songs* & *My Playlists* termasuk *Private*).
- Dukungan **Multi-select** dan **Download All** untuk unduhan massal.
- Fitur **Download History** dan **Deteksi Duplikat** berbasis `videoId` (badge `Downloaded` + *auto-skip*).
- Mode **Browser Download** termasuk pengemasan `.zip` untuk unduhan playlist/batch.
- Kustomisasi **Template Penamaan File & Struktur Folder**.

### Phase 3 — Polish & Extras
- **Mini Audio Preview Player** untuk memverifikasi lagu sebelum mengunduh.
- **Search Suggestions / Autocomplete** dan riwayat pencarian lokal.
- **Auto-Embed Lirik** (ke tag audio atau file `.lrc`).
- Pemeriksa versi / pembaruan `yt-dlp` serta peningkatan keamanan untuk mode akses **LAN**.

---

## 10. Risiko & Mitigasi (Risks & Mitigations)

| Risiko | Dampak | Strategi Mitigasi |
| :--- | :--- | :--- |
| **Cookie / Sesi Akun Kadaluarsa** | Autentikasi gagal, Library pribadi tidak bisa diakses, atau kualitas Premium turun. | Deteksi error `401/403` dari `ytmusicapi`, tampilkan notifikasi jelas di UI dengan tombol **Reconnect** cepat di Connection Wizard. |
| **Rate-Limit / IP Throttling YouTube** | Unduhan gagal beruntun (*HTTP 429*) saat mengunduh playlist besar. | Batasi concurrency (default 2, maks 3), tambahkan jeda acak antar-unduhan batch, dan implementasikan *retry* dengan *exponential backoff*. |
| **Perubahan Internal API YouTube** | Ekstraksi stream (`yt-dlp`) atau katalog (`ytmusicapi`) tiba-tiba error. | Pisahkan wrapper service agar mudah diperbarui, tampilkan info versi `yt-dlp` & `ytmusicapi` di Settings, dan permudah proses *upgrade* paket. |
| **Karakter Ilegal pada Path Windows** | Gagal menyimpan file jika judul lagu/artis mengandung karakter seperti `:`, `?`, `*`, `"`, `/`. | Terapkan fungsi sanitasi nama file/folder standar Windows sebelum menulis ke disk dan batasi panjang path agar aman. |
| **Perbedaan Kualitas Akun Free vs Premium** | Pengguna akun gratis mengharapkan bitrate 256 kbps AAC yang hanya tersedia bagi akun Premium. | Tampilkan keterangan transparan pada UI mengenai kualitas stream yang tersedia sesuai status akun yang terhubung. |
| **Kepatuhan & Penggunaan Pribadi (ToS)** | Penyalahgunaan alat untuk distribusi ulang atau akses massal melanggar ketentuan layanan YouTube. | Rancang aplikasi khusus untuk penggunaan pribadi (*single-user / local-first*) tanpa fitur publikasi/sharing, serta cantumkan catatan tanggung jawab penggunaan di dokumentasi. |

---

## 11. Metrik Keberhasilan (Success Metrics)

1. **Zero Copy-Paste**: Pengguna dapat mencari dan mengunduh lagu dari awal hingga tersimpan dengan **0 kali** menyalin atau menempel tautan URL.
2. **Kecepatan Respon Antrean**: Waktu sejak tombol **Download** diklik hingga status berubah menjadi `Downloading` di antrean **< 3 detik**.
3. **Kelengkapan Metadata**: **> 95%** file audio yang berhasil diunduh memiliki metadata (`Title`, `Artist`, `Album`) dan *cover art* resolusi tinggi yang akurat.
4. **Stabilitas Batch Download**: Mengunduh playlist berisi **20+ lagu** berjalan stabil hingga selesai tanpa *freeze* pada antarmuka web dan tanpa menimpa/merusak file lain.

---

## 12. Pertanyaan Terbuka untuk Konfirmasi (Open Questions)

Sebelum masuk ke tahap desain teknis detail dan penulisan kode, mohon konfirmasi beberapa poin berikut:

1. **Model Penggunaan & Akses**: Apakah aplikasi ini hanya akan dipakai di **PC Windows lokal saja (`localhost`)**, atau juga ingin bisa diakses dari **HP di jaringan Wi-Fi/LAN yang sama**?
2. **Metode Penyimpanan Utama**: Apakah hasil unduhan ingin **langsung tersimpan ke folder lokal PC** (misalnya `D:\Music`), **diunduh lewat browser** (seperti file download biasa / `.zip`), atau **mendukung keduanya**?
3. **Preferensi Tech Stack**: Apakah Anda setuju menggunakan stack **Python (FastAPI) + React (Vite + Tailwind CSS)**, atau ada preferensi framework lain (misalnya Next.js)?
4. **Prioritas Fitur Tambahan**: Apakah fitur **Audio Preview Player** dan **Auto-Embed Lirik** ingin langsung dimasukkan ke dalam **Phase 1 (MVP)**, atau cukup dikerjakan pada **Phase 2 / Phase 3** setelah inti pencarian dan download stabil?
