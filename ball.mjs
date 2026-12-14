// 공 자동 추적 (외부 라이브러리 없이 직접 구현한 고전 영상처리)
// 1) 어드레스 장면에서 발 근처의 작고 밝고 동그란 점(공)을 찾고
// 2) 임팩트 뒤 장면들에서 "앞뒤 장면과 모두 다른" 작은 점(움직이는 물체)을 후보로 모은 뒤
// 3) 출발점에서 시작하는 포물선에 가장 많이 맞는 후보들을 RANSAC으로 골라 공의 궤적으로 삼음

// RGBA → 밝기(0~255)
export function gray(rgba, w, h) {
  const g = new Uint8Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  return g;
}

// 두 밝기 영상이 거의 같은지 (30fps 영상을 60fps로 읽을 때 생기는 중복 장면 거르기)
export function sameFrame(a, b) {
  // 크게 바뀐 픽셀이 거의 없으면 같은 장면 (작은 공 하나만 움직여도 다른 장면으로 봄)
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24 && ++n > 3) return false;
  return true;
}

// 몸·팔·다리를 굵은 선으로 칠한 가림막 (1 = 무시할 곳). pts는 이미 이 영상 좌표로 변환된 33개 관절
const LIMBS = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 31], [28, 32], [15, 19], [16, 20]];
export function bodyMask(w, h, pts, torso) {
  const m = new Uint8Array(w * h), r = Math.max(4, torso * 0.22);
  const disk = (cx, cy, rr) => {
    const x0 = Math.max(0, Math.floor(cx - rr)), x1 = Math.min(w - 1, Math.ceil(cx + rr));
    const y0 = Math.max(0, Math.floor(cy - rr)), y1 = Math.min(h - 1, Math.ceil(cy + rr));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= rr * rr) m[y * w + x] = 1;
  };
  for (const [a, b] of LIMBS) {
    const A = pts[a], B = pts[b]; if (!A || !B) continue;
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.max(1, Math.ceil(L / (r * 0.6)));
    for (let i = 0; i <= n; i++) disk(A[0] + (B[0] - A[0]) * i / n, A[1] + (B[1] - A[1]) * i / n, r);
  }
  // 몸통 채우기 + 머리
  const sh = [(pts[11][0] + pts[12][0]) / 2, (pts[11][1] + pts[12][1]) / 2], hp = [(pts[23][0] + pts[24][0]) / 2, (pts[23][1] + pts[24][1]) / 2];
  for (let i = 0; i <= 8; i++) disk(sh[0] + (hp[0] - sh[0]) * i / 8, sh[1] + (hp[1] - sh[1]) * i / 8, torso * 0.45);
  disk(pts[0][0], pts[0][1], torso * 0.38);
  return m;
}

// 이진 영상에서 붙어 있는 덩어리 찾기 (4방향 연결)
function blobs(bin, w, h, x0, y0, x1, y1, maxArea) {
  const seen = new Uint8Array(w * h), out = [], stack = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * w + x; if (!bin[i] || seen[i]) continue;
    let area = 0, sx = 0, sy = 0, bx0 = x, bx1 = x, by0 = y, by1 = y, big = false;
    stack.push(i); seen[i] = 1;
    while (stack.length) {
      const k = stack.pop(), kx = k % w, ky = (k - kx) / w;
      area++; sx += kx; sy += ky;
      if (kx < bx0) bx0 = kx; if (kx > bx1) bx1 = kx; if (ky < by0) by0 = ky; if (ky > by1) by1 = ky;
      if (area > maxArea) big = true;
      for (const n of [k - 1, k + 1, k - w, k + w]) {
        const nx = n % w, ny = (n - nx) / w;
        if (n < 0 || n >= w * h || Math.abs(nx - kx) > 1 || nx < x0 || nx > x1 || ny < y0 || ny > y1) continue;
        if (bin[n] && !seen[n]) { seen[n] = 1; stack.push(n); }
      }
    }
    if (!big) out.push({ x: sx / area, y: sy / area, a: area, bw: bx1 - bx0 + 1, bh: by1 - by0 + 1 });
  }
  return out;
}

// 어드레스 장면에서 공 찾기. roi = [x0,y0,x1,y1], d = 예상 공 지름(px), expect = 있을 법한 위치
export function findBall(rgba, w, h, roi, d, expect) {
  const [x0, y0, x1, y1] = roi.map((v, i) => Math.round(Math.max(0, Math.min(i % 2 ? h - 1 : w - 1, v))));
  // 주변보다 밝고 색이 거의 없는(흰색) 픽셀
  let sum = 0, cnt = 0;
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { const j = (y * w + x) * 4; sum += rgba[j] + rgba[j + 1] + rgba[j + 2]; cnt++; }
  const meanL = sum / cnt / 3;
  const bin = new Uint8Array(w * h);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const j = (y * w + x) * 4, r = rgba[j], g = rgba[j + 1], b = rgba[j + 2];
    const L = (r + g + b) / 3, sat = Math.max(r, g, b) - Math.min(r, g, b);
    if (L > Math.max(meanL + 30, 120) && sat < 70) bin[y * w + x] = 1;
  }
  const maxA = Math.max(12, (d * 2.2) ** 2);
  let best = null;
  for (const b of blobs(bin, w, h, x0, y0, x1, y1, maxA)) {
    const dd = Math.sqrt(4 * b.a / Math.PI);
    if (dd < d * 0.35 || dd > d * 2.2) continue;
    const asp = Math.max(b.bw, b.bh) / Math.max(1, Math.min(b.bw, b.bh)); if (asp > 1.8) continue;
    const fill = b.a / (b.bw * b.bh); if (fill < 0.45) continue;
    const sizeFit = 1 - Math.min(1, Math.abs(Math.log(dd / d)));
    const near = expect ? Math.hypot(b.x - expect[0], b.y - expect[1]) / Math.max(1, x1 - x0) : 0;
    const score = fill + sizeFit - near * 1.5;
    if (!best || score > best.score) best = { x: b.x, y: b.y, d: dd, score };
  }
  return best;
}

// 공 자리의 작은 조각이 처음 모습과 얼마나 달라졌는지 (공이 떠났는지 판단)
export function patchDiff(gA, gB, w, h, cx, cy, r) {
  let s = 0, n = 0;
  for (let y = Math.max(0, Math.round(cy - r)); y <= Math.min(h - 1, Math.round(cy + r)); y++)
    for (let x = Math.max(0, Math.round(cx - r)); x <= Math.min(w - 1, Math.round(cx + r)); x++) { s += Math.abs(gA[y * w + x] - gB[y * w + x]); n++; }
  return n ? s / n : 0;
}

// 손떨림이 있을 때: A의 (ax,ay) 조각과 B의 (bx,by) 조각 비교
export function patchDiff2(gA, gB, w, h, ax, ay, bx, by, r) {
  let s = 0, n = 0; const R = Math.round(r), dx = Math.round(bx - ax), dy = Math.round(by - ay);
  for (let y = Math.round(ay) - R; y <= Math.round(ay) + R; y++) for (let x = Math.round(ax) - R; x <= Math.round(ax) + R; x++) {
    const x2 = x + dx, y2 = y + dy;
    if (x < 0 || y < 0 || x >= w || y >= h || x2 < 0 || y2 < 0 || x2 >= w || y2 >= h) continue;
    s += Math.abs(gA[y * w + x] - gB[y2 * w + x2]); n++;
  }
  return n ? s / n : 0;
}

// 공이 아직 그 근처에 있는지: A의 공 조각을 B의 (bx,by) 주변 ±search px에서 찾아 가장 잘 맞는 차이 (작으면 아직 있음)
export function patchMatch(gA, gB, w, h, ax, ay, bx, by, r, search = 4) {
  let best = Infinity;
  for (let oy = -search; oy <= search; oy++) for (let ox = -search; ox <= search; ox++) {
    const v = patchDiff2(gA, gB, w, h, ax, ay, bx + ox, by + oy, r);
    if (v < best) best = v;
  }
  return best;
}

// 공이 아직 그 자리에 있는지: 공만큼 밝은 점이 근처(±search px)에 남아 있는지로 판단
// (조각을 픽셀 단위로 비교하면 손떨림으로 반 픽셀만 어긋나도 차이가 크게 나와서, 밝기로 봄)
const diskMean = (g, w, h, cx, cy, r) => {
  let s = 0, n = 0; const R = Math.max(1, r), r2 = R * R;
  for (let y = Math.floor(cy - R); y <= Math.ceil(cy + R); y++) for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
    if (x < 0 || y < 0 || x >= w || y >= h || (x - cx) ** 2 + (y - cy) ** 2 > r2) continue; s += g[y * w + x]; n++;
  }
  return n ? s / n : 0;
};
const ringMean = (g, w, h, cx, cy, r1, r2) => {
  let s = 0, n = 0;
  for (let y = Math.floor(cy - r2); y <= Math.ceil(cy + r2); y++) for (let x = Math.floor(cx - r2); x <= Math.ceil(cx + r2); x++) {
    const q = (x - cx) ** 2 + (y - cy) ** 2; if (x < 0 || y < 0 || x >= w || y >= h || q < r1 * r1 || q > r2 * r2) continue; s += g[y * w + x]; n++;
  }
  return n ? s / n : 0;
};
// 반환값: 1이면 처음처럼 공이 있음, 0에 가까우면 공이 사라짐
export function ballPresence(gA, gB, w, h, ax, ay, bx, by, d, search) {
  const rin = Math.max(1, d * 0.3);
  const ballA = diskMean(gA, w, h, ax, ay, rin), bgA = ringMean(gA, w, h, ax, ay, d * 1.2, d * 2);
  const bgB = ringMean(gB, w, h, bx, by, d * 1.2, d * 2);
  let peak = -Infinity;
  for (let oy = -search; oy <= search; oy++) for (let ox = -search; ox <= search; ox++) peak = Math.max(peak, diskMean(gB, w, h, bx + ox, by + oy, rin));
  const c = ballA - bgA; if (Math.abs(c) < 10) return 1;   // 공이 주변과 구분이 안 되면 판단 보류
  return (peak - bgB) / c;
}

// 움직이는 작은 점 후보: 앞 장면과도, 뒤 장면과도 다른 곳 (3장면 차이 → 지나간 자리의 잔상 제거)
export function candidates(gPrev, gCur, gNext, w, h, mask, d) {
  // 잡음 크기에 맞춰 문턱값 자동 조절
  const samp = [];
  for (let i = 0; i < gCur.length; i += 131) samp.push(Math.abs(gCur[i] - gPrev[i]));
  samp.sort((a, b) => a - b);
  const thr = Math.max(14, samp[Math.floor(samp.length * 0.5)] * 4 + 6);
  const bin = new Uint8Array(w * h);
  for (let i = 0; i < bin.length; i++) {
    if (mask && mask[i]) continue;
    const a = Math.abs(gCur[i] - gPrev[i]), b = Math.abs(gCur[i] - gNext[i]);
    if (a > thr && b > thr) bin[i] = 1;
  }
  const maxA = Math.max(20, d * d * 10);   // 빠르게 날아가면 길쭉하게 번져 보임
  return blobs(bin, w, h, 0, 0, w - 1, h - 1, maxA).filter(b => b.a >= 1).map(b => ({ x: b.x, y: b.y, a: b.a }));
}

// 출발점(x0,y0,t0)에서 시작하는 포물선 x = x0 + vx·t + ax·t², y = y0 + vy·t + ay·t²
export function modelAt(m, t) { const dt = t - m.t0; return [m.x0 + m.vx * dt + m.ax * dt * dt, m.y0 + m.vy * dt + m.ay * dt * dt]; }

function solve2(d1, p1, d2, p2) {   // v·d + a·d² = p 두 식으로 v, a 구하기
  const det = d1 * d2 * d2 - d2 * d1 * d1; if (Math.abs(det) < 1e-9) return null;
  return [(p1 * d2 * d2 - p2 * d1 * d1) / det, (d1 * p2 - d2 * p1) / det];
}
function lsq(pairs) {   // 최소제곱: p = v·d + a·d²
  let s11 = 0, s12 = 0, s22 = 0, b1 = 0, b2 = 0;
  for (const [d, p] of pairs) { const d2 = d * d; s11 += d2; s12 += d2 * d; s22 += d2 * d2; b1 += d * p; b2 += d2 * p; }
  const det = s11 * s22 - s12 * s12; if (Math.abs(det) < 1e-12) return null;
  return [(b1 * s22 - b2 * s12) / det, (s11 * b2 - s12 * b1) / det];
}

// 출발 시각을 조금씩 바꿔 가며 가장 잘 맞는 궤적 고르기 (공이 정확히 언제 떠났는지는 장면 사이일 수 있음)
export function track(start, frames, d, opt = {}) {
  const dt = opt.frameDt || 1 / 60; let best = null;
  for (const off of [-1, -0.75, -0.5, -0.25, 0]) {
    const r = ransac({ ...start, t: start.t + off * dt }, frames, d, { ...opt, iters: opt.iters || 700 });
    if (!r) continue;
    const err = r.points.reduce((s, p) => s + p.e, 0) / r.points.length;
    if (!best || r.points.length > best.points.length + 1 || (Math.abs(r.points.length - best.points.length) <= 1 && err < best.err)) best = { ...r, err };
  }
  return best;
}

// frames: [{t, c:[{x,y}]}] (임팩트 이후, 시간순). start: {x, y, t}. d: 공 지름
export function ransac(start, frames, d, opt = {}) {
  const iters = opt.iters || 1500, minPts = opt.minPts || 4, minSpeed = opt.minSpeed || d * 8;
  const pool = [];
  frames.forEach((f, fi) => f.c.forEach(c => pool.push({ fi, t: f.t, x: c.x, y: c.y })));
  if (pool.length < 2) return null;
  const W = opt.w || 4000, H = opt.h || 4000;
  const early = pool.filter(p => p.t - start.t < (opt.earlyWin || 0.12));
  let best = null;
  const evalModel = m => {
    const used = [];
    let miss = 0;
    for (let fi = 0; fi < frames.length; fi++) {
      const f = frames[fi], dt = f.t - start.t; if (dt <= 0) continue;
      const [px, py] = modelAt(m, f.t);
      if (px < -W * 0.3 || px > W * 1.3 || py < -H * 0.3 || py > H * 1.3) break;   // 화면 밖으로 한참 나가면 그만
      const sp = Math.hypot(m.vx + 2 * m.ax * dt, m.vy + 2 * m.ay * dt);
      const tol = Math.max(5, d * 1.2) + sp * 0.006;
      let bc = null, bd = tol;
      for (const c of f.c) { const e = Math.hypot(c.x - px, c.y - py); if (e < bd) { bd = e; bc = c; } }
      if (bc) { used.push({ t: f.t, x: bc.x, y: bc.y, e: bd }); miss = 0; }
      else if (used.length && ++miss > 6) break;   // 오래 안 보이면 끝 (화면 밖으로 나감)
    }
    return used;
  };
  for (let it = 0; it < iters; it++) {
    const p1 = (early.length && Math.random() < 0.7) ? early[(Math.random() * early.length) | 0] : pool[(Math.random() * pool.length) | 0];
    const p2 = pool[(Math.random() * pool.length) | 0];
    if (p1.fi === p2.fi) continue;
    const [a, b] = p1.t < p2.t ? [p1, p2] : [p2, p1];
    const d1 = a.t - start.t, d2 = b.t - start.t; if (d1 <= 0 || d2 <= 0) continue;
    const sx = solve2(d1, a.x - start.x, d2, b.x - start.x), sy = solve2(d1, a.y - start.y, d2, b.y - start.y);
    if (!sx || !sy) continue;
    const m = { x0: start.x, y0: start.y, t0: start.t, vx: sx[0], ax: sx[1], vy: sy[0], ay: sy[1] };
    // 공답지 않은 움직임 거르기: 위로 출발해야 하고, 충분히 빨라야 함
    if (m.vy > -minSpeed * 0.5 || Math.hypot(m.vx, m.vy) < minSpeed) continue;
    const used = evalModel(m);
    if (used.length < minPts) continue;
    // 처음 몇 장면 안에 공이 보여야 함
    if (used[0].t - start.t > (opt.firstWin || 0.12)) continue;
    const err = used.reduce((s, u) => s + u.e, 0);
    if (!best || used.length > best.used.length || (used.length === best.used.length && err < best.err)) best = { m, used, err };
  }
  if (!best) return null;
  // 공은 실제로 멀리 날아가야 함 (제자리 흔들림·잡음 거르기)
  { const u = best.used, f = u[0], l = u[u.length - 1]; if (Math.hypot(l.x - start.x, l.y - start.y) < d * 10 || Math.hypot(l.x - f.x, l.y - f.y) < d * 6) return null; }
  // 찾은 점들로 다시 정밀하게 맞추기 (2번)
  let m = best.m, used = best.used;
  for (let k = 0; k < 2; k++) {
    const fx = lsq(used.map(u => [u.t - start.t, u.x - start.x])), fy = lsq(used.map(u => [u.t - start.t, u.y - start.y]));
    if (!fx || !fy) break;
    m = { ...m, vx: fx[0], ax: fx[1], vy: fy[0], ay: fy[1] };
    const u2 = evalModel(m); if (u2.length >= used.length) used = u2; else break;
  }
  return { model: m, points: used, tEnd: used[used.length - 1].t };
}
