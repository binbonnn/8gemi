import * as C from './core';

/* Mesin satu ronde Susun Kata (tanpa DOM, tanpa jam): ubin, input, skor, kombo, Huruf Emas, Joker, Petunjuk.
   Dipakai solo dan duel; waktu masuk lewat tick(elapsedMs). */

export interface Entry { kata: string; skor: number; emas: boolean; keyword: boolean; abaikan: boolean; waktu: number; pemilik?: 'host' | 'guest' | null }
export type Submit =
  | { t: 'kosong' }
  | { t: 'joker' }
  | { t: 'dobel'; kata: string }
  | { t: 'tolak'; kata: string; alasan: string; label: string }
  | { t: 'ok'; entry: Entry };

export interface RoundCfg {
  dict: C.Dict; rack: C.Rack; durasiMs: number; seed: number;
  minPanjang?: number; wajib?: string; jokerIdx?: number; bisaPetunjuk?: boolean; hanyaPanjang?: boolean; pemilik?: 'host' | 'guest' | null;
  /** Jadwal Emas dari host (duel); kosong → dihitung dari seed. */
  jadwal?: { detik: number; indeks: number[] }[];
}

const ALASAN: Record<string, string> = { kamus: 'tidak ada di kamus', huruf: 'huruf tidak tersedia di rak', panjang: 'minimal 3 huruf', joker: 'huruf pengganti Joker tidak cocok' };

export class Round {
  huruf: string[]; emas: number[]; jadwal: { detik: number; indeks: number[] }[]; emasTick = -1;
  skor = 0; streak = 0; short3 = 0; kata: Entry[] = [];
  pilih: number[] = []; input = ''; jokerHuruf = '';
  hint: { sisa: number; list: { kata: string; awal: string; panjang: number }[] } = { sisa: 3, list: [] };
  jokerIdx: number; selesai = false;
  /** Kata pasangan (Co-op): dihitung sebagai "sudah ditemukan". */
  pasangan = new Set<string>();

  constructor(readonly cfg: RoundCfg) {
    this.huruf = cfg.rack.huruf.slice(); this.emas = cfg.rack.emas.slice();
    this.jadwal = (cfg.jadwal ?? C.goldSchedule(cfg.seed, cfg.rack.huruf.length, cfg.rack.emas)).map((j) => ({ detik: j.detik, indeks: j.indeks.slice() }));
    this.jokerIdx = cfg.jokerIdx ?? this.huruf.indexOf('?');
  }
  get minPanjang(): number { return this.cfg.minPanjang ?? 3; }
  get bisaPetunjuk(): boolean { return !!this.cfg.bisaPetunjuk; }
  get dihitung(): Entry[] { return this.kata.filter((x) => !x.abaikan); }

  private cari(ch: string): number { for (let i = 0; i < this.huruf.length; i++) if (!this.pilih.includes(i) && this.huruf[i] === ch) return i; return -1; }
  private reset(): void { this.input = ''; this.pilih = []; this.jokerHuruf = ''; }

  /** Ketuk ubin (idx) atau ketik huruf. Kembalikan true bila input berubah. */
  tambah(ch: string, idx?: number): boolean {
    if (this.selesai) return false;
    const l = String(ch || '').toLowerCase().charAt(0);
    if (!l || !/[a-z?]/.test(l)) return false;
    let i = idx ?? this.cari(l);
    if (i < 0 && this.huruf.includes('?') && l !== '?') { i = this.huruf.indexOf('?'); if (this.pilih.includes(i)) return false; this.jokerHuruf = l; }
    if (i < 0 || this.pilih.includes(i)) return false;
    this.pilih.push(i);
    const u = this.huruf[i]!;
    this.input += u === '?' ? this.jokerHuruf || '?' : u;
    return true;
  }
  hapus(): boolean {
    if (!this.pilih.length) return false;
    const i = this.pilih.pop()!;
    this.input = this.input.slice(0, -1);
    if (this.huruf[i] === '?' && !this.pilih.some((p) => this.huruf[p] === '?')) this.jokerHuruf = '';
    return true;
  }
  setJoker(ch: string): void {
    if (this.jokerIdx < 0) return;
    this.jokerHuruf = ch.toLowerCase().charAt(0);
    const pos = this.input.indexOf('?');
    if (pos >= 0) this.input = this.input.slice(0, pos) + this.jokerHuruf + this.input.slice(pos + 1);
    else if (this.input.length < this.pilih.length) this.input += this.jokerHuruf;
  }
  /** Acak ubin; posisi Emas (sekarang dan jadwal) ikut berpindah. */
  acak(seed: number): void {
    const peta: Record<number, number> = {};
    const d = C.mulberry32(seed).shuffle(this.huruf.map((ch, i) => ({ ch, i })));
    d.forEach((x, pos) => { peta[x.i] = pos; });
    this.huruf = d.map((x) => x.ch);
    this.emas = this.emas.map((i) => peta[i]!);
    this.jadwal.forEach((j) => { j.indeks = j.indeks.map((i) => peta[i]!); });
    this.jokerIdx = this.huruf.indexOf('?');
    this.reset();
  }
  /** Waktu berjalan: geser Huruf Emas pada detik 30/60. Kembalikan indeks tick baru atau -1. */
  tick(elapsedMs: number): number {
    let t = -1;
    this.jadwal.forEach((j, i) => { if (elapsedMs >= j.detik * 1000) t = i; });
    if (t > this.emasTick) { this.emasTick = t; this.emas = this.jadwal[t]!.indeks.slice(); return t; }
    return -1;
  }
  petunjuk(): { kata: string; awal: string; panjang: number } | 'habis' | null {
    if (!this.bisaPetunjuk || this.hint.sisa <= 0 || this.skor < 15) return null;
    const p = C.pilihPetunjuk(this.cfg.rack, this.kata.map((x) => x.kata), { seed: this.cfg.seed, sudah: this.hint.list.map((h) => h.kata) });
    if (!p) return 'habis';
    this.hint.list.push(p); this.hint.sisa -= 1; this.skor -= 15;
    return p;
  }

  /** Kirim kata yang sedang disusun. */
  kirim(): Submit {
    if (this.selesai || this.input.length < 3) return { t: 'kosong' };
    const kata = this.input.toLowerCase();
    if (this.jokerIdx >= 0 && this.pilih.includes(this.jokerIdx) && !this.jokerHuruf) return { t: 'joker' };
    const cek = C.checkWord(this.cfg.dict, kata, this.huruf, this.jokerHuruf || undefined);
    if (this.kata.some((x) => x.kata === kata) || this.pasangan.has(kata)) { this.reset(); return { t: 'dobel', kata }; }
    const tolak = (alasan: string, label: string): Submit => { this.streak = 0; this.reset(); return { t: 'tolak', kata, alasan, label }; };
    if (!cek.ok) return tolak(cek.reason ?? 'tidak valid', ALASAN[cek.reason ?? ''] ?? 'tidak valid');
    if (this.minPanjang > 3 && kata.length < this.minPanjang) return tolak('pendek', `kurang dari ${this.minPanjang} huruf di level ini`);
    if (this.cfg.wajib && !kata.includes(this.cfg.wajib)) return tolak('wajib', `tidak memuat huruf ${this.cfg.wajib.toUpperCase()}`);
    const abaikan = !!this.cfg.hanyaPanjang && kata.length < 5;
    const pakai = this.pilih.map((i) => this.huruf[i]!);
    const emas = this.pilih.some((i) => this.emas.includes(i));
    const keyword = kata === this.cfg.rack.kataKunci;
    const skor = abaikan ? 0 : C.scoreWord({ kata, huruf: pakai, emas, kombo: C.comboMultiplier(this.streak), keyword, shortIndex: kata.length === 3 ? this.short3 : 0 });
    const entry: Entry = { kata, skor, emas, keyword, abaikan, waktu: Date.now(), pemilik: this.cfg.pemilik ?? null };
    this.kata.push(entry); this.reset();
    if (!abaikan) { this.skor += skor; this.streak += 1; if (kata.length === 3) this.short3 += 1; }
    return { t: 'ok', entry };
  }
}
