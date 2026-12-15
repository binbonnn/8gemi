export type GameId = 'multiply' | 'knowledge' | 'advmath';

export interface QuizConfig {
  id: GameId;
  kind: 'timed' | 'rapid';
  glyph: string;
  title: string;
  kicker: string;
  tagline: string;
  description: string;
  counts: number[];
  defaultCount: number;
  rules: string[];
}

export const CONFIG: Record<GameId, QuizConfig> = {
  multiply: {
    id: 'multiply', kind: 'timed', glyph: '×', title: 'Perkalian 1–10', kicker: 'Kuis edukasi · dasar',
    tagline: 'Hitung secepat mungkin. Tidak ada penalti waktu—yang dikejar murni kecepatan dan ketelitian.',
    description: 'Pilih 10, 20, atau 30 soal. Jawab lewat keypad. Hint membuka tabel perkalian 1–10 tanpa penalti. Papan peringkat diurutkan dari waktu tercepat, lalu kesalahan paling sedikit.',
    counts: [10, 20, 30], defaultCount: 20,
    rules: [
      'Waktu berhenti tepat saat soal terakhir terjawab benar. Tidak ada penalti untuk jawaban salah.',
      'Jawaban salah hanya menambah jumlah kesalahan; soal tetap bisa dijawab lagi.',
      'Peringatan muncul saat stopwatch mencapai 03:00.',
      'Hint membuka seluruh tabel perkalian 1–10 dan tidak menambah waktu. Papan terpisah untuk 10, 20, dan 30 soal.'
    ]
  },
  knowledge: {
    id: 'knowledge', kind: 'rapid', glyph: '?', title: 'Pengetahuan Dasar', kicker: 'Kuis edukasi · cepat',
    tagline: 'Enam puluh detik. Empat pilihan. Setiap jawaban salah bisa jadi pembahasan.',
    description: 'Jawab sebanyak mungkin dalam 60 detik. Skor ditulis dalam desimal: benar di klik pertama 1,0; klik kedua 0,7; klik ketiga 0,3. Klik opsi salah untuk membaca penjelasannya.',
    counts: [1], defaultCount: 1,
    rules: [
      'Benar pada klik ke-1 1,0; klik ke-2 0,7; klik ke-3 0,3. Hint membuat poin maksimum 0,3.',
      'Opsi salah tidak langsung hangus: klik lagi untuk membuka atau menutup penjelasan opsi tersebut.',
      'Hint menyisakan satu pengecoh; setelah dua klik salah hint tidak tersedia. Soal hangus hanya bila tidak ada pengecoh yang bisa dipilih lagi (−1,0).',
      'Bonus beruntun untuk benar di klik pertama tanpa hint: 5 +3,0; 10 +7,0; kelipatan 5 berikutnya +10,0. Papan menyimpan 10 skor teratas.'
    ]
  },
  advmath: {
    id: 'advmath', kind: 'timed', glyph: '✦', title: 'Perkalian Lanjutan', kicker: 'Kuis edukasi · lanjutan',
    tagline: 'Angka lebih besar dan hint punya masa berlaku. Rencanakan kapan harus membuka petunjuk.',
    description: 'Dua ribu soal matematika lanjutan dalam empat pilihan. Pilih 10, 20, atau 30 soal. Penalti salah kumulatif dan tiap hint hanya bisa diakses selama jendela waktunya.',
    counts: [10, 20, 30], defaultCount: 20,
    rules: [
      'Jumlah soal 10/20/30, bawaan 20. Waktu akhir dikunci saat soal terakhir selesai: aktual + seluruh penalti.',
      'Penalti salah kumulatif per soal: +60, +180, +300 detik; kesalahan ketiga menghanguskan soal.',
      'Hint 1 +100 dtk (akses 30 dtk), hint 2 +200 dtk (30 dtk), hint 3 +300 dtk (45 dtk dan soal hangus). Buka ulang dalam jendela aktif tanpa penalti baru.',
      'Hint yang lewat masa aksesnya berstatus “Hangus 🔥”. Peringkat: waktu, lalu hangus, hint, lalu kesalahan.'
    ]
  }
};

export const boardKey = (cfg: QuizConfig, count: number): string =>
  cfg.kind === 'rapid' ? cfg.id : `${cfg.id}:${count}`;
