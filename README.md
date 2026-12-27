# Game Hub (build ulang bersih) — Tahap 1

Vite 5 + TypeScript (strict) tanpa framework UI. Tahap ini berisi fondasi, beranda, Game 1–3, dan duel online 1 lawan 1 untuk ketiganya.
Game 4 (Memo Mayhem) dan Game 6 (Duel Refleks: Uji, Maraton, Harian, Statistik, Kalibrasi, duel online Klasik/Campur/Taktis) sudah lengkap. Game 7 (Tebak Kata Angkasa: solo + Balapan Sandi + Co-op) juga lengkap. Game 5 (Nusantara) sengaja dikerjakan paling akhir; Game 8 (Susun Kata: Bebas, Harian, 30 Level, Kata Panjang, Statistik, Race Unik, Co-op) juga lengkap. Game 9 menyusul (kartunya tampil sebagai "Segera hadir").

## Menjalankan
**Jangan buka `index.html` dengan Live Server** (halaman putih: berkasnya TypeScript yang harus dikompilasi Vite). Pakai `npm install` lalu `npm run dev`, atau buka folder `dist/` hasil `npm run build` bila sudah ada.
```
npm install
npm run dev        # server pengembangan
npm run check      # typecheck + tes + build
npm run preview    # lihat hasil build
```
Tanpa konfigurasi Firebase, aplikasi berjalan sebagai tamu (skor hanya di memori tab).
Untuk papan global: salin `.env.example` menjadi `.env`, isi nilai dari Firebase Console.
Firestore Rules yang sudah terbit tidak perlu diubah: nama koleksi dan field sama persis.

## Struktur
```
src/
  main.ts            boot, rute malas, pemulihan profil
  hub.ts             beranda + dialog profil
  core/              util, router (+penjaga keluar), ui (modal/toast/hitung mundur), audio, cloud (Firebase), store, room (duel Firestore)
  engine/            logika murni tanpa DOM: rng, questions, scoring, sessions, rank, duel  <- diuji Vitest
  games/quiz/        config, shared (papan), quiz (tampilan G1/G2/G3), duel (lobi, sinkron, hasil duel)
  data/              knowledge.json, advmath.json (2.000 soal masing-masing, dimuat malas)
  styles/main.css    satu berkas gaya
tests/engine.test.ts 29 tes aturan (termasuk duel)
tests/fake-firebase/ pengganti Firebase untuk uji lokal (bukan untuk dikirim)
tests/e2e/           skrip Playwright (sapuan tombol, matriks viewport)
```

## Aturan permainan (tidak diubah)
G1: 100 pasangan, riwayat reset saat sisa < jumlah soal, tanpa penalti, peringatan 03:00, keypad maks 6 digit, jeda 480 ms.
G2: 60 dtk, poin 1,0/0,7/0,3, hint maks 0,3, hangus −1,0, bonus beruntun 5:+3,0 10:+7,0 tiap 5 berikutnya +10,0, papan 10.
G3: penalti salah 60/180/300, hint 100/200/300 dtk (akses 30/30/45 dtk), hint 3 menghanguskan soal, peringkat waktu→hangus→hint→salah.

## Bug audit yang diperbaiki
1. Tombol "Keluar" mati di G1/G3 → semua game memakai satu tombol "← Beranda" + dialog konfirmasi yang sama.
2. Teks bocor "ZIP/PRD/rebuild" di antarmuka → dihapus; uji otomatis memeriksanya.
3. Teks Inggris campur dan banner tamu → seluruh teks Indonesia, banner tamu jelas.
4. Target sentuh <44px → semua tombol/tautan/input ≥ 44px (diuji di 7 ukuran layar × 2 ukuran font).
5. Hitung mundur panjang dan tak bisa dilewati → 3 detik, bisa dilewati (ketuk / Enter / Spasi).
6. aria-pressed hilang → ada di pilihan jumlah soal, avatar, tombol suara. `prefers-reduced-motion` dihormati.
7. Ikon toast `type:'error'` salah → ikon per jenis.
8. Unggah skor gagal diam-diam → toast jelas (tersimpan / hanya sesi ini / gagal + alasan) dan tombol "Coba simpan lagi".
9. Kebocoran listener saat pindah halaman → semua listener memakai AbortController.

## Duel online
Buat room (kode 5 karakter) atau gabung dengan kode. Wajib profil terdaftar dan Firebase aktif; tamu tidak menulis room.
Tuan room memulai hitung mundur 3 detik (tidak bisa dilewati), soal identik dari dokumen room, progres lawan tampil saat bermain.
Pemenang: G1 yang lebih dulu selesai, lalu waktu, lalu kesalahan; G2 skor, hint, hangus; G3 waktu+penalti, hangus, hint, kesalahan; sama = seri.
Lawan yang tidak memberi tanda hidup 45 detik setelah kamu selesai dianggap terputus dan kamu menang.
Uji lokal tanpa Firebase asli: `npx vite build --config vite.fake.config.ts`, `npx vite preview --config vite.fake.config.ts --port 4174`, lalu `node tests/e2e/duel.cjs`.

## Belum termasuk (tahap berikutnya)
Tabel kemenangan duel (`*_duel_wins`), rematch, duel satu perangkat, Game 5–9, halaman profil lanjutan.

## Duel Refleks (Game 6)
- Solo: Uji (5 percobaan per jenis T1 Sinyal / T2 Bidik / T3 Pilih / T4 Kotak), Maraton 60 dtk, Harian (7 percobaan, 1 skor per hari WIB), Statistik, Kalibrasi (offset perangkat maks 80 ms).
- Duel: kode room 5 karakter, terbaik dari 5 ronde menentukan, ronde 6 penentu tanpa kartu, seri < 5 ms diulang. Mode Klasik (T1), Campur, Taktis (kartu Perisai/Gandakan/Batal/Kabut, tiap kartu sekali).
- Kode: `src/games/refleks/{core,trial,solo,match,layout,arena,view,duel}.ts`, transport pesan `src/engine/net.ts` (`MsgRoom`, dipakai ulang untuk Kata/Susun).
- Uji: `tests/refleks-*.test.ts` (paritas core, mesin Trial, solo, mesin Match dua sisi), e2e `refleks.cjs`, `duel-refleks.cjs`, `duel-refleks-taktis.cjs`, `refleks-viewport.cjs`.

## Tebak Kata Angkasa (Game 7)

- Mode: Misi Harian (sekali sehari, WIB), Latihan Bebas, Ekspedisi (5 sektor, modifier, Modul), Statistik & 10 Lencana, Balapan Sandi (duel 3 ronde), Co-op Bergantian.
- Kode: `src/games/kata/{core,solo,words,render,view,host,match,duel}.ts`, daftar kata `words.json` (dimuat malas), transport `src/engine/net.ts` (`MsgRoom('kata_rooms')`).
- Uji: `tests/kata-core.parity.test.ts` (paritas dengan core asli), `kata-solo.test.ts`, `kata-match.test.ts` (dua sisi, jam palsu), e2e `kata.cjs`, `duel-kata.cjs`, `kata-viewport.cjs`.
- Duel Kata hanya mengirim STATUS tebakan (Tepat/Lain/Kosong) ke lawan, tidak pernah huruf.
- `tests/e2e/.kcore.cjs` dibuat dari core.ts untuk e2e: `npx esbuild src/games/kata/core.ts --bundle --platform=node --format=cjs --outfile=tests/e2e/.kcore.cjs`.

## Susun Kata (Game 8)
- Mode: Latihan Bebas, Tantangan Harian (sekali per hari WIB), 30 Level, Kata Panjang, Statistik + 7 lencana, Race Unik (3 ronde), Co-op Bersama.
- Kode: `src/games/susun/{core,words,play,solo,render,view,host,match,duel}.ts`, kamus `words.json` (dimuat malas), transport `MsgRoom('susun_rooms')`.
- Uji: `susun-core.parity.test.ts` (paritas dengan core asli), `susun-solo.test.ts`, `susun-match.test.ts` (dua sisi, jam palsu), e2e `susun.cjs`, `duel-susun.cjs`, `susun-viewport.cjs`, `duel-susun-viewport.cjs`.
- `tests/e2e/.score.cjs` dibuat dari core.ts: `npx esbuild src/games/susun/core.ts --bundle --platform=node --format=cjs --outfile=tests/e2e/.score.cjs`.
- Daftar kata lawan di Race tidak dikirim saat bermain; hanya jumlah dan skor dasar.

## Piksel Prix (Game 9)
Balapan 3D (three.js r128) di 12 sirkuit melawan 5 bot (Santai/Pro/Ace), 2/3/5 lap, cuaca acak, kamera Close/Wide/Drone + spion. Kemudi keyboard (W/↑ gas, S/↓ rem, A/D belok, Spasi/Shift turbo, C kamera, B spion, R reset, P jeda, M suara) dan tombol sentuh. Papan skor hanya menerima balapan 3 lap. Duel 1v1: tanpa bot, cuaca sama di kedua HP, progres lawan tampil di HUD. Kode: `src/games/piksel/view.ts` (lobi dan alur) dan `src/games/piksel/apex/` (dunia, fisika, kamera, HUD, kontrol, suara).
- Kode: `src/games/piksel/{config,core,tracks,sesi,view}.ts`. `core`/`tracks` = port 1:1 dari file asli (diuji paritas lawan salinan asli di `tests/fixtures/`).
- Preferensi dan rekor pribadi disimpan di memori tab. Untuk menyimpannya ke akun: patch Rules (lihat `docs/MIGRASI.md` Tahap 9) lalu `VITE_PIKSEL_SYNC=1`.

> **Nusantara Sirna (Game 5) disembunyikan dari hub untuk sementara** (kartu dihapus dari `src/hub.ts`). Belum ada kode game-nya; tambahkan kartu `nusantara` lagi saat game siap.

## Deploy ke GitHub Pages
Pages harus memakai hasil build (`dist`), bukan source. Workflow `.github/workflows/pages.yml` membangun dan men-deploy otomatis tiap push ke `main`.
1. Repo → Settings → Pages → Build and deployment → Source: **GitHub Actions**.
2. (Opsional, untuk fitur cloud) Settings → Secrets and variables → Actions → tambahkan secret `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`. Tanpa secret, game tetap jalan tanpa sinkron cloud/duel online.

## Menu game: Main solo + Duel/Party
Bawaan: tiap game hanya menampilkan **Main solo** (mode dasar) dan **Duel / Party**, seperti Game 1–3. Statistik, lencana, dan profil tetap ada.
Disembunyikan (kodenya tetap ada): Memo (Harian, Endless, Boss, modifier, papan), Refleks (Maraton, Harian), Kata (Misi Harian, Ekspedisi), Susun (Harian, 30 Level, Kata Panjang).
Untuk menampilkan semuanya, build dengan `VITE_MODE_LENGKAP=1` (saklar ada di `src/core/features.ts`). Tes e2e lama dijalankan pada build lengkap; `tests/e2e/menu-sederhana.cjs` menguji tampilan sederhana (port 4181, `vite preview -c vite.fake.config.ts --outDir dist-simple`).
Catatan Memo: Main solo = Latihan (tanpa skor), jadi papan lokal/global Memo disembunyikan di tampilan sederhana.
