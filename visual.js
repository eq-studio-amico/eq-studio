// The moving light: bars behind the panels, a glowing record on the main screen, and slider fills.
// It only draws what the engine already measured; the sound never passes here.
{
'use strict';
const T = window.eqTheme, tint = window.eqTint, HUES = window.eqHues, el = id => document.getElementById(id);
const stage = el('stage'), ring = el('ring'), sg = stage.getContext('2d'), rg = ring.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const size = { stage: [0, 0], ring: [0, 0] };
const visRO = new ResizeObserver(() => { for (const c of [stage, ring]) {
  const r = c.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
  c.width = Math.round(r.width * d); c.height = Math.round(r.height * d); c.getContext('2d').setTransform(d, 0, 0, d, 0, 0); size[c.id] = [r.width, r.height];
} });
visRO.observe(stage); visRO.observe(ring);

const N = 48, bars = new Float32Array(N), peaks = new Float32Array(N); let bass = 0, level = 0, angle = 0, last = 0;
function measure(t) {
  const n = window.eqLive(), playing = el('play').getAttribute('aria-label') === 'השהיה', sp = playing && n.spec;
  for (let i = 0; i < N; i++) {
    let v = 0;
    if (sp) { const a = Math.floor(24 + i / N * 205), b = Math.floor(24 + (i + 1) / N * 205); for (let k = a; k < b; k++) v += (sp[k] || -140) / (b - a); v = Math.pow(Math.max(0, Math.min(1, (v + 72 + i * .5) / 66)), 1.7); }
    else v = .06 + .035 * Math.sin(t / 900 + i * .35) + .025 * Math.sin(t / 1500 - i * .22);      // nothing playing: a slow wave
    bars[i] += (v - bars[i]) * (v > bars[i] ? .6 : .2); peaks[i] = Math.max(bars[i], peaks[i] - .012);
  }
  let lo = 0; for (let i = 2; i < 12; i++) lo += bars[i] / 10;
  bass += ((sp ? lo : 0) - bass) * .5; level += ((sp ? Math.max(0, Math.min(1, ((n.out || -200) + 24) / 24)) : 0) - level) * .25;
  if (playing) angle += .035;
}
const colour = (i, a) => T.rainbow ? tint(HUES[Math.min(9, Math.floor(i / N * 10))], a) : i / N < .5 ? tint(T.fx, a) : tint(T.accent, a);
function drawStage() {
  const [W, H] = size.stage; if (!W) return; sg.clearRect(0, 0, W, H);
  const g = sg.createLinearGradient(0, 0, W, 0);
  if (T.rainbow) HUES.forEach((h, i) => g.addColorStop(i / 9, h)); else { g.addColorStop(0, T.fx); g.addColorStop(1, T.accent); }
  const w = W / N, top = H * .8; sg.fillStyle = g;
  for (let i = 0; i < N; i++) { const h = Math.max(3, bars[i] * top); sg.globalAlpha = .42; sg.fillRect(i * w + 2, H - h, w - 4, h); sg.globalAlpha = .95; sg.fillRect(i * w + 2, H - Math.max(3, peaks[i] * top) - 3, w - 4, 3); }
  sg.globalAlpha = 1;
}
function drawRing() {
  const [W, H] = size.ring; if (W < 20 || !ring.offsetParent) return; rg.clearRect(0, 0, W, H); if (H < 60) return;
  const x = W / 2, y = H / 2, R = Math.min(W, H) / 2 - 4, r = R * .62 * (1 + bass * .07), M = N * 2;
  const glow = rg.createRadialGradient(x, y, r * .6, x, y, R); glow.addColorStop(0, tint(T.accent, .25 + bass * .4)); glow.addColorStop(1, tint(T.accent, 0));
  rg.fillStyle = glow; rg.fillRect(0, 0, W, H);
  rg.lineCap = 'round'; rg.lineWidth = Math.max(2, R * .026);
  for (let k = 0; k < M; k++) { const i = k < N ? k : M - 1 - k, a = Math.PI / 2 + (k + .5) / M * Math.PI * 2, e = r + R * .05 + bars[i] * R * .3;
    rg.strokeStyle = colour(i, .95); rg.beginPath(); rg.moveTo(x + Math.cos(a) * (r + R * .05), y + Math.sin(a) * (r + R * .05)); rg.lineTo(x + Math.cos(a) * e, y + Math.sin(a) * e); rg.stroke(); }
  rg.save(); rg.translate(x, y); rg.rotate(angle);        // the record
  rg.fillStyle = '#08070c'; rg.beginPath(); rg.arc(0, 0, r, 0, 7); rg.fill();
  rg.lineWidth = 1; rg.strokeStyle = '#ffffff1c'; for (let q = r * .46; q < r * .96; q += Math.max(3, r * .045)) { rg.beginPath(); rg.arc(0, 0, q, 0, 7); rg.stroke(); }
  rg.fillStyle = '#ffffff1a'; for (const s of [0, Math.PI]) { rg.beginPath(); rg.moveTo(0, 0); rg.arc(0, 0, r * .97, s - .22, s + .22); rg.fill(); }
  const lab = rg.createLinearGradient(-r * .4, -r * .4, r * .4, r * .4); lab.addColorStop(0, T.accent); lab.addColorStop(1, T.fx);
  rg.fillStyle = lab; rg.beginPath(); rg.arc(0, 0, r * .4, 0, 7); rg.fill();
  rg.fillStyle = T.onAccent; rg.font = `800 ${Math.round(r * .2)}px Rubik, system-ui, sans-serif`; rg.textAlign = 'center'; rg.fillText('EQ', 0, -r * .12);
  rg.fillStyle = T.bg; rg.beginPath(); rg.arc(0, 0, r * .05, 0, 7); rg.fill(); rg.restore();
}
function fills() {                                         // coloured part of each slider: from zero, or from its left end
  document.querySelectorAll('.player input[type=range], .cat.on input[type=range]').forEach(e => {
    const lo = +e.min, hi = +e.max, at = v => (v - lo) / (hi - lo) * 100, p = at(+e.value), z = lo < 0 && hi > 0 ? at(0) : 0, k = p + '|' + z;
    if (e._k === k) return; e._k = k; e.style.setProperty('--a', Math.min(p, z) + '%'); e.style.setProperty('--b', Math.max(p, z) + '%');
  });
}
function loop(t) {
  requestAnimationFrame(loop); if (t - last < 32) return; last = t;
  fills(); measure(calm ? 0 : t); if (calm) angle = 0;
  document.documentElement.style.setProperty('--lvl', calm ? 0 : (Math.min(1, bass * 1.1) * .7 + level * .3).toFixed(2));
  drawStage(); drawRing();
}
requestAnimationFrame(loop);
}
