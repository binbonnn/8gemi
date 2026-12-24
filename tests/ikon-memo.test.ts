import { describe, expect, it } from 'vitest';
import * as Core from '../src/games/memo/core';
import { iconSvg } from '../src/core/icons';

/** Gambar yang benar-benar tampil: SVG untuk emoji yang diganti ikon, teks asli untuk sisanya. */
const gambar = (g: string): string => {
  const svg = iconSvg(g), fallback = iconSvg('\u{1FAE5}');
  return svg === fallback ? g : svg;
};

describe('simbol Memo tidak kembar', () => {
  const C = Core as unknown as Record<string, { id: string; g?: string }[]>;
  for (const nama of ['SEQ_SYMS', 'SHAPES', 'ACTIONS', 'ECHO_TIMBRES', 'ITEMS', 'DIGITS']) {
    it(nama, () => {
      const list = C[nama]!.map((x) => gambar(x.g!));
      expect(new Set(list).size).toBe(list.length);
    });
  }
  it('seluruh simbol beremoji lintas kelompok', () => {
    const all = ['SEQ_SYMS', 'ACTIONS', 'ECHO_TIMBRES', 'ITEMS'].flatMap((n) => C[n]!.map((x) => gambar(x.g!)));
    expect(new Set(all).size).toBe(all.length);
  });
  it('avatar pemain tidak kembar', () => {
    const list = ['🦊', '🐼', '🐯', '🐸', '🦉', '🐙', '🦄', '🐧', '🐱', '🐶', '🦁', '🐢'].map(gambar);
    expect(new Set(list).size).toBe(list.length);
  });
});
