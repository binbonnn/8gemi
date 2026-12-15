# Verifikasi

Dijalankan nyata di lingkungan build (Chromium headless, Firebase diblokir; tidak ada penulisan ke Firebase asli).

| Cek | Hasil |
|---|---|
| `tsc --noEmit` (strict) | lulus |
| Vitest | 29/29 lulus |
| `vite build` | lulus |
| Sapuan tombol (hub, G1, G3, G2, Keluar, profil, konfirmasi) | 19 cek lulus, 0 galat konsol |
| Overflow horizontal + target sentuh ≥44px: 320×568, 375×667, 768×1024, 1024×768, 1280×800, 667×375, 844×390 × font 16px/24px | 0 pelanggaran |

| Duel dua pemain (dua tab, Firebase PALSU berbasis localStorage): G1 buat/gabung/kode salah/pemenang, G3 penalti hint tercatat + pemenang, G2 ronde 60 dtk + pemenang, host membatalkan room, gabung room tertutup ditolak | 17 cek lulus, 0 galat |
| Layout lobi/gabung/main duel: 320×568 font 24px, 667×375 | 0 pelanggaran |

Catatan jujur: duel diuji dengan pengganti Firebase yang MENIRU kunci slot dan tipe angka Rules, bukan Rules asli. Kecocokan penuh dengan Firestore Rules yang terbit hanya bisa dipastikan dengan menjalankannya di Firebase asli (atau emulator) di perangkat Anda.

Hanya bisa dipastikan di perangkat: bunyi (WebAudio), getaran, keyboard layar HP, address-bar dinamis, Firestore asli dengan Rules terbit.

## Tahap 4 — hasil uji (terhadap Firebase palsu, bukan Firebase asli)

- tsc strict bersih; vitest 56 tes lulus (engine 29, paritas memo 6, sesi/data memo 21).
- `tests/e2e/memo.cjs`: 35 cek lulus (harian 10 ronde semua mode, salah disengaja, simpan profil/papan/nama/pencapaian, keluar-konfirmasi, endless, boss).
- `tests/e2e/memo-viewport.cjs`: 280 audit lulus (7 ukuran x font 16/24px x 6 mode x brief/observe/recall), 0 overflow, 0 target < 44px.
- `sapuan-tombol.cjs` 19 cek, `duel.cjs` lulus (regresi).
- Belum terbukti: Firestore Rules asli untuk `memo_*` (fake hanya meniru hasOnly/int/pemilik), bunyi Echo di perangkat nyata, ketepatan ketukan ritme di layar sentuh.

## Tahap 4b — duel online Memo, profil, status harian (Firebase PALSU)

- tsc strict bersih; vitest 59 tes lulus.
- `memo.cjs` 38 cek (termasuk status harian + profil 1 sesi + pencapaian terbuka), `memo-profile.cjs` 12 cek (validasi nama, nama bentrok ditolak tanpa tulis profil, skema dokumen, 12 pencapaian terkunci), `duel-memo.cjs` 17 cek (dua tab: buat/gabung/hitung mundur/progres lawan/pemenang/simpan/batal/room tertutup).
- Regresi: `duel.cjs`, `duel-g2.cjs`, `sapuan-tombol.cjs`, `viewport.cjs`, `memo-viewport.cjs` (280) lulus.
- `memo-viewport-4b.cjs`: 70 audit (7 ukuran x font 16/24px x lobi profil kosong/terisi, modal daftar nama, modal gabung, layar duel menunggu): 0 overflow, 0 target < 44px. Satu bug ditemukan dan diperbaiki (modal/input meluap di 320/375px font 24px).
- Belum terbukti: Firestore Rules asli (fake hanya meniru kunci/tipe/pemilik), sinkron duel antar-perangkat nyata, bunyi di perangkat.

## Tahap 6 — Duel Refleks (Firebase PALSU, bukan Firebase asli)

- tsc strict bersih; vitest 90 tes lulus (paritas core vs sumber, mesin Trial, solo, mesin Match dua sisi termasuk kartu, WO, seri, ronde penentu, regresi WO saat snapshot memantul).
- `refleks.cjs` 40 cek (Uji T1–T4, ketuk dini, Maraton 60 dtk nyata, Harian + status, kalibrasi, buta warna tersimpan, statistik, payload `refleks_records`/`refleks_daily` sesuai aturan tiruan).
- `duel-refleks.cjs` 14 cek (kode, skema room, kode salah, gabung, latihan, 5 ronde, pemenang konsisten dua tab, hanya pemenang masuk `refleks_duel_wins`, keluar sengaja = abandoned).
- `duel-refleks-taktis.cjs` 6 cek (kartu terpasang, hasil konsisten, WO lawan keluar) — lulus 4 dari 4 jalan beruntun setelah harness diperbaiki.
- `refleks-viewport.cjs` 210 audit (7 ukuran x font 16/24px x beranda, pilih jenis, T1–T4 tunggu+stimulus, hasil, statistik, kalibrasi, duel pilih/lobi): 0 overflow, 0 target < 44px.
- Regresi lulus: sapuan-tombol, viewport, viewport-duel, memo (38), memo-profile (12), memo-viewport (280), memo-viewport-4b (70), duel, duel-g2, duel-memo (17).
- Temuan saat uji & sudah diperbaiki: tanda WO hilang (urutan snapshot lokal), layar tunggu menimpa pemilih kartu, kotak T4/chip <44px, form gabung meluap di font 24px, buta warna tidak ter-render saat prefs terpulih terlambat. Pesan duel hilang pada harness (localStorage lintas-tab) → harness kini memakai kunci Web Locks + transaksi optimistik; aplikasi juga membaca kartu lawan dari dokumen room sebagai cadangan.
- Belum terbukti: Firestore Rules asli untuk `refleks_*` (fake hanya meniru kunci/tipe/pemilik), ketepatan waktu reaksi di layar sentuh nyata (Playwright hanya mengetuk dengan penundaan), getar/bunyi, sinkron antar-perangkat nyata, latensi jaringan sungguhan.

## Tahap 7 — Tebak Kata Angkasa (Firebase PALSU, bukan Firebase asli)

- [TERVERIFIKASI] `tsc` bersih; vitest 126/126 (termasuk paritas core, solo, `kata-match` dua sisi); build asli dan build palsu sukses.
- [TERVERIFIKASI] e2e `kata.cjs` 26 OK (solo: kata tidak valid, kalah, menang harian, harian tak bisa diulang, statistik, Ekspedisi + Modul + dialog keluar; dokumen `kata_records`/`kata_daily` lolos pemeriksa bentuk Rules).
- [TERVERIFIKASI] e2e `duel-kata.cjs` 27 OK (dua tab: Sandi 3 ronde, lawan hanya lihat status, kata_duel_wins hanya pemenang, rematch; Co-op: pratinjau ketik, usul, reaksi, oper giliran, bintang sama).
- [TERVERIFIKASI] `kata-viewport.cjs` 84/84: 320/375/768/1024/1280 + 667×375 + 568×320, font 16 dan 24px, tanpa overflow horizontal, target sentuh ≥44px. Pengecualian: tombol keyboard virtual diaudit tinggi saja (≥44px); lebarnya ~28px di 320px karena 10 tombol per baris.
- [TIDAK DAPAT DIPASTIKAN] Firestore Rules asli, perangkat sentuh nyata, getar, suara: hanya bisa diuji di perangkat dan Firebase asli.

## Tahap 8 — Susun Kata (Firebase PALSU, bukan Firebase asli)

- [TERVERIFIKASI] `tsc` bersih; vitest 158/158 (termasuk paritas core, solo, `susun-match` dua sisi); build asli dan build palsu sukses.
- [TERVERIFIKASI] e2e `susun.cjs` 31 OK (Bebas dengan ketikan nyata, kata ditolak + laporan, ubin ketuk, petunjuk, Harian sekali per hari termasuk setelah keluar, Level 1 + kunci level, Statistik; payload `susun_records` sesuai aturan tiruan).
- [TERVERIFIKASI] e2e `duel-susun.cjs` 33 OK (dua tab: Race 3 ronde, Unik/Bersama, skor konsisten, hitung ulang tamu, `susun_duel_wins` hanya pemenang, rematch; Co-op: daftar bersama, kata sama tak dihitung ulang, reaksi, bintang/skor sama, 2 dokumen record).
- [TERVERIFIKASI] `susun-viewport.cjs` 70/70 dan `duel-susun-viewport.cjs` 140/140: 320/375/768/1024/1280 + 667×375 + 568×320, font 16 dan 24px, tanpa overflow horizontal, target sentuh ≥44px.
- [TERVERIFIKASI] Temuan saat uji, sudah diperbaiki: Enter pada ubin fokus, rak harian bergantung riwayat, form gabung dan stat Co-op meluap di 320px/font 24px, reaksi emoji terhapus saat render ulang.
- [TIDAK DAPAT DIPASTIKAN] Firestore Rules asli (fake hanya meniru kunci/tipe/pemilik), sinkron duel antar-perangkat nyata, seret ubin di layar sentuh nyata, getar dan suara.

## Tahap 9 — Piksel Prix (Firebase PALSU, bukan Firebase asli)
[TERVERIFIKASI] tsc bersih; vitest penuh lulus (termasuk paritas config/core/tracks lawan JS asli: 1200 langkah fisika acak berbenih identik; 10 sirkuit identik sampel/segmen/gerbang; `Sesi` 8 tes: 3 lap lewat gerbang, mundur tak menambah lap, reset +3 dtk, auto-reset diam 4 dtk, Gas Manual; bot pure-pursuit menyelesaikan 3 lap di 10 sirkuit).
[TERVERIFIKASI] e2e `piksel.cjs` 36 OK (kartu hub, pilih sirkuit, gas, jeda, keyboard, sentuh pointer, reset, F2 terapkan/ekspor/impor/reset/tuning, hasil, latihan, guard keluar, tanpa error konsol). `piksel-viewport.cjs` 118 OK: 320/375/768/1024/1280 + 667×375 + 568×320, font 16 dan 24 px; tanpa overflow horizontal, tombol ≥44px, stage 16:9 pas, overlay landscape hanya di portrait, panel F2 di dalam layar.
[TIDAK DAPAT DIPASTIKAN] rasa kemudi, 60 fps di ponsel nyata, kunci orientasi asli, sentuh multi-jari nyata, Rules/sinkron Firestore untuk `piksel`.
