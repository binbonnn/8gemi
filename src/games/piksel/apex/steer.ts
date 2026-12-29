/**
 * Kemudi pemain mengikuti SuperTuxKart (kart "medium"): angka dari data/kart_characteristics.xml
 * dan logika PlayerController::steer. Hanya angka dan rumusnya yang dipakai.
 */
/** Detik menuju belok penuh: separuh pertama 0,17 per satuan, separuh kedua 0,28 (total 0,225 dtk). */
const FULL_LOW = 0.17, FULL_HIGH = 0.28;
/** Detik untuk kembali lurus saat tombol dilepas atau dibalik. */
const RESET = 0.1;
/** Radius belok (m) menurut kecepatan (m/s), kart medium. */
const RADIUS: readonly (readonly [number, number])[] = [[0, 2.3], [10, 8.625], [25, 17.25], [45, 34.5]];
/** Kecepatan maksimum STK (25 m/s) disetarakan dengan kecepatan maksimum game ini. */
const STK_MAX = 25, GAME_MAX = 82;

/** Posisi setir baru (-1..1) menuju `target` (-1, 0, 1) setelah `dt` detik nyata. */
export function rampSteer(steer: number, target: number, dt: number): number {
  const back = (target <= 0 && steer > 0) || (target >= 0 && steer < 0);
  const step = dt / (back ? RESET : Math.abs(steer) < 0.5 ? FULL_LOW : FULL_HIGH);
  return steer < target ? Math.min(target, steer + step) : Math.max(target, steer - step);
}

/** Laju putar (radian per detik) pada setir penuh, untuk kecepatan maju `fwd` satuan game. */
export function yawRate(fwd: number): number {
  const v = (Math.abs(fwd) * STK_MAX) / GAME_MAX;
  let i = 1;
  while (i < RADIUS.length - 1 && v > RADIUS[i]![0]) i++;
  const [v0, r0] = RADIUS[i - 1]!, [v1, r1] = RADIUS[i]!;
  const t = Math.min(1, (v - v0) / (v1 - v0));
  return v * (1 / r0 + (1 / r1 - 1 / r0) * t);
}
