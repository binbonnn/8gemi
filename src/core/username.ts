export const USERNAME_MIN = 3, USERNAME_MAX = 16, PASSWORD_MIN = 6, PASSWORD_MAX = 64;
export const COOLDOWN_MS = 3 * 24 * 60 * 60 * 1000;
export const usernameValid = (n: string): boolean => /^[A-Za-z0-9]{3,16}$/.test(n);
export const usernameError = 'Username 3–16 karakter, hanya huruf dan angka (tanpa spasi atau simbol).';
export const passwordValid = (p: string): boolean => p.length >= PASSWORD_MIN && p.length <= PASSWORD_MAX;
/** Sisa cooldown ganti username dalam ms (0 = boleh). */
export const cooldownLeft = (changedAt: number | null, now = Date.now()): number => (changedAt ? Math.max(0, changedAt + COOLDOWN_MS - now) : 0);
/** Saran dari nama lama: buang selain huruf/angka. */
export const suggestUsername = (old: string): string => old.replace(/[^A-Za-z0-9]/g, '').slice(0, USERNAME_MAX);
