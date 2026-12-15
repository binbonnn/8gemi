"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/games/kata/core.ts
var core_exports = {};
__export(core_exports, {
  MODIFIERS: () => MODIFIERS,
  PILOT_RANKS: () => PILOT_RANKS,
  chainBonus: () => chainBonus,
  dailySeed: () => dailySeed,
  dayNumber: () => dayNumber,
  efficiencyLabel: () => efficiencyLabel,
  gradeGuess: () => gradeGuess,
  hardModeValid: () => hardModeValid,
  hashSeed: () => hashSeed,
  isValidGuess: () => isValidGuess,
  makeExpedition: () => makeExpedition,
  maxTries: () => maxTries,
  mergeKeyStates: () => mergeKeyStates,
  mulberry32: () => mulberry32,
  pickDailyWord: () => pickDailyWord,
  pickWord: () => pickWord,
  rankPilot: () => rankPilot,
  rankStars: () => rankStars,
  reviewCandidates: () => reviewCandidates,
  scoreRound: () => scoreRound,
  scoreSector: () => scoreSector,
  soloScore: () => soloScore,
  wibDateKey: () => wibDateKey
});
module.exports = __toCommonJS(core_exports);
var MODIFIERS = ["Sinyal Lemah", "Gravitasi Nol", "Waktu Kritis", "Kata Kembar", "Sektor Tenang"];
var PILOT_RANKS = [
  { xp: 7e3, name: "Laksamana Angkasa" },
  { xp: 3500, name: "Komandan" },
  { xp: 1500, name: "Kapten" },
  { xp: 500, name: "Letnan" },
  { xp: 0, name: "Kadet" }
];
var toNumber = (v, fb) => {
  const n = Number(v);
  return v === null || v === void 0 || v === "" || !Number.isFinite(n) ? fb : n;
};
function hashSeed(value) {
  const str = String(value ?? "");
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry32(seed) {
  let a = typeof seed === "number" && Number.isFinite(seed) ? seed >>> 0 : hashSeed(seed);
  const next = () => {
    a = a + 1831565813 >>> 0;
    let t = a;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
  next.int = (n) => Math.floor(next() * Math.max(0, n));
  next.range = (lo, hi) => lo + next.int(hi - lo + 1);
  next.pick = (arr) => arr.length ? arr[next.int(arr.length)] : null;
  next.shuffle = (arr) => {
    const c = arr.slice();
    for (let i = c.length - 1; i > 0; i--) {
      const j = next.int(i + 1);
      const t = c[i];
      c[i] = c[j];
      c[j] = t;
    }
    return c;
  };
  return next;
}
var WIB = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });
function wibDateKey(date = /* @__PURE__ */ new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  let y = "", m = "", dd = "";
  for (const p of WIB.formatToParts(d)) {
    if (p.type === "year") y = p.value;
    else if (p.type === "month") m = p.value;
    else if (p.type === "day") dd = p.value;
  }
  return y && m && dd ? y.slice(-4) + ("0" + m).slice(-2) + ("0" + dd).slice(-2) : "";
}
function dailySeed(dateKey) {
  const raw = dateKey === null || dateKey === void 0 ? "" : String(dateKey);
  const digits = raw.replace(/[^0-9]/g, "");
  return hashSeed(digits.length === 8 ? digits : raw);
}
var word = (v) => String(v ?? "").toLowerCase().trim();
var duplicateCount = (s) => {
  const seen = /* @__PURE__ */ new Set();
  let d = 0;
  for (const ch of s) {
    if (seen.has(ch)) d++;
    else seen.add(ch);
  }
  return d;
};
function maxTries(length) {
  return Number(length) === 4 ? 5 : Number(length) === 6 ? 7 : 6;
}
function gradeGuess(secret, guess) {
  const s = word(secret), g = word(guess), n = s.length;
  if (!n || g.length !== n) return [];
  const out = Array(n).fill("A");
  const rem = {};
  for (let i = 0; i < n; i++) {
    if (g[i] === s[i]) out[i] = "H";
    else rem[s[i]] = (rem[s[i]] || 0) + 1;
  }
  for (let i = 0; i < n; i++) {
    if (out[i] === "H") continue;
    const ch = g[i];
    if ((rem[ch] ?? 0) > 0) {
      out[i] = "K";
      rem[ch]--;
    }
  }
  return out;
}
function mergeKeyStates(rows) {
  const rank = { A: 0, K: 1, H: 2 };
  const keys = {};
  for (const r of rows ?? []) {
    const g = word(r?.kata), st = r?.status;
    for (let j = 0; j < g.length; j++) {
      const ch = g[j], cur = keys[ch];
      if (!cur || rank[st[j]] > rank[cur]) keys[ch] = st[j];
    }
  }
  return keys;
}
function hardModeValid(rows, guess) {
  const g = word(guess);
  const fixed = {};
  const needed = {};
  for (const r of rows ?? []) {
    const w = word(r?.kata), st = r?.status;
    if (!w || !st || st.length !== w.length) continue;
    const local = {};
    for (let j = 0; j < w.length; j++) {
      if (st[j] === "H") {
        if (fixed[j] && fixed[j] !== w[j]) return false;
        fixed[j] = w[j];
      }
      if (st[j] === "H" || st[j] === "K") local[w[j]] = (local[w[j]] || 0) + 1;
    }
    for (const ch of Object.keys(local)) needed[ch] = Math.max(needed[ch] || 0, local[ch]);
  }
  for (const j of Object.keys(fixed)) if (g.charAt(Number(j)) !== fixed[Number(j)]) return false;
  for (const ch of Object.keys(needed)) {
    let c = 0;
    for (let j = 0; j < g.length; j++) if (g[j] === ch) c++;
    if (c < needed[ch]) return false;
  }
  return true;
}
function isValidGuess(guess, length, words) {
  const g = word(guess);
  const list = words?.valid?.[length];
  return !!g && g.length === Number(length) && Array.isArray(list) && list.includes(g);
}
function pickWord(o) {
  const length = Number(o.length) || 5;
  const list = o.words?.jawaban?.[length] ?? [];
  const avoid = (o.avoid ?? []).map(word);
  const rng = mulberry32(String(o.seed ?? "") + "|" + (o.salt || ""));
  let pool = [];
  for (const raw of list) {
    const it = word(raw);
    if (it.length !== length || avoid.includes(it)) continue;
    if (o.requireDuplicate && duplicateCount(it) === 0) continue;
    pool.push(it);
  }
  if (!pool.length && !o.requireDuplicate) pool = list.map(word).filter((it) => it.length === length && !avoid.includes(it));
  return pool.length ? pool[rng.int(pool.length)] : null;
}
var gcd = (a, b) => {
  while (b) {
    const t = b;
    b = a % b;
    a = t;
  }
  return a;
};
function dayNumber(dateKey) {
  const key = String(dateKey || "");
  if (!/^\d{8}$/.test(key)) return 0;
  return Math.floor(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8))) / 864e5);
}
function pickDailyWord(dateKey, words, length) {
  const list = words?.jawaban?.[length] ?? [];
  if (!list.length) return null;
  let step = 37;
  while (gcd(step, list.length) !== 1 && step < list.length) step++;
  return word(list[(dayNumber(dateKey) * step % list.length + list.length) % list.length]);
}
function makeExpedition(seed, words) {
  const rng = mulberry32(String(seed ?? "") + "|ekspedisi");
  const modifiers = rng.shuffle(MODIFIERS);
  const lengths = [4, 5, 5, 6, 5];
  const used = [];
  const out = [];
  for (let i = 0; i < 5; i++) {
    const modifier = modifiers[i], length = lengths[i];
    let item = pickWord({ length, seed, salt: "sektor" + i, words, avoid: used, requireDuplicate: modifier === "Kata Kembar" });
    if (!item) item = pickWord({ length, seed, salt: "cadangan" + i, words, avoid: used });
    if (item) used.push(item);
    out.push({ sektor: i + 1, panjang: length, kata: item, modifier, maxTries: maxTries(length), batasMs: modifier === "Waktu Kritis" ? 12e4 : 0 });
  }
  return out;
}
function scoreSector(o = {}) {
  if (o.gagal) return 0;
  const sisa = Math.max(0, toNumber(o.sisa, 0)), modul = Math.max(0, toNumber(o.modul, 0));
  let v = 100 + 25 * sisa - 10 * modul;
  if (o.waktuKritis) v += Math.floor(Math.max(0, toNumber(o.sisaMs, 0)) / 1e3) / 2;
  return Math.max(0, Math.round(v));
}
function chainBonus(sektor, rantai) {
  const s = Math.floor(toNumber(sektor, 0)), r = Math.floor(toNumber(rantai, 0));
  if (r < 3 || s < 3) return 0;
  return s === 3 ? 0.1 : s === 4 ? 0.2 : s === 5 ? 0.3 : 0;
}
var normStatus = (v) => Array.isArray(v) ? v.join("") : String(v || "").toUpperCase().replace(/[^HKA]/g, "");
function efficiencyLabel(before, after) {
  const b = Math.max(0, toNumber(before, 0)), a = Math.max(0, toNumber(after, 0));
  if (!b) return "Cukup";
  const red = (b - a) / b;
  return red >= 0.7 ? "Tajam" : red < 0.3 ? "Boros" : "Cukup";
}
function reviewCandidates(guesses, answers) {
  let pool = [];
  for (const a of answers ?? []) {
    const c = word(a);
    if (c && !pool.includes(c)) pool.push(c);
  }
  const rows = [];
  for (const gr of guesses ?? []) {
    const g = word(gr?.kata), st = normStatus(gr?.status);
    if (!g || st.length !== g.length) continue;
    const before = pool.length;
    pool = pool.filter((c) => gradeGuess(c, g).join("") === st);
    rows.push({ kata: g, sebelum: before, sesudah: pool.length, efisiensi: efficiencyLabel(before, pool.length) });
  }
  return { langkah: rows, sisa: pool.length, kandidat: pool.slice() };
}
function rankStars(totalTries, wordCount) {
  const per = Math.max(0, toNumber(totalTries, 0)) / Math.max(1, toNumber(wordCount, 3));
  return per <= 4 ? 3 : per <= 5.5 ? 2 : 1;
}
function rankPilot(xp) {
  const v = Math.max(0, toNumber(xp, 0));
  for (const r of PILOT_RANKS) if (v >= r.xp) return r.name;
  return "Kadet";
}
function scoreRound(sisa, detik) {
  const s = Math.max(0, toNumber(sisa, 0)), speed = Math.max(0, 60 - Math.floor(toNumber(detik, 0)) / 4);
  return Math.round(100 + 20 * s + speed);
}
function soloScore(won, tries, maks, ms) {
  return won ? Math.min(200, Math.max(0, 100 + 20 * (maks - tries) - Math.floor(ms / 1e3))) : 0;
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  MODIFIERS,
  PILOT_RANKS,
  chainBonus,
  dailySeed,
  dayNumber,
  efficiencyLabel,
  gradeGuess,
  hardModeValid,
  hashSeed,
  isValidGuess,
  makeExpedition,
  maxTries,
  mergeKeyStates,
  mulberry32,
  pickDailyWord,
  pickWord,
  rankPilot,
  rankStars,
  reviewCandidates,
  scoreRound,
  scoreSector,
  soloScore,
  wibDateKey
});
