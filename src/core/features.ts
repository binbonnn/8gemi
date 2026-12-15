/** Tampilan menu game.
 *  false (bawaan) = tiap game hanya "Main solo" (mode dasar) + "Duel / Party", seperti Game 1–3.
 *  true = semua mode lengkap (Harian, Endless, Boss, Level, Ekspedisi, Maraton, Latihan A1, F2, dst).
 *  Mode yang disembunyikan tetap ada di kode. Aktifkan dengan VITE_MODE_LENGKAP=1 saat build. */
export const MODE_LENGKAP: boolean = import.meta.env.VITE_MODE_LENGKAP === '1';
