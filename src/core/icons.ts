/**
 * Lapisan ikon: mengganti emoji yang tampil di layar dengan SVG inline (stroke 2, currentColor).
 * Hanya mengubah tampilan. Teks asli tetap ada di DOM (disembunyikan secara visual, aria-hidden),
 * jadi data (avatar tersimpan, textContent yang dibaca logika) tidak berubah.
 */
import { EMOJI_ICON, ICON_BODY } from './emoji-icons';

const EMO = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u25B2\u25B6\u25BC\u25C0\u25CF]\uFE0F?/gu;
const HAS = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u25B2\u25B6\u25BC\u25C0\u25CF]/u;
const SKIP = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'INPUT', 'OPTION', 'TITLE', 'NOSCRIPT', 'SVG']);
const FILLED = new Set(['▶', '●', '▲', '▼', '★', '⭐', '🔴', '🟠', '🟡', '🟢', '🔵', '🟣', '⬛', '🥇', '🥈', '🥉', '☠', '💀', '⬢']);
const COLOR: Record<string, string> = {
  '🔴': '#D5181F', '🟠': '#E8801A', '🟡': '#FFB703', '🟢': '#137A44', '🔵': '#219EBC', '🟣': '#7B4FD1',
  '🥇': '#FFB703', '🥈': '#8A94A6', '🥉': '#B87333', '⭐': '#FFB703',
};
const ATTRS = ['title', 'aria-label', 'placeholder', 'alt'];

const norm = (s: string): string => s.replace(/\uFE0F/g, '');

export function iconSvg(emoji: string): string {
  const key = norm(emoji);
  const name = EMOJI_ICON[key] ?? 'sparkle';
  const filled = FILLED.has(key);
  const color = COLOR[key];
  return `<svg class="ico__svg" viewBox="0 0 24 24" width="1em" height="1em" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${color ? ` style="color:${color}"` : ''}>${ICON_BODY[name] ?? ICON_BODY.sparkle}</svg>`;
}

function iconNode(emoji: string): HTMLElement {
  const s = document.createElement('span');
  s.className = 'ico';
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', EMOJI_ICON[norm(emoji)] ?? 'ikon');
  s.innerHTML = iconSvg(emoji) + '<span class="ico__t" aria-hidden="true"></span>';
  (s.lastElementChild as HTMLElement).textContent = emoji;
  return s;
}

function inIcon(n: Node): boolean {
  const el = n.nodeType === 1 ? (n as Element) : n.parentElement;
  return !!el && !!el.closest('.ico');
}

function sweepText(t: Text): void {
  const v = t.nodeValue ?? '';
  if (!HAS.test(v)) return;
  const p = t.parentElement;
  if (!p || SKIP.has(p.tagName.toUpperCase()) || inIcon(t)) {
    if (p && p.tagName === 'OPTION') t.nodeValue = v.replace(EMO, '').replace(/\s{2,}/g, ' ').trim();
    return;
  }
  const frag = document.createDocumentFragment();
  let last = 0;
  v.replace(EMO, (m, off: number) => {
    if (off > last) frag.appendChild(document.createTextNode(v.slice(last, off)));
    frag.appendChild(iconNode(m));
    last = off + m.length;
    return m;
  });
  if (last < v.length) frag.appendChild(document.createTextNode(v.slice(last)));
  p.replaceChild(frag, t);
}

function sweepAttrs(el: Element): void {
  for (const a of ATTRS) {
    const v = el.getAttribute(a);
    if (v && HAS.test(v)) el.setAttribute(a, v.replace(EMO, '').replace(/\s{2,}/g, ' ').trim());
  }
}

export function sweep(root: Node): void {
  if (root.nodeType === 3) { sweepText(root as Text); return; }
  if (root.nodeType !== 1 || inIcon(root)) return;
  const el = root as Element;
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const texts: Text[] = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) if (HAS.test(n.nodeValue ?? '')) texts.push(n as Text);
  texts.forEach(sweepText);
  sweepAttrs(el);
  el.querySelectorAll('[title],[aria-label],[placeholder],[alt]').forEach(sweepAttrs);
}

let started = false;
export function startIcons(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  const queue = new Set<Node>();
  let raf = 0;
  const flush = (): void => {
    raf = 0;
    const items = [...queue]; queue.clear();
    items.forEach((n) => { if (n.isConnected) sweep(n); });
    if (HAS.test(document.title)) document.title = document.title.replace(EMO, '').replace(/\s{2,}/g, ' ').trim();
  };
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === 'characterData') { if (!inIcon(m.target)) queue.add(m.target); }
      else m.addedNodes.forEach((n) => { if (!inIcon(n)) queue.add(n); });
    }
    if (queue.size && !raf) raf = requestAnimationFrame(flush);
  });
  const go = (): void => { sweep(document.body); mo.observe(document.body, { childList: true, characterData: true, subtree: true }); };
  if (document.body) go(); else document.addEventListener('DOMContentLoaded', go, { once: true });
}
