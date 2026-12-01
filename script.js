/* Lucky Dice — Midnight Edition · script.js
 * Vanilla JS, fully offline. All data stays in this browser (localStorage).
 * Sections: helpers · RNG · storage · data/deck · audio · haptics · particles · dice ·
 *           timer · modal/toast · game state · rendering · actions · init
 */
(function () {
'use strict';

/* =====================================================================
   Helpers
   ===================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const other = (k) => (k === 'him' ? 'her' : 'him');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/* =====================================================================
   RNG — unbiased, crypto-backed (rejection sampling, no modulo bias)
   ===================================================================== */
const RNG = {
  u32() {
    const c = (typeof crypto !== 'undefined' && crypto.getRandomValues) ? crypto : null;
    if (c) { const a = new Uint32Array(1); c.getRandomValues(a); return a[0]; }
    return Math.floor(Math.random() * 4294967296) >>> 0;
  },
  float() { return this.u32() / 4294967296; },
  int(n) { // uniform integer in [0, n)
    if (n <= 1) return 0;
    const limit = Math.floor(4294967296 / n) * n;
    let x;
    do { x = this.u32(); } while (x >= limit);
    return x % n;
  },
  die() { return this.int(6) + 1; },
  pick(a) { return a[this.int(a.length)]; },
  shuffle(a) { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = this.int(i + 1); const t = r[i]; r[i] = r[j]; r[j] = t; } return r; },
  weighted(items, wf) {
    let total = 0; const ws = items.map((x) => { const w = Math.max(0, wf(x)); total += w; return w; });
    if (total <= 0) return this.pick(items);
    let r = this.float() * total;
    for (let i = 0; i < items.length; i++) { r -= ws[i]; if (r < 0) return items[i]; }
    return items[items.length - 1];
  }
};
const uid = () => Date.now().toString(36) + RNG.int(1679616).toString(36);

/* =====================================================================
   Storage (localStorage with in-memory fallback)
   ===================================================================== */
const KEY = { prefs: 'ld_midnight_prefs_v1', state: 'ld_midnight_state_v1', custom: 'ld_midnight_custom_v1' };
const mem = {};
const Store = {
  get(k, d) { try { const v = localStorage.getItem(k); if (v != null) return JSON.parse(v); } catch (e) { /* ignore */ } return (k in mem) ? mem[k] : d; },
  set(k, v) { mem[k] = v; try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
  del(k) { delete mem[k]; try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  wipe() { Object.keys(mem).forEach((k) => delete mem[k]); try { Object.keys(localStorage).filter((k) => k.indexOf('ld_midnight') === 0).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* ignore */ } }
};

const DEFAULT_PREFS = {
  onboarded: false, sfx: true, music: false, volume: 0.6, vibration: true, effects: true,
  timer: 0, maxLevel: 2, adult: false, mode: 'classic', names: { him: '', her: '' }, blocked: [],
  persistCustom: true, redactHistory: true, customInRandom: true
};
let P = Object.assign({}, DEFAULT_PREFS, Store.get(KEY.prefs, {}));
function sanitizePrefs() {
  P.names = Object.assign({ him: '', her: '' }, P.names || {});
  P.maxLevel = clamp(parseInt(P.maxLevel, 10) || 2, 1, 5);
  if (!P.adult && P.maxLevel > 4) P.maxLevel = 4;
  if (![0, 10, 30, 60].includes(P.timer)) P.timer = 0;
  P.volume = clamp(Number(P.volume) || 0, 0, 1);
  if (!Array.isArray(P.blocked)) P.blocked = [];
}
sanitizePrefs();
const savePrefs = () => Store.set(KEY.prefs, P);

/* =====================================================================
   Static game definitions
   ===================================================================== */
const MODES = {
  classic: { name: 'Classic Dice', icon: '🎲', desc: 'Win the roll, choose the challenge.' },
  tod: { name: 'Truth or Dare', icon: '🗝️', desc: 'The winner picks truth or dare.' },
  roulette: { name: 'Romantic Roulette', icon: '🎡', desc: 'Spin the wheel for a category.' },
  mystery: { name: 'Mystery Cards', icon: '🃏', desc: 'Pick one of three hidden cards.' },
  midnight: { name: 'Midnight Challenge', icon: '🌙', desc: 'Escalating 18+ rounds.', adult: true },
  quiz: { name: 'Couple Quiz', icon: '💘', desc: 'How well do you know them?' },
  custom: { name: 'Custom Challenge', icon: '✍️', desc: 'Only your own private cards.' },
  endless: { name: 'Endless Mode', icon: '♾️', desc: 'Non-stop, cards drawn for you.' }
};
const POWERS = {
  wild: { icon: '🌈', name: 'Wild Card', desc: 'Choose any category, then pick one of three cards.' },
  reverse: { icon: '🔄', name: 'Reverse Card', desc: 'Turns are exchanged: you perform the challenge you pick.' },
  double: { icon: '🎯', name: 'Double Dice', desc: 'Next round you predict two numbers instead of one.' },
  mystery: { icon: '🎭', name: 'Mystery Card', desc: 'A surprise challenge is revealed.' },
  partner: { icon: '🤝', name: "Partner's Choice", desc: 'Your partner chooses the challenge, and you perform it.' },
  jackpot: { icon: '💎', name: 'Jackpot', desc: 'A special romantic challenge worth double points.' },
  freeze: { icon: '❄️', name: 'Freeze', desc: 'The game pauses. Breathe, sip some water, reconnect.' },
  skip: { icon: '⏭️', name: 'Skip', desc: 'Skip this round without any penalty.' },
  custom: { icon: '✍️', name: 'Custom Card', desc: 'Write a private challenge of your own.' }
};
const TIMER_OPTS = [0, 10, 30, 60];
const CARD_TIMER_OPTS = [0, 10, 20, 30, 45, 60, 90, 120, 180, 300, 600];
const PIPS = { 1: [[2, 2]], 2: [[1, 3], [3, 1]], 3: [[1, 3], [2, 2], [3, 1]], 4: [[1, 1], [1, 3], [3, 1], [3, 3]], 5: [[1, 1], [1, 3], [2, 2], [3, 1], [3, 3]], 6: [[1, 1], [2, 1], [3, 1], [1, 3], [2, 3], [3, 3]] };

/* =====================================================================
   Challenge data
   ===================================================================== */
let DATA = null, CATS = {}, LEVELS = [];
async function loadData() {
  let d = null;
  if (!window.LD_STANDALONE && /^https?:$/.test(location.protocol)) {
    try { const r = await fetch('challenges.json', { cache: 'no-cache' }); if (r.ok) d = await r.json(); } catch (e) { /* offline or blocked: fall through */ }
  }
  if (!d && window.LD_DATA) d = window.LD_DATA;
  if (!d && !window.LD_STANDALONE) { try { const r = await fetch('challenges.json'); if (r.ok) d = await r.json(); } catch (e) { /* ignore */ } }
  if (!d || !Array.isArray(d.cards)) throw new Error('Challenge data missing');
  DATA = d; LEVELS = d.levels; CATS = {};
  d.categories.forEach((c) => { CATS[c.id] = c; });
}
const levelName = (n) => (LEVELS[n - 1] || {}).name || 'Level ' + n;

/* ---------- Custom Midnight Deck (private, never transmitted) ---------- */
const Custom = {
  cards: [],
  sanitize(c) {
    return {
      id: String(c.id || uid()), title: String(c.title || '').slice(0, 40), text: String(c.text || '').slice(0, 600),
      for: ['him', 'her', 'both'].includes(c.for) ? c.for : 'both', lvl: clamp(parseInt(c.lvl, 10) || 1, 1, 5),
      timer: clamp(parseInt(c.timer, 10) || 0, 0, 3600), weight: clamp(parseInt(c.weight, 10) || 3, 1, 10), active: c.active !== false, steps: !!c.steps
    };
  },
  load() { const a = Store.get(KEY.custom, []); this.cards = Array.isArray(a) ? a.map((c) => this.sanitize(c)).filter((c) => c.text) : []; },
  save() { if (P.persistCustom) Store.set(KEY.custom, this.cards); else Store.del(KEY.custom); },
  toCard(c) {
    const card = { id: 'c:' + c.id, cat: 'custom', lvl: c.lvl, for: c.for, text: c.text, title: c.title, timer: c.timer || 0, type: 'dare', custom: true };
    const lines = c.steps ? c.text.split(/\n+/).map((x) => x.trim()).filter(Boolean) : [];
    if (lines.length > 1) { card.steps = lines; card.text = lines.length + '-step sequence'; }
    return card;
  },
  upsert(c) { const i = this.cards.findIndex((x) => x.id === c.id); if (i >= 0) this.cards[i] = c; else this.cards.push(c); this.save(); },
  remove(id) { this.cards = this.cards.filter((c) => c.id !== id); this.save(); },
  shuffle() { this.cards = RNG.shuffle(this.cards); this.save(); if (S) S.used = S.used.filter((id) => id.indexOf('c:') !== 0); }
};

/* ---------- Deck engine ---------- */
function allowedCat(cat, o) {
  if (!cat || P.blocked.includes(cat.id)) return false;
  if (cat.adult && !P.adult) return false;
  if (o.adultOnly && !cat.adult) return false;
  return true;
}
function forOk(f, o) { return (o.deck && o.deck !== 'auto') ? f === o.deck : (f === 'both' || f === o.performer); }
function poolFor(o) {
  const out = [], maxL = P.maxLevel, minL = o.minLevel || 1;
  if (o.jackpot) {
    DATA.jackpot.forEach((c) => { if (c.lvl <= maxL) out.push({ c, w: 1 }); });
    return out;
  }
  if (!o.customOnly && o.cat !== 'custom') {
    DATA.cards.forEach((c) => {
      if (c.lvl > maxL || (c.lvl < minL && !(o.cat === 'aftercare'))) return;
      if (o.cat && c.cat !== o.cat) return;
      if (!allowedCat(CATS[c.cat], o)) return;
      if (o.type && c.type !== o.type) return;
      if (!forOk(c.for, o)) return;
      out.push({ c, w: 1 });
    });
  }
  if (o.customOnly || o.cat === 'custom' || (!o.cat && P.customInRandom && !o.noCustom)) {
    Custom.cards.forEach((c) => {
      if (!c.active || c.lvl > maxL || c.lvl < minL) return;
      if (o.type && o.type !== 'dare') return;
      if (!forOk(c.for, o)) return;
      out.push({ c: Custom.toCard(c), w: c.weight });
    });
  }
  return out;
}
function pickPool(o) {
  let p = poolFor(o);
  if (!p.length && (o.minLevel || 1) > 1) p = poolFor(Object.assign({}, o, { minLevel: 1 }));
  return p;
}
/** Draw one card: weighted, never repeats within a session until a pool is exhausted. */
function draw(o) {
  const p = pickPool(o); if (!p.length) return null;
  const used = new Set(S.used);
  let fresh = p.filter((x) => !used.has(x.c.id)), reshuffled = false;
  if (!fresh.length) { const ids = new Set(p.map((x) => x.c.id)); S.used = S.used.filter((id) => !ids.has(id)); fresh = p; reshuffled = true; }
  const pick = RNG.weighted(fresh, (x) => x.w);
  S.used.push(pick.c.id);
  if (reshuffled) toast('Every card in this deck has been played. Reshuffled!');
  return pick.c;
}
/** Up to n distinct cards (not marked used until chosen). */
function drawMany(o, n) {
  const p = pickPool(o); if (!p.length) return [];
  const used = new Set(S.used);
  let fresh = p.filter((x) => !used.has(x.c.id)); if (fresh.length < n) fresh = p;
  const out = [];
  while (out.length < n && fresh.length) { const x = RNG.weighted(fresh, (y) => y.w); out.push(x.c); fresh = fresh.filter((y) => y !== x); }
  return out;
}
function drawQuiz() {
  const used = new Set(S.used);
  let pool = DATA.quiz.filter((q) => q.lvl <= Math.max(2, P.maxLevel));
  let fresh = pool.filter((q) => !used.has(q.id));
  if (!fresh.length) { const ids = new Set(pool.map((q) => q.id)); S.used = S.used.filter((id) => !ids.has(id)); fresh = pool; }
  const q = RNG.pick(fresh); S.used.push(q.id);
  return { id: q.id, cat: 'quiz', lvl: q.lvl, for: S.turn.winner, text: q.q, type: 'quiz', quiz: true };
}

/* =====================================================================
   Haptics
   ===================================================================== */
const Hap = { v(p) { if (P.vibration && navigator.vibrate) { try { navigator.vibrate(p); } catch (e) { /* ignore */ } } } };

/* =====================================================================
   Audio — all sounds synthesised with WebAudio (no files, fully offline)
   ===================================================================== */
const Sfx = {
  ctx: null, out: null, mus: null, timer: null,
  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
      try { this.ctx = new AC(); } catch (e) { return false; }
      this.out = this.ctx.createGain(); this.out.gain.value = P.volume; this.out.connect(this.ctx.destination);
      this.mus = this.ctx.createGain(); this.mus.gain.value = 0; this.mus.connect(this.out);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return true;
  },
  vol() { if (this.out) this.out.gain.setTargetAtTime(P.volume, this.ctx.currentTime, 0.05); },
  tone(f, d, o) {
    o = o || {}; if (!P.sfx || !this.ensure()) return;
    const c = this.ctx, t = c.currentTime + (o.at || 0), osc = c.createOscillator(), g = c.createGain();
    osc.type = o.type || 'sine'; osc.frequency.setValueAtTime(f, t); if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(o.v || 0.18, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    osc.connect(g); g.connect(this.out); osc.start(t); osc.stop(t + d + 0.05);
  },
  click(at, v, f) {
    if (!P.sfx || !this.ensure()) return;
    const c = this.ctx, t = c.currentTime + at, len = Math.floor(c.sampleRate * 0.03), b = c.createBuffer(1, len, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const s = c.createBufferSource(); s.buffer = b; const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f || 1800; bp.Q.value = 1.2;
    const g = c.createGain(); g.gain.value = v || 0.5; s.connect(bp); bp.connect(g); g.connect(this.out); s.start(t);
  },
  play(n) {
    switch (n) {
      case 'tap': this.tone(660, 0.07, { type: 'triangle', v: 0.09 }); break;
      case 'lock': this.tone(440, 0.09, { type: 'triangle', v: 0.14 }); this.tone(660, 0.14, { type: 'triangle', v: 0.14, at: 0.08 }); break;
      case 'roll': for (let i = 0; i < 16; i++) this.click(1.7 * Math.pow(i / 16, 1.5), 0.35 + Math.random() * 0.4, 1200 + Math.random() * 1800); this.tone(90, 0.25, { type: 'sine', v: 0.3, at: 1.7, to: 50 }); break;
      case 'win': [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.5, { type: 'triangle', v: 0.14, at: i * 0.11 })); break;
      case 'miss': this.tone(300, 0.35, { type: 'sine', v: 0.14, to: 180 }); break;
      case 'done': [659, 880, 1175].forEach((f, i) => this.tone(f, 0.4, { type: 'sine', v: 0.14, at: i * 0.09 })); break;
      case 'skip': this.tone(520, 0.12, { type: 'triangle', v: 0.1, to: 330 }); break;
      case 'flip': this.tone(220, 0.25, { type: 'sine', v: 0.1, to: 440 }); break;
      case 'power': [392, 523, 659, 784, 988].forEach((f, i) => this.tone(f, 0.35, { type: 'sine', v: 0.1, at: i * 0.07 })); break;
      case 'tick': this.tone(1000, 0.05, { type: 'square', v: 0.05 }); break;
      case 'end': this.tone(196, 1.2, { type: 'sine', v: 0.25 }); this.tone(294, 1.0, { type: 'sine', v: 0.15 }); break;
      default: break;
    }
  },
  chords: [[110, 164.81, 220, 261.63, 329.63], [87.31, 130.81, 220, 261.63, 349.23], [130.81, 196, 261.63, 329.63, 392], [82.41, 123.47, 207.65, 246.94, 293.66]],
  bells: [880, 987.77, 1174.66, 1318.51, 1567.98],
  chordIdx: 0,
  step() {
    if (!this.ctx || !P.music) return;
    const c = this.ctx, t = c.currentTime + 0.05, ch = this.chords[this.chordIdx++ % this.chords.length];
    ch.forEach((f, i) => {
      ['sine', 'triangle'].forEach((type, k) => {
        const o = c.createOscillator(), g = c.createGain(), lp = c.createBiquadFilter();
        o.type = type; o.frequency.value = f * (k ? 1.003 : 1); lp.type = 'lowpass'; lp.frequency.value = 900;
        g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime((i === 0 ? 0.11 : 0.05) / (k + 1), t + 2.2); g.gain.linearRampToValueAtTime(0.0001, t + 6.4);
        o.connect(lp); lp.connect(g); g.connect(this.mus); o.start(t); o.stop(t + 6.6);
      });
    });
    for (let n = 0; n < 2; n++) {
      const o = c.createOscillator(), g = c.createGain(), bt = t + 1.2 + n * 2.4 + RNG.float(); o.type = 'sine'; o.frequency.value = RNG.pick(this.bells);
      g.gain.setValueAtTime(0.0001, bt); g.gain.exponentialRampToValueAtTime(0.035, bt + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, bt + 3);
      o.connect(g); g.connect(this.mus); o.start(bt); o.stop(bt + 3.1);
    }
  },
  startMusic() {
    if (!P.music || !this.ensure() || this.timer) return;
    this.mus.gain.cancelScheduledValues(this.ctx.currentTime); this.mus.gain.setTargetAtTime(1, this.ctx.currentTime, 1.2);
    this.step(); this.timer = setInterval(() => this.step(), 6000);
  },
  stopMusic() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.ctx && this.mus) this.mus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.4);
  }
};

/* =====================================================================
   Particles — floating hearts, dust and celebratory bursts
   ===================================================================== */
const FX = {
  c: null, g: null, w: 0, h: 0, dpr: 1, hearts: [], dust: [], bursts: [], raf: 0, running: false,
  init() {
    this.c = $('#fx'); this.g = this.c.getContext('2d'); this.resize();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.halt(); else this.toggle(); });
    for (let i = 0; i < 14; i++) this.hearts.push(this.mkHeart(true));
    for (let i = 0; i < 38; i++) this.dust.push(this.mkDust(true));
    this.toggle();
  },
  resize() { this.dpr = Math.min(window.devicePixelRatio || 1, 2); this.w = innerWidth; this.h = innerHeight; this.c.width = this.w * this.dpr; this.c.height = this.h * this.dpr; this.g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); },
  mkHeart(init) { return { x: Math.random() * this.w, y: init ? Math.random() * this.h : this.h + 30, s: 7 + Math.random() * 13, vy: 0.25 + Math.random() * 0.5, ph: Math.random() * 6.28, a: 0.06 + Math.random() * 0.16, hue: Math.random() < 0.7 ? 345 : 275 }; },
  mkDust(init) { return { x: Math.random() * this.w, y: init ? Math.random() * this.h : this.h + 5, r: 0.5 + Math.random() * 1.4, vy: 0.08 + Math.random() * 0.25, ph: Math.random() * 6.28, a: 0.15 + Math.random() * 0.4 }; },
  heart(g, x, y, s, rot) {
    g.save(); g.translate(x, y); if (rot) g.rotate(rot); g.scale(s / 16, s / 16); g.beginPath();
    g.moveTo(0, 5); g.bezierCurveTo(-14, -5, -7, -15, 0, -7); g.bezierCurveTo(7, -15, 14, -5, 0, 5); g.closePath(); g.restore();
  },
  burst(x, y, n) {
    if (!P.effects || reduceMotion()) return;
    for (let i = 0; i < (n || 30); i++) {
      const a = Math.random() * 6.28, sp = 2 + Math.random() * 5;
      this.bursts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 3, s: 6 + Math.random() * 10, life: 1, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, hue: [345, 320, 275, 42][i % 4] });
    }
    this.kick();
  },
  toggle() { document.body.classList.toggle('no-fx', !P.effects || reduceMotion()); if (P.effects && !reduceMotion() && !document.hidden) this.kick(); else this.halt(); },
  kick() { if (!this.running && !document.hidden) { this.running = true; this.raf = requestAnimationFrame((t) => this.frame(t)); } },
  halt() { this.running = false; cancelAnimationFrame(this.raf); if (this.g) this.g.clearRect(0, 0, this.w, this.h); },
  frame(t) {
    if (!this.running) return;
    const g = this.g; g.clearRect(0, 0, this.w, this.h);
    if (P.effects && !reduceMotion()) {
      this.hearts.forEach((p, i) => {
        p.y -= p.vy; p.x += Math.sin(t / 1800 + p.ph) * 0.35;
        if (p.y < -30) this.hearts[i] = this.mkHeart(false);
        g.fillStyle = `hsla(${p.hue},85%,60%,${p.a})`; this.heart(g, p.x, p.y, p.s, Math.sin(t / 2200 + p.ph) * 0.3); g.fill();
      });
      this.dust.forEach((p, i) => {
        p.y -= p.vy; p.x += Math.sin(t / 2500 + p.ph) * 0.15; if (p.y < -5) this.dust[i] = this.mkDust(false);
        g.fillStyle = `rgba(255,214,170,${p.a * (0.6 + 0.4 * Math.sin(t / 700 + p.ph))})`; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.28); g.fill();
      });
    }
    this.bursts = this.bursts.filter((b) => b.life > 0);
    this.bursts.forEach((b) => {
      b.x += b.vx; b.y += b.vy; b.vy += 0.16; b.vx *= 0.99; b.life -= 0.016; b.rot += b.vr;
      g.fillStyle = `hsla(${b.hue},90%,62%,${Math.max(0, b.life)})`; this.heart(g, b.x, b.y, b.s, b.rot); g.fill();
    });
    if (!P.effects && !this.bursts.length) { this.halt(); return; }
    this.raf = requestAnimationFrame((tt) => this.frame(tt));
  }
};

/* =====================================================================
   3D dice
   ===================================================================== */
const FACE_ANGLES = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
const diceFaces = () => [1, 2, 3, 4, 5, 6].map((n) => `<div class="face f${n}">${PIPS[n].map((p) => `<i class="pip" style="grid-area:${p[0]}/${p[1]}"></i>`).join('')}</div>`).join('');
const Dice = {
  el: null, ax: 0, ay: 0,
  mount(el, v) { this.el = el; const a = FACE_ANGLES[v || 6]; this.ax = a[0]; this.ay = a[1]; this.apply(false); },
  apply(anim, ms) { if (!this.el) return; this.el.style.transition = anim ? `transform ${ms}ms cubic-bezier(.16,.7,.18,1)` : 'none'; this.el.style.transform = `rotateX(${this.ax}deg) rotateY(${this.ay}deg)`; },
  roll(v, ms) {
    return new Promise((res) => {
      if (!this.el) { res(); return; }
      const a = FACE_ANGLES[v], sx = 2 + RNG.int(2), sy = 2 + RNG.int(3);
      this.ax = a[0] + 360 * (Math.ceil((this.ax - a[0]) / 360) + sx);
      this.ay = a[1] + 360 * (Math.ceil((this.ay - a[1]) / 360) + sy);
      void this.el.offsetWidth; this.apply(true, ms);
      setTimeout(res, ms + 60);
    });
  }
};

/* =====================================================================
   Countdown timer
   ===================================================================== */
const CIRC = 2 * Math.PI * 44;
const Timer = {
  total: 0, left: 0, running: false, held: false, last: 0, raf: 0, sec: -1, done: false,
  init(sec) { this.stop(); this.total = sec; this.left = sec; this.done = false; this.sec = -1; this.paint(); },
  start() { if (this.running || !this.total) return; if (this.done) { this.left = this.total; this.done = false; } this.running = true; this.last = performance.now(); if (!this.held) this.loop(); this.paint(); },
  pause() { this.running = false; cancelAnimationFrame(this.raf); this.paint(); },
  toggle() { if (this.running) this.pause(); else this.start(); },
  hold() { this.held = true; cancelAnimationFrame(this.raf); },
  release() { this.held = false; if (this.running) { this.last = performance.now(); this.loop(); } },
  stop() { this.running = false; this.done = false; cancelAnimationFrame(this.raf); },
  loop() { this.raf = requestAnimationFrame(() => this.tick()); },
  tick() {
    if (!this.running || this.held) return;
    const n = performance.now(); this.left = Math.max(0, this.left - (n - this.last) / 1000); this.last = n;
    const s = Math.ceil(this.left);
    if (s !== this.sec) { this.sec = s; if (s > 0 && s <= 5) { Sfx.play('tick'); Hap.v(12); } }
    this.paint();
    if (this.left <= 0) { this.running = false; this.done = true; Sfx.play('end'); Hap.v([200, 80, 200, 80, 300]); toast("Time's up"); this.paint(); return; }
    this.loop();
  },
  fmt(s) { s = Math.ceil(s); return s >= 100 ? Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') : String(s); },
  paint() {
    const bar = $('#timer-bar'), read = $('#timer-read'), box = $('#timer'), btn = $('#timer-btn');
    if (!bar || !this.total) return;
    bar.style.strokeDashoffset = String(CIRC * (1 - this.left / this.total));
    read.textContent = this.done ? '✓' : this.fmt(this.left);
    box.classList.toggle('low', this.running && this.left <= 5 && this.left > 0); box.classList.toggle('done', this.done);
    if (btn) btn.textContent = this.running ? 'Pause timer' : (this.done ? 'Restart timer' : (this.left < this.total ? 'Resume timer' : 'Start timer'));
  }
};

/* =====================================================================
   Toast + modal layers
   ===================================================================== */
function toast(msg) {
  const root = $('#toast-root'), el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg; root.appendChild(el);
  while (root.children.length > 3) root.removeChild(root.firstChild);
  setTimeout(() => el.remove(), 3000);
}
const Modal = {
  layers: [],
  open(o) {
    const root = $('#modal-root'), wrap = document.createElement('div');
    wrap.className = 'backdrop' + (o.center ? ' center' : '');
    wrap.innerHTML = `<div class="sheet ${o.cls || ''}" role="dialog" aria-modal="true" aria-label="${esc(o.title || 'Dialog')}">
      ${o.head === false ? '' : `<div class="sheet-h"><h2>${esc(o.title || '')}</h2>${o.blocking ? '' : '<button class="icon-btn sm" data-act="close-modal" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>'}</div>`}
      <div class="sheet-b"></div><div class="sheet-f"></div></div>`;
    root.appendChild(wrap);
    const layer = {
      el: wrap, blocking: !!o.blocking, onClose: o.onClose, refresh: null,
      set(html) { $('.sheet-b', wrap).innerHTML = html; },
      foot(html) { $('.sheet-f', wrap).innerHTML = html; $('.sheet-f', wrap).style.display = html ? '' : 'none'; },
      close(val) { Modal.close(layer, val); }
    };
    layer.set(o.body || ''); layer.foot(o.foot || '');
    if (!o.blocking) wrap.addEventListener('pointerdown', (e) => { if (e.target === wrap) layer.close(); });
    this.layers.push(layer);
    const f = $('button.btn-primary, button.btn', wrap) || $('button', wrap); if (f && o.focus !== false) setTimeout(() => f.focus({ preventScroll: true }), 60);
    return layer;
  },
  close(layer, val) {
    layer = layer || this.layers[this.layers.length - 1]; if (!layer) return;
    const i = this.layers.indexOf(layer); if (i < 0) return;
    this.layers.splice(i, 1); layer.el.remove(); if (layer.onClose) layer.onClose(val);
  },
  top() { return this.layers[this.layers.length - 1] || null; },
  closeAll() { while (this.layers.length) this.close(); }
};
function confirmBox(title, msg, okLabel, danger) {
  return new Promise((res) => {
    let settled = false; const done = (v) => { if (!settled) { settled = true; res(v); } };
    const l = Modal.open({ title, center: true, head: false, blocking: false, onClose: () => done(false),
      body: `<div class="big-ic">${danger ? '⚠️' : '💭'}</div><h2>${esc(title)}</h2><p>${esc(msg)}</p>`,
      foot: `<button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-confirm="1">${esc(okLabel || 'Confirm')}</button><button class="btn btn-glass" data-confirm="0">Cancel</button>` });
    l.el.addEventListener('click', (e) => { const b = e.target.closest('[data-confirm]'); if (b) { done(b.dataset.confirm === '1'); l.close(); } });
  });
}

/* =====================================================================
   Game state
   ===================================================================== */
let S = null;                       // current game state (persisted)
const ui = { rolling: false, sel: [], cv: 'main', cvData: null, key: '', spin: false, wheel: null, mystery: null, prevPts: { him: 0, her: 0 }, screen: 'home' };
const pts = (p) => p.wins + p.done + p.bonus;

function newState() {
  const mk = (n) => ({ name: n, wins: 0, done: 0, skipped: 0, bonus: 0 });
  return {
    v: 1, mode: P.mode, round: 1, phase: 'predict', first: 'him',
    players: { him: mk(P.names.him), her: mk(P.names.her) },
    preds: { him: [], her: [] }, locked: { him: false, her: false }, doubleFor: null, doubleNext: null,
    roll: { value: null, winner: null, rolls: 0, scored: false, power: null }, turn: null,
    history: [], used: [], noMatch: 0, totalRolls: 0, powersUsed: 0, activeMs: 0, startedAt: Date.now(), paused: false, stopped: false
  };
}
function validState(s) { return !!(s && s.v === 1 && s.players && s.players.him && s.players.her && MODES[s.mode] && ['predict', 'rolled', 'choose', 'challenge'].includes(s.phase) && s.roll && s.preds); }
let saveT = 0;
function save() { if (!S) return; clearTimeout(saveT); saveT = setTimeout(() => Store.set(KEY.state, S), 60); }
function saveNow() { clearTimeout(saveT); if (S) Store.set(KEY.state, S); }
window.addEventListener('pagehide', saveNow);

const nm = (k) => esc(S.players[k].name);
const rawNm = (k) => S.players[k].name;
const needFor = (p) => (S.doubleFor === p ? 2 : 1);
const pickerNow = () => { const a = S.first, b = other(S.first); return !S.locked[a] ? a : (!S.locked[b] ? b : null); };
const forLabel = (f) => (f === 'both' ? 'Both of you' : rawNm(f));

/* ---------- screens ---------- */
function showScreen(id) {
  const next = $('#screen-' + id); if (!next) return;
  $$('.screen').forEach((s) => { if (s !== next && s.classList.contains('active')) { s.classList.remove('active'); s.classList.add('leaving'); setTimeout(() => s.classList.remove('leaving'), 300); } });
  next.classList.remove('leaving'); next.classList.add('active'); ui.screen = id;
  if (id === 'home') updateHome();
}
function updateHome() { const s = Store.get(KEY.state, null); $('#btn-continue').hidden = !validState(s); }

/* ---------- wake lock ---------- */
let wake = null;
async function wakeLock(on) {
  try { if (on && 'wakeLock' in navigator) { wake = await navigator.wakeLock.request('screen'); } else if (wake) { await wake.release(); wake = null; } } catch (e) { /* not available */ }
}

/* =====================================================================
   Round flow
   ===================================================================== */
function startGame() {
  S = newState(); S.first = 'him'; ui.sel = []; ui.cv = 'main'; ui.key = '';
  saveNow(); enterGame();
}
function enterGame() {
  S.paused = false; S.stopped = false; ui.rolling = false; ui.spin = false; ui.key = '';
  showScreen('game'); wakeLock(true); render();
  if (P.music) Sfx.startMusic();
}
function resumeGame() {
  const s = Store.get(KEY.state, null); if (!validState(s)) { toast('No saved game found.'); updateHome(); return; }
  S = s; if (!S.used) S.used = []; if (!S.history) S.history = []; ui.sel = []; ui.cv = 'main';
  if (S.phase === 'choose' && S.turn && !S.turn.card && S.mode === 'quiz') S.phase = 'rolled';
  enterGame();
}
function resetPicks() {
  S.preds = { him: [], her: [] }; S.locked = { him: false, her: false }; ui.sel = [];
}
function nextRound() {
  Timer.stop();
  const carry = S.mode === 'endless' && !S.doubleNext && !S.doubleFor && S.locked.him && S.locked.her;
  S.round++; S.first = S.round % 2 ? 'him' : 'her'; S.doubleFor = S.doubleNext; S.doubleNext = null;
  if (!carry) resetPicks();
  S.phase = 'predict'; S.roll = { value: S.roll.value, winner: null, rolls: 0, scored: false, power: null }; S.turn = null;
  ui.cv = 'main'; ui.cvData = null; ui.wheel = null; ui.mystery = null; ui.spin = false; ui.key = '';
  saveNow(); render();
}
function logHistory(status, extra) {
  const t = S.turn || {}, c = t.card || null;
  const priv = c && c.custom && P.redactHistory;
  S.history.push(Object.assign({
    n: S.round, winner: S.roll.winner, value: S.roll.value, status, ts: Date.now(),
    cat: c ? c.cat : null, lvl: c ? c.lvl : null, performer: c ? c.for : (t.performer || null),
    text: c ? (priv ? '🔒 Private card' : (c.title ? c.title + ' — ' : '') + c.text) : '', power: t.power && t.power.state === 'used' ? t.power.id : null
  }, extra || {}));
}
const performersOf = (c, t) => { const f = c ? c.for : t.performer; return f === 'both' ? ['him', 'her'] : [f]; };

function resolveSkip() {
  if (!S || S.stopped || S.paused || ui.rolling) return;
  if (S.phase === 'predict' || (S.phase === 'rolled' && !S.roll.winner)) { resetPicks(); ui.key = ''; saveNow(); render(); toast('Picks cleared. Nothing lost.'); Sfx.play('skip'); return; }
  const t = S.turn || { winner: S.roll.winner, performer: other(S.roll.winner), resolved: false };
  if (t.resolved) return; t.resolved = true; S.turn = t;
  const c = t.card;
  if (c && c.quiz) S.players[t.winner].skipped++;
  else performersOf(c, t).forEach((p) => { if (S.players[p]) S.players[p].skipped++; });
  logHistory('skipped'); Timer.stop();
  Sfx.play('skip'); Hap.v(20); toast('Skipped. No penalty.');
  nextRound();
}
function completeTurn(ok) {
  const t = S && S.turn; if (!t || t.resolved || S.phase !== 'challenge' || S.stopped || S.paused) return;
  const c0 = t.card; if (c0.steps && (t.step || 0) < c0.steps.length - 1) return;
  t.resolved = true; const c = t.card;
  if (c.quiz) { if (ok) S.players[t.winner].done++; else S.players[other(t.winner)].done++; logHistory(ok ? 'done' : 'missed'); }
  else { performersOf(c, t).forEach((p) => { S.players[p].done++; if (c.cat === 'jackpot') S.players[p].bonus++; }); logHistory('done'); }
  Sfx.play('done'); Hap.v([40, 30, 60]); FX.burst(innerWidth / 2, innerHeight * 0.45, 34);
  nextRound();
}

/* ---------- dice rolling ---------- */
function readyToRoll() { return !ui.rolling && !S.stopped && !S.paused && ((S.phase === 'predict' && S.locked.him && S.locked.her) || (S.phase === 'rolled' && !S.roll.winner)); }
async function doRoll() {
  if (!readyToRoll()) return;
  ui.rolling = true;
  const v = RNG.die();
  S.roll.value = v; S.roll.rolls++; S.totalRolls++; S.phase = 'rolled';
  const winner = S.preds.him.includes(v) ? 'him' : (S.preds.her.includes(v) ? 'her' : null);
  S.roll.winner = winner; S.roll.power = null;
  if (winner && !S.roll.scored) {
    S.roll.scored = true; S.players[winner].wins++;
    if (S.mode !== 'quiz' && RNG.int(100) < 24) {
      const ids = S.mode === 'custom' ? ['reverse', 'double', 'partner', 'freeze', 'skip', 'custom'] : Object.keys(POWERS);
      S.roll.power = RNG.pick(ids);
    }
  } else if (!winner) S.noMatch++;
  saveNow(); renderHud(); renderStage();
  $('#dice-area') && $('#dice-area').classList.remove('dice-idle');
  const hop = $('#dice-hop'); if (hop) { hop.classList.remove('rolling'); void hop.offsetWidth; hop.classList.add('rolling'); }
  Sfx.play('roll'); Hap.v([30, 40, 30, 40, 30, 40, 70]);
  await Dice.roll(v, reduceMotion() ? 50 : 1700);
  ui.rolling = false;
  if (!S || S.phase !== 'rolled') return;
  $('#dice-area') && $('#dice-area').classList.add('dice-idle');
  if (winner) { Sfx.play('win'); Hap.v([80, 40, 120]); const r = $('#dice-area'); if (r) { const b = r.getBoundingClientRect(); FX.burst(b.left + b.width / 2, b.top + b.height / 2, 36); } }
  else { Sfx.play('miss'); Hap.v(60); }
  renderHud(); renderRollPanel();
}

/* ---------- picks ---------- */
function pickNumber(n) {
  if (S.phase !== 'predict' || ui.rolling || S.stopped || S.paused) return;
  const p = pickerNow(); if (!p) return;
  const takenBy = other(p); if (S.locked[takenBy] && S.preds[takenBy].includes(n)) return;
  const need = needFor(p), i = ui.sel.indexOf(n);
  if (i >= 0) ui.sel.splice(i, 1); else { if (ui.sel.length >= need) ui.sel.shift(); ui.sel.push(n); }
  Sfx.play('tap'); Hap.v(8); renderRollPanel();
}
function lockPick() {
  if (S.phase !== 'predict' || ui.rolling || S.stopped || S.paused) return;
  const p = pickerNow(); if (!p) return;
  const need = needFor(p), o = other(p);
  if (ui.sel.length !== need) return;
  if (S.locked[o] && ui.sel.some((n) => S.preds[o].includes(n))) { toast('Those numbers are taken. Pick different ones.'); return; }
  S.preds[p] = ui.sel.slice().sort((a, b) => a - b); S.locked[p] = true; ui.sel = [];
  Sfx.play('lock'); Hap.v(30); saveNow(); renderRollPanel();
  if (pickerNow()) toast('Locked in. Pass the phone to ' + rawNm(pickerNow()) + '.');
}
function unlockPicks() { if (S.phase !== 'predict' || ui.rolling) return; resetPicks(); saveNow(); renderRollPanel(); }

/* ---------- winning the roll ---------- */
function claimPrize() {
  if (S.phase !== 'rolled' || !S.roll.winner || ui.rolling || S.stopped || S.paused) return;
  const w = S.roll.winner;
  S.turn = { winner: w, chooser: w, performer: other(w), deck: 'auto', power: S.roll.power ? { id: S.roll.power, state: 'offered' } : null, card: null, resolved: false, redraws: 0 };
  ui.cv = 'main'; ui.cvData = null; ui.key = '';
  if (S.turn.power) Sfx.play('power');
  if (S.mode === 'quiz') { startChallenge(drawQuiz(), {}); return; }
  S.phase = 'choose';
  if (S.mode === 'endless' && !S.turn.power) { autoDraw(); return; }
  saveNow(); render();
}
function baseOpts() {
  const t = S.turn, o = { performer: t.performer, deck: t.deck };
  if (S.mode === 'midnight') { o.adultOnly = true; o.minLevel = midMin(); }
  if (S.mode === 'custom') o.customOnly = true;
  return o;
}
const midMin = () => Math.min(P.maxLevel, 3 + Math.floor((S.round - 1) / 4));
function noCards() { toast('No cards match. Raise the intensity or re-enable a topic.'); render(); }
function startChallenge(card, o) {
  o = o || {}; const t = S.turn; if (!t || t.resolved) return;
  t.card = card; t.src = o.src || null; t.flip = true; t.step = 0;
  S.phase = 'challenge'; ui.cv = 'main'; ui.key = ''; ui.spin = false;
  Sfx.play('flip'); Hap.v(25); saveNow(); render();
}
function drawAndStart(opts) {
  const c = draw(opts); if (!c) { noCards(); return; }
  startChallenge(c, { src: opts });
}
function autoDraw() { drawAndStart(baseOpts()); }

/* ---------- power cards ---------- */
function usePower() {
  const t = S.turn; if (!t || !t.power || t.power.state !== 'offered' || S.phase !== 'choose') return;
  t.power.state = 'used'; S.powersUsed++; Sfx.play('power'); Hap.v([40, 30, 40]);
  const w = t.winner;
  switch (t.power.id) {
    case 'wild': t.wild = true; ui.cv = 'cats'; break;
    case 'reverse': t.performer = w; t.chooser = w; toast('Turns exchanged. You perform it yourself.'); break;
    case 'partner': t.chooser = other(w); t.performer = w; toast(rawNm(other(w)) + ' chooses for ' + rawNm(w) + '.'); break;
    case 'double': S.doubleNext = w; toast(rawNm(w) + ' predicts two numbers next round.'); break;
    case 'mystery': { const o = Object.assign(baseOpts(), { noCustom: false }); const c = draw(o); if (!c) { noCards(); return; } startChallenge(c, { src: o }); return; }
    case 'jackpot': { const o = { jackpot: true, performer: t.performer }; let c = draw(o); if (!c) { c = draw(baseOpts()); } if (!c) { noCards(); return; } startChallenge(c, { src: o }); return; }
    case 'freeze': saveNow(); render(); openPause('freeze'); return;
    case 'skip': resolveSkipPower(); return;
    case 'custom': saveNow(); render(); openWriter(); return;
    default: break;
  }
  saveNow(); render();
}
function resolveSkipPower() { const t = S.turn; t.resolved = true; logHistory('skipped'); Sfx.play('skip'); toast('Power card: skipped without penalty.'); nextRound(); }
function declinePower() { const t = S.turn; if (t && t.power && t.power.state === 'offered') { t.power.state = 'declined'; saveNow(); render(); } }

/* ---------- pause / stop / freeze ---------- */
function openPause(kind) {
  if (!S || S.stopped || S.paused && kind !== 'freeze') return;
  S.paused = true; Timer.hold();
  const freeze = kind === 'freeze';
  const l = Modal.open({ title: freeze ? 'Freeze' : 'Paused', center: true, head: false, blocking: true,
    body: `<div class="big-ic">${freeze ? '❄️' : '⏸'}</div><h2>${freeze ? 'Time stands still' : 'Game paused'}</h2><p>${freeze ? 'Breathe. Sip some water. Check in with each other. Nothing is lost and nobody loses points.' : 'Timer stopped. Your scores and progress are safe.'}</p>`,
    foot: `<button class="btn btn-primary" data-act="resume">Resume</button><button class="btn btn-glass" data-act="m-restart">Restart game</button><button class="btn btn-ghost" data-act="m-home">Save &amp; leave</button>` });
  l.kind = 'pause';
}
function resumeFromOverlay() {
  if (!S) return;
  Modal.layers.filter((l) => l.kind === 'pause' || l.kind === 'stop').forEach((l) => Modal.close(l));
  S.paused = false; S.stopped = false; Timer.release(); saveNow(); render();
}
function doStop() {
  if (!S || S.stopped) return;
  Timer.hold(); S.stopped = true; saveNow(); Hap.v(40);
  const l = Modal.open({ title: 'Stopped', center: true, head: false, blocking: true,
    body: `<div class="big-ic">🛑</div><h2>Game stopped</h2><p>No penalties. No questions. Take all the time you need.</p>`,
    foot: `<button class="btn btn-primary" data-act="resume">Continue playing</button><button class="btn btn-glass" data-act="m-summary-stop">See summary</button><button class="btn btn-glass" data-act="m-home">Save &amp; go home</button><button class="btn btn-ghost" data-act="end-game">End game &amp; clear it</button>` });
  l.kind = 'stop';
}
async function endGame() {
  const ok = await confirmBox('End this game?', 'The current game and its scoreboard will be cleared. Your custom deck and settings stay.', 'End game', true);
  if (!ok) return;
  Modal.closeAll(); Timer.stop(); Store.del(KEY.state); S = null; wakeLock(false); showScreen('home');
}
function goHome() { Modal.closeAll(); if (S) { S.paused = false; S.stopped = false; saveNow(); } Timer.stop(); wakeLock(false); showScreen('home'); }

/* =====================================================================
   Rendering
   ===================================================================== */
function renderAll() {
  if (ui.screen === 'setup') renderSetup();
  if (ui.screen === 'game' && S) render();
  const t = Modal.top(); if (t && t.refresh) t.refresh();
}
function render() {
  if (!S) return;
  renderHud(); renderDock();
  if (ui.rolling) return;
  renderStage();
}
function renderHud() {
  if (!S) return;
  $('#hud-round').innerHTML = `Round ${S.round}<small>${esc(MODES[S.mode].name)}</small>`;
  $('#hud-level').innerHTML = `<b>${P.maxLevel}</b> ${esc(levelName(P.maxLevel))}`;
  const turn = S.phase === 'challenge' && S.turn ? S.turn.card && S.turn.card.for : null;
  const side = (k, cls) => `<span class="sb-p ${cls} ${turn === k || turn === 'both' ? 'turn' : ''}"><span class="nm">${nm(k)}</span><span class="pt" id="pt-${k}">${pts(S.players[k])}</span></span>`;
  $('#hud-score').innerHTML = side('him', '') + '<span class="sb-vs">VS</span>' + side('her', 'r');
  ['him', 'her'].forEach((k) => { const v = pts(S.players[k]); if (v > ui.prevPts[k]) { const e = $('#pt-' + k); if (e) { e.classList.remove('bump'); void e.offsetWidth; e.classList.add('bump'); } } ui.prevPts[k] = v; });
  $('#dock-skip').disabled = ui.rolling;
}
function renderDock() { $('#dock-skip').disabled = ui.rolling; }

function setStage(key, html, after) {
  const st = $('#stage'), changed = ui.key !== key;
  ui.key = key; st.innerHTML = html;
  if (changed) { st.scrollTop = 0; } else { const f = st.firstElementChild; if (f) f.classList.remove('enter'); }
  if (after) after(changed);
}
function renderStage() {
  if (!S) return;
  if (S.phase === 'predict' || S.phase === 'rolled') return renderRollStage();
  if (S.phase === 'choose') return renderChoose();
  if (S.phase === 'challenge') return renderChallenge();
}

/* ---------- roll stage ---------- */
function renderRollStage() {
  const key = 'roll:' + S.round;
  if (ui.key === key && $('#roll-panel')) { renderRollPanel(); return; }
  setStage(key, `<div class="roll-stage enter">
      <div class="round-tag">${esc(MODES[S.mode].name)} · Round ${S.round}</div>
      <div class="dice-area dice-idle" id="dice-area"><div class="dice-scene"><div class="dice-hop" id="dice-hop"><div class="dice-tilt"><div class="dice" id="dice">${diceFaces()}</div></div></div></div><div class="dice-shadow"></div></div>
      <div class="roll-panel" id="roll-panel"></div></div>`, () => { Dice.mount($('#dice'), S.roll.value || 6); renderRollPanel(); });
}
function lockedPair(win) {
  const cell = (k) => `<div class="lp ${win === k ? 'win' : ''}"><small>${nm(k)}</small><b>${S.preds[k].length ? S.preds[k].join(' · ') : '–'}</b></div>`;
  return `<div class="locked-pair">${cell('him')}${cell('her')}</div>`;
}
function renderRollPanel() {
  const el = $('#roll-panel'); if (!el || !S) return;
  if (S.phase === 'predict') {
    if (S.locked.him && S.locked.her) {
      el.innerHTML = `<div class="result-banner">Both picks <em>locked</em><small>${S.doubleFor ? nm(S.doubleFor) + ' holds Double Dice and called two numbers.' : 'Fate decides now.'}</small></div>${lockedPair()}
        <button class="btn btn-primary" data-act="roll" ${ui.rolling ? 'disabled' : ''}>🎲 Roll the Dice</button>
        <button class="btn btn-ghost sm" data-act="unlock">Change picks</button>`;
    } else {
      const p = pickerNow(), need = needFor(p), o = other(p);
      const grid = [1, 2, 3, 4, 5, 6].map((n) => {
        const taken = S.locked[o] && S.preds[o].includes(n), sel = ui.sel.includes(n);
        return `<button class="num ${sel ? 'sel' : ''} ${taken ? 'taken' : ''}" data-act="pick-num" data-n="${n}" ${taken ? 'disabled' : ''} aria-pressed="${sel}" aria-label="Number ${n}${taken ? ', taken' : ''}">${n}${taken ? `<small>${nm(o)}</small>` : ''}</button>`;
      }).join('');
      el.innerHTML = `<div class="who"><b>${nm(p)}</b>, ${need === 2 ? 'choose <b>two</b> lucky numbers' : 'choose your lucky number'}<small>${S.locked[o] ? 'Pass the phone: ' + nm(o) + "'s pick is hidden-safe, only the number is taken." : 'Each player needs a different number.'}</small></div>
        <div class="num-grid">${grid}</div>
        <div class="steps"><span class="${S.locked.him ? 'ok' : ''}"><i></i>${nm('him')}</span><span class="${S.locked.her ? 'ok' : ''}"><i></i>${nm('her')}</span></div>
        <button class="btn btn-primary" data-act="lock" ${ui.sel.length === need ? '' : 'disabled'}>🔒 Lock in ${need === 2 ? 'both numbers' : 'my number'}</button>`;
    }
    return;
  }
  // rolled
  if (ui.rolling) { el.innerHTML = `<div class="result-banner">Rolling<em>…</em><small>The dice decide.</small></div>${lockedPair()}<button class="btn btn-primary" disabled>Rolling…</button>`; return; }
  const w = S.roll.winner;
  if (w) {
    const pw = S.roll.power ? POWERS[S.roll.power] : null;
    el.innerHTML = `<div class="result-banner"><em>${nm(w)}</em> called it!<small>The dice landed on ${S.roll.value}.</small></div>${lockedPair(w)}
      ${pw ? `<div class="power-ping">${pw.icon} Power card drawn: <b>${esc(pw.name)}</b></div>` : ''}
      <button class="btn btn-primary" data-act="claim">${S.mode === 'quiz' ? 'Reveal the question' : (S.mode === 'endless' ? 'Draw my challenge' : 'Claim the challenge')}</button>`;
  } else {
    el.innerHTML = `<div class="result-banner miss">It landed on <em>${S.roll.value}</em><small>Nobody called it. Roll again, same picks.</small></div>${lockedPair()}
      <button class="btn btn-primary" data-act="roll">🎲 Roll Again</button><button class="btn btn-ghost sm" data-act="unlock-after">Change picks</button>`;
  }
}

/* ---------- choose stage ---------- */
function catEntries(wild) {
  const o = baseOpts(); if (wild) { delete o.adultOnly; delete o.minLevel; delete o.customOnly; }
  const list = [];
  DATA.categories.forEach((c) => {
    if (!allowedCat(c, wild ? {} : o)) return;
    list.push({ c, n: poolFor(Object.assign({}, o, { cat: c.id })).length });
  });
  const mine = poolFor(Object.assign({}, o, { cat: 'custom', customOnly: true })).length;
  return { list, mine, o };
}
function chooseHeader() {
  const t = S.turn, ch = t.chooser, pf = t.performer;
  const sub = ch === pf ? `a challenge for ${nm(pf)} to take on` : `a challenge for ${nm(pf)}`;
  return `<div class="banner"><div class="crown">${t.power && t.power.state === 'used' && t.power.id === 'partner' ? '🤝' : '👑'}</div><h2><em>${nm(ch)}</em> chooses</h2><p>${sub}${S.mode === 'midnight' ? ` · Midnight level ${midMin()}+` : ''}</p></div>`;
}
function powerPanel() {
  const t = S.turn; if (!t.power || t.power.state !== 'offered') return '';
  const p = POWERS[t.power.id];
  return `<div class="power-card glass glow"><div class="pc-h"><span class="pc-ic">${p.icon}</span><div><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></div></div>
    <div class="pc-a"><button class="btn btn-gold sm" data-act="power-use">Use it</button><button class="btn btn-glass sm" data-act="power-decline">Not now</button></div></div>`;
}
function deckChips() {
  const t = S.turn, opts = [['auto', 'Auto'], ['him', 'Him'], ['her', 'Her'], ['both', 'Both']];
  return `<div class="deck-row"><span>Deck</span><div class="mini-seg">${opts.map((o) => `<button class="${t.deck === o[0] ? 'on' : ''}" data-act="set-deck" data-d="${o[0]}">${o[0] === 'him' || o[0] === 'her' ? nm(o[0]) : o[1]}</button>`).join('')}</div></div>`;
}
function renderChoose() {
  const t = S.turn; if (!t) return;
  const cv = ui.cv, key = `choose:${S.round}:${cv}:${t.power ? t.power.state : ''}:${t.performer}:${t.chooser}`;
  const mine = Custom.cards.filter((c) => c.active).length;
  let html = '', after = null;
  if (cv === 'cats') {
    const { list, mine: m } = catEntries(!!t.wild);
    html = `<div class="choose enter" style="min-height:0">
      <div class="back-row"><button class="icon-btn sm" data-act="back-main" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><h3>${t.wild ? '🌈 Wild: any category' : 'Choose a category'}</h3></div>
      <div class="cat-grid">${list.map(({ c, n }) => `<button class="cat ${c.adult ? 'adult' : ''}" data-act="pick-cat" data-c="${c.id}" ${n ? '' : 'disabled'}><span class="ci">${c.icon}</span><b>${esc(c.name)}</b><small>${n ? n + ' cards' : 'none at this level'}</small></button>`).join('')}
      ${Custom.cards.length ? `<button class="cat mine" data-act="pick-cat" data-c="custom" ${m ? '' : 'disabled'}><span class="ci">🖤</span><b>My Midnight Deck</b><small>${m} private cards</small></button>` : ''}</div></div>`;
  } else if (cv === 'three') {
    const cards = ui.cvData && ui.cvData.cards || [];
    html = `<div class="choose enter">
      <div class="back-row"><button class="icon-btn sm" data-act="back-cats" aria-label="Back"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><h3>Pick one</h3></div>
      <div class="cat-grid" style="grid-template-columns:1fr">${cards.map((c, i) => `<button class="choice wide" data-act="pick-three" data-i="${i}" style="min-height:0"><small>${CATS[c.cat] ? CATS[c.cat].icon + ' ' + esc(CATS[c.cat].name) : '🖤 My Midnight Deck'} · Lv ${c.lvl} · for ${esc(forLabel(c.for))}</small><b style="font-weight:500;line-height:1.35">${esc(c.title ? c.title + ': ' : '')}${esc(c.text.length > 120 ? c.text.slice(0, 117) + '…' : c.text)}${c.steps ? ' ' : ''}</b></button>`).join('')}</div></div>`;
  } else if (cv === 'wheel') {
    const w = ui.wheel, n = w.cats.length, seg = 360 / n, cols = ['#7a1236', '#3b0b52', '#a3123f', '#24093f'];
    const grad = w.cats.map((c, i) => `${cols[i % 4]} ${i * seg}deg ${(i + 1) * seg}deg`).join(',');
    html = `<div class="choose enter">
      <div class="back-row"><button class="icon-btn sm" data-act="back-main" aria-label="Back" ${ui.spin ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><h3>Romantic Roulette</h3></div>
      <div class="wheel-wrap"><div class="wheel-ptr"></div><div class="wheel" id="wheel" style="background:conic-gradient(${grad});transform:rotate(${w.rot}deg)">${w.cats.map((c, i) => `<div class="lab" style="transform:rotate(${(i + 0.5) * seg}deg)"><span>${c.icon}</span></div>`).join('')}</div><div class="wheel-hub">♥</div></div>
      <div class="wheel-name" id="wheel-name">${w.landed ? esc(w.landed.name) : 'Spin to choose a category'}</div>
      <button class="btn btn-primary" data-act="spin" ${ui.spin ? 'disabled' : ''}>🎡 Spin the wheel</button></div>`;
  } else if (cv === 'mystery') {
    const cs = ui.mystery;
    html = `<div class="choose enter"><div class="back-row"><button class="icon-btn sm" data-act="back-main" aria-label="Back" ${ui.spin ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><h3>Pick a hidden card</h3></div>
      <div class="mystery">${cs.map((c, i) => `<button class="mcard" data-act="flip-card" data-i="${i}" aria-label="Hidden card ${i + 1}"><span class="mf">🌹</span><span class="mb">${CATS[c.cat] ? CATS[c.cat].icon : '🖤'}</span></button>`).join('')}</div>
      <p class="hint" style="text-align:center">Trust your instincts. Whatever you pick is revealed.</p></div>`;
  } else {
    let btns = '';
    const m = S.mode;
    if (m === 'tod') {
      btns = `<div class="choice-grid">
        <button class="choice big" data-act="td" data-t="truth"><span class="ic">🗝️</span><b>Truth</b><small>An honest, intimate question</small></button>
        <button class="choice big" data-act="td" data-t="dare"><span class="ic">🔥</span><b>Dare</b><small>Something bold to do</small></button>
        <button class="choice" data-act="choose-random"><span class="ic">🎲</span><b>Surprise me</b></button>
        <button class="choice" data-act="choose-write"><span class="ic">✍️</span><b>Write your own</b></button></div>`;
    } else if (m === 'roulette') {
      btns = `<div class="choice-grid"><button class="choice big wide" data-act="open-wheel"><span class="ic">🎡</span><b>Spin the roulette</b><small>The wheel picks the category</small></button>
        <button class="choice" data-act="choose-write"><span class="ic">✍️</span><b>Write your own</b></button>
        <button class="choice" data-act="choose-deck" ${mine ? '' : 'disabled'}><span class="ic">🖤</span><b>My Midnight Deck</b><small>${mine} cards</small></button></div>`;
    } else if (m === 'mystery') {
      btns = `<div class="choice-grid"><button class="choice big wide" data-act="open-mystery"><span class="ic">🃏</span><b>Reveal three hidden cards</b><small>Pick one, no peeking</small></button>
        <button class="choice" data-act="choose-write"><span class="ic">✍️</span><b>Write your own</b></button>
        <button class="choice" data-act="choose-deck" ${mine ? '' : 'disabled'}><span class="ic">🖤</span><b>My Midnight Deck</b><small>${mine} cards</small></button></div>`;
    } else if (m === 'custom') {
      btns = `<div class="choice-grid"><button class="choice big" data-act="choose-write"><span class="ic">✍️</span><b>Write a challenge</b><small>Private, on the spot</small></button>
        <button class="choice big" data-act="choose-deck" ${mine ? '' : 'disabled'}><span class="ic">🖤</span><b>Draw from my deck</b><small>${mine ? mine + ' active cards' : 'Your deck is empty'}</small></button>
        <button class="choice wide" data-act="open-deck-manage"><span class="ic">🗂️</span><b>Manage my deck</b></button></div>`;
    } else if (m === 'endless') {
      btns = `<div class="choice-grid"><button class="choice big wide" data-act="choose-random"><span class="ic">♾️</span><b>Draw a card</b></button></div>`;
    } else { // classic + midnight
      const mid = m === 'midnight';
      btns = `${deckChips()}<div class="choice-grid">
        <button class="choice" data-act="choose-cats"><span class="ic">🗂️</span><b>${mid ? 'Adult categories' : 'Pick a category'}</b><small>Browse the decks</small></button>
        <button class="choice" data-act="choose-random"><span class="ic">🎲</span><b>${mid ? 'Draw Midnight card' : 'Random card'}</b><small>Let fate decide</small></button>
        <button class="choice" data-act="choose-write"><span class="ic">✍️</span><b>Write your own</b><small>A private challenge</small></button>
        <button class="choice" data-act="choose-deck" ${mine ? '' : 'disabled'}><span class="ic">🖤</span><b>My Midnight Deck</b><small>${mine ? mine + ' active cards' : 'Empty. Add cards in the menu'}</small></button></div>`;
    }
    html = `<div class="choose enter">${chooseHeader()}${powerPanel()}${btns}</div>`;
  }
  setStage(key, html, after);
}

/* ---------- challenge stage ---------- */
function timerSecondsFor(c) {
  if (!P.timer) return 0;
  if (c.timer) return c.timer;
  return (c.type === 'truth' || c.quiz) ? 0 : P.timer;
}
function renderChallenge() {
  const t = S.turn; if (!t || !t.card) { S.phase = 'choose'; return render(); }
  const c = t.card, quiz = !!c.quiz, jack = c.cat === 'jackpot', cat = CATS[c.cat];
  const steps = c.steps || null, si = steps ? clamp(t.step || 0, 0, steps.length - 1) : 0, lastStep = !steps || si === steps.length - 1;
  const key = `ch:${S.round}:${c.id}:${si}`, secs = quiz ? 0 : timerSecondsFor(c), swaps = 3 - (t.redraws || 0);
  const forP = quiz ? `${rawNm(t.winner)} guesses` : 'For ' + forLabel(c.for);
  const canSwap = !!t.src && !quiz ? swaps > 0 : (quiz && swaps > 0);
  const icon = jack ? '💎' : (quiz ? '💘' : (cat ? cat.icon : '🖤'));
  const catPill = jack ? '<span class="pill gold">💎 Jackpot · double points</span>' : (quiz ? '<span class="pill">Couple Quiz</span>' : `<span class="pill">${cat ? esc(cat.name) : 'My Midnight Deck'}</span>`);
  const html = `<div class="challenge enter">
    <div class="ch-meta"><span class="pill for">${esc(forP)}</span>${catPill}<span class="pill">Lv ${c.lvl} · ${esc(levelName(c.lvl))}</span>${c.type === 'truth' ? '<span class="pill">Truth</span>' : ''}</div>
    <article class="card-face glow ${jack ? 'jackpot' : ''} ${quiz ? 'quiz' : ''} ${t.flip && si === 0 ? 'flipin' : ''}"><div class="cf-ic">${icon}</div>${c.title ? `<h3>${esc(c.title)}</h3>` : ''}${steps ? `<div class="step-lab">Step ${si + 1} of ${steps.length}</div><div class="step-dots">${steps.map((x, i) => `<i class="${i <= si ? 'on' : ''}"></i>`).join('')}</div>` : ''}<p>${esc(steps ? steps[si] : c.text)}</p>${quiz ? `<small class="hint" style="margin:6px 0 0">${esc(rawNm(other(t.winner)))} knows the answer and judges.</small>` : ''}</article>
    ${secs ? `<div class="timer-box"><div class="timer" id="timer"><svg viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="44"/><circle class="bar" id="timer-bar" cx="50" cy="50" r="44" stroke-dasharray="${CIRC.toFixed(2)}" stroke-dashoffset="0"/></svg><div class="t-read" id="timer-read">${secs}</div></div><button class="btn btn-glass sm" id="timer-btn" data-act="timer-toggle">Start timer</button></div>` : ''}
    ${quiz ? `<div class="ch-actions two"><button class="btn btn-ok" data-act="quiz-yes">✓ Got it right</button><button class="btn btn-glass" data-act="quiz-no">✗ Missed it</button></div>`
      : `<div class="ch-actions ${canSwap ? '' : 'two'}">${lastStep ? '<button class="btn btn-ok" data-act="done">✓ Done</button>' : '<button class="btn btn-primary" data-act="next-step">Next step ➜</button>'}${canSwap ? `<button class="btn btn-glass" data-act="redraw" aria-label="Swap for a new card, ${swaps} left">↻ Swap <small style="opacity:.6">${swaps}</small></button>` : ''}</div>`}
  </div>`;
  setStage(key, html, (changed) => {
    t.flip = false;
    if (changed) { if (secs) Timer.init(secs); else Timer.stop(); } else if (secs) Timer.paint();
  });
}

/* ---------- setup / gate ---------- */
function renderGate() {
  $('#gate-topics').innerHTML = DATA.categories.map((c) => `<button class="chip ${P.blocked.includes(c.id) ? 'off' : 'on'}" data-act="gate-topic" data-c="${c.id}" aria-pressed="${!P.blocked.includes(c.id)}">${c.icon} ${esc(c.name)}</button>`).join('');
  $('#gate-err').textContent = '';
}
function renderSetup() {
  $('#name-him').value = P.names.him; $('#name-her').value = P.names.her;
  $('#mode-grid').innerHTML = Object.keys(MODES).map((id) => { const m = MODES[id]; return `<button class="mode ${P.mode === id ? 'on' : ''}" data-act="set-mode" data-m="${id}" aria-pressed="${P.mode === id}">${m.adult ? '<span class="tag18">18+</span>' : ''}<b>${m.icon} ${esc(m.name)}</b><small>${esc(m.desc)}</small></button>`; }).join('');
  $('#setup-levels').innerHTML = levelButtons();
  $('#setup-adult').checked = P.adult;
  $('#setup-timer').innerHTML = TIMER_OPTS.map((s) => `<button class="${P.timer === s ? 'on' : ''}" data-act="set-timer" data-t="${s}">${s ? s + 's' : 'Off'}</button>`).join('');
  $('#setup-err').textContent = '';
}
function levelButtons() {
  return LEVELS.map((l) => `<button class="lvl ${P.maxLevel === l.id ? 'on' : ''}" data-act="set-lvl" data-l="${l.id}" ${l.id === 5 && !P.adult ? 'disabled' : ''} aria-pressed="${P.maxLevel === l.id}"><span class="n">${l.id}</span><span class="flames">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= l.id ? 'f' : ''}"></i>`).join('')}</span><span>${esc(l.name)}</span></button>`).join('');
}
function setAdult(on) {
  P.adult = !!on;
  if (!P.adult) {
    if (P.maxLevel > 4) P.maxLevel = 4;
    if (P.mode === 'midnight') { P.mode = 'classic'; toast('Switched to Classic Dice.'); }
    if (S && S.mode === 'midnight') { S.mode = 'classic'; toast('Midnight Challenge needs Midnight Mode. Switched to Classic.'); }
  }
  savePrefs(); renderAll();
}
function setLevel(n) {
  if (n === 5 && !P.adult) { toast('Level 5 needs Midnight Mode (18+).'); return; }
  P.maxLevel = clamp(n, 1, 5); savePrefs(); renderAll();
}

/* =====================================================================
   Sheets: menu, scoreboard, history, summary, intensity, settings, help
   ===================================================================== */
function menuItem(act, ic, label, sub, cls) { return `<button class="menu-item ${cls || ''}" data-act="${act}"><span class="i">${ic}</span><span>${label}${sub ? `<small>${sub}</small>` : ''}</span></button>`; }
function openMenu() {
  Modal.open({ title: 'Menu', body: `<div class="menu-list">
    ${menuItem('m-score', '🏆', 'Scoreboard', 'Wins, completed, skipped')}
    ${menuItem('m-history', '📜', 'Round history', S.history.length + ' rounds recorded')}
    ${menuItem('m-summary', '📊', 'Session summary', 'Totals and highlights')}
    ${menuItem('m-intensity', '🔥', 'Intensity', 'Currently Level ' + P.maxLevel + ' · ' + esc(levelName(P.maxLevel)))}
    ${menuItem('m-deck', '🖤', 'My Midnight Deck', Custom.cards.length + ' private cards')}
    ${menuItem('m-settings', '⚙️', 'Settings', 'Sound, vibration, timer, topics')}
    ${menuItem('m-help', '❓', 'How to play')}
    ${menuItem('m-restart', '🔄', 'Restart game', 'Reset scores and start over')}
    ${menuItem('m-home', '🏠', 'Save &amp; go home')}</div>` });
}
function openScore() {
  const a = S.players.him, b = S.players.her, pa = pts(a), pb = pts(b);
  const col = (k, p, lead) => `<div class="sc ${lead ? 'lead' : ''}"><h3>${nm(k)}${lead ? ' 👑' : ''}</h3><div class="big">${pts(p)}</div><ul><li>Roll wins <b>${p.wins}</b></li><li>Completed <b>${p.done}</b></li><li>Skipped <b>${p.skipped}</b></li><li>Jackpot bonus <b>${p.bonus}</b></li></ul></div>`;
  Modal.open({ title: 'Scoreboard', body: `<div class="score-cols">${col('him', a, pa > pb)}${col('her', b, pb > pa)}</div><p class="privacy">Points: 1 per roll win, 1 per completed challenge, +1 jackpot bonus. Skipping never costs points.</p>` });
}
const statusLabel = { done: '✓ Completed', skipped: '↷ Skipped', missed: '✗ Missed' };
function openHistory() {
  const items = S.history.slice().reverse().map((h) => `<div class="h-item"><div class="hh"><span>Round ${h.n} · ${h.winner ? esc(rawNm(h.winner)) + ' won (🎲 ' + h.value + ')' : 'No winner'}</span><span class="st ${h.status}">${statusLabel[h.status] || h.status}</span></div>
    <p>${h.text ? esc(h.text) : '<span style="color:var(--muted)">No card drawn</span>'}</p>${h.power ? `<div class="hh"><span>${POWERS[h.power].icon} ${esc(POWERS[h.power].name)}</span><span>${h.cat && CATS[h.cat] ? esc(CATS[h.cat].name) : ''}</span></div>` : ''}</div>`).join('');
  Modal.open({ title: 'Round history', body: `<div class="hist">${items || '<div class="empty">No rounds finished yet. Complete or skip a challenge and it appears here.</div>'}</div>${S.noMatch ? `<p class="privacy">${S.noMatch} roll${S.noMatch > 1 ? 's' : ''} where nobody called the number.</p>` : ''}` });
}
const fmtDur = (ms) => { const m = Math.floor(ms / 60000); return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : Math.max(m, 0) + ' min'; };
function summaryHtml() {
  const h = S.history, done = h.filter((x) => x.status === 'done').length, skipped = h.filter((x) => x.status === 'skipped').length;
  const counts = {}; h.filter((x) => x.status === 'done' && x.cat).forEach((x) => { counts[x.cat] = (counts[x.cat] || 0) + 1; });
  const topCat = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
  const maxLvl = h.filter((x) => x.status === 'done' && x.lvl).reduce((m, x) => Math.max(m, x.lvl), 0);
  const st = (v, l) => `<div class="stat"><b>${v}</b><small>${l}</small></div>`;
  return `<div class="stat-grid">${st(h.length, 'Rounds played')}${st(fmtDur(S.activeMs), 'Time played')}${st(S.players.him.wins, esc(rawNm('him')) + ' wins')}${st(S.players.her.wins, esc(rawNm('her')) + ' wins')}${st(done, 'Completed')}${st(skipped, 'Skipped')}${st(S.totalRolls, 'Dice rolled')}${st(S.powersUsed, 'Power cards')}</div>
    <div class="stat-grid">${st(topCat ? (topCat === 'jackpot' ? '💎' : (CATS[topCat] ? CATS[topCat].icon : '🖤')) : '–', 'Favourite deck')}${st(maxLvl ? 'Lv ' + maxLvl : '–', 'Boldest challenge')}</div>
    <p class="privacy">Skipped challenges and stopped games never count against anyone.</p>`;
}
function openSummary(fromStop) {
  Modal.open({ title: 'Session summary', body: summaryHtml(), foot: fromStop ? '' : `<button class="btn btn-glass" data-act="close-modal">Keep playing</button><button class="btn btn-danger" data-act="end-game">End game &amp; clear</button>` });
}
function openIntensity() {
  const l = Modal.open({ title: 'Intensity', body: '' });
  l.refresh = () => l.set(`<p class="hint" style="margin:0">Only cards up to this level are drawn. Change it any time.</p><div class="levels">${levelButtons()}</div>
    <label class="switch-row"><span><b>Midnight Mode</b><small>18+ decks and Level 5</small></span><input type="checkbox" class="switch" data-set="adult" ${P.adult ? 'checked' : ''}></label>`);
  l.refresh();
}
function openSettings() {
  const l = Modal.open({ title: 'Settings', body: '' });
  const sw = (key, label, sub) => `<label class="switch-row"><span><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</span><input type="checkbox" class="switch" data-set="${key}" ${P[key] ? 'checked' : ''}></label>`;
  l.refresh = () => l.set(`
    <div class="set-group"><h3>Sound &amp; feel</h3>${sw('sfx', 'Sound effects')}${sw('music', 'Background music', 'Soft ambient pads')}
      <label class="switch-row" style="flex-direction:column;align-items:stretch;gap:2px"><span><b>Volume</b></span><input type="range" min="0" max="100" value="${Math.round(P.volume * 100)}" data-set="volume" aria-label="Volume"></label>
      ${sw('vibration', 'Vibration', navigator.vibrate ? 'Haptic feedback' : 'Not supported on this device')}${sw('effects', 'Floating hearts &amp; particles')}</div>
    <div class="set-group"><h3>Gameplay</h3><span style="font-size:.78rem;color:var(--muted)">Challenge timer</span><div class="seg">${TIMER_OPTS.map((s) => `<button class="${P.timer === s ? 'on' : ''}" data-act="set-timer" data-t="${s}">${s ? s + 's' : 'Off'}</button>`).join('')}</div>
      <span style="font-size:.78rem;color:var(--muted);margin-top:10px">Maximum intensity</span><div class="levels">${levelButtons()}</div>
      ${sw('adult', 'Midnight Mode (18+)', 'Adult decks, Level 5')}</div>
    <div class="set-group"><h3>Topics we leave out</h3><div class="chips">${DATA.categories.map((c) => `<button class="chip ${P.blocked.includes(c.id) ? 'off' : 'on'}" data-act="gate-topic" data-c="${c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div></div>
    <div class="set-group"><h3>Privacy</h3>${sw('persistCustom', 'Remember my custom cards', 'Off = kept in memory only, gone when you close the app')}${sw('customInRandom', 'Mix custom cards into random draws')}${sw('redactHistory', 'Hide private card text in history')}
      <p class="privacy">Everything stays on this device. No accounts, no servers, no analytics.</p>
      <button class="btn btn-danger sm" data-act="clear-all" style="margin-top:8px">Clear all private data</button></div>`);
  l.refresh();
}
function openHelp() {
  Modal.open({ title: 'How to play', body: `<div class="help">
    <h3>The round</h3><ul><li>Each player secretly picks a different number from 1 to 6 and locks it in.</li><li>Roll the dice. Whoever called it wins the round and chooses a challenge for their partner.</li><li>If nobody called it, roll again.</li></ul>
    <h3>Choosing</h3><ul><li>Pick a category, draw a random card, write your own, or draw from your private Midnight Deck.</li><li>Cards never repeat in a session until a deck runs out.</li></ul>
    <h3>Power cards</h3><ul><li>Winning a roll sometimes reveals a power card: Wild, Reverse, Double Dice, Mystery, Partner's Choice, Jackpot, Freeze, Skip or Custom.</li></ul>
    <h3>Always in control</h3><ul><li><b>Skip</b> moves on with no penalty. <b>Stop</b> freezes everything instantly. Both are always on screen.</li><li>Intensity can be changed at any moment from the top bar.</li></ul>
    <h3>Modes</h3><ul>${Object.keys(MODES).map((k) => `<li><b>${MODES[k].name}</b>: ${MODES[k].desc}</li>`).join('')}</ul></div>` });
}

/* ---------- Custom Midnight Deck manager ---------- */
let deckLayer = null;
function openDeck() {
  if (deckLayer && Modal.layers.includes(deckLayer)) return;
  deckLayer = Modal.open({ title: 'My Midnight Deck', cls: 'tall', onClose: () => { deckLayer = null; } });
  deckLayer.refresh = () => { if (!deckLayer.editing) renderDeckList(); };
  renderDeckList();
}
function renderDeckList() {
  const l = deckLayer; if (!l) return; l.editing = false;
  const list = Custom.cards.map((c) => `<div class="deck-card ${c.active ? '' : 'inactive'}"><h4>${esc(c.title || 'Untitled')}</h4><p>${esc(c.text)}</p>
    <div class="tags"><span class="pill for">${esc(forLabel2(c.for))}</span><span class="pill">Lv ${c.lvl}</span><span class="pill">${c.timer ? '⏱ ' + c.timer + 's' : 'No timer'}</span><span class="pill">Odds ×${c.weight}</span>${c.steps ? '<span class="pill">Step-by-step</span>' : ''}</div>
    <div class="ops"><label class="check" style="font-size:.78rem;gap:6px"><input type="checkbox" data-deck-toggle="${esc(c.id)}" ${c.active ? 'checked' : ''}><span class="box" style="flex-basis:20px;height:20px"></span>Active</label><span style="flex:1"></span><button class="btn btn-glass sm" data-act="deck-edit" data-id="${esc(c.id)}">Edit</button><button class="btn btn-danger sm" data-act="deck-del" data-id="${esc(c.id)}">Delete</button></div></div>`).join('');
  l.set(`<p class="privacy" style="margin:0">Your cards are private. ${P.persistCustom ? 'They are saved only in this browser.' : 'Storage is off: they exist only until you close the app.'} They are never sent anywhere. Unlimited cards.</p>
    ${list || '<div class="empty">Your deck is empty.<br>Write your own private instructions and they join the dice-winning draw.</div>'}`);
  l.foot(`<button class="btn btn-primary" data-act="deck-new">＋ New card</button>${Custom.cards.length > 1 ? '<button class="btn btn-glass" data-act="deck-shuffle">🔀 Shuffle deck</button>' : ''}`);
}
const forLabel2 = (f) => (f === 'both' ? 'Both' : (S ? rawNm(f) : (P.names[f] || (f === 'him' ? 'Him' : 'Her'))));
function renderDeckForm(id) {
  const l = deckLayer; if (!l) return; l.editing = true;
  const c = id ? Custom.cards.find((x) => x.id === id) : { title: '', text: '', for: 'both', lvl: Math.min(P.maxLevel, 3), timer: 0, weight: 3, active: true, steps: false };
  const nmh = (P.names.him || (S && rawNm('him')) || 'Him'), nmr = (P.names.her || (S && rawNm('her')) || 'Her');
  l.set(`<form class="form" id="deck-form" data-id="${id ? esc(id) : ''}" onsubmit="return false">
    <label class="field"><span>Title</span><input id="df-title" maxlength="40" value="${esc(c.title)}" placeholder="e.g. The Velvet Hour" autocomplete="off"></label>
    <label class="field"><span>Instructions</span><textarea id="df-text" maxlength="600" placeholder="Write the full challenge…">${esc(c.text)}</textarea></label>
    <div class="two"><label class="field"><span>Assigned to</span><select id="df-for"><option value="him" ${c.for === 'him' ? 'selected' : ''}>${esc(nmh)} (him)</option><option value="her" ${c.for === 'her' ? 'selected' : ''}>${esc(nmr)} (her)</option><option value="both" ${c.for === 'both' ? 'selected' : ''}>Both of you</option></select></label>
      <label class="field"><span>Intensity</span><select id="df-lvl">${LEVELS.map((x) => `<option value="${x.id}" ${c.lvl === x.id ? 'selected' : ''}>${x.id} · ${esc(x.name)}</option>`).join('')}</select></label></div>
    <label class="field"><span>Countdown timer (optional)</span><select id="df-timer">${CARD_TIMER_OPTS.concat(CARD_TIMER_OPTS.includes(c.timer) ? [] : [c.timer]).sort((a, b) => a - b).map((s) => `<option value="${s}" ${c.timer === s ? 'selected' : ''}>${s ? (s >= 60 && s % 60 === 0 ? s / 60 + ' min' : s + ' sec') : 'No timer'}</option>`).join('')}</select></label>
    <label class="field"><span>Random selection probability</span><div class="range-row"><input type="range" id="df-weight" min="1" max="10" value="${c.weight}"><output id="df-weight-out">×${c.weight}</output></div><small class="hint" style="margin:0">×1 is as likely as any built-in card. ×10 is ten times as likely.</small></label>
    <label class="check"><input type="checkbox" id="df-steps" ${c.steps ? 'checked' : ''}><span class="box"></span><span>Step-by-step: each line of the instructions becomes its own step</span></label>
    <label class="check"><input type="checkbox" id="df-active" ${c.active ? 'checked' : ''}><span class="box"></span><span>Active (can be drawn)</span></label>
    <p class="err" id="df-err" role="alert"></p></form>`);
  l.foot(`<button class="btn btn-primary" data-act="deck-save">Save card</button><button class="btn btn-glass" data-act="deck-cancel">Cancel</button>`);
}
function saveDeckForm() {
  const f = $('#deck-form'); if (!f) return;
  const title = $('#df-title').value.trim(), text = $('#df-text').value.trim(), err = $('#df-err');
  if (!title) { err.textContent = 'Please give your card a title.'; $('#df-title').focus(); return; }
  if (!text) { err.textContent = 'Please write the instructions.'; $('#df-text').focus(); return; }
  const c = Custom.sanitize({ id: f.dataset.id || uid(), title, text, for: $('#df-for').value, lvl: $('#df-lvl').value, timer: $('#df-timer').value, weight: $('#df-weight').value, active: $('#df-active').checked, steps: $('#df-steps').checked });
  Custom.upsert(c); toast(f.dataset.id ? 'Card updated.' : 'Card added to your deck.'); renderDeckList();
  if (S && S.phase === 'choose') render();
}

/* ---------- On-the-spot custom challenge writer ---------- */
function openWriter() {
  const t = S && S.turn; if (!t || S.phase !== 'choose' || t.resolved) return;
  const pf = t.performer;
  const l = Modal.open({ title: 'Write a challenge', body: `<form class="form" id="wr-form" onsubmit="return false">
    <label class="field"><span>Instructions</span><textarea id="wr-text" maxlength="600" placeholder="Something only the two of you would dare…"></textarea></label>
    <div class="two"><label class="field"><span>Who does it</span><select id="wr-for"><option value="${pf}">${esc(rawNm(pf))}</option><option value="${other(pf)}">${esc(rawNm(other(pf)))}</option><option value="both">Both of you</option></select></label>
    <label class="field"><span>Timer</span><select id="wr-timer">${CARD_TIMER_OPTS.map((s) => `<option value="${s}">${s ? (s >= 60 && s % 60 === 0 ? s / 60 + ' min' : s + ' sec') : 'None'}</option>`).join('')}</select></label></div>
    <label class="check"><input type="checkbox" id="wr-save"><span class="box"></span><span>Also save it to my Midnight Deck</span></label>
    <p class="err" id="wr-err" role="alert"></p></form>`,
    foot: `<button class="btn btn-primary" data-act="writer-go">Use this challenge</button><button class="btn btn-glass" data-act="close-modal">Cancel</button>` });
  l.kind = 'writer';
}
function submitWriter() {
  const txt = $('#wr-text'); if (!txt) return;
  const text = txt.value.trim(); if (!text) { $('#wr-err').textContent = 'Write something first.'; txt.focus(); return; }
  const t = S.turn; if (!t || t.resolved || S.phase !== 'choose') { Modal.closeAll(); return; }
  const who = $('#wr-for').value, timer = parseInt($('#wr-timer').value, 10) || 0;
  let card = { id: 'w:' + uid(), cat: 'custom', lvl: P.maxLevel, for: who, text, title: '', timer, type: 'dare', custom: true };
  if ($('#wr-save').checked) { const c = Custom.sanitize({ id: uid(), title: text.slice(0, 28) + (text.length > 28 ? '…' : ''), text, for: who, lvl: P.maxLevel, timer, weight: 3, active: true }); Custom.upsert(c); card = Custom.toCard(c); S.used.push(card.id); toast('Saved to your Midnight Deck.'); }
  Modal.closeAll(); startChallenge(card, {});
}

/* =====================================================================
   Actions (event delegation — every button maps to one handler)
   ===================================================================== */
const Actions = {
  'new-game': async () => {
    if (validState(Store.get(KEY.state, null))) { if (!(await confirmBox('Start a new game?', 'Your saved game and its scoreboard will be replaced.', 'Start new', true))) return; }
    if (!P.onboarded) { renderGate(); showScreen('gate'); } else { renderSetup(); showScreen('setup'); }
  },
  continue: () => resumeGame(),
  'back-home': () => showScreen('home'),
  'open-settings': () => openSettings(),
  'open-help': () => openHelp(),
  'open-deck': () => openDeck(),
  'open-deck-manage': () => openDeck(),
  fullscreen: () => toggleFs(),
  'close-modal': () => Modal.close(),
  'gate-topic': (el) => { const id = el.dataset.c, i = P.blocked.indexOf(id); if (i >= 0) P.blocked.splice(i, 1); else P.blocked.push(id); savePrefs(); el.classList.toggle('off'); el.classList.toggle('on'); el.setAttribute('aria-pressed', String(!P.blocked.includes(id))); if (S && S.phase === 'choose') render(); },
  'gate-continue': () => {
    const err = $('#gate-err');
    if (!$('#gate-age').checked) { err.textContent = 'Please confirm that you are both 18 or older.'; return; }
    if (!$('#gate-agree').checked) { err.textContent = 'Please agree to the ground rules to continue.'; return; }
    P.onboarded = true; savePrefs(); renderSetup(); showScreen('setup');
  },
  'set-mode': (el) => {
    const m = el.dataset.m; P.mode = m;
    if (MODES[m].adult) { if (!P.adult) { P.adult = true; toast('Midnight Mode switched on for this mode.'); } if (P.maxLevel < 3) P.maxLevel = 3; }
    savePrefs(); renderSetup();
  },
  'set-lvl': (el) => setLevel(parseInt(el.dataset.l, 10)),
  'set-timer': (el) => { P.timer = parseInt(el.dataset.t, 10); savePrefs(); renderAll(); },
  'setup-start': () => {
    const a = $('#name-him').value.trim(), b = $('#name-her').value.trim(), err = $('#setup-err');
    if (!a || !b) { err.textContent = 'Both players need a name.'; (a ? $('#name-her') : $('#name-him')).focus(); return; }
    if (a.toLowerCase() === b.toLowerCase()) { err.textContent = 'Please use two different names.'; return; }
    P.names = { him: a.slice(0, 16), her: b.slice(0, 16) };
    if (MODES[P.mode].adult && !P.adult) { err.textContent = 'This mode needs Midnight Mode switched on.'; return; }
    savePrefs(); startGame();
  },
  skip: () => resolveSkip(),
  pause: () => openPause('pause'),
  stop: () => doStop(),
  resume: () => resumeFromOverlay(),
  'end-game': () => endGame(),
  'open-menu': () => { if (S && !S.paused && !S.stopped) openMenu(); },
  'open-score': () => { if (S) openScore(); },
  'open-intensity': () => openIntensity(),
  'm-score': () => { Modal.close(); openScore(); },
  'm-intensity': () => { Modal.close(); openIntensity(); },
  'm-deck': () => { Modal.close(); openDeck(); },
  'm-settings': () => { Modal.close(); openSettings(); },
  'm-help': () => { Modal.close(); openHelp(); },
  'm-history': () => { Modal.close(); openHistory(); },
  'm-summary': () => { Modal.close(); openSummary(false); },
  'm-summary-stop': () => openSummary(true),
  'm-restart': async () => {
    if (!(await confirmBox('Restart the game?', 'Scores, history and played cards reset. Names and settings stay.', 'Restart', true))) return;
    Modal.closeAll(); Timer.stop(); startGame(); toast('Fresh start.');
  },
  'm-home': () => goHome(),
  'clear-all': async () => {
    if (!(await confirmBox('Clear all private data?', 'This permanently erases your saved game, custom deck, names and settings from this device.', 'Erase everything', true))) return;
    Modal.closeAll(); Timer.stop(); Store.wipe(); P = JSON.parse(JSON.stringify(DEFAULT_PREFS)); Custom.cards = []; S = null; sanitizePrefs();
    Sfx.stopMusic(); FX.toggle(); wakeLock(false); showScreen('home'); toast('All private data erased.');
  },
  /* predictions + dice */
  'pick-num': (el) => pickNumber(parseInt(el.dataset.n, 10)),
  lock: () => lockPick(),
  unlock: () => unlockPicks(),
  'unlock-after': () => { if (S.phase === 'rolled' && !S.roll.winner && !ui.rolling) { S.phase = 'predict'; resetPicks(); ui.key = ''; saveNow(); render(); } },
  roll: () => doRoll(),
  claim: () => claimPrize(),
  /* choosing */
  'power-use': () => usePower(),
  'power-decline': () => declinePower(),
  'set-deck': (el) => { S.turn.deck = el.dataset.d; saveNow(); render(); },
  'choose-cats': () => { ui.cv = 'cats'; render(); },
  'back-main': () => { if (ui.spin) return; ui.cv = 'main'; render(); },
  'back-cats': () => { ui.cv = 'cats'; render(); },
  'choose-random': () => {
    if (S.phase !== 'choose') return;
    if (S.mode === 'midnight' && RNG.int(100) < 45) { const o = Object.assign(baseOpts(), { cat: 'sequence' }); if (pickPool(o).length) { drawAndStart(o); return; } }
    drawAndStart(baseOpts());
  },
  'next-step': () => {
    const t = S.turn; if (!t || S.phase !== 'challenge' || t.resolved || S.stopped || S.paused) return;
    const c = t.card; if (!c.steps || (t.step || 0) >= c.steps.length - 1) return;
    t.step = (t.step || 0) + 1; t.flip = false; Timer.stop(); Sfx.play('flip'); Hap.v([25, 30, 25]); saveNow(); render();
  },
  'choose-deck': () => { if (S.phase === 'choose') drawAndStart(Object.assign(baseOpts(), { customOnly: true, cat: 'custom', adultOnly: false, minLevel: 1 })); },
  'choose-write': () => openWriter(),
  td: (el) => { if (S.phase === 'choose') drawAndStart(Object.assign(baseOpts(), { type: el.dataset.t })); },
  'pick-cat': (el) => {
    if (S.phase !== 'choose') return; const id = el.dataset.c, t = S.turn;
    const o = Object.assign(baseOpts(), { cat: id }); if (id === 'custom') { o.customOnly = true; o.adultOnly = false; o.minLevel = 1; }
    if (t.wild) { delete o.adultOnly; delete o.minLevel; delete o.customOnly; if (id === 'custom') o.customOnly = true;
      const cards = drawMany(o, 3); if (!cards.length) { noCards(); return; } ui.cvData = { cards, o }; ui.cv = 'three'; render(); return; }
    drawAndStart(o);
  },
  'pick-three': (el) => {
    const d = ui.cvData; if (!d || S.phase !== 'choose') return; const c = d.cards[parseInt(el.dataset.i, 10)]; if (!c) return;
    S.used.push(c.id); startChallenge(c, { src: d.o });
  },
  'open-wheel': () => {
    const { list } = catEntries(false), usable = list.filter((x) => x.n > 0).map((x) => x.c);
    if (!usable.length) { noCards(); return; }
    ui.wheel = { cats: RNG.shuffle(usable).slice(0, 8), rot: 0, landed: null }; ui.cv = 'wheel'; render();
  },
  spin: async () => {
    if (ui.spin || S.phase !== 'choose' || ui.cv !== 'wheel') return;
    ui.spin = true; const w = ui.wheel, n = w.cats.length, seg = 360 / n, idx = RNG.int(n);
    const cur = ((w.rot % 360) + 360) % 360, delta = (((-(idx + 0.5) * seg - cur) % 360) + 360) % 360;
    w.rot += 360 * 5 + delta; w.landed = null;
    const wheel = $('#wheel'); $$('[data-act=spin],[data-act=back-main]').forEach((b) => { b.disabled = true; });
    Sfx.play('roll'); Hap.v([20, 60, 20, 60, 20]);
    if (wheel) { wheel.style.transition = reduceMotion() ? 'none' : ''; void wheel.offsetWidth; wheel.style.transform = `rotate(${w.rot}deg)`; }
    await sleep(reduceMotion() ? 50 : 4300);
    if (!S || S.phase !== 'choose') { ui.spin = false; return; }
    w.landed = w.cats[idx]; const nameEl = $('#wheel-name'); if (nameEl) nameEl.textContent = w.landed.icon + ' ' + w.landed.name;
    Sfx.play('win'); Hap.v(80); await sleep(1100);
    ui.spin = false; if (!S || S.phase !== 'choose') return;
    drawAndStart(Object.assign(baseOpts(), { cat: w.landed.id }));
  },
  'open-mystery': () => {
    const cards = drawMany(baseOpts(), 3); if (!cards.length) { noCards(); return; }
    ui.mystery = cards; ui.cv = 'mystery'; render();
  },
  'flip-card': async (el) => {
    if (ui.spin || S.phase !== 'choose' || ui.cv !== 'mystery') return; ui.spin = true;
    const i = parseInt(el.dataset.i, 10), c = ui.mystery[i]; Sfx.play('flip'); Hap.v(30);
    $$('.mcard').forEach((m, k) => m.classList.add(k === i ? 'flip' : 'fade'));
    await sleep(reduceMotion() ? 50 : 1000); ui.spin = false;
    if (!S || S.phase !== 'choose') return;
    S.used.push(c.id); startChallenge(c, { src: baseOpts() });
  },
  /* challenge */
  done: () => completeTurn(true),
  'quiz-yes': () => completeTurn(true),
  'quiz-no': () => completeTurn(false),
  redraw: () => {
    const t = S.turn; if (!t || S.phase !== 'challenge' || t.resolved || (t.redraws || 0) >= 3) return;
    let c; if (t.card.quiz) c = drawQuiz(); else if (t.src) c = draw(t.src); else return;
    if (!c) { toast('No other card available.'); return; }
    t.redraws = (t.redraws || 0) + 1; t.card = c; t.flip = true; t.step = 0; Timer.stop(); Sfx.play('flip'); saveNow(); render();
  },
  'timer-toggle': () => { Timer.toggle(); Hap.v(10); },
  /* deck manager */
  'deck-new': () => renderDeckForm(null),
  'deck-edit': (el) => renderDeckForm(el.dataset.id),
  'deck-cancel': () => renderDeckList(),
  'deck-save': () => saveDeckForm(),
  'deck-del': async (el) => {
    const c = Custom.cards.find((x) => x.id === el.dataset.id); if (!c) return;
    if (!(await confirmBox('Delete this card?', `"${c.title || 'Untitled'}" will be permanently removed from your deck.`, 'Delete', true))) return;
    Custom.remove(c.id); toast('Card deleted.'); renderDeckList(); if (S && S.phase === 'choose') render();
  },
  'deck-shuffle': () => { Custom.shuffle(); toast('Deck shuffled. Every card is back in play.'); Sfx.play('flip'); renderDeckList(); },
  'writer-go': () => submitWriter()
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el || el.disabled) return;
  const fn = Actions[el.dataset.act]; if (!fn) return;
  Sfx.ensure();
  try { const r = fn(el, e); if (r && r.catch) r.catch(console.error); } catch (err) { console.error(err); }
});
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.id === 'setup-adult') { setAdult(t.checked); return; }
  if (t.dataset.deckToggle) { const c = Custom.cards.find((x) => x.id === t.dataset.deckToggle); if (c) { c.active = t.checked; Custom.save(); renderDeckList(); } return; }
  const k = t.dataset.set; if (!k) return;
  switch (k) {
    case 'sfx': P.sfx = t.checked; break;
    case 'music': P.music = t.checked; if (t.checked) { Sfx.ensure(); Sfx.startMusic(); } else Sfx.stopMusic(); break;
    case 'vibration': P.vibration = t.checked; if (t.checked) Hap.v(40); break;
    case 'effects': P.effects = t.checked; FX.toggle(); break;
    case 'adult': setAdult(t.checked); return;
    case 'persistCustom': P.persistCustom = t.checked; Custom.save(); break;
    case 'customInRandom': P.customInRandom = t.checked; break;
    case 'redactHistory': P.redactHistory = t.checked; break;
    default: break;
  }
  savePrefs();
});
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.set === 'volume') { P.volume = clamp(parseInt(t.value, 10) / 100, 0, 1); Sfx.ensure(); Sfx.vol(); savePrefs(); }
  if (t.id === 'name-him' || t.id === 'name-her') { P.names[t.id === 'name-him' ? 'him' : 'her'] = t.value.slice(0, 16); savePrefs(); }
  if (t.id === 'df-weight') { const o = $('#df-weight-out'); if (o) o.textContent = '×' + t.value; }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { const t = Modal.top(); if (t && !t.blocking) t.close(); }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { Timer.hold(); saveNow(); if (Sfx.ctx && Sfx.ctx.state === 'running') Sfx.ctx.suspend(); }
  else { if (!(S && (S.paused || S.stopped))) Timer.release(); if (Sfx.ctx && (P.music || P.sfx)) Sfx.ctx.resume(); if (ui.screen === 'game') wakeLock(true); }
});
function toggleFs() {
  const d = document, el = d.documentElement;
  try {
    if (d.fullscreenElement || d.webkitFullscreenElement) (d.exitFullscreen || d.webkitExitFullscreen).call(d);
    else { const p = (el.requestFullscreen || el.webkitRequestFullscreen).call(el); if (p && p.catch) p.catch(() => toast('Fullscreen was blocked by the browser.')); }
  } catch (e) { toast('Fullscreen is not available here.'); }
}

/* =====================================================================
   Init
   ===================================================================== */
async function init() {
  try { await loadData(); } catch (e) {
    document.body.insertAdjacentHTML('beforeend', '<div style="position:fixed;inset:0;z-index:99;display:grid;place-items:center;padding:30px;text-align:center;background:#07030a;color:#fff">Could not load challenges.json.<br>Serve this folder over http(s) or use the standalone HTML file.</div>');
    return;
  }
  Custom.load();
  $('#home-dice').innerHTML = diceFaces();
  FX.init();
  const fsOk = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen) && document.fullscreenEnabled !== false;
  $$('.js-fs').forEach((b) => { b.hidden = !fsOk; });
  setInterval(() => { if (S && ui.screen === 'game' && !S.paused && !S.stopped && !document.hidden) S.activeMs += 1000; }, 1000);
  showScreen('home');
  // music can only start after a user gesture
  const unlock = () => { if (P.music) { Sfx.ensure(); Sfx.startMusic(); } document.removeEventListener('pointerdown', unlock); };
  document.addEventListener('pointerdown', unlock);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol) && !window.LD_STANDALONE) navigator.serviceWorker.register('sw.js').catch(() => { /* offline cache optional */ });
  document.body.classList.add('ready');
}

// Test hook (read-only access to internals for automated checks)
window.LuckyDice = { RNG, get state() { return S; }, get prefs() { return P; }, Custom, poolFor, get data() { return DATA; }, ui };
init();
})();
