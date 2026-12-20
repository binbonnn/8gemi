# Usulan Firestore Rules: papan kategori

Papan Reaksi (8/16/24 soal), Katakunci (4/5/6 huruf), Susun Kata (6/7/8 huruf) dan Piksel Prix tidak bisa
memakai koleksi lama karena rules lama memakai `hasOnly` dan tidak punya field untuk kategori tersebut.
Aplikasi menulis ke `category_boards/{board}/entries/{id}`. Sebelum aturan di bawah dipasang, penulisan ditolak
server dan papan tetap kosong (tidak ada simpanan lokal).

```
match /category_boards/{board}/entries/{id} {
  allow read: if true;
  allow create: if request.auth != null
    && board.matches('^(refleks_n_(8|16|24)|kata_t_[456]|susun_bebas_[678]|piksel_[a-z0-9_-]{1,24})$')
    && request.resource.data.keys().hasOnly(['name','avatar','uid','v','score','timeMs','detail','ts'])
    && request.resource.data.uid == request.auth.uid
    && request.resource.data.name is string && request.resource.data.name.size() <= 24
    && request.resource.data.avatar is string && request.resource.data.avatar.size() <= 16
    && request.resource.data.v is number && request.resource.data.score is number
    && request.resource.data.timeMs is number && request.resource.data.detail is number
    && request.resource.data.ts is number;
  allow update, delete: if false;
}
```
Field: `v` = kunci urut naik (waktu ms untuk papan waktu, `-skor` untuk Susun). Sesuaikan batas nilai bila perlu.
