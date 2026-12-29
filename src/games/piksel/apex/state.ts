// @ts-nocheck
// Keadaan bersama satu balapan. Diisi ulang oleh race.ts setiap balapan dibuat.
export const CAM_LABELS = ['CLOSE', 'WIDE', 'DRONE'];
export const RAIN_COUNT = 1200;
/** Laju dunia: 1 = asli. Diperlambat seragam agar mata sempat mengikuti; waktu balapan solo ikut
 *  waktu dunia, jadi rekor dan papan skor lama tetap sebanding. */
export const LAJU = 0.75;
export const S: Record<string, any> = {};
export function resetState(values) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, values);
}
