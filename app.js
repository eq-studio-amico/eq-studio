'use strict';
const T = window.eqTheme, tint = window.eqTint, HUES = window.eqHues;      // colours, from theme.js
// EQ Studio for Mac — UI. Based on eq-studio/app.js; audio runs natively (Swift),
// this page sends settings and draws meters/spectrum the engine sends back.
// Phone edition: host.js stands in for the Mac app (window.eqHost); the audio engine is the same Swift code.

// ================= constants =================
const DEF_FREQS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const GMAX = 24, DEF_Q = 1.41;
const FMIN = 10, FMAX = 20000, VIEW_DB = 24;
const SPEC_MIN = -110, SPEC_MAX = -15;
const SUB_MIN = 10, SUB_MAX = 150, SUB_GMAX = 24;
const SPACE_DEF = { mode: 0, rate: 0.12, mix: 1, reverb: 0.35, size: 0.5, angle: 0, dist: 0.3 };   // mode: 0 off, 1 8D, 2 16D, 3 room, 4 surround, 5 manual position
const MODE_NAMES = { 1: '8D', 2: '16D', 3: 'חלל', 4: 'סראונד', 5: 'מיקום ידני' };
// ================= creative effects (2026-12-10) =================
const FX_DEF = { speed: 1, speedFeel: true, pitch: 0, echo: 0, echoTime: 0.33, swirl: 0, wide: 0, warm: 0, char: 0, charAmt: 0.8, scene: '' };
const CHAR_NAMES = { 1: 'לו-פיי', 2: 'רדיו', 3: 'מתחת למים', 4: 'חדר ליד' };
// one-tap scenes: effect settings (+ a space effect for some — undone again when the scene is cleared / changed)
const SCENES = {
  slowed:     { fx: { speed: 0.8, warm: 0.25 } },               // the speed control brings its own hall
  nightcore:  { fx: { speed: 1.25, wide: 0.3 } },
  lofi:       { fx: { char: 1, charAmt: 0.85, warm: 0.5, pitch: -1 } },
  nextroom:   { fx: { char: 4, charAmt: 1 } },
  radio:      { fx: { char: 2, charAmt: 1 } },
  underwater: { fx: { char: 3, charAmt: 1 } },
  concert:    { fx: { wide: 0.5, echo: 0.15, echoTime: 0.12 }, space: { mode: 3, reverb: 0.55, size: 1, mix: 1 } },
  dream:      { fx: { wide: 0.7, echo: 0.45, echoTime: 0.42, swirl: 0.25 }, space: { mode: 3, reverb: 0.5, size: 0.7, mix: 1 } },
  trip:       { fx: { swirl: 0.45, echo: 0.3, echoTime: 0.36 }, space: { mode: 2, rate: 0.25, mix: 1 } },
};
function normFx(f) {
  f = f && typeof f === 'object' ? f : {};
  const n = (v, def, a, b) => Number.isFinite(v) ? clamp(v, a, b) : def;
  return { speed: Math.round(n(f.speed, 1, 0.6, 1.4) * 100) / 100, speedFeel: f.speedFeel !== false, pitch: Math.round(n(f.pitch, 0, -12, 12)), echo: n(f.echo, 0, 0, 1), echoTime: n(f.echoTime, 0.33, 0.08, 0.8),
           swirl: n(f.swirl, 0, 0, 1), wide: n(f.wide, 0, 0, 1), warm: n(f.warm, 0, 0, 1),
           char: Math.round(n(f.char, 0, 0, 4)), charAmt: n(f.charAmt, 0.8, 0, 1), scene: typeof f.scene === 'string' ? f.scene : '' };
}
function fxActive(f = state.fx) { return f.speed !== 1 || f.pitch !== 0 || f.echo > 0 || f.swirl > 0 || f.wide > 0 || f.warm > 0 || f.char !== 0; }
const STEM_NAMES = { 1: 'רק קול', 2: 'מנגינה + בס', 3: 'רק בס', 4: 'רק תופים', 5: 'מיקסר' };
const MIX_DEF = { vocals: 0, drums: 0, bass: 0, other: 0 };
const MIX_IDS = { vocals: 'mixVocals', drums: 'mixDrums', bass: 'mixBass', other: 'mixOther' };
const STEM_DESC = { 0: 'כל השיר, כרגיל',
  1: 'רק הזמר — בלי מנגינה, בס ותופים',
  2: 'בלי הזמר — מנגינה, בס ותופים (קריוקי)',
  3: 'רק הבס',
  4: 'רק תופים — קיק, סנר, מצלתיים',
  5: 'עוצמה נפרדת לכל כלי: הגבירו או הנמיכו קול, תופים, בס ושאר הכלים' };
// AI separation (Demucs, 2026-12-10): status from the app — 0 off · 1 loading · 2 ready · 3 error
function aiStemsText() { return 'כאן ההפרדה היא בעיבוד רגיל. הפרדת ה-AI והמיקסר נמצאים רק באפליקציה במק'; }

const native = window.eqHost;
const post = m => { if (native) native.postMessage(m); };

// EQ-only presets leave the 8D/16D settings alone; presets with `space` set them.
function P(gains, sub, extra = {}) { return { gains, sub, freqs: DEF_FREQS.slice(), preamp: 0, ...extra }; }
const BUILTIN = {
  'Flat':            P([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], { gain: 0, freq: 60 }),
  'Deep Bass':       P([6, 5, 3, 1, 0, 0, 0, 0, 0, 0], { gain: 4, freq: 50 }),
  'Vocal Clarity':   P([-3, -2, -1, 0, 1, 3, 4, 3, 1, 0], { gain: 0, freq: 60 }),
  'V-Shape':         P([5, 4, 2, 0, -2, -3, -1, 2, 4, 5], { gain: 2, freq: 55 }),
  'Extreme Bass':    P([12, 10, 7, 3, -1, -1, 0, 1, 2, 2], { gain: 9, freq: 45 }, { preamp: -5 }),
  'Sub 10Hz Rumble': P([10, 10, 8, 4, -2, -1, 0, 0, 1, 1], { gain: 12, freq: 20 },
                       { preamp: -9, freqs: [12, 25, 45, 90, 250, 1000, 2000, 4000, 8000, 16000] }),
  'Deep Voice':      P([0, 1, 2, 2, 0, -1, 0, 1, 1, 0], { gain: 2, freq: 60 }, { preamp: -3, depth: 0.7 }),
  'Concert Hall':    P([2, 2, 1, 0, 0, 0, 0, 1, 1, 0], { gain: 2, freq: 55 },
                       { preamp: -2, depth: 0.3, space: { mode: 3, rate: 0.12, mix: 1, reverb: 0.55, size: 0.85 } }),
  'Deep Room':       P([6, 5, 3, 1, 0, -1, 0, 0, 1, 1], { gain: 5, freq: 45 },
                       { preamp: -6, depth: 0.6, space: { mode: 3, rate: 0.12, mix: 0.8, reverb: 0.35, size: 0.45 } }),
  '8D Journey':      P([4, 3, 2, 0, -1, -1, 0, 1, 2, 3], { gain: 2, freq: 50 },
                       { preamp: -3, space: { mode: 1, rate: 0.12, mix: 1, reverb: 0.35 } }),
  '16D Extreme':     P([12, 10, 7, 3, -1, -1, 0, 1, 2, 2], { gain: 9, freq: 45 },
                       { preamp: -7, space: { mode: 2, rate: 0.22, mix: 1, reverb: 0.55, size: 0.8 } }),
};
const LS_PRESETS = 'eqstudio.presets', LS_STATE = 'eqstudio.state';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const r1 = v => Math.round(v * 10) / 10;
const $ = id => document.getElementById(id);

function defaultState() {
  return { gains: DEF_FREQS.map(() => 0), qs: DEF_FREQS.map(() => DEF_Q), freqs: DEF_FREQS.slice(),
           sub: { gain: 0, freq: 60 }, preamp: 0, lim: { on: true, th: -1 },
           space: { ...SPACE_DEF }, depth: 0, boost: 6, clarity: 0.4, loudness: 0.6, balance: 0.8, stems: { mode: 0, strength: 1, mix: { ...MIX_DEF } }, vol: 100, power: true, soft: 0.75, air: 4, autoPre: true,
           auto: { on: true, amount: 0.6 }, fx: { ...FX_DEF }, woof: { level: 0, xover: 120, cut: 35, solo: false } };
}
function normalize(s) {
  const d = defaultState();
  if (!s || typeof s !== 'object') return d;
  const arr = (a, def) => Array.isArray(a) && a.length === 10 && a.every(Number.isFinite) ? a.slice() : def;
  const st = {
    gains: arr(s.gains, d.gains), qs: arr(s.qs, d.qs), freqs: arr(s.freqs, d.freqs),
    sub: { ...d.sub, ...(s.sub || {}) }, preamp: Number.isFinite(s.preamp) ? s.preamp : 0,
    lim: { on: true, th: -0.5 },        // cleanup: fixed — near max, clean (engine caps at −0.3 under the soft clip)
    space: { ...d.space, ...(s.space || {}), mode: clamp(Math.round((s.space || {}).mode ?? d.space.mode), 0, 5) },
    fx: normFx(s.fx),
    fxPrevSpace: s.fxPrevSpace && typeof s.fxPrevSpace === 'object' ? { ...SPACE_DEF, ...s.fxPrevSpace } : undefined,
    depth: Number.isFinite(s.depth) ? clamp(s.depth, 0, 1) : 0,
    boost: Number.isFinite(s.boost) ? clamp(s.boost, 0, 18) : 6,
    woof: { level: 0, xover: 120, cut: 35, ...(s.woof || {}), solo: false },   // subwoofer panel; solo is never saved on
    clarity: Number.isFinite(s.clarity) ? clamp(s.clarity, 0, 1) : 0.4,
    // "חיות" (2026-12-09): leveler default 75% → 60% (a bit more natural dynamics); move the old default along once
    loudness: 0.6,                     // cleanup: no slider (inaudible mid-song); still lifts quiet intros
    liveV1: true, liveV2: true,
    autoPre: true,                     // cleanup: manual preamp / limiter controls removed
    // smart air (2026-12-09): range 0–12, default 4; the old default 2 moves along once
    air: Number.isFinite(s.air) ? (s.air === 2 && !s.liveV2 ? 4 : clamp(s.air, 0, 12)) : 4,
    balance: 0.8,                      // cleanup 2026-12-10: no slider (measured −30…−35 dB change = inaudible)
    // AI separation (2026-12-10): 100% = only the stem; the old DSP default 60% moves along once
    stems: { mode: 0, ...(s.stems || {}), mix: { ...MIX_DEF, ...((s.stems && s.stems.mix) || {}) }, noDelay: false, strength: s.stems && Number.isFinite(s.stems.strength) && (s.stemsAI || s.stems.strength !== 0.6) ? clamp(s.stems.strength, 0, 1) : 1 },
    stemsAI: true,
    vol: Number.isFinite(s.vol) ? s.vol : 100, power: s.power !== false,
    soft: Number.isFinite(s.soft) ? clamp(s.soft, 0, 1) : 0.75,
    auto: { on: !(s.auto && s.auto.on === false),
            amount: s.auto && Number.isFinite(s.auto.amount) ? clamp(s.auto.amount, 0, 1) : d.auto.amount },
  };
  return foldSub(st);
}

// Storage: native app keeps it in UserDefaults (injected as window.__EQ_STORE at load).
const STORE = window.__EQ_STORE || {};
function loadJSON(k) {
  if (native) return STORE[k] ?? null;
  try { return JSON.parse(localStorage.getItem(k)); } catch (_) { return null; }
}
function saveJSON(k, v) {
  if (native) { STORE[k] = v; post({ type: 'store', key: k, value: JSON.stringify(v) }); return; }
  try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {}
}

let state = normalize(loadJSON(LS_STATE));
if (state.stems.mode === 5) state.stems.mode = 0;      // the mixer needs the Mac's AI
let userPresets = loadJSON(LS_PRESETS) || {};
let bypass = false, selected = -1;     // selected: 0..9 bands, 10 = sub

// ================= native bridge =================
const nat = { status: 'starting', error: '', device: '', out: -200, gr: 0, angle: 0, spec: null, sr: 48000, tone: null };
window.eqLive = () => nat;                                    // for visual.js
window.eqNative = { update(d) { Object.assign(nat, d); } };

let sendQueued = false;
// cleanup 2026-12-10: the Sub-Bass panel is gone — its boost moves into the EQ's lowest bands once
// (a shelf below 25 Hz is under hearing on headphones and only ate headroom: dropped).
function foldSub(st) {
  const sub = st.sub || { gain: 0, freq: 60 };
  if (sub.gain > 0 && sub.freq >= 25) {
    st.gains = st.gains.slice();
    st.gains[0] = clamp(st.gains[0] + sub.gain * 0.9, -24, 24);
    st.gains[1] = clamp(st.gains[1] + sub.gain * (sub.freq >= 60 ? 0.7 : 0.35), -24, 24);
  }
  st.sub = { gain: 0, freq: 60 };
  return st;
}
function sendState() {
  if (sendQueued) return;
  sendQueued = true;
  requestAnimationFrame(() => {
    sendQueued = false;
    post({ type: 'state', state: { ...state, gains: effGains(), boost: effBoost(), preamp: effPreamp() }, bypass });
  });
}

// ================= auto tone: bass & treble matched to each song =================
// The app measures every song's tonal balance (before the EQ) and we nudge bass/treble toward a
// neutral reference on top of the user's own EQ — so a preset sounds the same on every song.
// Octave bands 32 Hz … 16 kHz, dB relative to 1 kHz, of a balanced modern mix (calibrated on real tracks).
const AUTO_REF = [2, 5, 4, 3, 2, 0, -3, -7, -11, -20];
const AUTO_REF_MID = 10 * Math.log10(Math.pow(10, AUTO_REF[4] / 10) + Math.pow(10, AUTO_REF[5] / 10) + Math.pow(10, AUTO_REF[6] / 10));
const AUTO_BASS_MAX = 8, AUTO_TREB_MAX = 4, AUTO_TREB_MIN = -6, AUTO_WAIT = 0.3;      // dB, dB, seconds of new song before reacting
// right after a song change the curve jumps to the new song quickly (no 'previous song's bass' delay); then it moves gently
const AUTO_SNAP_MS = 3000, AUTO_SNAP_RATE = 25;     // first 3 s of a song: up to 25 dB/s (was: hold 2.5 s, then 3 dB/s)
let autoOff = DEF_FREQS.map(() => 0);        // applied offsets per band (glide toward the target)
// Gain per song: aim the song's own level here before the final stage. A fixed +6 dB pushed loud masters
// deep into the limiter (bass cut up to 20 dB on every 808, vocals dipping ~5 dB per hit). The "הגברה"
// slider stays the maximum; quiet songs still get all of it. −16 dBFS was best in tests on real songs.
const AUTO_GAIN_TARGET = -16, AUTO_GAIN_MIN = -9;
// Stable songs (2026-12-10): the first seconds of a song set its bass / treble / gain quickly. After that they
// only drift slowly (AUTO_DRIFT dB/s — not heard as a change), except right when the bass or a loud part comes in
// (tracker flag `entry`, ~1.5 s): then a quick correction is hidden by the entry itself. Before, the correction
// came as a slide over the seconds after the drop — "the bass / volume suddenly goes down mid-song".
const AUTO_SETTLE_MS = 6000, AUTO_DRIFT = 0.3, AUTO_DEAD = 1.0;   // dB/s, dB: later, differences under 1 dB are left alone
const AUTO_HI_OFFSET = -5.5;       // gain follows the vocals/instruments level (tracker hiLevel), calibrated to the old full-band target
let autoGain = null, autoGainSent = null;
let autoSent = autoOff.slice();
const auto = { bass: 0, treble: 0, song: -1, newSongAt: 0 };     // current targets

// how much of the bass / treble correction each band gets, by its frequency
function wBass(f) {
  if (f <= 25) return 0.5 + 0.5 * clamp(Math.log(f / 10) / Math.log(2.5), 0, 1);
  if (f <= 150) return 1;
  return clamp(1 - Math.log(f / 150) / Math.log(400 / 150), 0, 1);
}
function wTreble(f) {
  // starts above the harsh 2–5 kHz zone: dull songs get "air", not a sharper voice
  if (f <= 3000) return 0;
  if (f < 7000) return 0.5 * Math.log(f / 3000) / Math.log(7000 / 3000);
  return f > 14000 ? 0.8 : 1;
}
function autoActive() { return state.auto.on && state.power; }
function effBoost() {
  return autoActive() && autoGain !== null ? Math.min(state.boost, autoGain) : state.boost;
}
function effGains() {
  return state.gains.map((g0, i) => clamp(g0 + (autoActive() ? autoOff[i] : 0), -GMAX, GMAX));
}

function autoTargets() {
  const t = nat.tone;
  if (!t || !Array.isArray(t.bands) || nat.status !== 'running') return;
  if (t.pending) return;                                           // short pause: maybe the same song — change nothing
  if (t.song !== auto.song) { auto.song = t.song; auto.newSongAt = performance.now(); if (t.song > 0) toast('שיר חדש — מתאים בס וגבוהים…'); }
  if (t.secs < AUTO_WAIT) return;                                  // keep the last song's setting until we know
  // null band = no bass heard in this song yet (e.g. a bass-less intro): don't boost "nothing",
  // or the bass would be far too loud the moment it comes in.
  const def = t.bands.map((m, i) => Number.isFinite(m) ? (AUTO_REF[i] - AUTO_REF_MID) - m : null);
  const avgDef = (...v) => { const ok = v.filter(x => x !== null); return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : 0; };
  auto.bass = clamp(state.auto.amount * avgDef(def[1], def[2]), -AUTO_BASS_MAX, AUTO_BASS_MAX);
  auto.treble = clamp(state.auto.amount * avgDef(def[7], def[8]), AUTO_TREB_MIN, AUTO_TREB_MAX);
}
// per-band offsets whose combined curve really reaches `bass` at 80 Hz and `treble` at 8 kHz
function autoBandTargets() {
  const fs = nat.sr || 48000;
  const wb = state.freqs.map(wBass), wt = state.freqs.map(wTreble);
  const resp = (w, f) => w.reduce((db, wi, i) => wi ? db + magDb(coeffs('peaking', state.freqs[i], wi, state.qs[i], fs), f, fs) : db, 0);
  const kb = resp(wb, 80), kt = resp(wt, 8000);
  const sb = kb > 0.2 ? auto.bass / kb : 0, st = kt > 0.2 ? auto.treble / kt : 0;
  return state.freqs.map((f, i) => clamp(wb[i] * sb + wt[i] * st, -10, 10));
}

let autoLast = 0;
function autoStep(now) {
  const dt = Math.min(0.1, (now - (autoLast || now)) / 1000); autoLast = now;
  if (!autoActive()) return;
  autoTargets();
  const tgt = autoBandTargets();
  const t = nat.tone;
  const fresh = (now - auto.newSongAt) < 15000;                    // move faster right after a song change
  const snap = (now - auto.newSongAt) < AUTO_SNAP_MS && t && t.secs >= AUTO_WAIT;
  const settled = (now - auto.newSongAt) > AUTO_SETTLE_MS, entry = !!(t && t.entry);
  // dB per second. Song start: fast. Later: slow drift only — quick only while something is coming in.
  const up = (snap ? AUTO_SNAP_RATE : !settled ? 3 : AUTO_DRIFT) * dt;              // something coming in never calls for MORE
  const down = (snap ? AUTO_SNAP_RATE : !settled ? 6 : entry ? 12 : AUTO_DRIFT) * dt;
  // once the song has settled, small wobbles of the measurement don't move anything (no constant creeping)
  const calm = settled && !entry && tgt.every((v, i) => Math.abs(v - autoOff[i]) < AUTO_DEAD);
  for (let i = 0; i < 10 && !calm; i++) {
    const d = tgt[i] - autoOff[i], louder = Math.abs(tgt[i]) > Math.abs(autoOff[i]) && Math.sign(d) === Math.sign(tgt[i]);
    const m = louder ? up : down;
    autoOff[i] += clamp(d, -m, m);
  }
  // gain per song: comes down fast (loud song / drop), goes up slowly
  if (t && !t.pending && Number.isFinite(t.hiLevel) && t.secs >= AUTO_WAIT && nat.status === 'running') {
    const want = clamp(AUTO_GAIN_TARGET + AUTO_HI_OFFSET - t.hiLevel, AUTO_GAIN_MIN, state.boost);
    if (autoGain === null) autoGain = want;
    const d = settled && !entry && Math.abs(want - autoGain) < AUTO_DEAD ? 0 : want - autoGain;
    const gDown = snap ? 12 : !settled ? 6 : entry ? 12 : AUTO_DRIFT, gUp = snap ? 12 : !settled ? 4 : AUTO_DRIFT;
    autoGain += clamp(d, -gDown * dt, gUp * dt);                   // new song: reach its level fast; later: no audible slides
  }
  const gNow = effBoost();
  if (autoOff.some((v, i) => Math.abs(v - autoSent[i]) >= 0.1) || autoGainSent === null || Math.abs(gNow - autoGainSent) >= 0.1) {
    autoSent = autoOff.slice(); autoGainSent = gNow; sendState();
  }
}

// ================= filter math (RBJ, same as Web Audio & the Swift engine) =================
function coeffs(type, f0, gain, q, fs) {
  const w0 = 2 * Math.PI * Math.min(f0, fs * 0.49) / fs, c = Math.cos(w0), s = Math.sin(w0), A = Math.pow(10, gain / 40);
  if (type === 'peaking') {
    const al = s / (2 * q);
    return [1 + al * A, -2 * c, 1 - al * A, 1 + al / A, -2 * c, 1 - al / A];
  }
  const k = 2 * Math.sqrt(A) * (s / 2) * Math.SQRT2;  // shelves, S = 1
  if (type === 'highshelf')
    return [A * ((A + 1) + (A - 1) * c + k), -2 * A * ((A - 1) + (A + 1) * c), A * ((A + 1) + (A - 1) * c - k),
            (A + 1) - (A - 1) * c + k, 2 * ((A - 1) - (A + 1) * c), (A + 1) - (A - 1) * c - k];
  return [A * ((A + 1) - (A - 1) * c + k), 2 * A * ((A - 1) - (A + 1) * c), A * ((A + 1) - (A - 1) * c - k),
          (A + 1) + (A - 1) * c + k, -2 * ((A - 1) + (A + 1) * c), (A + 1) + (A - 1) * c - k];
}
function magDb(co, f, fs) {
  const w = 2 * Math.PI * f / fs, c1 = Math.cos(w), s1 = Math.sin(w), c2 = Math.cos(2 * w), s2 = Math.sin(2 * w);
  const nr = co[0] + co[1] * c1 + co[2] * c2, ni = -(co[1] * s1 + co[2] * s2);
  const dr = co[3] + co[4] * c1 + co[5] * c2, di = -(co[4] * s1 + co[5] * s2);
  return 10 * Math.log10((nr * nr + ni * ni) / (dr * dr + di * di) + 1e-30);
}
function allCoeffs(fs, gains = effGains()) {
  const cos = state.freqs.map((f, i) => coeffs('peaking', f, gains[i], state.qs[i], fs));
  cos.push(coeffs('lowshelf', state.sub.freq, state.sub.gain, 0, fs));
  if (state.depth > 0) cos.push(coeffs('peaking', 150, state.depth * 6, 0.7, fs));
  if (state.clarity > 0) {
    cos.push(coeffs('peaking', 3200, state.clarity * 6, 0.9, fs));
    cos.push(coeffs('highshelf', 10000, state.clarity * 4, 0, fs));
    cos.push(coeffs('peaking', 300, -state.clarity * 3, 1.0, fs));
  }
  if (state.air > 0) cos.push(coeffs('highshelf', 8500, state.air, 0, fs));   // max; the engine backs off when the song is already bright
  return cos;
}
// Automatic preamp: the input comes down by as much as YOUR curve boosts the bass (EQ + sub, 20–200 Hz), so the bass
// stages aren't overdriven; the auto EQ and the highs need no room (auto gain / limiter handle them). On top, the
// engine keeps a slow trim before the limiter (nat.drv) so held bass isn't ducked wave by wave (= grit at full volume).
let autoPreCache = { key: '', v: 0 };
function effPreamp() {
  if (!state.autoPre) return state.preamp;
  const key = JSON.stringify([state.gains, state.freqs, state.qs, state.sub, nat.sr]);
  if (key !== autoPreCache.key) autoPreCache = { key, v: clamp(-Math.ceil(Math.max(0, curveMaxDb(state.gains, 200)) * 2) / 2, -24, 0) + 0 };
  return autoPreCache.v;
}
function curveMaxDb(gains, fTop = FMAX) {
  const fs = nat.sr || 48000, cos = allCoeffs(fs, gains);
  let mx = -99;
  for (let i = 0; i <= 300; i++) {
    const f = Math.max(20, FMIN) * Math.pow(fTop / Math.max(20, FMIN), i / 300); let db = 0;
    for (const c of cos) db += magDb(c, f, fs);
    if (db > mx) mx = db;
  }
  return mx;
}

// ================= canvas =================
const canvas = $('canvas'), g = canvas.getContext('2d');
let W = 0, H = 0;
const PAD = 20;
function resize() {
  const r = canvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
  W = r.width; H = r.height;
  canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
}
const graphRO = new ResizeObserver(resize); graphRO.observe(canvas);

const fToX = f => Math.log(f / FMIN) / Math.log(FMAX / FMIN) * W;
const xToF = x => FMIN * Math.pow(FMAX / FMIN, x / W);
const dbToY = db => H / 2 - db / VIEW_DB * (H / 2 - PAD);
const yToDb = y => (H / 2 - y) / (H / 2 - PAD) * VIEW_DB;
const fmtHz = f => f >= 1000 ? (Math.round(f / 100) / 10) + 'k' : String(Math.round(f));
const fmtDb = v => (v > 0 ? '+' : '') + v.toFixed(1) + ' dB';
function snapHz(f) {
  const step = f < 100 ? 1 : f < 1000 ? 5 : f < 5000 ? 25 : 100;
  return Math.round(f / step) * step;
}

function nodePos(i) {
  if (i === 10) return [fToX(state.sub.freq), dbToY(state.sub.gain)];
  return [fToX(state.freqs[i]), dbToY(effGains()[i])];
}

const GRID_LABELS = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
function drawGrid() {
  g.lineWidth = 1; g.font = '12px system-ui'; g.fillStyle = T.muted;
  for (let dec = 10; dec <= 10000; dec *= 10) for (let k = 1; k < 10; k++) {
    const f = dec * k; if (f < FMIN || f > FMAX) continue;
    const x = Math.round(fToX(f)) + 0.5;
    g.strokeStyle = tint(T.text, k === 1 ? 0.14 : 0.05);
    g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke();
  }
  // "felt more than heard" zone below 20 Hz
  g.fillStyle = tint(T.text, 0.03); g.fillRect(0, 0, fToX(20), H);
  g.fillStyle = T.muted; g.textAlign = 'center';
  GRID_LABELS.filter(f => W > 600 || [20, 100, 500, 2000, 10000].includes(f)).forEach(f => g.fillText(fmtHz(f), clamp(fToX(f), 14, W - 16), H - 5));
  g.textAlign = 'left';
  for (let db = -VIEW_DB; db <= VIEW_DB; db += 6) {
    const y = Math.round(dbToY(db)) + 0.5;
    g.strokeStyle = tint(T.text, db === 0 ? 0.3 : 0.09);
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
    if (Math.abs(db) !== VIEW_DB) g.fillText((db > 0 ? '+' : '') + db, 6, y - 3);
  }
}

function drawSpectrum() {
  const sp = nat.spec;
  if (!sp || !sp.length || nat.status !== 'running') return;
  const n = sp.length;
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 2) {
    const idx = clamp(Math.round(Math.log(xToF(x) / FMIN) / Math.log(FMAX / FMIN) * (n - 1)), 0, n - 1);
    g.lineTo(x, H - clamp((sp[idx] - SPEC_MIN) / (SPEC_MAX - SPEC_MIN), 0, 1) * H);
  }
  g.lineTo(W, H); g.closePath();
  const grad = g.createLinearGradient(0, 0, W, 0);
  if (T.rainbow) HUES.forEach((h, i) => grad.addColorStop(clamp(fToX(DEF_FREQS[i]) / W, 0, 1), tint(h, 0.5)));
  else { grad.addColorStop(0, tint(T.fx, 0.6)); grad.addColorStop(1, tint(T.accent, 0.5)); }
  g.fillStyle = grad; g.fill();
}

function drawCurve() {
  const fs = nat.sr || 48000, cos = allCoeffs(fs);
  const pts = [];
  for (let x = 0; x <= W; x += 2) {
    const f = xToF(x); let db = 0;   // curve shows the EQ shape; preamp is drawn as its own line
    for (const c of cos) db += magDb(c, f, fs);
    pts.push([x, dbToY(clamp(db, -VIEW_DB * 1.4, VIEW_DB * 1.4))]);
  }
  g.beginPath(); g.moveTo(0, dbToY(0));
  pts.forEach(p => g.lineTo(p[0], p[1]));
  g.lineTo(W, dbToY(0)); g.closePath();
  g.fillStyle = tint(T.text, bypass ? 0.03 : 0.07); g.fill();
  g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]));
  g.strokeStyle = bypass ? tint(T.text, 0.25) : T.text;
  g.lineWidth = 3; g.shadowColor = T.accent; g.shadowBlur = bypass ? 0 : 16;
  g.stroke(); g.shadowBlur = 0;

  // the user's own curve (before the per-song auto adjustment), dashed
  if (autoActive() && !bypass && autoOff.some(v => Math.abs(v) >= 0.3)) {
    const own = allCoeffs(fs, state.gains);
    g.beginPath();
    for (let x = 0; x <= W; x += 3) {
      const f = xToF(x); let db = 0;
      for (const c of own) db += magDb(c, f, fs);
      const y = dbToY(clamp(db, -VIEW_DB * 1.4, VIEW_DB * 1.4));
      x ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.setLineDash([5, 5]); g.strokeStyle = tint(T.text, 0.55); g.lineWidth = 1.5; g.stroke(); g.setLineDash([]);
  }

  // preamp line
  const pa = effPreamp();
  if (pa !== 0) {
    const y = dbToY(pa);
    g.setLineDash([4, 4]); g.strokeStyle = tint(T.fx, 0.6); g.lineWidth = 1;
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); g.setLineDash([]);
    g.fillStyle = T.fx; g.font = '11px system-ui'; g.textAlign = 'right';
    g.fillText((state.autoPre ? 'Preamp אוטו ' : 'Preamp ') + fmtDb(pa), W - 8, y - 4); g.textAlign = 'left';
  }

  for (let i = 0; i <= 10; i++) {
    const [x, y] = nodePos(i), sel = i === selected, isSub = i === 10;
    const nc = isSub ? T.fx : T.rainbow ? HUES[i] : T.accent;
    g.beginPath(); g.arc(x, y, sel ? 20 : 15, 0, Math.PI * 2); g.fillStyle = tint(nc, 0.25); g.fill();      // halo
    g.beginPath(); g.arc(x, y, sel ? 10 : TOUCH ? 9 : 6, 0, Math.PI * 2);
    g.fillStyle = isSub ? T.fx : T.rainbow ? HUES[i] : T.accent; g.fill();
    g.lineWidth = 2; g.strokeStyle = sel ? T.text : T.panel; g.stroke();
    if (isSub) { g.fillStyle = T.onFx; g.font = 'bold 9px system-ui'; g.textAlign = 'center'; g.fillText('S', x, y + 3); }
  }
  g.textAlign = 'left'; g.font = '12px system-ui';
  if (selected >= 0) {
    let txt;
    if (selected === 10) { g.fillStyle = T.text; txt = `Sub ${state.sub.freq} Hz  ${fmtDb(state.sub.gain)}`; }
    else {
      g.fillStyle = T.text; txt = `${fmtHz(state.freqs[selected])}Hz  ${fmtDb(effGains()[selected])}  Q ${state.qs[selected].toFixed(2)}`;
      if (autoActive() && Math.abs(autoOff[selected]) >= 0.1) txt += `  (שלכם ${fmtDb(state.gains[selected])} · אוטו ${fmtDb(autoOff[selected])})`;
    }
    g.fillText(txt, 36, 18);
  }
  if (bypass) { g.font = 'bold 13px system-ui'; g.fillStyle = T.text; g.fillText('המקור', W / 2 - 18, 18); }
  if (!bypass) {
    const tags = [];
    if (state.stems.mode) tags.push('🎙 ' + STEM_NAMES[state.stems.mode]);
    if (state.space.mode) tags.push(MODE_NAMES[state.space.mode]);
    if (state.depth > 0) tags.push('עומק ' + Math.round(state.depth * 100) + '%');
    if (fxActive()) {
      const f = state.fx, sc = f.scene && document.querySelector(`#fxScenes button[data-scene="${f.scene}"]`);
      if (sc) tags.push(sc.textContent);
      else { if (f.speed !== 1) tags.push('הילוך ' + f.speed.toFixed(2) + '×'); if (f.pitch) tags.push('Pitch ' + (f.pitch > 0 ? '+' : '') + f.pitch); if (f.char) tags.push(CHAR_NAMES[f.char]); if (f.echo || f.swirl || f.wide || f.warm) tags.push('אפקטים'); }
    }
    if (autoActive() && nat.status === 'running') tags.push('AUTO');
    if (tags.length && (W > 700 || selected < 0)) {
      g.font = 'bold 12px system-ui'; g.fillStyle = T.text;
      g.textAlign = 'center'; g.fillText(tags.join(' · '), W / 2, 18); g.textAlign = 'left';
    }
  }
}

let lastSoftTxt = '';
let lastPreTxt = '', drvHold = 0;
function drawAutoPre() {
  const on = nat.status === 'running' && !bypass;
  drvHold = on ? Math.min(nat.drv || 0, drvHold * 0.97) : 0;
  let t = '';
  if (state.autoPre) t = `קלט ${fmtDb(effPreamp())}` + (on ? (drvHold <= -0.3 ? ` · מוריד עכשיו ${fmtDb(drvHold)} כדי שהבס לא יתעוות` : ' · נקי — אין עיוות') : '');
  if (t !== lastPreTxt) { $('autoPreNow').textContent = t; lastPreTxt = t; }
}
function drawSoft() {
  drawAutoPre();
  const on = nat.status === 'running' && state.soft > 0 && !bypass;
  softHold = on ? Math.max(nat.soft || 0, softHold * 0.97) : 0;
  const t = on ? (softHold >= 0.3 ? 'מרכך עכשיו ' + softHold.toFixed(1) + ' dB' : 'הקול נקי — אין מה לרכך') : '';
  if (t !== lastSoftTxt) { $('softNow').textContent = t; lastSoftTxt = t; }
}
let softHold = 0;
function drawMeters() {
  drawSoft();
  const on = nat.status === 'running';
  const gr = on && state.lim.on ? nat.gr : 0;
  $('grV').textContent = gr.toFixed(1) + ' dB';
  $('grBar').style.width = clamp(gr / 12 * 100, 0, 100) + '%';
  const db = on ? nat.out : -200;
  $('pkV').textContent = db < -60 ? '-∞' : db.toFixed(1) + ' dB';
  $('pkV').style.color = db > -0.1 ? '#ff6b6b' : '';
  $('pkBar').style.width = clamp((db + 48) / 48 * 100, 0, 100) + '%';
}

let lastAutoKey = '';
function drawAuto() {
  const t = nat.tone, run = nat.status === 'running';
  let desc;
  if (!state.auto.on) desc = 'כבוי — ה-EQ נשאר בדיוק כמו שכיוונתם';
  else if (!run) desc = 'יתחיל כשהסאונד פועל';
  else if (!t || t.silent && t.secs === 0) desc = 'מחכה לשיר…';
  else if (t.secs < AUTO_WAIT) desc = 'שיר חדש — מנתח…';
  else desc = 'מותאם לשיר הנוכחי · ממשיך ללמוד אותו';
  const b = autoActive() ? auto.bass : 0, tr = autoActive() ? auto.treble : 0, gn = effBoost();
  const key = desc + '|' + b.toFixed(1) + '|' + tr.toFixed(1) + '|' + gn.toFixed(1);
  if (key === lastAutoKey) return;
  lastAutoKey = key;
  $('autoDesc').textContent = desc;
  $('autoBassV').textContent = fmtDb(b); $('autoTrebV').textContent = fmtDb(tr); $('autoGainV').textContent = fmtDb(gn);
}

// orbit indicator for 8D / 16D
const orb = $('orbit'), og = orb.getContext('2d');
(function setupOrbit() {
  const dpr = window.devicePixelRatio || 1;
  orb.width = 120 * dpr; orb.height = 120 * dpr; og.setTransform(dpr, 0, 0, dpr, 0, 0);
})();
function drawOrbit() {
  const c = 60, R = 42, active = state.space.mode && !bypass && nat.status === 'running';
  orb.classList.toggle('drag', state.space.mode === 5);
  og.clearRect(0, 0, 120, 120);
  og.strokeStyle = active ? tint(T.fx, 0.6) : T.line; og.lineWidth = 1.5;
  og.beginPath(); og.arc(c, c, R, 0, Math.PI * 2); og.stroke();
  // head (nose up = front)
  og.fillStyle = T.line; og.beginPath(); og.arc(c, c, 13, 0, Math.PI * 2); og.fill();
  og.beginPath(); og.moveTo(c - 4, c - 12); og.lineTo(c, c - 18); og.lineTo(c + 4, c - 12); og.fill();
  og.fillStyle = tint(T.text, 0.35); og.fillRect(c - 16, c - 4, 3, 8); og.fillRect(c + 13, c - 4, 3, 8);
  og.fillStyle = T.muted; og.font = '10px system-ui'; og.textAlign = 'center';
  og.fillText('L', c - R - 8, c + 3); og.fillText('R', c + R + 8, c + 3);
  if (state.space.mode === 5) {           // manual position: a dot you can drag around the head
    const a = state.space.angle * Math.PI / 180, rr = 16 + state.space.dist * 40;
    const x = c + Math.sin(a) * rr, y = c - Math.cos(a) * rr;
    og.strokeStyle = tint(T.fx, 0.5); og.setLineDash([3, 3]); og.lineWidth = 1;
    og.beginPath(); og.moveTo(c, c); og.lineTo(x, y); og.stroke(); og.setLineDash([]);
    og.shadowColor = T.fx; og.shadowBlur = active ? 14 : 0; og.fillStyle = active ? T.fx : tint(T.fx, 0.5);
    og.beginPath(); og.arc(x, y, 7, 0, Math.PI * 2); og.fill(); og.shadowBlur = 0;
    return;
  }
  if (!active) return;
  if (state.space.mode === 4) {           // surround: 5 virtual speakers around the head, pulsing with the music
    const t = performance.now() / 1000, lvl = clamp((nat.out + 40) / 40, 0.2, 1);
    [[-30, 'L'], [0, 'C'], [30, 'R'], [-110, 'SL'], [110, 'SR']].forEach(([deg, name], k) => {
      const a = deg * Math.PI / 180, x = c + Math.sin(a) * R, y = c - Math.cos(a) * R;
      const pulse = 0.55 + 0.45 * lvl * (0.6 + 0.4 * Math.sin(t * 5 + k * 1.3));
      og.shadowColor = T.fx; og.shadowBlur = 10 * pulse; og.fillStyle = tint(T.fx, pulse);
      og.beginPath(); og.arc(x, y, Math.abs(deg) > 90 ? 5 : 6, 0, Math.PI * 2); og.fill(); og.shadowBlur = 0;
    });
    return;
  }
  if (state.space.mode === 3) {           // room: sound stays put, reflections all around
    const t = performance.now() / 1000, rMax = 30 + 26 * state.space.size;
    for (let k = 0; k < 3; k++) {
      const ph = ((t * 0.6 + k / 3) % 1), rr = 16 + ph * (rMax - 16);
      og.strokeStyle = tint(T.fx, (1 - ph) * 0.7); og.lineWidth = 2;
      og.beginPath(); og.arc(c, c, rr, 0, Math.PI * 2); og.stroke();
    }
    return;
  }
  const a = nat.angle || 0, x = c + Math.sin(a) * R, y = c - Math.cos(a) * R;
  og.shadowColor = T.fx; og.shadowBlur = 12; og.fillStyle = T.fx;
  og.beginPath(); og.arc(x, y, 6, 0, Math.PI * 2); og.fill(); og.shadowBlur = 0;
}

let lastStatusKey = '';
function drawStatus() {
  const key = nat.status + '|' + nat.device + '|' + nat.error + '|' + state.power;
  if (key === lastStatusKey) return;
  lastStatusKey = key;
  const main = $('statusMain'), sub = $('statusSub'), pw = $('power'), act = $('statusActions');
  pw.classList.toggle('on', state.power && (nat.status === 'running' || nat.status === 'nosignal'));
  pw.classList.toggle('err', nat.status === 'denied' || nat.status === 'error');
  act.hidden = true;
  switch (nat.status) {
    case 'running': main.textContent = 'פועל: השיר עובר דרך ה-EQ'; sub.textContent = 'אותו מנוע סאונד כמו באפליקציה במק'; break;
    case 'off':     main.textContent = 'כבוי: שומעים את השיר המקורי'; sub.textContent = 'לחצו על הכפתור כדי להפעיל'; break;
    case 'error':   main.textContent = 'המנוע לא נטען'; sub.textContent = nat.error; break;
    default:        main.textContent = 'טוען את המנוע…'; sub.textContent = nat.error;
  }
}

let lastAiTxt = '';
function frame(now) {
  autoStep(now || performance.now()); drawAuto();
  g.clearRect(0, 0, W, H);
  if (W) { drawGrid(); drawSpectrum(); drawCurve(); }      // hidden category: nothing to draw
  drawMeters(); drawOrbit(); drawStatus();
  const aiTxt = aiStemsText(); if (aiTxt !== lastAiTxt) { lastAiTxt = aiTxt; $('stemAi').textContent = aiTxt; }
  requestAnimationFrame(frame);
}

// ================= canvas interaction =================
const TOUCH = matchMedia('(pointer: coarse)').matches;
let dragging = -1;
function hit(x, y) {
  let best = -1, bd = TOUCH ? 30 : 14;
  for (let i = 0; i <= 10; i++) {
    const [nx, ny] = nodePos(i), d = Math.hypot(nx - x, ny - y);
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}
const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };

canvas.addEventListener('pointerdown', e => {
  const i = hit(...pos(e)); select(i);
  if (i >= 0) { dragging = i; canvas.setPointerCapture(e.pointerId); }
});
canvas.addEventListener('pointermove', e => {
  const [x, y] = pos(e);
  if (dragging < 0) { canvas.style.cursor = hit(x, y) >= 0 ? 'grab' : 'default'; return; }
  canvas.style.cursor = 'grabbing';
  if (dragging === 10) {
    if (!e.shiftKey) state.sub.freq = Math.round(clamp(xToF(x), SUB_MIN, SUB_MAX));
    state.sub.gain = Math.round(clamp(yToDb(y), 0, SUB_GMAX) * 2) / 2;
  } else {
    if (!e.shiftKey) state.freqs[dragging] = snapHz(clamp(xToF(x), FMIN, FMAX));
    state.gains[dragging] = r1(clamp(yToDb(y) - (autoActive() ? autoOff[dragging] : 0), -GMAX, GMAX));
  }
  changed();
});
canvas.addEventListener('pointerup', () => { dragging = -1; });
let lastTap = 0;
canvas.addEventListener('pointerup', e => { if (e.pointerType !== 'touch') return; const n = Date.now(); if (n - lastTap < 300) resetNode(e); lastTap = n; });
canvas.addEventListener('dblclick', e => { if (!TOUCH) resetNode(e); });
function resetNode(e) {
  const i = hit(...pos(e));
  if (i === 10) state.sub.gain = 0;
  else if (i >= 0) { state.gains[i] = 0; state.qs[i] = DEF_Q; state.freqs[i] = DEF_FREQS[i]; }
  changed();
}
canvas.addEventListener('wheel', e => {
  const h = hit(...pos(e)), i = h >= 0 ? h : selected;
  if (i < 0 || i === 10) return;
  e.preventDefault(); select(i);
  state.qs[i] = clamp(state.qs[i] * (e.deltaY > 0 ? 0.92 : 1.087), 0.3, 8);
  changed();
}, { passive: false });

// ================= band sliders =================
const bandsEl = $('bands');
state.freqs.forEach((f, i) => {
  const el = document.createElement('div');
  el.className = 'band'; el.style.setProperty('--hue', HUES[i]);
  el.innerHTML = `<b class="db"></b><div class="bar" role="slider" tabindex="0" aria-valuemin="-24" aria-valuemax="24"><div class="fill"></div><div class="knob"></div></div><span class="hz"></span>`;
  const bar = el.querySelector('.bar'); let from = null, tap = 0;
  const set = v => { state.gains[i] = r1(clamp(v, -GMAX, GMAX)); changed(); };
  bar.addEventListener('pointerdown', e => { select(i); bar.setPointerCapture(e.pointerId); from = [e.clientY, state.gains[i]]; const n = Date.now(); if (n - tap < 300) { from = null; set(0); } tap = n; });
  bar.addEventListener('pointermove', e => { if (from) set(from[1] + (from[0] - e.clientY) / bar.clientHeight * GMAX * 2); });
  for (const x of ['pointerup', 'pointercancel']) bar.addEventListener(x, () => { from = null; });
  bar.addEventListener('keydown', e => { const d = { ArrowUp: .5, ArrowDown: -.5, PageUp: 3, PageDown: -3 }[e.key]; if (d) { e.preventDefault(); select(i); set(state.gains[i] + d); } });
  bandsEl.appendChild(el);
});

// the three lowest bands again, as sliders in the bass category
const lowEl = $('lowBands');
[0, 1, 2].forEach(i => {
  const el = document.createElement('label'); el.className = 'row'; el.style.setProperty('--hue', HUES[i]);
  el.innerHTML = '<span class="lbl"><span></span><b></b></span><input type="range" min="-24" max="24" step="0.5">';
  const inp = el.querySelector('input');
  inp.addEventListener('input', () => { state.gains[i] = +inp.value; changed(); });
  inp.addEventListener('dblclick', () => { state.gains[i] = 0; changed(); });
  lowEl.appendChild(el);
});

function select(i) {
  selected = i;
  [...bandsEl.children].forEach((el, k) => el.classList.toggle('sel', k === i));
}

function syncUI() {
  [...lowEl.children].forEach((el, i) => {
    el.querySelector('input').value = state.gains[i]; el.querySelector('b').textContent = fmtDb(state.gains[i]);
    el.querySelector('.lbl span').textContent = ['בס עמוק', 'בס', 'בס גבוה'][i] + ' · ' + fmtHz(state.freqs[i]) + ' Hz';
  });
  [...bandsEl.children].forEach((el, i) => {
    const v = state.gains[i], y = 50 - v / GMAX * 50, f = el.querySelector('.fill').style, bar = el.querySelector('.bar');
    el.querySelector('.db').textContent = (v > 0 ? '+' : '') + v.toFixed(Math.abs(v) >= 10 ? 0 : 1); bar.setAttribute('aria-valuenow', v); bar.setAttribute('aria-label', fmtHz(state.freqs[i]) + ' Hz');
    f.top = Math.min(50, y) + '%'; f.height = Math.abs(50 - y) + '%'; el.querySelector('.knob').style.top = clamp(y, 2, 98) + '%';
    el.querySelector('.hz').textContent = fmtHz(state.freqs[i]);
  });
  $('volume').value = state.vol; $('volV').textContent = state.vol;
  $('spRate').value = state.space.rate;
  $('spRateV').textContent = state.space.rate.toFixed(2) + ' סיבובים/שנ׳';
  $('spMix').value = Math.round(state.space.mix * 100); $('spMixV').textContent = Math.round(state.space.mix * 100) + '%';
  $('spRev').value = Math.round(state.space.reverb * 100); $('spRevV').textContent = Math.round(state.space.reverb * 100) + '%';
  $('spSize').value = Math.round(state.space.size * 100); $('spSizeV').textContent = Math.round(state.space.size * 100) + '%';
  document.querySelectorAll('#stemMode button').forEach(b => b.classList.toggle('active', +b.dataset.stem === state.stems.mode));
  $('stemDesc').textContent = STEM_DESC[state.stems.mode];
  $('stemAi').textContent = aiStemsText();
  const mixOn = state.stems.mode === 5;
  $('stemMix').classList.toggle('on', mixOn); $('stemStrRow').style.display = mixOn ? 'none' : '';
  for (const k in MIX_IDS) { const v = state.stems.mix[k]; $(MIX_IDS[k]).value = v;
    $(MIX_IDS[k] + 'V').textContent = v <= -24 ? 'מושתק' : (v > 0 ? '+' : '') + v + ' dB'; }
  $('stemStr').value = Math.round(state.stems.strength * 100); $('stemStrV').textContent = Math.round(state.stems.strength * 100) + '%';
  $('boost').value = state.boost; $('boostV').textContent = '+' + state.boost.toFixed(1) + ' dB';
  $('air').value = state.air; $('airV').textContent = '+' + state.air.toFixed(1) + ' dB';
  $('soft').value = Math.round(state.soft * 100); $('softV').textContent = Math.round(state.soft * 100) + '%';
  $('clarity').value = Math.round(state.clarity * 100); $('clarityV').textContent = Math.round(state.clarity * 100) + '%';
  $('depth').value = Math.round(state.depth * 100); $('depthV').textContent = Math.round(state.depth * 100) + '%';
  $('rateRow').classList.toggle('disabled', state.space.mode === 0 || state.space.mode >= 3);
  const f = state.fx, pct = v => Math.round(v * 100) + '%';
  $('fxSpeed').value = Math.round(f.speed * 100);
  $('fxSpeedV').textContent = f.speed === 1 ? 'רגיל' : f.speed.toFixed(2) + '× · ' + (f.speed < 1 ? 'איטי' : 'מהיר');
  $('fxSpeedFeel').checked = f.speedFeel;
  document.querySelectorAll('#fxSpeedQuick button').forEach(b => b.classList.toggle('active', Math.abs(+b.dataset.speed - f.speed) < 0.005));
  $('fxPitch').value = f.pitch; $('fxPitchV').textContent = f.pitch === 0 ? 'רגיל' : (f.pitch > 0 ? '+' : '−') + Math.abs(f.pitch) + ' st';
  $('fxPitchV').title = 'חצאי טון';
  $('fxCharAmt').value = Math.round(f.charAmt * 100); $('fxCharAmtV').textContent = pct(f.charAmt);
  $('fxCharAmtRow').classList.toggle('disabled', f.char === 0);
  document.querySelectorAll('#fxChar button').forEach(b => b.classList.toggle('active', +b.dataset.char === f.char));
  $('fxWarm').value = Math.round(f.warm * 100); $('fxWarmV').textContent = pct(f.warm);
  $('fxEcho').value = Math.round(f.echo * 100); $('fxEchoV').textContent = pct(f.echo);
  $('fxEchoT').value = Math.round(f.echoTime * 1000); $('fxEchoTV').textContent = Math.round(f.echoTime * 1000) + ' ms';
  $('fxEchoTRow').classList.toggle('disabled', f.echo === 0);
  $('fxSwirl').value = Math.round(f.swirl * 100); $('fxSwirlV').textContent = pct(f.swirl);
  $('fxWide').value = Math.round(f.wide * 100); $('fxWideV').textContent = pct(f.wide);
  document.querySelectorAll('#fxScenes button').forEach(b => b.classList.toggle('active', b.dataset.scene === f.scene && fxActive()));
  $('fxClear').disabled = !fxActive();
  $('modeDesc').textContent = ({ 0: 'בלי אפקט מרחב', 3: 'הד וחלל — הצליל נשאר במקום, בלי סיבוב',
                                 4: 'סראונד 5.1 וירטואלי — הקול מקדימה, הכלים בצדדים, המרחב מאחוריך',
                                 1: 'הצליל מסתובב סביב הראש', 2: 'סיבוב כפול + תנועה למעלה ולמטה',
                                 5: 'גררו את הנקודה סביב הראש — משם יגיע הצליל · רחוק = יותר חלל' })[state.space.mode] || '';
  document.querySelectorAll('#spaceMode button').forEach(b => b.classList.toggle('active', +b.dataset.mode === state.space.mode));
  $('bypass').classList.toggle('active', bypass);
  $('autoOn').checked = state.auto.on;
  $('autoAmt').value = Math.round(state.auto.amount * 100); $('autoAmtV').textContent = Math.round(state.auto.amount * 100) + '%';
  $('autoAmtRow').classList.toggle('disabled', !state.auto.on);
  const w = state.woof;
  $('woofLevel').value = w.level; $('woofLevelV').textContent = (w.level > 0 ? '+' : '') + w.level.toFixed(1) + ' dB';
  $('woofX').value = w.xover; $('woofXV').textContent = w.xover + ' Hz';
  $('woofCut').value = w.cut; $('woofCutV').textContent = w.cut + ' Hz';
  $('woofSolo').classList.toggle('active', w.solo); $('woofSolo').textContent = w.solo ? 'חזרה לכל השיר' : 'שמיעה של הסאב בלבד';
}

let saveT;
function changed() {
  sendState();
  syncUI();
  clearTimeout(saveT); saveT = setTimeout(() => saveJSON(LS_STATE, state), 300);
}

// ================= side panels =================
$('volume').addEventListener('input', e => { state.vol = +e.target.value; changed(); });

document.querySelectorAll('#spaceMode button').forEach(b => b.addEventListener('click', () => {
  state.space.mode = +b.dataset.mode;
  delete state.fxPrevSpace;                 // the user picked the space effect themselves: a scene won't undo it
  if (state.space.mode === 2 && state.space.rate < 0.18) state.space.rate = 0.22;
  changed();
  if (state.space.mode) toast(MODE_NAMES[state.space.mode] + ' פעיל — מומלץ באוזניות');
}));
$('spRate').addEventListener('input', e => { state.space.rate = +e.target.value; changed(); });
// manual position: drag the dot around the head
let orbDrag = false;
function orbitSet(e) {
  const r = orb.getBoundingClientRect(), k = 120 / r.width;
  const dx = (e.clientX - r.left) * k - 60, dy = (e.clientY - r.top) * k - 60;
  let ang = Math.atan2(dx, -dy) * 180 / Math.PI; if (ang < 0) ang += 360;
  state.space.angle = Math.round(ang);
  state.space.dist = r1(clamp((Math.hypot(dx, dy) - 16) / 40, 0, 1));
  changed();
}
orb.addEventListener('pointerdown', e => { if (state.space.mode !== 5) return; orbDrag = true; orb.setPointerCapture(e.pointerId); orbitSet(e); });
orb.addEventListener('pointermove', e => { if (orbDrag) orbitSet(e); });
orb.addEventListener('pointerup', () => { orbDrag = false; });
orb.addEventListener('pointercancel', () => { orbDrag = false; });
// ---- effects ----
function restoreSpace() {
  if (state.fxPrevSpace) { state.space = { ...SPACE_DEF, ...state.fxPrevSpace }; delete state.fxPrevSpace; }
}
function randomScene() {
  const pick = a => a[Math.floor(Math.random() * a.length)], rnd = (a, b) => r1(a + Math.random() * (b - a));
  const fx = { speed: pick([0.75, 0.8, 0.85, 1, 1, 1, 1, 1.15, 1.25]), pitch: pick([-3, -2, 0, 0, 0, 0, 2, 3]), char: Math.random() < 0.45 ? pick([1, 2, 3, 4]) : 0, charAmt: rnd(0.6, 1),
               warm: Math.random() < 0.5 ? rnd(0.2, 0.7) : 0, echo: Math.random() < 0.5 ? rnd(0.2, 0.55) : 0, echoTime: rnd(0.15, 0.5),
               swirl: Math.random() < 0.35 ? rnd(0.2, 0.7) : 0, wide: Math.random() < 0.6 ? rnd(0.2, 0.8) : 0 };
  if (!fxActive({ ...FX_DEF, ...fx })) fx.wide = 0.5;
  const sp = Math.random() < 0.35 ? { mode: pick([3, 1]), reverb: rnd(0.3, 0.7), size: rnd(0.4, 1), mix: 1, rate: 0.18 } : null;
  return sp ? { fx, space: sp } : { fx };
}
function applyScene(name) {
  restoreSpace();
  if (name !== 'random' && state.fx.scene === name && fxActive()) { state.fx = { ...FX_DEF }; changed(); toast('האפקטים כבויים'); return; }
  const sc = name === 'random' ? randomScene() : SCENES[name];
  state.fx = { ...FX_DEF, ...sc.fx, scene: name };
  if (sc.space) { state.fxPrevSpace = { ...state.space }; state.space = { ...state.space, ...sc.space }; }
  changed();
  const b = document.querySelector(`#fxScenes button[data-scene="${name}"]`);
  toast((b ? b.textContent : name) + (sc.space ? ' · מומלץ באוזניות' : ''));
}
document.querySelectorAll('#fxScenes button').forEach(b => b.addEventListener('click', () => applyScene(b.dataset.scene)));
$('fxClear').addEventListener('click', () => { restoreSpace(); state.fx = { ...FX_DEF }; changed(); toast('האפקטים כבויים'); });
function fxInput(id, key, scale, dflt) {
  $(id).addEventListener('input', e => { state.fx[key] = +e.target.value / scale; state.fx.scene = ''; changed(); });
  $(id).addEventListener('dblclick', () => { state.fx[key] = dflt; state.fx.scene = ''; changed(); });
}
fxInput('fxSpeed', 'speed', 100, 1); fxInput('fxPitch', 'pitch', 1, 0); fxInput('fxCharAmt', 'charAmt', 100, 0.8); fxInput('fxWarm', 'warm', 100, 0);
fxInput('fxEcho', 'echo', 100, 0); fxInput('fxEchoT', 'echoTime', 1000, 0.33); fxInput('fxSwirl', 'swirl', 100, 0); fxInput('fxWide', 'wide', 100, 0);
document.querySelectorAll('#fxSpeedQuick button').forEach(b => b.addEventListener('click', () => {
  state.fx.speed = +b.dataset.speed; state.fx.scene = ''; changed();
}));
$('fxSpeedFeel').addEventListener('change', e => { state.fx.speedFeel = e.target.checked; changed(); });
document.querySelectorAll('#fxChar button').forEach(b => b.addEventListener('click', () => {
  state.fx.char = +b.dataset.char; state.fx.scene = ''; changed();
}));
$('spMix').addEventListener('input', e => { state.space.mix = +e.target.value / 100; changed(); });
$('spRev').addEventListener('input', e => { state.space.reverb = +e.target.value / 100; changed(); });
$('spSize').addEventListener('input', e => { state.space.size = +e.target.value / 100; changed(); });
document.querySelectorAll('#stemMode button').forEach(b => b.addEventListener('click', () => {
  state.stems.mode = +b.dataset.stem; changed();
}));
for (const k in MIX_IDS) {
  $(MIX_IDS[k]).addEventListener('input', e => { state.stems.mix[k] = +e.target.value; changed(); });
  $(MIX_IDS[k]).addEventListener('dblclick', () => { state.stems.mix[k] = 0; changed(); });
}
$('stemStr').addEventListener('input', e => { state.stems.strength = +e.target.value / 100; changed(); });
$('stemStr').addEventListener('dblclick', () => { state.stems.strength = 1; changed(); });
$('boost').addEventListener('input', e => { state.boost = +e.target.value; changed(); });
$('boost').addEventListener('dblclick', () => { state.boost = 6; changed(); });
// subwoofer panel
for (const [id, k, def] of [['woofLevel', 'level', 0], ['woofX', 'xover', 120], ['woofCut', 'cut', 35]]) {
  $(id).addEventListener('input', e => { state.woof[k] = +e.target.value; changed(); });
  $(id).addEventListener('dblclick', () => { state.woof[k] = def; changed(); });
}
$('woofSolo').addEventListener('click', () => { state.woof.solo = !state.woof.solo; changed(); });
$('air').addEventListener('input', e => { state.air = +e.target.value; changed(); });
$('air').addEventListener('dblclick', () => { state.air = 4; changed(); });
$('soft').addEventListener('input', e => { state.soft = +e.target.value / 100; changed(); });
$('soft').addEventListener('dblclick', () => { state.soft = 0.75; changed(); });
$('clarity').addEventListener('input', e => { state.clarity = +e.target.value / 100; changed(); });
$('clarity').addEventListener('dblclick', () => { state.clarity = 0.4; changed(); });
$('depth').addEventListener('input', e => { state.depth = +e.target.value / 100; changed(); });
$('depth').addEventListener('dblclick', () => { state.depth = 0; changed(); });
$('autoOn').addEventListener('change', e => {
  state.auto.on = e.target.checked; changed();
  toast(state.auto.on ? 'התאמה אוטומטית לכל שיר — פועלת' : 'התאמה אוטומטית — כבויה');
});
$('autoAmt').addEventListener('input', e => { state.auto.amount = +e.target.value / 100; changed(); });
$('autoAmt').addEventListener('dblclick', () => { state.auto.amount = 0.6; changed(); });

// ================= power / status actions =================
function togglePower() { state.power = !state.power; changed(); }
$('power').addEventListener('click', togglePower);

// ================= presets =================
const presetSel = $('preset');
function renderPresets(selectName) {
  const opt = (n, grp) => `<option value="${grp}:${encodeURIComponent(n)}">${n.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</option>`;
  const users = Object.keys(userPresets);
  presetSel.innerHTML = `<option value="">פריסטים…</option>
    <optgroup label="מוכנים">${Object.keys(BUILTIN).map(n => opt(n, 'b')).join('')}</optgroup>
    ${users.length ? `<optgroup label="שלי">${users.map(n => opt(n, 'u')).join('')}</optgroup>` : ''}`;
  if (selectName) presetSel.value = selectName;
  $('delPreset').disabled = !presetSel.value.startsWith('u:');
}
function applyPreset(p) {
  state.gains = p.gains.slice();
  state.qs = p.qs ? p.qs.slice() : DEF_FREQS.map(() => DEF_Q);
  state.freqs = p.freqs ? p.freqs.slice() : DEF_FREQS.slice();
  state.sub = { ...p.sub }; foldSub(state);
  if (p.space) state.space = { ...SPACE_DEF, ...p.space };
  if (Number.isFinite(p.depth)) state.depth = p.depth;
  if (Number.isFinite(p.boost)) state.boost = p.boost;
  if (Number.isFinite(p.clarity)) state.clarity = p.clarity;
  changed();
}
presetSel.addEventListener('change', () => {
  const v = presetSel.value; $('delPreset').disabled = !v.startsWith('u:');
  if (!v) return;
  const name = decodeURIComponent(v.slice(2));
  applyPreset(v[0] === 'b' ? BUILTIN[name] : userPresets[name]);
  toast(`נטען: ${name}`);
  presetSel.blur();
});
$('savePreset').addEventListener('click', () => { $('presetForm').hidden = !$('presetForm').hidden; if (!$('presetForm').hidden) $('presetName').focus(); });
$('presetForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('presetName').value.trim();
  if (!name) return;
  if (BUILTIN[name]) { toast('השם תפוס על ידי פריסט מובנה'); return; }
  userPresets[name] = { gains: state.gains.slice(), qs: state.qs.slice(), freqs: state.freqs.slice(),
                        sub: { ...state.sub }, preamp: state.preamp, space: { ...state.space }, depth: state.depth,
                        boost: state.boost, clarity: state.clarity, loudness: state.loudness, balance: state.balance };
  saveJSON(LS_PRESETS, userPresets);
  renderPresets('u:' + encodeURIComponent(name));
  $('presetName').value = ''; $('presetForm').hidden = true;
  toast(`נשמר: ${name}`);
});
$('delPreset').addEventListener('click', () => {
  const v = presetSel.value; if (!v.startsWith('u:')) return;
  const name = decodeURIComponent(v.slice(2));
  delete userPresets[name]; saveJSON(LS_PRESETS, userPresets);
  renderPresets(); toast(`נמחק: ${name}`);
});

// ================= bypass / reset / keys =================
function toggleBypass() { bypass = !bypass; changed(); }
$('bypass').addEventListener('click', toggleBypass);
$('reset').addEventListener('click', () => {
  const keep = { lim: state.lim, vol: state.vol, power: state.power, boost: state.boost, clarity: state.clarity, loudness: state.loudness, balance: state.balance, stems: state.stems, auto: state.auto, soft: state.soft, air: state.air, autoPre: state.autoPre };
  state = { ...defaultState(), ...keep };
  presetSel.value = ''; changed(); toast('אופס ל-Flat');
});

window.addEventListener('keydown', e => {
  if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
  if (e.target.tagName === 'SELECT') return;
  if (e.target.tagName === 'BUTTON' && e.code === 'Space') return;
  if (e.code === 'Space') { e.preventDefault(); window.eqHost.toggle(); }
  if (e.code === 'KeyB') toggleBypass();
  const d = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4 }[e.code];
  if (d !== undefined) { state.stems.mode = d; changed(); toast(d ? STEM_NAMES[d] : 'כל השיר'); }
});

// ================= misc =================
let toastT;
function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2400);
}

renderPresets();
syncUI();
resize();
sendState();
requestAnimationFrame(frame);
