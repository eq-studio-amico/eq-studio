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
  artists: { name: 'אמנים מפורסמים', hint: 'שם אמן, בעברית או באנגלית', first: 'תחנה לכל אמן, רק השירים שלו', wait: 'מחפש תחנות…',
    async find(q) {                                        // stations that play one artist around the clock
      const all = await artistList(), k = flat(HEB[flat(q)] || q || ''); if (!k) return all;
      const own = all.filter(a => flat(a.name).includes(k)); if (own.length) return own;
      if (/[\u0590-\u05ff]/.test(k)) return [];
      const l = (await radioApi('name=' + encodeURIComponent(HEB[flat(q)] || q) + '&limit=20')).filter(t => ARTIST_HOSTS.test(t.url_resolved) && flat(t.name).includes(k)), ok = await Promise.all(l.map(t => open2(t.url_resolved)));
      return l.filter((t, i) => ok[i]).map(t => ({ name: t.name.trim(), by: 'שידור רצוף', img: https(t.favicon), live: true, url: t.url_resolved }));
    },
    none: q => [mk('p', {}, `לא מצאתי תחנה שמנגנת רק את "${q}". אפשר לשמוע להיטים ברדיו החי, או לפתוח קובץ שיר שיש לכם.`), mk('div', { className: 'acts' }, mk('button', { className: 'btn primary', onclick: () => search('radio') }, 'רדיו חי'), mk('button', { className: 'btn', onclick: () => search('audius', q) }, 'חיפוש ב-Audius'))] },
  radio: { name: 'רדיו חי', hint: 'שם תחנה או סגנון, אפשר באנגלית', first: 'תחנות מישראל', wait: 'בודק אילו תחנות עובדות עכשיו…',
    async find(q) {                                        // only stations whose sound the browser lets the page process
      const he = { 'גלגלצ': 'galgalatz', 'גלצ': 'galatz', 'גימל': 'gimel', 'רשת ב': 'kan bet', 'כאן ב': 'kan bet', 'רדיוס': '100fm', 'אקו': 'eco99' }, k = Object.keys(he).find(x => (q || '').replace(/["״׳']/g, '').includes(x)), w = k ? he[k] : q;
      const base = '&hidebroken=true&is_https=true&order=clickcount&reverse=true&limit=36', ask = p => first(HOSTS.map(h => () => get('https://' + h + '/json/stations/search?' + p + base)));
      let l = await ask(w ? 'name=' + encodeURIComponent(w) : 'countrycode=IL');
      if (w && l.length < 8) l = l.concat(await ask('tag=' + encodeURIComponent(w.toLowerCase())));
      const seen = new Set(), key = t => t.name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      l = l.filter(t => !t.hls && /^https:/.test(t.url_resolved) && !seen.has(t.url_resolved) && seen.add(t.url_resolved));
      const ok = await Promise.all(l.slice(0, 30).map(t => open2(t.url_resolved)));
      const names = new Set(); l = l.filter((t, i) => ok[i] && !names.has(key(t)) && names.add(key(t)));
      return l.map(t => ({ name: t.name.replace(/\s+/g, ' ').trim(), by: [t.country === 'Israel' ? '' : t.country, (t.tags || '').split(',').slice(0, 2).join(', ')].filter(Boolean).join(' · '), img: /^https:/.test(t.favicon) ? t.favicon : '', live: true, url: t.url_resolved }));
    } },
  jamendo: { name: 'Jamendo', hint: 'סגנון או שיר, באנגלית', first: 'פופ',
    async find(q) {
      const j = await get('https://api.openverse.org/v1/audio/?source=jamendo&category=music&page_size=20&q=' + encodeURIComponent(q || 'pop'));
      return j.results.map(t => ({ name: t.title, by: t.creator + ' · CC ' + String(t.license).toUpperCase(), dur: t.duration / 1000, img: t.thumbnail, url: t.url }));
    } },
  hearthis: { name: 'hearthis.at', hint: 'סטים, DJ או סגנון', first: 'פופולרי עכשיו',
    async find(q) {
      const j = await get('https://api-v2.hearthis.at/' + (q ? 'search?t=' + encodeURIComponent(q) + '&' : 'feed/?type=popular&') + 'page=1&count=20');
      return (Array.isArray(j) ? j : []).filter(t => t.stream_url).map(t => ({ name: t.title, by: t.user && t.user.username, dur: +t.duration, img: t.artwork_url || t.thumb, url: t.stream_url }));
    } },
  archive: { name: 'Internet Archive', hint: 'אמן, סגנון או כלי נגינה', first: 'אלבומים חופשיים', find: q => albums('mediatype:audio AND collection:netlabels', q), songs },
  concerts: { name: 'הופעות חיות', hint: 'שם להקה, באנגלית', first: 'הכי מואזנות', find: q => albums('mediatype:etree AND format:"VBR MP3"', q), songs },
  classical: { name: 'מוזיקה קלאסית', hint: 'מלחין או יצירה, באנגלית', first: 'בטהובן',
    async find(q) {
      const j = await get('https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*&generator=search&gsrnamespace=6&gsrlimit=30&prop=videoinfo&viprop=derivatives%7Cextmetadata%7Csize&gsrsearch=' + encodeURIComponent('filetype:audio ' + (q || 'Beethoven sonata')));
      const strip = h => new DOMParser().parseFromString(h || '', 'text/html').body.textContent.trim().replace(/\s+/g, ' ');
      return Object.values((j.query || {}).pages || {}).sort((a, b) => a.index - b.index).map(p => { const v = (p.videoinfo || [])[0] || {}, d = (v.derivatives || []).find(d => /mpeg/.test(d.type)), m = v.extmetadata || {};
        return d && v.duration > 20 && { name: p.title.replace(/^[^:]+:/, '').replace(/\.\w+$/, '').replace(/_/g, ' '), by: [strip(m.Artist && m.Artist.value).slice(0, 60), strip(m.LicenseShortName && m.LicenseShortName.value)].filter(Boolean).join(' · '), dur: v.duration, url: d.src }; }).filter(Boolean);
    } },
};
const flat = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]/gu, '').replace(/^the(?=.{4})/, '');
const https = u => /^https:/.test(u || '') ? u : '';
const ARTIST_HOSTS = /^https:\/\/([\w-]+\.)*(exclusive\.radio|mystreaming\.net|nrjaudio\.fm|gpmradio\.ru|streambase\.ch|laut\.fm|181fm\.com|bigfm\.de|regenbogen\.de|radiobob\.de|unitedradio\.it)[:/]/;
const HEB = Object.fromEntries(Object.entries({ 'טיילור סוויפט': 'Taylor Swift', 'אמינם': 'Eminem', 'מייקל גקסון': 'Michael Jackson', 'קווין': 'Queen', 'ביטלס': 'Beatles', 'הביטלס': 'Beatles', 'החיפושיות': 'Beatles', 'ריהאנה': 'Rihanna', 'קולדפליי': 'Coldplay', 'מטאליקה': 'Metallica', 'ברונו מארס': 'Bruno Mars', 'אד שירן': 'Ed Sheeran', 'אדל': 'Adele', 'ביונסה': 'Beyonce', 'הוויקנד': 'The Weeknd', 'דה וויקנד': 'The Weeknd', 'בוב מארלי': 'Bob Marley', 'אבבא': 'ABBA', 'לינקין פארק': 'Linkin Park', 'מדונה': 'Madonna', 'פינק פלויד': 'Pink Floyd', 'טופאק': '2Pac', 'שאקירה': 'Shakira', 'באד באני': 'Bad Bunny', 'גרין דיי': 'Green Day', 'רדיוהד': 'Radiohead', 'דפש מוד': 'Depeche Mode', 'לד זפלין': 'Led Zeppelin', 'פרנק סינטרה': 'Frank Sinatra', 'איירון מיידן': 'Iron Maiden', 'הדלתות': 'The Doors', 'אלביס': 'Elvis', 'אלטון גון': 'Elton John', 'דרייק': 'Drake', 'גסטין ביבר': 'Justin Bieber', 'ליידי גאגא': 'Lady Gaga', 'קייטי פרי': 'Katy Perry', 'מארון 5': 'Maroon 5', 'נירוונה': 'Nirvana', 'גאנז אנד רוזס': "Guns N' Roses", 'רולינג סטונס': 'Rolling Stones', 'דיוויד גטה': 'David Guetta', 'אווריל לאבין': 'Avril Lavigne', 'סיה': 'Sia', 'דואה ליפה': 'Dua Lipa', 'פינק': 'P!nk', 'בילי אייליש': 'Billie Eilish', 'ביטיאס': 'BTS', 'יוטו': 'U2', 'בון גובי': 'Bon Jovi', 'סטינג': 'Sting', 'פרינס': 'Prince', 'בריטני ספירס': 'Britney Spears', 'סלין דיון': 'Celine Dion', 'ויטני יוסטון': 'Whitney Houston' }).map(([a, b]) => [flat(a), b]));
const radioApi = p => first(HOSTS.map(h => () => get('https://' + h + '/json/stations/search?hidebroken=true&is_https=true&order=clickcount&reverse=true&' + p)));
let artistsNow = null;
async function artistList() {
  if (artistsNow) return artistsNow;
  const seen = new Set(), out = [];
  for (const t of await radioApi('name=exclusively&limit=500')) {
    if (t.hls || !/^https:\/\/([\w-]+\.)*(exclusive\.radio|mystreaming\.net)[:/]/.test(t.url_resolved)) continue;
    const name = t.name.replace(/exclusively|exclusive radio/gi, '').replace(/\(?\b(only )?hits\b( only)?\)?/gi, '').replace(/^[\s+\-–:]+|[\s+\-–:]+$/g, '').replace(/\s+/g, ' '), k = flat(name);
    if (k.length < 2 || seen.has(k)) continue; seen.add(k); out.push({ name, by: 'רק השירים של האמן, ברצף', img: https(t.favicon), live: true, url: t.url_resolved });
  }
  return artistsNow = out;
}
const HOSTS = ['de1.api.radio-browser.info', 'de2.api.radio-browser.info', 'fi1.api.radio-browser.info'];
async function first(tries) { let e; for (const t of tries) try { return await t(); } catch (x) { e = x; } throw e; }
async function open2(u) { const c = new AbortController(), t = setTimeout(() => c.abort(), 5000); try { const r = await fetch(u, { signal: c.signal }); return r.ok && /audio/.test(r.headers.get('content-type') || ''); } catch (_) { return false; } finally { clearTimeout(t); c.abort(); } }
async function albums(where, q) {                          // search gives albums, a tap opens the album's songs
  const words = (q || '').replace(/[^\p{L}\p{N} ]/gu, ' ').trim();
  const j = await get('https://archive.org/advancedsearch.php?q=' + encodeURIComponent(where + (words ? ' AND (' + words + ')' : '')) + '&fl[]=identifier&fl[]=title&fl[]=creator&sort[]=' + encodeURIComponent('downloads desc') + '&rows=30&output=json');
  return j.response.docs.map(d => ({ name: d.title || d.identifier, by: [].concat(d.creator || []).join(', '), album: d.identifier, img: 'https://archive.org/services/img/' + encodeURIComponent(d.identifier) }));
}
async function songs(a) {
  const j = await get('https://archive.org/metadata/' + encodeURIComponent(a.album)), sec = l => String(l || 0).split(':').reduce((s, x) => s * 60 + +x, 0), seen = new Set();
  return (j.files || []).filter(f => /\.mp3$/i.test(f.name)).filter(f => { const k = f.title || f.name.replace(/(_vbr|_64kb)?\.mp3$/i, ''); return !seen.has(k) && seen.add(k); }).map(f => ({
    name: f.title || f.name.replace(/\.mp3$/i, ''), by: f.creator || f.artist || a.by, dur: sec(f.length), img: a.img, url: 'https://archive.org/download/' + encodeURIComponent(a.album) + '/' + f.name.split('/').map(encodeURIComponent).join('/') }));
}

// ---------- screens ----------
function screen(title, onback, ...kids) {
  run++; back = onback; box.hidden = false;
  box.replaceChildren(mk('div', { className: 'head' }, ...(onback ? [mk('button', { className: 'btn', onclick: onback }, 'חזרה')] : []), mk('h2', {}, title), mk('button', { className: 'btn', onclick: close }, 'סגירה')), mk('div', { className: 'body' }, ...kids));
}
function close() { run++; box.hidden = true; }
const tile = (name, sub, fn, good) => mk('button', { className: good ? 'good' : '', onclick: fn }, mk('b', {}, name), mk('small', {}, sub));
function open() {
  screen('מאיפה לנגן?', null,
    mk('h3', {}, 'האקולייזר עובד כאן, גם בטלפון'),
    mk('div', { className: 'tiles' }, tile('אמנים מפורסמים', 'תחנה לכל אמן', () => search('artists'), true), tile('קבצים מהמכשיר', 'גם iCloud, Drive ו-Dropbox', () => { close(); window.eqHost.files(); }, true), tile('רדיו חי', 'גלגלצ, כאן גימל ועוד', () => search('radio'), true), tile('Audius', 'חיפוש שירים', () => search('audius'), true), tile('Jamendo', 'אמנים עצמאיים', () => search('jamendo'), true), tile('hearthis.at', 'סטים ו-DJ', () => search('hearthis'), true), tile('הופעות חיות', 'הקלטות של להקות', () => search('concerts'), true), tile('מוזיקה קלאסית', 'Wikimedia Commons', () => search('classical'), true), tile('Internet Archive', 'אלבומים חופשיים', () => search('archive'), true)),
    mk('h3', {}, 'אפליקציות מוזיקה ', mk('small', {}, canTab ? 'דרך לשונית בדפדפן' : 'האקולייזר משפיע עליהן רק במחשב')),
    mk('div', { className: 'tiles' }, ...TABS.map(([n, u]) => tile(n, canTab ? 'חיבור הלשונית' : 'רק במחשב', () => service(n, u)))));
}
function search(id, q = '') {
  const c = CAT[id], input = mk('input', { type: 'search', placeholder: c.hint, value: q, 'aria-label': 'חיפוש ב-' + c.name, enterkeyhint: 'search' }), hits = mk('div', { className: 'hits' }), title = mk('h3', {}, q ? 'תוצאות' : c.first);
  screen(c.name, open, mk('form', { className: 'find', onsubmit: e => { e.preventDefault(); input.blur(); search(id, input.value.trim()); } }, input, mk('button', { className: 'btn primary' }, 'חיפוש')), title, hits);
  fill(hits, () => c.find(q), (songs, i) => songs[i].album ? album(id, songs[i], q) : pick(songs, i), c.wait, c.none && q && (() => c.none(q)));
}
function album(id, a, q) { const hits = mk('div', { className: 'hits' }); screen(a.name, () => search(id, q), hits); fill(hits, () => CAT[id].songs(a), pick); }
function pick(songs, i) { close(); window.eqHost.remote(songs, i); }
async function fill(hits, load, tap, wait, none) {
  const me = run; hits.replaceChildren(mk('p', {}, wait || 'טוען…'));
  try {
    const songs = await load(); if (me !== run) return;
    if (!songs.length) { hits.replaceChildren(...none ? none() : [mk('p', {}, 'לא נמצא כלום. נסו מילה אחרת, אפשר גם באנגלית.')]); return; }
    hits.replaceChildren(...songs.map((s, i) => { const pic = s.img ? mk('img', { src: s.img, alt: '', loading: 'lazy', onerror: e => e.target.replaceWith(mk('i')) }) : mk('i');
      return mk('button', { onclick: () => tap(songs, i) }, pic, mk('span', {}, mk('b', {}, s.name), mk('small', {}, s.by || '')), mk('time', {}, s.live ? 'חי' : time(s.dur))); }));
  } catch (_) { if (me === run) hits.replaceChildren(mk('p', {}, 'החיפוש לא נטען. בדקו את החיבור לאינטרנט ונסו שוב.')); }
}
function service(name, url) {
  if (!canTab) {
    screen(name, open, mk('p', {}, `${name} לא נותנת לאתרים אחרים לגעת בסאונד שלה, ובטלפון גם אי אפשר לחבר אפליקציה אחת לאחרת. לכן האקולייזר לא יכול להשפיע עליה כאן.`),
      mk('p', {}, 'במחשב זה אפשרי: פתחו את האתר הזה ב-Chrome או ב-Edge, ומשם אפשר לחבר את הלשונית של ' + name + '.'), mk('p', {}, 'בטלפון אפשר לשמוע תחנה של אמן מפורסם, להיטים ברדיו החי, או קובץ שיר שיש לכם.'),
      mk('div', { className: 'acts' }, mk('button', { className: 'btn primary', onclick: () => search('artists') }, 'אמנים מפורסמים'), mk('button', { className: 'btn', onclick: () => search('radio') }, 'רדיו חי'), mk('button', { className: 'btn', onclick: () => { close(); window.eqHost.files(); } }, 'קובץ מהמכשיר')));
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
