/**
 * Logo tiap game, digambar dengan SVG inline (tanpa gambar/font eksternal).
 * Satu lencana persegi-membulat 64×64 per game; isinya melambangkan permainannya.
 * Dipakai di kartu lobi utama, lobi tiap game, dan detail kemenangan duel.
 */
let seq = 0;
const W = '#ffffff', GOLD1 = '#ffe9a3', GOLD2 = '#f2c14e', GOLD3 = '#c98a12';
const rect = (x: number, y: number, w: number, h: number, f: string, r = 2, extra = ''): string => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${f}" ${extra}/>`;

interface Spec { a: string; b: string; rim: string; body: (u: (n: string) => string) => string }

const SPECS: Record<string, Spec> = {
  /* Perkalian 1–10: layar kalkulator berisi × emas + tuts angka */
  multiply: { a: '#38bdf8', b: '#1d4ed8', rim: '#bfe8ff', body: (u) => `
    <defs><linearGradient id="${u('g')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GOLD1}"/><stop offset="1" stop-color="${GOLD3}"/></linearGradient></defs>
    ${rect(11, 9, 42, 20, '#0b1f4d', 5)}${rect(13, 11, 38, 16, 'rgba(255,255,255,.12)', 4)}
    <path d="M24 13.5l16 11M40 13.5l-16 11" stroke="url(#${u('g')})" stroke-width="5" stroke-linecap="round" fill="none"/>
    <circle cx="46" cy="16" r="1.6" fill="${GOLD1}"/>
    ${[0, 1, 2].map((c) => [0, 1].map((r) => rect(11 + c * 14.5, 34 + r * 11.5, 13, 9.5, r === 1 && c === 2 ? GOLD2 : 'rgba(255,255,255,.9)', 3)).join('')).join('')}` },

  /* Pengetahuan Dasar: bohlam ide di atas buku terbuka */
  knowledge: { a: '#a78bfa', b: '#5b21b6', rim: '#e4d9ff', body: (u) => `
    <defs><radialGradient id="${u('g')}" cx=".4" cy=".35" r=".75"><stop offset="0" stop-color="#fff6c9"/><stop offset=".6" stop-color="${GOLD2}"/><stop offset="1" stop-color="${GOLD3}"/></radialGradient></defs>
    <g stroke="${GOLD1}" stroke-width="2.4" stroke-linecap="round"><path d="M32 4v4M18 9l3 3M46 9l-3 3M12 21h4M52 21h-4"/></g>
    <circle cx="32" cy="22" r="11" fill="url(#${u('g')})"/>
    <path d="M28 21a4.2 4.2 0 1 1 5.4 4c-1.2.5-1.4 1.2-1.4 2.2" stroke="#5b3a00" stroke-width="2.6" stroke-linecap="round" fill="none"/><circle cx="32" cy="31" r="1.5" fill="#5b3a00"/>
    ${rect(27, 33, 10, 3.5, '#d6d3e8', 1.5)}
    <path d="M32 42c-5-3.2-12-3.6-19-2.2v13c7-1.4 14-1 19 2.2 5-3.2 12-3.6 19-2.2v-13c-7-1.4-14-1-19 2.2z" fill="${W}"/>
    <path d="M32 42v13" stroke="#8b6fe0" stroke-width="1.6"/><path d="M16 44.5c4-.5 8 0 11 1.4M16 49c4-.5 8 0 11 1.4M48 44.5c-4-.5-8 0-11 1.4M48 49c-4-.5-8 0-11 1.4" stroke="#b9a7f2" stroke-width="1.4" stroke-linecap="round" fill="none"/>` },

  /* Perkalian Lanjutan: stopwatch (waktu & penalti) berisi × dengan percikan bintang */
  advmath: { a: '#fb7185', b: '#9f1239', rim: '#ffd1d8', body: (u) => `
    <defs><linearGradient id="${u('g')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GOLD1}"/><stop offset="1" stop-color="${GOLD3}"/></linearGradient></defs>
    ${rect(27, 5, 10, 5, W, 2)}<path d="M46 14l4-4" stroke="${W}" stroke-width="4" stroke-linecap="round"/>
    <circle cx="32" cy="35" r="23" fill="${W}"/><circle cx="32" cy="35" r="19" fill="#5a0a22"/>
    <g stroke="rgba(255,255,255,.55)" stroke-width="1.6" stroke-linecap="round"><path d="M32 19v3M32 48v3M16 35h3M45 35h3"/></g>
    <path d="M24.5 27.5l15 15M39.5 27.5l-15 15" stroke="url(#${u('g')})" stroke-width="5.4" stroke-linecap="round" fill="none"/>
    <path d="M52 40l1.8 4.2 4.2 1.8-4.2 1.8L52 52l-1.8-4.2-4.2-1.8 4.2-1.8z" fill="${GOLD1}"/>` },

  /* Memo Mayhem: empat kartu memori, dua terbuka (bintang, hati) dan dua tertutup */
  memo: { a: '#f472b6', b: '#a21caf', rim: '#ffd3ec', body: (u) => `
    <defs><pattern id="${u('p')}" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M0 6L6 0" stroke="rgba(255,255,255,.35)" stroke-width="1.6"/></pattern></defs>
    <g transform="rotate(-7 20 22)">${rect(8, 9, 22, 28, W, 4)}<path d="M19 17l2.2 4.6 5 .7-3.6 3.5.9 5-4.5-2.4-4.5 2.4.9-5-3.6-3.5 5-.7z" fill="${GOLD2}" stroke="${GOLD3}" stroke-width=".8"/></g>
    <g transform="rotate(8 44 22)">${rect(33, 9, 22, 28, '#6d1b8f', 4)}${rect(33, 9, 22, 28, `url(#${u('p')})`, 4)}<rect x="36" y="12" width="16" height="22" rx="2.5" fill="none" stroke="${GOLD1}" stroke-width="1.4"/><circle cx="44" cy="23" r="3" fill="${GOLD1}"/></g>
    <g transform="rotate(6 20 46)">${rect(9, 33, 22, 28, '#6d1b8f', 4)}${rect(9, 33, 22, 28, `url(#${u('p')})`, 4)}<rect x="12" y="36" width="16" height="22" rx="2.5" fill="none" stroke="${GOLD1}" stroke-width="1.4"/><circle cx="20" cy="47" r="3" fill="${GOLD1}"/></g>
    <g transform="rotate(-6 44 46)">${rect(33, 33, 22, 28, W, 4)}<path d="M44 55.5c-7-4.6-8.6-8-8.6-11a4.6 4.6 0 0 1 8.6-2.2 4.6 4.6 0 0 1 8.6 2.2c0 3-1.6 6.4-8.6 11z" fill="#e11d74"/></g>` },

  /* Reaksi: sasaran dengan kilat di tengah dan garis kecepatan */
  refleks: { a: '#fbbf24', b: '#ea580c', rim: '#fff0c2', body: (u) => `
    <defs><linearGradient id="${u('g')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffbe0"/><stop offset="1" stop-color="#ffd24a"/></linearGradient></defs>
    <circle cx="32" cy="33" r="25" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="3"/><circle cx="32" cy="33" r="18" fill="none" stroke="rgba(255,255,255,.8)" stroke-width="3"/>
    <circle cx="32" cy="33" r="11.5" fill="#7c2d12"/>
    <path d="M36.5 18L24 35.5h8l-3.5 13L41 30.5h-8z" fill="url(#${u('g')})" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>
    <g stroke="${W}" stroke-width="2.6" stroke-linecap="round"><path d="M5 22h8M3 33h7M6 44h8"/></g>` },

  /* Katakunci: papan tebak kata (hijau/kuning/abu) dengan kunci emas */
  kata: { a: '#4ade80', b: '#15803d', rim: '#c9f7d9', body: (u) => `
    ${[['#16a34a', '#f2c14e', '#6b7280', '#6b7280'], ['#6b7280', '#16a34a', '#f2c14e', '#6b7280'], ['#16a34a', '#16a34a', '#16a34a', '#16a34a']].map((row, r) => row.map((c, i) => rect(8 + i * 12.5, 9 + r * 12.5, 11, 11, c, 2.6, 'stroke="rgba(255,255,255,.8)" stroke-width="1.2"')).join('')).join('')}
    <g transform="translate(33 47) rotate(-35) scale(.72)"><defs><linearGradient id="${u('g')}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${GOLD1}"/><stop offset="1" stop-color="${GOLD3}"/></linearGradient></defs>
      <circle cx="6" cy="6" r="7.5" fill="url(#${u('g')})"/><circle cx="6" cy="6" r="2.6" fill="#14532d"/>
      <rect x="11" y="4.2" width="22" height="3.8" rx="1.9" fill="url(#${u('g')})"/><rect x="25" y="7" width="3.2" height="6" rx="1" fill="url(#${u('g')})"/><rect x="30" y="7" width="3.2" height="4.6" rx="1" fill="url(#${u('g')})"/></g>` },

  /* Susun Kata: huruf teracak dengan panah penukar */
  susun: { a: '#2dd4bf', b: '#0e7490', rim: '#c5f6ee', body: (_u) => `
    <path d="M13 18c3-8 11-11 19-9M32 9l-5-3M32 9l-4 5" stroke="${GOLD1}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
    <g font-family="Fredoka, Nunito, system-ui, sans-serif" font-weight="800" font-size="17" text-anchor="middle">
      <g transform="rotate(-9 14 40)">${rect(5, 28, 19, 22, W, 4)}<text x="14.5" y="45" fill="#0e7490">S</text></g>
      <g transform="translate(0 -4)">${rect(22.5, 30, 19, 22, GOLD2, 4)}<text x="32" y="47" fill="#5b3a00">U</text></g>
      <g transform="rotate(9 50 40)">${rect(40, 28, 19, 22, W, 4)}<text x="49.5" y="45" fill="#0e7490">N</text></g></g>
    ${rect(8, 55, 48, 3.5, 'rgba(255,255,255,.55)', 1.75)}` },

  /* Piksel Prix: mobil balap piksel di lintasan dengan garis finis kotak-kotak */
  piksel: { a: '#334155', b: '#0b1220', rim: '#94a3b8', body: (_u) => `
    ${Array.from({ length: 8 }, (_, i) => [0, 1].map((r) => rect(6 + i * 6.5, 6 + r * 6.5, 6.5, 6.5, (i + r) % 2 ? '#fff' : '#0b1220', 0)).join('')).join('')}
    <path d="M0 52h64v12H0z" fill="#1f2a3d"/><path d="M6 58h10M24 58h10M42 58h10" stroke="${GOLD2}" stroke-width="2" stroke-linecap="round"/>
    <g shape-rendering="crispEdges">
      ${rect(22, 24, 20, 4, '#ff3b3b', 0)}${rect(18, 28, 28, 8, '#ff3b3b', 0)}${rect(14, 36, 36, 6, '#d11212', 0)}
      ${rect(24, 28, 16, 4, '#9bd7ff', 0)}${rect(22, 22, 4, 2, '#fff', 0)}${rect(38, 22, 4, 2, '#fff', 0)}
      ${rect(10, 38, 8, 12, '#111', 0)}${rect(46, 38, 8, 12, '#111', 0)}${rect(12, 40, 4, 8, '#555', 0)}${rect(48, 40, 4, 8, '#555', 0)}
      ${rect(18, 42, 28, 4, '#8a0b0b', 0)}${rect(26, 36, 12, 2, '#ffe9a3', 0)}</g>` }
};

/** Html logo game (SVG inline). `id` tidak dikenal → kotak abu generik. */
export function gameLogo(id: string, cls = ''): string {
  const sp = SPECS[id];
  if (!sp) return `<svg class="glogo ${cls}" viewBox="0 0 64 64" aria-hidden="true" focusable="false"><rect width="64" height="64" rx="14" fill="#64748b"/></svg>`;
  const n = ++seq;
  const u = (k: string): string => `gl${n}${k}`;
  return `<svg class="glogo ${cls}" data-game-logo="${id}" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
    <defs><linearGradient id="${u('bg')}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${sp.a}"/><stop offset="1" stop-color="${sp.b}"/></linearGradient>
    <linearGradient id="${u('sh')}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient><clipPath id="${u('cp')}"><rect width="64" height="64" rx="15"/></clipPath></defs>
    <rect width="64" height="64" rx="15" fill="url(#${u('bg')})"/>
    <rect x=".75" y=".75" width="62.5" height="62.5" rx="14.25" fill="none" stroke="${sp.rim}" stroke-width="1.5" opacity=".85"/>
    <g clip-path="url(#${u('cp')})">${sp.body(u)}</g>
    <path d="M2 18C2 8 8 2 18 2h28c10 0 16 6 16 16v0C46 8 18 8 2 18z" fill="url(#${u('sh')})"/>
  </svg>`;
}
export const GAME_IDS = Object.keys(SPECS);
