import { buildDict, type Dict, type SWords } from './core';
let cache: Promise<Dict> | null = null;
/** Muat kamus Susun sekali (JSON dipecah ke chunk terpisah). */
export function loadDict(): Promise<Dict> {
  return (cache ??= import('./words.json').then((m) => buildDict((m.default ?? m) as unknown as SWords)));
}
