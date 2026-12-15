import type { Words } from './core';

/* Daftar kata dimuat malas (±190 KB) agar hub tidak ikut menanggungnya. */
let cache: Promise<Words> | null = null;
export function loadWords(): Promise<Words> {
  return (cache ??= import('./words.json').then((m) => (m.default ?? m) as unknown as Words));
}
