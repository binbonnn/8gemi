// @ts-nocheck
// Keadaan bersama satu balapan. Diisi ulang oleh race.ts setiap balapan dibuat.
export const CAM_LABELS = ['CLOSE', 'WIDE', 'DRONE'];
export const RAIN_COUNT = 1200;
export const S: Record<string, any> = {};
export function resetState(values) {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, values);
}
