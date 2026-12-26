# Akun pemain

- Username 3–16 karakter, huruf dan angka, unik tanpa membedakan huruf besar/kecil.
- Password 6–64 karakter, disimpan Firebase Authentication (tidak ada di Firestore).
- Ganti username: sekali per 3 hari sejak ganti terakhir. Avatar bebas.
- Papan peringkat menampilkan nama dan avatar terkini (accounts/{uid}).
- Satu perangkat boleh banyak akun; pindah lewat profil, "Ganti akun".

## Setup Firebase Console (sekali)
1. Authentication > Sign-in method: aktifkan **Email/Password** (Anonymous tetap aktif).
2. Firestore > Rules: ganti seluruh isinya dengan `firestore.rules`, Publish.

## Pemain lupa password
Tidak ada pemulihan mandiri. Admin:
1. Firestore > `usernames/{username huruf kecil}`: catat `email` dan `uid`.
2. Authentication > Users: cari email itu, hapus.
3. Firestore: hapus dokumen `usernames/{...}` tadi.
4. Pemain membuat akun baru dengan username yang sama. Statistik pribadi mulai dari nol; skor lama tetap di papan.
