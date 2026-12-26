/** Layar besar (laptop/monitor): seluruh tampilan diskalakan agar "kanvas" 1280×620
 *  selalu muat satu layar. Di ponsel/tablet tegak tidak aktif sama sekali. */
const KANVAS = { lebar: 1280, tinggi: 620 };
export const FIT_QUERY = '(min-width: 75em) and (min-height: 36em) and (orientation: landscape) and (pointer: fine)';

export function startFit(): void {
  const root = document.documentElement, mq = window.matchMedia(FIT_QUERY);
  const atur = (): void => {
    root.classList.toggle('fit', mq.matches);
    if (!mq.matches) { root.style.removeProperty('--fit'); return; }
    const skala = Math.min(window.innerWidth / KANVAS.lebar, window.innerHeight / KANVAS.tinggi);
    root.style.setProperty('--fit', String(Math.round(Math.min(2.5, Math.max(1, skala)) * 1000) / 1000));
  };
  window.addEventListener('resize', atur);
  mq.addEventListener('change', atur);
  atur();
}
