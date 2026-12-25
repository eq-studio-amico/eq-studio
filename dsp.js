// Sound. This file runs in an AudioWorklet, or on the page where a worklet is not allowed.
// Song player (speed + pitch) → EQ Studio's own Swift engine compiled to WebAssembly (engine.wasm).
var EQDSP = (function () {
  'use strict';
  function FFT(n) {
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n), bits = Math.log2(n);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / n); sin[i] = Math.sin(2 * Math.PI * i / n); }
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; }
    return function (re, im) {
      for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; } }
      for (let size = 2; size <= n; size *= 2) {
        const h = size / 2, st = n / size;
        for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < h; j++, k += st) {
          const a = i + j, b = a + h, c = cos[k], s = -sin[k], xr = re[b] * c - im[b] * s, xi = re[b] * s + im[b] * c;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        }
      }
    };
  }
  const HW = 16, RES = 512, SINC = new Float32Array(HW * RES + 2);        // windowed sinc for resampling
  for (let i = 0; i <= HW * RES; i++) {
    const t = i / RES, x = Math.PI * t, u = t / HW;
    SINC[i] = (t === 0 ? 1 : Math.sin(x) / x) * (0.42 + 0.5 * Math.cos(Math.PI * u) + 0.08 * Math.cos(2 * Math.PI * u));
  }

  // A phase-locked stretcher (time only) feeding a sinc resampler (time + pitch).
  // Speed alone is pure resampling, like a turntable; at 1× and pitch 0 the song passes through bit for bit.
  class Player {
    constructor(sr, send) {
      this.sr = sr; this.send = send;
      const N = this.N = sr > 60000 ? 8192 : 4096; this.H = N / 4; this.fft = FFT(N);
      this.win = new Float32Array(N); for (let i = 0; i < N; i++) this.win[i] = Math.sin(Math.PI * i / N);
      const f = () => new Float64Array(N), hf = () => new Float64Array(N / 2 + 1);
      this.zr = f(); this.zi = f(); this.pr = f(); this.pi = f();
      this.A = [hf(), hf(), hf(), hf()]; this.B = [hf(), hf(), hf(), hf()]; this.Y = [hf(), hf(), hf(), hf()]; this.mag = hf();
      this.RS = N * 4; this.ol = new Float32Array(this.RS); this.or = new Float32Array(this.RS);
      this.L = this.R = new Float32Array(0); this.len = 0; this.on = new Int32Array(0);
      this.rate = this.tRate = 1; this.semi = this.tSemi = 0; this.playing = false; this.loop = false;
      this.amp = 0; this.ratio = 1; this.s = 1; this.pend = -1; this.tick = 0; this.seek(0);
    }
    msg(m) {
      if (m.t === 'load') { this.L = m.L; this.R = m.R; this.len = m.L.length; this.on = m.on; this.playing = false; this.amp = 0; this.pend = -1; this.seek(0); }
      else if (m.t === 'play') this.playing = true;
      else if (m.t === 'pause') this.playing = false;
      else if (m.t === 'seek') this.pend = m.pos * this.sr;
      else if (m.t === 'set') { this.tRate = m.rate; this.tSemi = m.semi; this.loop = m.loop; }
    }
    seek(p) {
      this.ol.fill(0); this.or.fill(0); this.w = 0; this.r = this.N;
      this.T = this.p = p - this.N / 2 * this.s; this.oi = 0; this.did = -1; this.fresh = true;
    }
    pos() { return this.T - (this.w + this.N / 2 - this.r) * this.s; }
    analyse(c, re, im, S) {
      const N = this.N, a = Math.round(c) - N / 2, L = this.L, R = this.R, w = this.win, n = this.len;
      for (let i = 0; i < N; i++) { const j = a + i; if (j >= 0 && j < n) { re[i] = L[j] * w[i]; im[i] = R[j] * w[i]; } else re[i] = im[i] = 0; }
      this.fft(re, im);
      const [lr, li, rr, ri] = S;
      for (let k = 0; k <= N / 2; k++) {
        const m = (N - k) % N;
        lr[k] = (re[k] + re[m]) / 2; li[k] = (im[k] - im[m]) / 2; rr[k] = (im[k] + im[m]) / 2; ri[k] = (re[m] - re[k]) / 2;
      }
    }
    frame() {
      const N = this.N, H = this.H, K = N / 2, s = this.s, A = this.A, B = this.B, Y = this.Y, re = this.zr, im = this.zi;
      const on = this.on; let i = this.oi; if (i > 0 && on[i - 1] > this.p) i = 0;      // next attack near this frame
      while (i < on.length && on[i] < this.p - H / 2) i++; this.oi = i;
      const d = i < on.length ? on[i] - this.p : 1e9;
      this.analyse(this.p, re, im, A);
      const plain = Math.abs(s - 1) < 5e-4;
      if (plain || this.fresh) { for (let c = 0; c < 4; c++) Y[c].set(A[c]); this.fresh = false; }
      else {
        this.analyse(this.p - H, this.pr, this.pi, B);
        const reset = d <= H / 2 && this.did !== i; if (reset) this.did = i;
        const kr = reset ? Math.round(150 / this.sr * N) : K + 1, mag = this.mag;
        for (let k = 0; k <= K; k++) mag[k] = A[0][k] ** 2 + A[1][k] ** 2 + A[2][k] ** 2 + A[3][k] ** 2;
        let start = 0, pk = -1; const reg = [];
        const apply = (from, to, q) => {                  // one rotation for a whole peak, same for both ears
          let cr = 1, ci = 0;
          if (q < kr) {
            cr = Y[0][q] * B[0][q] + Y[1][q] * B[1][q] + Y[2][q] * B[2][q] + Y[3][q] * B[3][q];
            ci = Y[1][q] * B[0][q] - Y[0][q] * B[1][q] + Y[3][q] * B[2][q] - Y[2][q] * B[3][q];
            const m = Math.hypot(cr, ci); if (m > 1e-20) { cr /= m; ci /= m; } else { cr = 1; ci = 0; }
          }
          return [from, to, cr, ci];
        };
        for (let k = 0; k <= K; k++) {
          const m = mag[k];
          if (m >= (k > 0 ? mag[k - 1] : 0) && m >= (k > 1 ? mag[k - 2] : 0) && m > (k < K ? mag[k + 1] : 0) && m > (k < K - 1 ? mag[k + 2] : 0)) {
            if (pk >= 0) { let v = pk; for (let j = pk; j <= k; j++) if (mag[j] < mag[v]) v = j; reg.push(apply(start, v, pk)); start = v; }
            pk = k;
          }
        }
        reg.push(apply(start, K + 1, Math.max(pk, 0)));
        for (const [a, b, cr, ci] of reg) for (let k = a; k < b; k++) {
          Y[0][k] = A[0][k] * cr - A[1][k] * ci; Y[1][k] = A[0][k] * ci + A[1][k] * cr;
          Y[2][k] = A[2][k] * cr - A[3][k] * ci; Y[3][k] = A[2][k] * ci + A[3][k] * cr;
        }
        Y[1][0] = Y[3][0] = Y[1][K] = Y[3][K] = 0;
      }
      for (let k = 0; k <= K; k++) {                      // inverse, both channels in one transform
        const a = Y[0][k] - Y[3][k], b = Y[1][k] + Y[2][k]; re[k] = a; im[k] = -b;
        if (k > 0 && k < K) { re[N - k] = Y[0][k] + Y[3][k]; im[N - k] = Y[1][k] - Y[2][k]; }
      }
      this.fft(re, im);
      const M = this.RS - 1, g = 0.5 / N, w = this.w, win = this.win;
      for (let j = N - H; j < N; j++) this.ol[(w + j) & M] = this.or[(w + j) & M] = 0;
      for (let j = 0; j < N; j++) { const q = (w + j) & M; this.ol[q] += re[j] * win[j] * g; this.or[q] -= im[j] * win[j] * g; }
      this.w += H; this.T += s * H;
      const debt = this.p - (this.T - s * H);             // attacks pass at real speed; the sustain takes the stretch
      if (plain) this.p = this.T;
      else if (d > -H / 2 && d < H * 1.5 && Math.abs(debt) < 2.5 * H) this.p += H;
      else this.p += Math.min(3 * H, Math.max(0.1 * s * H, s * H - debt * 0.35));
    }
    render(outL, outR, n) {
      const sr = this.sr, k = 1 - Math.exp(-n / (sr * 0.16));
      this.rate *= Math.pow(this.tRate / this.rate, k); if (Math.abs(this.rate / this.tRate - 1) < 2e-4) this.rate = this.tRate;
      this.semi += (this.tSemi - this.semi) * k; if (Math.abs(this.semi - this.tSemi) < 2e-3) this.semi = this.tSemi;
      const pitch = this.rate * Math.pow(2, this.semi / 12), s = this.semi === 0 ? 1 : this.rate / pitch;
      if (s !== this.s) { const at = this.pos(); this.s = s; const fix = at - this.pos(); this.T += fix; this.p += fix; }
      const r0 = this.ratio, r1 = pitch; this.ratio = r1;
      if (!this.len || !(this.playing || this.amp > 0)) {
        this.amp = 0; if (this.pend >= 0) { this.seek(this.pend); this.pend = -1; }
        outL.fill(0); outR.fill(0); this.report(n); return;
      }
      const M = this.RS - 1, ol = this.ol, or = this.or, tgt = this.pend >= 0 || !this.playing ? 0 : 1, da = 1 / (sr * 0.008);
      for (let i = 0; i < n; i++) {
        const q = r0 + (r1 - r0) * (i + 1) / n, c = q > 1 ? 1 / q : 1, half = HW / c;
        while (this.w < this.r + half + 2) this.frame();
        const r = this.r, b = Math.floor(r), fr = r - b; let l = 0, h = 0;
        if (q === 1 && fr < 1e-9) { l = ol[b & M]; h = or[b & M]; }
        else {
          const e = Math.floor(r + half);
          for (let j = Math.ceil(r - half); j <= e; j++) {
            const t = Math.abs(r - j) * c * RES, ti = t | 0, g = SINC[ti] + (SINC[ti + 1] - SINC[ti]) * (t - ti);
            l += ol[j & M] * g; h += or[j & M] * g;
          }
          l *= c; h *= c;
        }
        this.amp += Math.max(-da, Math.min(da, tgt - this.amp));
        outL[i] = l * this.amp; outR[i] = h * this.amp; this.r += q;
      }
      if (r1 === 1 && Math.abs(this.r - Math.round(this.r)) < 1e-3) this.r = Math.round(this.r);
      if (this.pend >= 0 && this.amp <= 0) { this.seek(this.pend); this.pend = -1; }
      if (this.pos() >= this.len) { this.seek(0); if (!this.loop) { this.playing = false; this.amp = 0; this.send({ t: 'ended' }); } }
      this.report(n);
    }
    report(n) { this.tick += n; if (this.tick > this.sr / 25) { this.tick = 0; this.send({ t: 'pos', pos: Math.max(0, this.pend >= 0 ? this.pend : this.pos()) / this.sr }); } }
  }

  // The Mac app's engine
  class Host {
    constructor(sr, send, bytes) {
      this.sr = sr; this.send = send; this.player = new Player(sr, send); this.power = true; this.ext = false; this.extOn = false; this.n = 0; this.raw = 0;
      this.a = new Float32Array(128); this.b = new Float32Array(128);
      const mod = new WebAssembly.Module(bytes), imp = {}, view = () => new DataView(this.mem.buffer);
      for (const i of WebAssembly.Module.imports(mod)) (imp[i.module] = imp[i.module] || {})[i.name] =
        i.name === 'proc_exit' ? () => { throw new Error('engine stopped'); }
        : i.name === 'fd_write' ? (fd, v, c, p) => { let t = 0; for (let k = 0; k < c; k++) t += view().getUint32(v + k * 8 + 4, true); view().setUint32(p, t, true); return 0; }
        : i.name.endsWith('sizes_get') ? (x, y) => { view().setUint32(x, 0, true); view().setUint32(y, 0, true); return 0; }
        : i.name.startsWith('fd_') ? () => 8 : () => 0;
      const x = this.x = new WebAssembly.Instance(mod, imp).exports; this.mem = x.memory;
      x._initialize(); x.eq_init(sr); this.pt = x.eq_text(); this.pl = x.eq_l(); this.pr = x.eq_r(); this.po = x.eq_o(); this.views();
    }
    views() { const m = this.buf = this.mem.buffer; this.vl = new Float32Array(m, this.pl, 128); this.vr = new Float32Array(m, this.pr, 128); this.vo = new Float32Array(m, this.po, 256); }
    msg(m) {
      if (m.t === 'state') {
        const s = JSON.stringify(m.state), u = new Uint8Array(this.mem.buffer, this.pt, s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i) & 127;
        this.x.eq_apply(s.length, m.bypass ? 1 : 0); this.power = m.state.power !== false;
      } else if (m.t === 'ext') { this.ext = m.on; this.extOn = m.play; if (m.fresh) this.x.eq_song(); }
      else { if (m.t === 'load') { this.ext = false; this.x.eq_song(); } this.player.msg(m); }
    }
    process(inp, oL, oR, n) {
      for (let at = 0; at < n; at += 128) {
        const a = this.a, b = this.b;
        if (this.ext) for (let i = 0; i < 128; i++) { a[i] = inp[0] ? inp[0][at + i] : 0; b[i] = inp[1] ? inp[1][at + i] : a[i]; }
        else this.player.render(a, b, 128);
        if (this.buf !== this.mem.buffer) this.views();
        this.vl.set(a); this.vr.set(b); this.x.eq_render(128);
        const o = this.vo, d = 1 / (this.sr * 0.02);      // power off = the song as it is, with a 20 ms crossfade
        for (let i = 0; i < 128; i++) {
          this.raw = Math.max(0, Math.min(1, this.raw + (this.power ? -d : d)));
          oL[at + i] = o[2 * i] * (1 - this.raw) + a[i] * this.raw; oR[at + i] = o[2 * i + 1] * (1 - this.raw) + b[i] * this.raw;
        }
      }
      this.n += n;
      if (this.n >= this.sr / 30) {
        this.n -= this.sr / 30; const c = this.x.eq_tick((this.ext ? this.extOn : this.player.playing) ? 1 : 0), u = new Uint8Array(this.mem.buffer, this.pt, c);
        let s = ''; for (let i = 0; i < c; i += 4096) s += String.fromCharCode.apply(null, u.subarray(i, Math.min(c, i + 4096)));
        this.send({ t: 'nat', d: JSON.parse(s) });
      }
    }
  }

  function onsets(L, R) {                                 // drum hits, so they stay sharp when the pitch is shifted
    const B = 128, nb = Math.floor(L.length / B), e = new Float32Array(nb), res = []; let pv = 0, last = -1e9, run = 0;
    for (let i = 0, j = 0; i < nb; i++) { let s = 0; for (const z = j + B; j < z; j++) { const x = L[j] + R[j], d = x - pv; pv = x; s += d * d; } e[i] = s / B; }
    for (let i = 0; i < nb; i++) {
      if (i > 12) { const now = (e[i] + (e[i + 1] || 0)) / 2; if (now > 1e-6 && now > 6 * run / 12 && i * B - last > 2400) { res.push(i * B); last = i * B; } }
      run += e[i]; if (i >= 12) run -= e[i - 12];
    }
    return Int32Array.from(res);
  }
  return { Host, onsets };
})();
if (typeof registerProcessor === 'function') registerProcessor('eq-studio', class extends AudioWorkletProcessor {
  constructor(o) {
    super(); const send = m => this.port.postMessage(m);
    try { this.h = new EQDSP.Host(sampleRate, send, o.processorOptions.bytes); send({ t: 'ready' }); } catch (e) { send({ t: 'fail', e: String(e) }); }
    this.port.onmessage = e => this.h && this.h.msg(e.data);
  }
  process(i, o) { if (this.h) this.h.process(i[0] || [], o[0][0], o[0][1] || o[0][0], o[0][0].length); return true; }
});
