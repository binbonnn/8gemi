export const esc = (v: unknown): string =>
  String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const uid = (prefix = 'id'): string =>
  `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

export const nameValid = (name: string): boolean => {
  const n = String(name || '').trim();
  return n.length >= 1 && n.length <= 16 && !/[./[\]*~`'"]/.test(n);
};
export const cleanName = (name: string, max = 16): string =>
  String(name || '').replace(/\s+/g, ' ').trim().slice(0, max);

export const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const qs = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(sel);

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function withTimeout<T>(p: Promise<T>, ms: number, msg: string): Promise<T> {
  let id: ReturnType<typeof setTimeout>;
  const t = new Promise<never>((_, rej) => { id = setTimeout(() => rej(new Error(msg)), ms); });
  return Promise.race([p, t]).finally(() => clearTimeout(id));
}

export const errText = (e: unknown): string =>
  e instanceof Error ? e.message : String(e ?? 'Terjadi kesalahan yang tidak diketahui.');

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta); ta.select();
  const ok = document.execCommand('copy');
  ta.remove();
  if (!ok) throw new Error('Salin gagal');
}
