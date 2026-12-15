# Peta lama → baru

| Lama (gemigemi) | Baru |
|---|---|
| `window.GH` global, IIFE | modul ES, tipe TypeScript |
| `core/util.js` | `core/util.ts`, `engine/rng.ts` |
| `core/router.js` | `core/router.ts` (rute dimuat malas lewat `ROUTE_LOADERS`) |
| `core/store.js` | `core/store.ts` (hanya data G1–G3; kolom game lain dibawa utuh agar tidak terhapus) |
| `core/cloud.js` (compat 10.14) | `core/cloud.ts` (SDK modular v11) |
| `core/ui.js`, `audio.js` | `core/ui.ts`, `core/audio.ts` |
| `game-quiz.js` (2.573 baris) | `engine/*` (logika murni, 24 tes) + `games/quiz/*` (tampilan) |
| `js/data/knowledge.js`, `advmath.js` | `data/*.json` (id, kategori, soal, opsi, kunci, penjelasan/petunjuk; 2.000 soal, isi sama) |

## Catatan keamanan data
- `user_data/{uid}` ditulis dengan `...dokumen lama` agar kolom milik Game 4–9 tidak hilang saat G1–G3 menyimpan.
- Payload skor hanya memuat field yang diizinkan Rules (`hasOnly`).
- Kunci Firebase dibaca dari `.env` (tidak ada di kode/ZIP).

## Tahap 4 — Memo Mayhem (solo)

- `src/games/memo/core.ts`: port mekanis `memo-core.js`, diberi `// @ts-nocheck`. Kebenarannya dibuktikan `tests/memo-core.parity.test.ts` (keluaran identik dengan file asli untuk >2000 kombinasi ronde, skor, validasi, rencana ronde).
- `session.ts` (mesin sesi murni), `phases.ts` (penjadwal fase), `data.ts` (12 pencapaian, kunci papan, payload), `cloud.ts` (transaksi profil + sesi + papan), `view.ts` (UI).
- Perbaikan dari audit: mode Echo kini berbunyi (asli hanya visual), skor bulat tanpa desimal, tombol/target >= 44px, `aria-pressed`, Enter melanjutkan, nama profil Memo cadangan otomatis bila nama bentrok.
- Sesi disimpan satu kali per sesi (sid tetap) sehingga "Coba lagi" tidak menggandakan data; kegagalan simpan tampil jelas dengan tombol coba lagi.
- Tahap 4b: duel online Memo (`memo_duels`, ronde identik dari tuan room, pemenang = skor tertinggi, seri = tanpa pemenang, sesi duel disimpan + pencapaian Pemenang Duel); panel Profil Memo di lobi (nama · sesi, statistik, 12 pencapaian, "Daftarkan nama Memo" lewat transaksi `memo_names`+`memo_profiles`; nama permanen setelah terdaftar sesuai Rules); status harian "Sudah dimainkan · skor" disimpan di `user_data.daily` (kunci tanggal, sama dengan aplikasi lama).
- Perbaikan umum: modal tidak lagi meluap horizontal pada font 24px di layar 320–375px (grid `minmax(0,1fr)`, input `width:100%`).
- Belum (G1–G3 dan Memo): tabel kemenangan duel (`*_duel_wins`), rematch, duel satu perangkat, halaman profil lanjutan.

## Tahap 6 — Duel Refleks

Aturan sama dengan aplikasi asli. Perbaikan dari audit:
- Kirim pesan duel = transaksi baca-tambah-tulis (asli: dua pemain menimpa pesan satu sama lain); pesan sendiri tidak dipantulkan.
- Detak 5 dtk + deteksi lawan diam (peringatan 10 dtk, WO 20 dtk) atau keluar sengaja: yang tersisa menang. Tanda WO tampil benar walau snapshot lokal memantul seketika.
- Hanya pemenang yang dihitung di `refleks_duel_wins` (asli bisa mengkredit pihak yang salah).
- Kalibrasi dirancang ulang (offset ketuk, batas 80 ms); rata-rata < 100 ms tidak diunggah ke papan (anti-curang).
- Kartu: dihitung terpakai sekali (asli dobel), patch kartu lewat jalur bertitik `cards.<kursi>`, kartu lawan juga dibaca dari dokumen room sebagai cadangan bila pesan hilang, nilai dari lawan dijepit ke rentang aman.
- Pemilih kartu tidak lagi tertimpa layar tunggu bila lawan memilih lebih dulu.
- Skema Firestore tetap: `refleks_records`, `refleks_daily`, `refleks_duels`, `refleks_duel_wins`.

## Tahap 7 — Tebak Kata Angkasa

| Lama | Baru |
|---|---|
| `js/kata-core.js`, `words.js` | `src/games/kata/core.ts`, `words.json` (paritas diuji 3000 pasangan tebakan, 400 hari harian/Ekspedisi) |
| `js/game-kata.js` (solo) | `view.ts`, `solo.ts`, `render.ts` |
| `js/game-kata.js` (duel) | `match.ts` (mesin murni), `duel.ts` (tampilan + jaringan) di atas `MsgRoom` |

Bug sumber yang diperbaiki:
- Skor solo bisa 220 (6 huruf, 1 percobaan) padahal Rules menolak >200 → `soloScore` dijepit 0..200.
- Lencana "Tanpa Modul" mustahil diraih (penghitung di-reset tiap sektor) → penghitung tidak di-reset.
- Lencana "Rapi" tidak pernah diberikan → kini 10 kemenangan bersih.
- Streak harian memakai zona waktu perangkat → kini hitung hari WIB.
- Misi harian bisa diulang dengan keluar di tengah permainan → ditandai saat mulai.
- Co-op: tebakan salah tamu tidak mengembalikan giliran sampai 45 dtk habis → host mengoper segera.
- Ekspedisi hanya dicatat sekali.

## Tahap 8 — Susun Kata

| Lama | Baru |
|---|---|
| `js/susun-core.js`, `susun-words.js` | `src/games/susun/core.ts`, `words.json` (paritas diuji: kamus/indeks, 4000 kombinasi skor, subkata + Joker, 60 rak + jadwal Emas, level 1–30, verifikasi Race) |
| `js/game-susun.js` (solo) | `view.ts`, `play.ts` (mesin ronde murni), `solo.ts` (statistik/lencana), `render.ts` |
| `js/game-susun.js` (Race/Co-op) | `match.ts` (mesin murni), `duel.ts` (tampilan + jaringan) di atas `MsgRoom('susun_rooms')` |

Bug sumber yang diperbaiki:
- Co-op asli menulis field `kataCoop`, `jumlahKata`, `jeda` dan `phase:'result'` ke `susun_rooms`; Firestore Rules asli menolaknya (`hasOnly` + daftar phase) sehingga patch gagal diam-diam. Kini memakai field yang diizinkan (`kata`, `skor`, `hasil`, `progres`, phase `finished`).
- Rak dikirim penuh beserta seluruh `kataValid` lewat jaringan; kini hanya huruf, posisi Emas, kata kunci; kedua sisi menghitung kataValid sendiri.
- Waktu mulai memakai jam perangkat tuan rumah (selisih jam merusak timer tamu); kini relatif terhadap waktu terima.
- Tantangan Harian bisa diulang dengan keluar di tengah ronde → ditandai saat mulai.
- Rak Harian/Level bergantung riwayat rak terakhir (tidak deterministik antar pemain); kini riwayat hanya untuk Bebas dan Kata Panjang.
- `audio.tick` tidak ada → memakai bunyi yang ada. Skor dijepit sesuai Rules saat unggah. Streak harian dihitung dari hari WIB.
- Enter pada ubin yang sedang fokus tidak mengirim kata → kini mengirim.
- Bonus kata kunci di Race diverifikasi host terhadap kata kunci rak (asli mempercayai klaim klien); skor dasar dijepit 0..1000 per kata.
- Pesan `emas` redundan dihapus; tiap sisi menjalankan jadwal Emas dari payload yang sama. Progres Race dibatasi tiap 1,5 dtk agar log pesan (maks 200) tidak penuh. WO Race 6 dtk. Jika hasil Co-op tuan rumah tidak datang dalam 8 dtk, tamu menghitung sendiri.
- Skema Firestore tetap: `susun_records`, `susun_daily`, `susun_duel_wins`, `susun_rooms`.

## Tahap 9 — Piksel Prix
Aturan, angka fisika, 10 sirkuit, kontrol, dan tata letak sama dengan aslinya (`piksel-config/core/tracks.js`, `game-piksel.js`). Perbaikan:
1. **Cloud save rusak bila `piksel` ikut tersimpan.** `validHubState()` di `firestore.rules` memakai `hasOnly([...])` tanpa `piksel`; payload asli yang memuat `piksel` akan ditolak seluruhnya (semua game ikut gagal sinkron). Sekarang data Piksel hanya di memori tab, kecuali `VITE_PIKSEL_SYNC=1`. Untuk mengaktifkan: tambahkan `'piksel'` ke daftar `hasOnly` dan `(!('piksel' in request.resource.data) || request.resource.data.piksel is map)`, deploy Rules, lalu set env. **Belum diuji di Firestore asli.**
2. **Rekor tidak bisa dicurangi lewat F2.** Aslinya rekor tercatat walau fisika diubah (mis. kecepatan puncak 500). Sekarang rekor hanya dicatat dengan konstanta bawaan; hasil menampilkan pesan bila ditolak.
3. Field F2 kosong ditolak (aslinya `Number('')` = 0 diterima diam-diam); impor JSON menolak nilai non-angka pada konstanta; tuning impor tetap divalidasi 1–6 total 12.
4. F2 dari dalam balapan otomatis menjeda (aslinya mobil terus jalan di belakang panel).
5. Cache sirkuit dibuang tiap mulai balapan (F2 bisa mengubah lebar jalan).
6. Sirkuit `target`/panjang, fisika, `mulberry32`, Catmull-Rom: tidak diubah (dibuktikan tes paritas).
