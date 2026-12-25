// "Open songs": files, open catalogues whose sound the page may really process, and other services through a browser tab.
{
'use strict';
const APP = 'EQSTUDIOAMICO', box = document.getElementById('sources');
const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const md = navigator.mediaDevices, canTab = !mobile && !!(md && md.getDisplayMedia && md.getSupportedConstraints().suppressLocalAudioPlayback);   // Chrome and Edge on a computer
const TABS = [['YouTube', 'https://www.youtube.com/'], ['Spotify', 'https://open.spotify.com/'], ['YouTube Music', 'https://music.youtube.com/'], ['Apple Music', 'https://music.apple.com/'], ['SoundCloud', 'https://soundcloud.com/'], ['Deezer', 'https://www.deezer.com/']];
const mk = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const k in props) k.startsWith('on') ? e.addEventListener(k.slice(2), props[k]) : k in e ? e[k] = props[k] : e.setAttribute(k, props[k]); e.append(...kids); return e; };
const time = s => s ? Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0') : '';
const get = async u => { const r = await fetch(u); if (!r.ok) throw new Error(r.status); return r.json(); };
let run = 0, back = null;

// ---------- catalogues ----------
const CAT = {
  audius: { name: 'Audius', hint: 'שם שיר, אמן או סגנון', first: 'פופולרי עכשיו',
    async find(q) {
      const j = await get('https://api.audius.co/v1/tracks/' + (q ? 'search?query=' + encodeURIComponent(q) + '&' : 'trending?') + 'app_name=' + APP);
      return (j.data || []).filter(t => t.is_streamable !== false && !t.is_stream_gated && (!t.access || t.access.stream)).slice(0, 40).map(t => ({
        name: t.title, by: t.user && t.user.name, dur: t.duration, img: t.artwork && t.artwork['150x150'], url: 'https://api.audius.co/v1/tracks/' + encodeURIComponent(t.id) + '/stream?app_name=' + APP }));
    } },
  archive: { name: 'Internet Archive', hint: 'אמן, סגנון או כלי נגינה', first: 'אלבומים חופשיים',
    async find(q) {                                        // free net-label releases: search gives albums, a tap opens the album's songs
      const words = (q || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim();
      const j = await get('https://archive.org/advancedsearch.php?q=' + encodeURIComponent('mediatype:audio AND collection:netlabels' + (words ? ' AND (' + words + ')' : '')) + '&fl[]=identifier&fl[]=title&fl[]=creator&sort[]=' + encodeURIComponent('downloads desc') + '&rows=30&output=json');
      return j.response.docs.map(d => ({ name: d.title || d.identifier, by: [].concat(d.creator || []).join(', '), album: d.identifier, img: 'https://archive.org/services/img/' + encodeURIComponent(d.identifier) }));
    },
    async songs(a) {
      const j = await get('https://archive.org/metadata/' + encodeURIComponent(a.album)), sec = l => String(l || 0).split(':').reduce((s, x) => s * 60 + +x, 0), seen = new Set();
      return (j.files || []).filter(f => /\.mp3$/i.test(f.name)).filter(f => { const k = f.title || f.name.replace(/(_vbr|_64kb)?\.mp3$/i, ''); return !seen.has(k) && seen.add(k); }).map(f => ({
        name: f.title || f.name.replace(/\.mp3$/i, ''), by: f.creator || f.artist || a.by, dur: sec(f.length), img: a.img, url: 'https://archive.org/download/' + encodeURIComponent(a.album) + '/' + f.name.split('/').map(encodeURIComponent).join('/') }));
    } },
};

// ---------- screens ----------
function screen(title, onback, ...kids) {
  run++; back = onback; box.hidden = false;
  box.replaceChildren(mk('div', { className: 'head' }, ...(onback ? [mk('button', { className: 'btn', onclick: onback }, 'חזרה')] : []), mk('h2', {}, title), mk('button', { className: 'btn', onclick: close }, 'סגירה')), mk('div', { className: 'body' }, ...kids));
}
function close() { run++; box.hidden = true; }
const tile = (name, sub, fn, good) => mk('button', { className: good ? 'good' : '', onclick: fn }, mk('b', {}, name), mk('small', {}, sub));
function open() {
  screen('מאיפה לנגן?', null,
    mk('h3', {}, 'האקולייזר משפיע על הסאונד'),
    mk('div', { className: 'tiles' }, tile('קבצים מהמכשיר', 'גם iCloud, Drive ו-Dropbox', () => { close(); window.eqHost.files(); }, true), tile('Audius', 'חיפוש שירים והאזנה', () => search('audius'), true), tile('Internet Archive', 'אלבומים חופשיים', () => search('archive'), true)),
    mk('h3', {}, 'אפליקציות מוזיקה ', mk('small', {}, canTab ? 'דרך לשונית בדפדפן' : 'האקולייזר משפיע עליהן רק במחשב')),
    mk('div', { className: 'tiles' }, ...TABS.map(([n, u]) => tile(n, canTab ? 'חיבור הלשונית' : 'רק במחשב', () => service(n, u)))));
}
function search(id, q = '') {
  const c = CAT[id], input = mk('input', { type: 'search', placeholder: c.hint, value: q, 'aria-label': 'חיפוש ב-' + c.name, enterkeyhint: 'search' }), hits = mk('div', { className: 'hits' }), title = mk('h3', {}, q ? 'תוצאות' : c.first);
  screen(c.name, open, mk('form', { className: 'find', onsubmit: e => { e.preventDefault(); input.blur(); search(id, input.value.trim()); } }, input, mk('button', { className: 'btn primary' }, 'חיפוש')), title, hits);
  fill(hits, () => c.find(q), (songs, i) => songs[i].album ? album(id, songs[i], q) : pick(songs, i));
}
function album(id, a, q) { const hits = mk('div', { className: 'hits' }); screen(a.name, () => search(id, q), hits); fill(hits, () => CAT[id].songs(a), pick); }
function pick(songs, i) { close(); window.eqHost.remote(songs, i); }
async function fill(hits, load, tap) {
  const me = run; hits.replaceChildren(mk('p', {}, 'טוען…'));
  try {
    const songs = await load(); if (me !== run) return;
    if (!songs.length) { hits.replaceChildren(mk('p', {}, 'לא נמצא כלום. נסו מילה אחרת, אפשר גם באנגלית.')); return; }
    hits.replaceChildren(...songs.map((s, i) => { const pic = s.img ? mk('img', { src: s.img, alt: '', loading: 'lazy', onerror: e => e.target.replaceWith(mk('i')) }) : mk('i');
      return mk('button', { onclick: () => tap(songs, i) }, pic, mk('span', {}, mk('b', {}, s.name), mk('small', {}, s.by || '')), mk('time', {}, time(s.dur))); }));
  } catch (_) { if (me === run) hits.replaceChildren(mk('p', {}, 'החיפוש לא נטען. בדקו את החיבור לאינטרנט ונסו שוב.')); }
}
function service(name, url) {
  if (!canTab) {
    screen(name, open, mk('p', {}, `${name} לא נותנת לאתרים אחרים לגעת בסאונד שלה, ובטלפון גם אי אפשר לחבר אפליקציה אחת לאחרת. לכן האקולייזר לא יכול להשפיע עליה כאן.`),
      mk('p', {}, 'במחשב זה אפשרי: פתחו את האתר הזה ב-Chrome או ב-Edge, ומשם אפשר לחבר את הלשונית של ' + name + '.'), mk('p', {}, 'בטלפון אפשר לחפש את השיר ב-Audius, או לפתוח קובץ שיר שיש לכם.'),
      mk('div', { className: 'acts' }, mk('button', { className: 'btn primary', onclick: () => search('audius') }, 'חיפוש ב-Audius'), mk('button', { className: 'btn', onclick: () => { close(); window.eqHost.files(); } }, 'קובץ מהמכשיר')));
    return;
  }
  screen(name, open, mk('ol', { className: 'steps' }, mk('li', {}, `פתחו את ${name} בלשונית חדשה והפעילו שיר.`), mk('li', {}, 'חזרו לכאן ולחצו על "חיבור הסאונד".'), mk('li', {}, `בחלון של הדפדפן בחרו את הלשונית של ${name}, ודאו ששיתוף השמע של הלשונית מופעל, ואשרו.`)),
    mk('p', {}, 'הדפדפן יציג שהלשונית משותפת. הסאונד נשאר במחשב שלכם ולא נשלח ולא נשמר. שינוי הילוך וגובה צליל לא פועלים על סאונד חי.'),
    mk('div', { className: 'acts' }, mk('a', { className: 'btn', href: url, target: '_blank', rel: 'noopener' }, 'פתיחת ' + name), mk('button', { className: 'btn primary', onclick: () => connect(name) }, 'חיבור הסאונד')));
}
async function connect(name) {
  let s; try { s = await md.getDisplayMedia({ video: { frameRate: 1, width: 320 }, audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false }, selfBrowserSurface: 'exclude', systemAudio: 'exclude' }); } catch (_) { toast('החיבור בוטל'); return; }
  const t = s.getAudioTracks()[0];
  if (!t) { s.getTracks().forEach(x => x.stop()); toast('לא הגיע סאונד. בחרו לשונית והפעילו את שיתוף השמע'); return; }
  close(); window.eqHost.live(s, name);
  if (t.getSettings().suppressLocalAudioPlayback === false) toast('אם שומעים כפול, הנמיכו את הלשונית המקורית');
}
addEventListener('keydown', e => { if (!box.hidden) { e.stopPropagation(); if (e.key === 'Escape') back ? back() : close(); } }, true);
window.eqSources = { open };
}
