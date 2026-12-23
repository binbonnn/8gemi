import { qoConfirm } from '../games/quiz/qo';
import { setGloom } from './gloom';

export interface Route {
  title?: string;
  /** Muat kode rute (dynamic import). Dipanggil sebelum URL berubah. */
  load?: () => Promise<void>;
  render(host: HTMLElement, params: Record<string, string>): void;
  cleanup?(): void;
}
export interface Guard { title: string; body: string; confirmLabel?: string; onAbort?: () => void }

const routes = new Map<string, Route>();
let current = { route: 'hub', params: {} as Record<string, string> };
let guard: (Guard & { open?: boolean }) | null = null;
let root: HTMLElement;

export const router = {
  mount(el: HTMLElement) { root = el; },
  register(name: string, r: Route) { routes.set(name, r); },
  current: () => current,
  setGuard(g: Guard) { guard = g; },
  clearGuard() { guard = null; },
  guardActive: () => !!guard,

  async confirmGuard(): Promise<boolean> {
    if (!guard) return true;
    if (guard.open) return false;
    const g = guard;
    g.open = true;
    const ok = await qoConfirm({ title: '👀 Mau keluar sekarang?', body: 'Progres game yang lagi jalan bakal hilang kalau kamu keluar sekarang.', yes: 'Ya, keluar' });
    g.open = false;
    if (!ok) return false;
    guard = null;
    try { g.onAbort?.(); } catch (e) { console.warn('[router] onAbort gagal', e); }
    return true;
  },

  async go(route: string, params: Record<string, string> = {}, opts: { replace?: boolean } = {}): Promise<boolean> {
    if (route === current.route) { window.scrollTo({ top: 0 }); return true; }
    if (guard && !(await router.confirmGuard())) return false;
    if (!(await prepare(route))) return false;
    const url = '#/' + route;
    if (opts.replace) history.replaceState({ route, params }, '', url); else history.pushState({ route, params }, '', url);
    apply(route, params);
    return true;
  },

  async start(): Promise<void> {
    const init = parseHash();
    const name = routes.has(init.route) || ROUTE_LOADERS.has(init.route) ? init.route : 'hub';
    await prepare(name);
    history.replaceState({ route: name, params: init.params }, '', '#/' + name);
    apply(name, init.params);
    window.addEventListener('popstate', onPop);
  }
};

/** Nama rute yang kodenya dimuat malas; diisi oleh main.ts. */
export const ROUTE_LOADERS = new Map<string, () => Promise<void>>();

async function prepare(route: string): Promise<boolean> {
  const loader = ROUTE_LOADERS.get(route);
  if (!loader || routes.has(route)) return true;
  try { await loader(); return true; } catch (e) { console.error('[router] gagal memuat', route, e); return false; }
}

function parseHash(): { route: string; params: Record<string, string> } {
  const h = location.hash.replace(/^#\/?/, '');
  const [path = '', query = ''] = h.split('?');
  return { route: path.split('/')[0] || 'hub', params: Object.fromEntries(new URLSearchParams(query)) };
}

function apply(route: string, params: Record<string, string>): void {
  let r = routes.get(route);
  if (!r) { route = 'hub'; params = {}; r = routes.get('hub'); }
  if (!r) return;
  routes.get(current.route)?.cleanup?.();
  setGloom(false);
  root.replaceChildren();
  root.dataset.route = route;
  // Transisi halaman: kelas dipasang ulang tiap pindah rute, dicabut setelah selesai agar repaint dalam game tak memutar ulang animasi.
  root.classList.remove('is-entering'); void root.offsetWidth; root.classList.add('is-entering');
  window.setTimeout(() => root.classList.remove('is-entering'), 700);
  document.documentElement.dataset.theme = route === 'hub' ? 'hub' : route;
  current = { route, params };
  document.title = (r.title ? r.title + ' · ' : '') + 'Game Hub';
  try {
    r.render(root, params);
  } catch (e) {
    console.error('[router] render gagal', e);
    root.innerHTML = '<div class="wrap"><p class="empty">Halaman gagal dimuat.</p><button class="btn btn--primary" type="button" id="reload">Muat ulang</button></div>';
    root.querySelector('#reload')?.addEventListener('click', () => location.reload());
  }
  window.scrollTo({ top: 0 });
}

async function onPop(e: PopStateEvent): Promise<void> {
  const st = (e.state as { route?: string; params?: Record<string, string> } | null)?.route ? (e.state as { route: string; params: Record<string, string> }) : parseHash();
  const rollback = () => history.pushState({ route: current.route, params: current.params }, '', '#/' + current.route);
  if (guard && !(await router.confirmGuard())) { rollback(); return; }
  if (!(await prepare(st.route))) { rollback(); return; }
  apply(st.route, st.params);
}
