// Colours: ready themes, three free colours, and a colour per frequency. Saved in this browser.
{
'use strict';
const KEY = 'mac.theme', el = id => document.getElementById(id);
const THEMES = [['ניאון', '#0b0720', '#19e3ff', '#ff3dce'], ['שקיעה', '#210b22', '#ff9142', '#ff3f7f'], ['אולפן', '#0d0f13', '#4dabf7', '#f06595'], ['לבה', '#1c0a0a', '#ff5a36', '#ffc145'], ['יער', '#08170f', '#4ade80', '#facc15'], ['ים', '#04222b', '#22d3ee', '#ff9f68'],
  ['סגול', '#190d2e', '#b794ff', '#ff6fb5'], ['זהב', '#17130a', '#f2b632', '#e8e0cc'], ['בהיר', '#f4f5f7', '#1466d8', '#c2255c'], ['ורוד', '#ffe3ec', '#b8135a', '#6a3fc4']];
window.eqHues = ['#ff4d5e', '#ff7a45', '#ffad33', '#ffd93d', '#b6e34b', '#4fd67a', '#2fd3c3', '#3fa9ff', '#7c83ff', '#d06bff'];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => { const x = rgb(a), y = rgb(b); return hex(x.map((v, i) => v + (y[i] - v) * t)); };
const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * r + .7152 * g + .0722 * b; };
const on = h => lum(h) > .18 ? '#0b0d11' : '#ffffff';       // readable text on any colour
window.eqTint = (h, a) => `rgba(${rgb(h).join(',')},${a})`;
const T = window.eqTheme = { bg: '', accent: '', fx: '', rainbow: false };

let pick = { bg: THEMES[0][1], accent: THEMES[0][2], fx: THEMES[0][3], rainbow: false };
try { const s = JSON.parse(localStorage.getItem(KEY)), ok = v => /^#[0-9a-f]{6}$/i.test(v); if (s && ok(s.bg) && ok(s.accent) && ok(s.fx)) pick = { bg: s.bg, accent: s.accent, fx: s.fx, rainbow: !!s.rainbow }; } catch (_) {}

function apply() {
  const text = on(pick.bg);
  Object.assign(T, pick, { text, panel: mix(pick.bg, text, .05), panel2: mix(pick.bg, text, .11), line: mix(pick.bg, text, .2), muted: mix(pick.bg, text, .7), onAccent: on(pick.accent), onFx: on(pick.fx) });
  const st = document.documentElement.style;
  for (const [k, v] of [['--bg', T.bg], ['--text', text], ['--panel', T.panel], ['--panel2', T.panel2], ['--line', T.line], ['--muted', T.muted], ['--accent', T.accent], ['--fx', T.fx], ['--on-accent', T.onAccent], ['--on-fx', T.onFx], ['--accent2', mix(pick.accent, pick.fx, .32)], ['--fx2', mix(pick.fx, pick.accent, .32)]]) st.setProperty(k, v);
  st.colorScheme = text === '#ffffff' ? 'dark' : 'light';
  document.documentElement.classList.toggle('rainbow', T.rainbow);
  document.querySelector('meta[name=theme-color]').content = T.bg;
  el('cBg').value = pick.bg; el('cMain').value = pick.accent; el('cFx').value = pick.fx; el('cRain').checked = pick.rainbow;
  [...el('swatches').children].forEach((b, i) => b.setAttribute('aria-pressed', THEMES[i][1] === pick.bg && THEMES[i][2] === pick.accent && THEMES[i][3] === pick.fx));
}
function set(d) { Object.assign(pick, d); apply(); try { localStorage.setItem(KEY, JSON.stringify(pick)); } catch (_) {} }
for (const [name, bg, accent, fx] of THEMES) {
  const b = document.createElement('button'), i = document.createElement('i');
  i.style.background = `linear-gradient(90deg, ${accent} 50%, ${fx} 50%)`; b.style.background = bg; b.style.color = on(bg);
  b.append(i, name); b.addEventListener('click', () => set({ bg, accent, fx })); el('swatches').appendChild(b);
}
el('cBg').addEventListener('input', e => set({ bg: e.target.value })); el('cMain').addEventListener('input', e => set({ accent: e.target.value }));
el('cFx').addEventListener('input', e => set({ fx: e.target.value })); el('cRain').addEventListener('change', e => set({ rainbow: e.target.checked }));
apply();
}
