// Stands in for the Mac app: loads songs, runs the engine, keeps settings, and answers app.js through window.eqHost.
{
'use strict';
const el = id => document.getElementById(id), media = el('audio');
const KEYS = ['eqstudio.state', 'eqstudio.presets'], LONG = 12 * 60;      // longer songs are streamed, not held in memory
window.__EQ_STORE = {};
for (const k of KEYS) try { const v = JSON.parse(localStorage.getItem('mac.' + k)); if (v) window.__EQ_STORE[k] = v; } catch (_) {}

let ctx = null, ready = null, node = null, send = null, mediaNode = null, bytes = null;
let state = null, bypass = false, status = 'starting', error = '';
let list = [], at = -1, song = null, playing = false, loop = false, pos = 0, loadId = 0, seeking = false, sleepT = 0, demoLoop = false;
const say = s => { el('trackName').textContent = s; document.querySelector('.player').classList.add('has'); };
const tell = d => window.eqNative && window.eqNative.update(d);
const setStatus = (s, e = '') => { status = s; error = e; tell({ status: s, error: e }); };
const shown = () => status === 'error' || status === 'starting' ? status : state && state.power === false ? 'off' : 'running';

// ---------- engine file ----------
const engine = (async () => {
  const r = await fetch('engine.wasm'); if (!r.ok) throw new Error('HTTP ' + r.status);
  const parts = [], rd = r.body.getReader(); let got = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; if (status === 'starting') tell({ error: (got / 1048576).toFixed(1) + ' מ״ב' }); }
  bytes = new Uint8Array(got); let o = 0; for (const p of parts) { bytes.set(p, o); o += p.length; }
  setStatus('running'); tell({ status: shown() });
})();
engine.catch(e => setStatus('error', 'רעננו את הדף ונסו שוב (' + e.message + ')'));

// ---------- audio ----------
function onEngine(m) {
  if (m.t === 'nat') tell({ ...m.d, status: shown() });
  else if (m.t === 'pos') { if (song && !song.media) pos = m.pos; }
  else if (m.t === 'ended') { if (song && !song.media) ended(); }
}
async function build() {
  await engine;
  let worklet = false;
  if (ctx.audioWorklet && window.AudioWorkletNode) {
    const url = URL.createObjectURL(new Blob([await (await fetch('dsp.js')).text()], { type: 'text/javascript' }));
    try { await ctx.audioWorklet.addModule(url); worklet = true; } catch (_) {}
    URL.revokeObjectURL(url);
  }
  if (worklet) {
    const n = new AudioWorkletNode(ctx, 'eq-studio', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', processorOptions: { bytes } });
    const ok = await new Promise(res => { n.port.onmessage = e => { if (e.data.t === 'ready') res(true); else if (e.data.t === 'fail') res(false); }; setTimeout(() => res(false), 15000); });
    if (ok) { n.port.onmessage = e => onEngine(e.data); node = n; send = (m, tr) => n.port.postMessage(m, tr || []); }
  }
  if (!node) {
    const h = new EQDSP.Host(ctx.sampleRate, onEngine, bytes), n = ctx.createScriptProcessor(4096, 2, 2);
    n.onaudioprocess = e => { const i = e.inputBuffer, o = e.outputBuffer; h.process([i.getChannelData(0), i.getChannelData(1)], o.getChannelData(0), o.getChannelData(1), o.length); };
    node = n; send = m => h.msg(m);
  }
  node.connect(ctx.destination); pushState();
}
function audio() {                                         // call from a tap: phones start sound only then
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'playback' });
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    ready = build(); ready.catch(e => { setStatus('error', String(e.message || e)); ctx = null; });
  }
  clearTimeout(sleepT); if (ctx.state !== 'running') ctx.resume();
  return ready;
}
function pushState() {
  if (!send || !state) return;
  send({ t: 'state', state, bypass });
  const f = state.fx || {}, plain = bypass || state.power === false, rate = plain ? 1 : f.speed || 1;
  send({ t: 'set', rate, semi: plain ? 0 : f.pitch || 0, loop });
  media.loop = loop; media.playbackRate = rate; media.preservesPitch = media.webkitPreservesPitch = false;
}

// ---------- songs ----------
const NAME = /\.(mp3|wav|flac|m4a|aac|ogg|opus|aif|aiff|mp4)$/i, clean = f => f.name.replace(/\.[^.]+$/, '');
function add(files) {
  const ok = [...files].filter(f => f.type.startsWith('audio') || NAME.test(f.name));
  if (!ok.length) { if (files.length) toast('זה לא קובץ שמע'); return; }
  const first = list.length; list.push(...ok); audio(); load(first);
}
function showList() {
  const q = el('queue'); q.hidden = list.length < 2; q.textContent = '';
  list.forEach((f, i) => { const b = document.createElement('button'); b.className = 'btn' + (i === at ? ' active' : ''); b.textContent = clean(f); b.addEventListener('click', () => { audio(); load(i); }); q.appendChild(b); });
}
function useBuffer(buf) {
  const L = buf.getChannelData(0).slice(), R = buf.numberOfChannels > 1 ? buf.getChannelData(1).slice() : L.slice(), on = EQDSP.onsets(L, R);
  song = { dur: buf.duration, media: false }; pos = 0;
  send({ t: 'load', L, R, on }, [L.buffer, R.buffer, on.buffer]);
}
async function load(i) {
  const f = list[i]; if (!f) return;
  const id = ++loadId; stop(false); at = i; showList(); if (demoLoop) setLoop(false); say('טוען: ' + clean(f));
  try { await audio(); } catch (_) { return; }
  if (id !== loadId) return;
  if (media.src) URL.revokeObjectURL(media.src);
  media.src = URL.createObjectURL(f);
  const dur = await new Promise(r => { media.onloadedmetadata = () => r(media.duration); media.onerror = () => r(0); setTimeout(() => r(0), 4000); });
  if (id !== loadId) return;
  try {
    if (dur > LONG || (!dur && f.size > 6e7)) throw 0;
    const buf = await ctx.decodeAudioData(await f.arrayBuffer()); if (id !== loadId) return;
    useBuffer(buf);
  } catch (_) {
    if (id !== loadId) return;
    if (!dur) { song = null; say('אי אפשר לקרוא את ' + clean(f) + '. נסו MP3 או WAV'); return; }
    if (!mediaNode) { mediaNode = ctx.createMediaElementSource(media); mediaNode.connect(node); }
    song = { dur, media: true }; pos = 0; send({ t: 'ext', on: true, play: false, fresh: true });
  }
  say(clean(f)); play();
}
const ICON = { play: '<svg viewBox="0 0 24 24"><path d="M7 3l14 9-14 9z"/></svg>', pause: '<svg viewBox="0 0 24 24"><path d="M5 3h5v18H5zM14 3h5v18h-5z"/></svg>' };
function mark(v) { playing = v; el('play').innerHTML = v ? ICON.pause : ICON.play; el('play').setAttribute('aria-label', v ? 'השהיה' : 'נגינה'); }
function stop(sleep = true) {
  media.pause(); if (send) send(song && song.media ? { t: 'ext', on: true, play: false } : { t: 'pause' }); mark(false);
  clearTimeout(sleepT); if (sleep && ctx) sleepT = setTimeout(() => { if (!playing) ctx.suspend(); }, 4000);      // let echoes ring out, then save battery
}
async function play() {
  try { await audio(); } catch (_) { return; } if (!song) return;
  pushState();
  if (song.media) { try { await media.play(); } catch (_) { toast('לחצו שוב על נגינה'); return; } send({ t: 'ext', on: true, play: true }); } else send({ t: 'play' });
  mark(true);
}
function toggle() { if (!song) { el('file').click(); return; } playing ? stop() : play(); }
function ended() { mark(false); pos = 0; if (at >= 0 && at < list.length - 1) load(at + 1); else stop(); }
function seek(p) { if (!song) return; p = Math.max(0, Math.min(song.dur - .05, p)); pos = p; if (song.media) media.currentTime = p; else send({ t: 'seek', pos: p }); }
media.addEventListener('ended', () => { if (song && song.media) ended(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && playing && ctx && ctx.state !== 'running') ctx.resume(); });

async function demo() {                                    // a short beat made on the spot
  const id = ++loadId; stop(false); say('מכין קטע…'); try { await audio(); } catch (_) { return; } if (id !== loadId) return;
  const sr = ctx.sampleRate, beat = 60 / 92, bars = 8, n = Math.round(sr * beat * 4 * bars), b = ctx.createBuffer(2, n, sr), L = b.getChannelData(0), R = b.getChannelData(1), TAU = Math.PI * 2, hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const put = (t, len, f, pan = 0) => { const a = Math.round(t * sr), m = Math.min(n - a, Math.round(len * sr)); for (let i = 0; i < m; i++) { const v = f(i / sr); L[a + i] += v * (1 - pan); R[a + i] += v * (1 + pan); } };
  const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 55, 60, 64], [55, 59, 62, 69]], lead = [76, 72, 79, 74, 76, 81, 79, 72];
  for (let k = 0; k < bars; k++) {
    const t0 = k * 4 * beat, ch = chords[k % 4];
    ch.forEach((m, j) => { for (const dt of [-.12, .12]) { const f = hz(m + dt); put(t0, 4 * beat, t => .028 * Math.min(1, t * 8) * Math.min(1, (4 * beat - t) * 8) * [1, 2, 3, 4, 5].reduce((s, h) => s + Math.sin(TAU * f * h * t + j) / (h * h * .8), 0), dt * 4); } });
    [0, 1.5, 2.5].forEach(x => { const f = hz(ch[0] - 24); put(t0 + x * beat, beat * .9, t => .26 * Math.tanh(1.6 * Math.sin(TAU * f * t)) * Math.min(1, t * 200) * Math.exp(-t * 2.4)); });
    [0, 1.75, 2].forEach(x => put(t0 + x * beat, .35, t => .6 * Math.sin(TAU * (48 * t + 5 * (1 - Math.exp(-t * 32)))) * Math.exp(-t * 10)));
    [1, 3].forEach(x => { let q = 0; put(t0 + x * beat, .22, t => { const w = Math.random() * 2 - 1, o = w - q * .6; q = w; return .2 * o * Math.exp(-t * 22) + .2 * Math.sin(TAU * 190 * t) * Math.exp(-t * 28); }); });
    for (let x = 0; x < 8; x++) { let q = 0; put(t0 + x * beat / 2 + (x % 2 ? .02 : 0), .07, t => { const w = Math.random() * 2 - 1, o = w - q; q = w; return (x % 2 ? .09 : .06) * o * Math.exp(-t * 65); }, .35); }
    [.5, 2.25].forEach((x, j) => { const f = hz(lead[(k * 2 + j) % 8]); put(t0 + x * beat, 1.6, t => .1 * (Math.sin(TAU * f * t) + .35 * Math.sin(TAU * f * 2 * t) * Math.exp(-t * 5)) * Math.min(1, t * 250) * Math.exp(-t * 3), j ? .3 : -.3); });
  }
  at = -1; showList(); useBuffer(b); say('קטע לדוגמה'); setLoop(true); demoLoop = true; play();
}
function setLoop(v) { loop = v; demoLoop = false; el('loop').setAttribute('aria-pressed', v); pushState(); }

// ---------- what app.js talks to ----------
window.eqHost = {
  toggle,
  postMessage(m) {
    if (m.type === 'state') { state = m.state; bypass = m.bypass; pushState(); tell({ status: shown(), error }); }
    else if (m.type === 'store') try { localStorage.setItem('mac.' + m.key, m.value); } catch (_) {}
  },
};

// ---------- buttons ----------
el('openFile').addEventListener('click', () => el('file').click());
el('file').addEventListener('change', e => { add(e.target.files); e.target.value = ''; });
el('play').addEventListener('click', toggle); el('demo').addEventListener('click', demo);
el('loop').addEventListener('click', () => setLoop(!loop));
el('next').addEventListener('click', () => { if (at < list.length - 1) { audio(); load(at + 1); } });
el('prev').addEventListener('click', () => { if (pos > 3 || at < 1) seek(0); else { audio(); load(at - 1); } });
el('seek').addEventListener('input', e => { seeking = true; if (song) el('time').textContent = clock(e.target.value / 1000 * song.dur) + ' / ' + clock(song.dur); });
el('seek').addEventListener('change', e => { seeking = false; if (song) seek(e.target.value / 1000 * song.dur); });
addEventListener('dragover', e => { e.preventDefault(); el('drop').classList.add('show'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) el('drop').classList.remove('show'); });
addEventListener('drop', e => { e.preventDefault(); el('drop').classList.remove('show'); add(e.dataTransfer.files); });
const clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
setInterval(() => {
  if (seeking) return; if (song && song.media) pos = media.currentTime;
  el('time').textContent = clock(pos) + ' / ' + clock(song ? song.dur : 0); el('seek').value = song ? pos / song.dur * 1000 : 0;
}, 200);
// ---------- categories: one fills the screen at a time ----------
const CATS = [['main', 'ראשי'], ['eq', 'אקולייזר'], ['bass', 'בס'], ['voice', 'קול'], ['loud', 'עוצמה'], ['fx', 'אפקטים'], ['space', 'מרחב'], ['theme', 'צבעים']];
const ICONS = {
  main: '<path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z"/>', eq: '<path d="M5 4v16M12 4v16M19 4v16"/><path d="M2.5 9h5M9.5 15h5M16.5 8h5" stroke-width="3.4"/>',
  bass: '<rect x="4" y="2.5" width="16" height="19" rx="3"/><circle cx="12" cy="14" r="4.2"/><circle cx="12" cy="6.4" r="1.2"/>', voice: '<rect x="9" y="2.5" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3.5"/>',
  loud: '<path d="M3 9.5h4l5-4.5v14l-5-4.5H3zM15.5 9a4 4 0 0 1 0 6M18.5 6a8.5 8.5 0 0 1 0 12"/>', fx: '<path d="M10 3l1.9 5.1L17 10l-5.1 1.9L10 17l-1.9-5.1L3 10l5.1-1.9zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z"/>',
  space: '<circle cx="12" cy="12" r="3"/><ellipse cx="12" cy="12" rx="10" ry="4.4" transform="rotate(-28 12 12)"/><circle cx="20" cy="6.6" r="1.3"/>', theme: '<path d="M12 3a9 9 0 1 0 0 18c1.6 0 2-1 1.6-2.2-.5-1.500.400-2.800 2-2.800H18a3 3 0 0 0 3-3.500C20.400 6.500 16.500 3 12 3z"/><circle cx="8" cy="10.500" r=".8"/><circle cx="12.500" cy="7.500" r=".8"/><circle cx="16.500" cy="10" r=".8"/>',
};
function go(cat) {
  document.querySelectorAll('.cat').forEach(c => { c.classList.toggle('on', c.dataset.cat === cat); });
  [...el('jump').children].forEach(b => b.setAttribute('aria-pressed', b.dataset.go === cat));
  try { localStorage.setItem('mac.cat', cat); } catch (_) {}
}
for (const [key, name] of CATS) {
  const b = document.createElement('button'); b.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[key]}</svg><span>${name}</span>`; b.dataset.go = key; b.addEventListener('click', () => go(key)); el('jump').appendChild(b);
}
el('colors').addEventListener('click', () => go('theme'));
let first = 'main'; try { const c = localStorage.getItem('mac.cat'); if (CATS.some(x => x[0] === c)) first = c; } catch (_) {}
go(first);
mark(false);
}
