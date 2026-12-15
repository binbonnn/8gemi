/* Piksel Prix: satu-satunya sumber konstanta (L4.1–L4.4). Semua angka bisa diubah dari panel F2. */

export interface Fisika {
  tabrak: { lebar: number; tinggi: number; spriteLebar: number; spriteTinggi: number };
  jalanLebarMin: number; jalanLebarMaks: number; radiusTikunganMin: number; radiusHairpin: number;
  trekPanjangMin: number; trekPanjangMaks: number;
  kecepatanPuncak: number; kecepatanNitro: number; akselerasi: number; akselerasiNitro: number; rem: number; redamanLepasGas: number;
  belok: { rendah: number; menengah: number; tinggi: number; ambangRendah: number; ambangMenengah: number };
  selipK: { aspal: number; remTangan: number; rumput: number; pasir: number };
  hujanK: number; ambangSelipDerajat: number;
  nitro: { kapasitas: number; drift: number; slipstream: number; pad: number; lapBersih: number; kuras: number; akselerasi: number; puncak: number; jarak: number; minimalDetik: number };
  dinding: { pantul: number; pengurangKecepatan: number };
  peredamBelok: number;
  kamera: { lookAhead: number; peredam: number };
  radialS: number; sudutCache: number; maksDrawImage: number;
  fps: { ambang: number; durasi: number; resolusi: [number, number] };
  resetPenalti: number; diamMaksDetik: number; langkah: number;
}
export interface Permukaan { grip: number; batas: number; k: number; getar: number }
export interface MobilSpec { nama: string; puncak: number; akselerasi: number; grip: number; rem: number; rumputBatas: number }
export interface AturanTuning { min: number; maks: number; maksUpgrade: number; total: number }
export interface Tuning { mesin: number; ban: number; rem: number; turbo: number }
export interface Palet { nama: string; jalan: string[]; latar: string[]; aksen: string; kerb: string[] }
export interface Cfg {
  fisika: Fisika; permukaan: Record<string, Permukaan>; mobil: Record<string, MobilSpec>; aturanTuning: AturanTuning;
  render: { lebar: number; tinggi: number; referensiLapPembagi: number; maxMobil: number; maxPartikel: number };
  ringA1: Ring;
}
export interface Ring { cx: number; cy: number; radius: number; lebar: number; dindingLuar: number }
/** Konfigurasi yang bisa disimpan (hasil F2): hanya `fisika` dan tuning yang ikut diubah. */
export interface Saved { fisika?: Partial<Record<keyof Fisika, unknown>>; tuning?: Tuning; [k: string]: unknown }

export const FISIKA: Fisika = {
  tabrak: { lebar: 14, tinggi: 8, spriteLebar: 16, spriteTinggi: 10 },
  jalanLebarMin: 56, jalanLebarMaks: 72, radiusTikunganMin: 45, radiusHairpin: 40,
  trekPanjangMin: 2200, trekPanjangMaks: 3600,
  kecepatanPuncak: 120, kecepatanNitro: 150, akselerasi: 60, akselerasiNitro: 1.4, rem: 150, redamanLepasGas: 0.6,
  belok: { rendah: 1.2, menengah: 2.6, tinggi: 1.8, ambangRendah: 0.15, ambangMenengah: 0.5 },
  selipK: { aspal: 9, remTangan: 2.5, rumput: 5, pasir: 5 },
  hujanK: 0.75, ambangSelipDerajat: 18,
  nitro: { kapasitas: 100, drift: 12, slipstream: 8, pad: 30, lapBersih: 25, kuras: 35, akselerasi: 1.4, puncak: 1.25, jarak: 40, minimalDetik: 1 },
  dinding: { pantul: 0.35, pengurangKecepatan: 0.4 },
  peredamBelok: 0.12,
  kamera: { lookAhead: 24, peredam: 0.15 },
  radialS: 0.004, sudutCache: 32, maksDrawImage: 500,
  fps: { ambang: 50, durasi: 3, resolusi: [320, 180] },
  resetPenalti: 3, diamMaksDetik: 4, langkah: 1 / 60
};
export const PERMUKAAN: Record<string, Permukaan> = {
  aspal: { grip: 1, batas: 1, k: 9, getar: 0 },
  kerb: { grip: 0.9, batas: 0.95, k: 9, getar: 0.5 },
  rumput: { grip: 0.55, batas: 0.55, k: 5, getar: 0 },
  pasir: { grip: 0.4, batas: 0.4, k: 5, getar: 0 },
  genangan: { grip: 0.35, batas: 0.7, k: 5, getar: 0 },
  oli: { grip: 0.15, batas: 0.6, k: 5, getar: 0 },
  booster: { grip: 1, batas: 1, k: 9, getar: 0 }
};
export const MOBIL: Record<string, MobilSpec> = {
  seimbang: { nama: 'Seimbang', puncak: 1, akselerasi: 1, grip: 1, rem: 1, rumputBatas: 0.55 },
  ngebut: { nama: 'Ngebut', puncak: 1.1, akselerasi: 0.95, grip: 0.88, rem: 1, rumputBatas: 0.55 },
  gesit: { nama: 'Gesit', puncak: 0.92, akselerasi: 1.1, grip: 1.12, rem: 1, rumputBatas: 0.55 },
  klasik: { nama: 'Klasik 80an', puncak: 0.97, akselerasi: 0.9, grip: 1, rem: 1.2, rumputBatas: 0.7 }
};
export const TUNING: AturanTuning = { min: 1, maks: 6, maksUpgrade: 8, total: 12 };
export const TUNING_BAWAAN: Tuning = { mesin: 3, ban: 3, rem: 3, turbo: 3 };
export const PALET: Record<string, Palet> = {
  sawah: { nama: 'Sawah Terasering', jalan: ['#4a4d57', '#3d4049'], latar: ['#5fa046', '#4f8a3a', '#3f7430'], aksen: '#6cb8c9', kerb: ['#d63a3a', '#f2f2f2'] },
  pesisir: { nama: 'Pesisir Senja', jalan: ['#55505f', '#46414f'], latar: ['#e0b97a', '#caa066', '#2f6f9f'], aksen: '#ff9e5e', kerb: ['#e2573a', '#f6e8d0'] },
  kota: { nama: 'Kota Lama', jalan: ['#44464f'], latar: ['#8a7f74', '#75695f', '#b0654a'], aksen: '#1e1e24', kerb: ['#f2c230', '#222222'] },
  bromo: { nama: 'Kaldera Bromo', jalan: ['#3a3b44'], latar: ['#6b665f', '#59544e', '#b9c0c9'], aksen: '#d9772b', kerb: ['#c93b3b', '#eaeaea'] }
};
export const RENDER = { lebar: 384, tinggi: 216, referensiLapPembagi: 72, maxMobil: 6, maxPartikel: 400 };

export const RING_A1: Ring = { cx: 192, cy: 108, radius: 150, lebar: 64, dindingLuar: 12 };

export const deepCopy = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
/** Gabung dalam: nilai `extra` menimpa `base`; objek digabung, bukan diganti. */
export function deepMerge<T extends Record<string, unknown>>(base: T, extra: unknown): T {
  const out: Record<string, unknown> = { ...base };
  if (isObj(extra)) for (const k of Object.keys(extra)) {
    const v = extra[k];
    if (isObj(v) && isObj(out[k])) out[k] = deepMerge(out[k] as Record<string, unknown>, v);
    else if (v !== undefined) out[k] = v;
  }
  return out as T;
}
/** Konfigurasi aktif = bawaan + setelan F2 tersimpan. */
export function makeCfg(saved?: unknown): Cfg {
  const dasar: Cfg = { fisika: deepCopy(FISIKA), permukaan: deepCopy(PERMUKAAN), mobil: deepCopy(MOBIL), aturanTuning: deepCopy(TUNING), render: deepCopy(RENDER), ringA1: deepCopy(RING_A1) };
  if (!isObj(saved)) return dasar;
  const f = isObj(saved.fisika) ? deepMerge(dasar.fisika as unknown as Record<string, unknown>, saved.fisika) as unknown as Fisika : dasar.fisika;
  return { ...dasar, fisika: f };
}
