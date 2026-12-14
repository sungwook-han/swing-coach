// 손떨림 보정 (외부 라이브러리 없이 직접 구현)
// 사람이 아닌 배경(하늘·잔디·나무)이 두 장면 사이에 얼마나 밀렸는지 찾아서, 그만큼 되돌려 비교한다.
// 회전·확대는 무시하고 위아래·좌우 이동만 보정 (손으로 들고 찍을 때 대부분의 흔들림)

function down2(g, w, h, mask) {
  const W = w >> 1, H = h >> 1, o = new Uint8Array(W * H), m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const r = (y * 2) * w + x * 2;
    o[y * W + x] = (g[r] + g[r + 1] + g[r + w] + g[r + w + 1]) >> 2;
    if (mask) m[y * W + x] = mask[r] | mask[r + 1] | mask[r + w] | mask[r + w + 1];
  }
  return { g: o, m, w: W, h: H };
}

// 무늬가 있는 곳(밝기 변화가 큰 곳)만 골라 비교 지점으로 삼음. 하늘처럼 밋밋한 곳은 어느 쪽으로 밀어도 비슷해서 방해만 됨
function texturePoints(g, w, h, mask, margin, maxN) {
  // 화면을 칸으로 나눠 칸마다 무늬가 가장 강한 점 하나씩 → 한쪽(예: 움직이는 클럽)에 몰리지 않게 골고루
  const cs = Math.max(3, Math.round(Math.sqrt((w * h) / maxN)));
  const out = [];
  for (let cy = margin; cy < h - margin; cy += cs) for (let cx = margin; cx < w - margin; cx += cs) {
    let bi = -1, bg = 4;
    for (let y = cy; y < Math.min(h - margin, cy + cs); y++) for (let x = cx; x < Math.min(w - margin, cx + cs); x++) {
      const i = y * w + x; if (mask && mask[i]) continue;
      const gv = Math.abs(g[i + 1] - g[i - 1]) + Math.abs(g[i + w] - g[i - w]);
      if (gv > bg) { bg = gv; bi = i; }
    }
    if (bi >= 0) out.push(bi);
  }
  return Int32Array.from(out);
}

// a → b 사이 화면 이동량 [dx, dy] (b의 내용이 a보다 dx, dy만큼 밀림: b(x,y) ≈ a(x-dx, y-dy))
// mask: 1인 곳(사람)은 계산에서 뺌. maxShift: hint 주변에서 찾을 최대 이동(px)
// lam: 직전 값(hint)에서 멀어질수록 주는 벌점 (흔들림은 갑자기 크게 튀지 않음 → 한 장면이 잘못 맞춰져도 덜 튐)
export function estimateShift(a, b, w, h, mask, maxShift = 40, hint = [0, 0], lam = 0) {
  const sadAt = (G1, G2, W, H, pts, dx, dy) => {
    let s = 0, n = 0;
    for (let k = 0; k < pts.length; k++) {
      const i = pts[k], x = i % W, y = (i - x) / W, x2 = x + dx, y2 = y + dy;
      if (x2 < 0 || y2 < 0 || x2 >= W || y2 >= H) continue;
      s += Math.min(40, Math.abs(G1[i] - G2[y2 * W + x2])); n++;   // 한 점이 너무 크게 다르면(움직이는 물체) 영향 제한
    }
    return n > 30 ? s / n : Infinity;
  };
  // 1) 절반 크기에서 넓게 찾기
  const A = down2(a, w, h, mask), B = down2(b, w, h, null);
  const R = Math.ceil(maxShift / 2), hx = Math.round(hint[0] / 2), hy = Math.round(hint[1] / 2);
  const pc = texturePoints(A.g, A.w, A.h, A.m, 2, 3000);
  let best = [hx, hy], bestS = Infinity;
  for (let dy = hy - R; dy <= hy + R; dy++) for (let dx = hx - R; dx <= hx + R; dx++) {
    const s = sadAt(A.g, B.g, A.w, A.h, pc, dx, dy) + lam * Math.hypot(dx * 2 - hint[0], dy * 2 - hint[1]);
    if (s < bestS) { bestS = s; best = [dx, dy]; }
  }
  // 2) 원래 크기에서 ±2px 다듬기
  const pf = texturePoints(a, w, h, mask, 2, 6000);
  let fx = best[0] * 2, fy = best[1] * 2, fS = Infinity; const S = new Map();
  for (let dy = fy - 2; dy <= fy + 2; dy++) for (let dx = fx - 2; dx <= fx + 2; dx++) {
    const s = sadAt(a, b, w, h, pf, dx, dy) + lam * Math.hypot(dx - hint[0], dy - hint[1]); S.set(dx + ',' + dy, s);
    if (s < fS) { fS = s; best = [dx, dy]; }
  }
  // 3) 소수점 단위 보정 (포물선 맞춤)
  const sub = (m1, c, p1) => { const den = m1 - 2 * c + p1; return isFinite(den) && den > 1e-6 ? Math.max(-0.5, Math.min(0.5, (m1 - p1) / (2 * den))) : 0; };
  const [bx, by] = best, at = (x, y) => S.get(x + ',' + y) ?? (sadAt(a, b, w, h, pf, x, y) + lam * Math.hypot(x - hint[0], y - hint[1]));
  return [bx + sub(at(bx - 1, by), fS, at(bx + 1, by)), by + sub(at(bx, by - 1), fS, at(bx, by + 1))];
}

// 영상을 (dx, dy)만큼 되돌려 놓기: out(x,y) = g(x+dx, y+dy) (소수점은 이웃 픽셀 섞기)
// 밖으로 나간 부분은 valid에 0으로 표시
export function shiftImage(g, w, h, dx, dy) {
  const out = new Uint8Array(w * h), valid = new Uint8Array(w * h);
  const ix = Math.floor(dx), iy = Math.floor(dy), fx = dx - ix, fy = dy - iy;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  for (let y = 0; y < h; y++) {
    const sy = y + iy; if (sy < 0 || sy + 1 >= h) continue;
    for (let x = 0; x < w; x++) {
      const sx = x + ix; if (sx < 0 || sx + 1 >= w) continue;
      const i = sy * w + sx;
      out[y * w + x] = g[i] * w00 + g[i + 1] * w10 + g[i + w] * w01 + g[i + w + 1] * w11 + 0.5;
      valid[y * w + x] = 1;
    }
  }
  return { g: out, valid };
}

// 사람 영역 가림막 (관절들을 감싸는 상자 + 여유)
export function personBox(w, h, pts, pad) {
  const m = new Uint8Array(w * h);
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of pts) { if (!p) continue; x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
  if (!isFinite(x0)) return m;
  x0 = Math.max(0, Math.floor(x0 - pad)); y0 = Math.max(0, Math.floor(y0 - pad * 1.6)); x1 = Math.min(w - 1, Math.ceil(x1 + pad)); y1 = Math.min(h - 1, Math.ceil(y1 + pad * 0.6));
  for (let y = y0; y <= y1; y++) m.fill(1, y * w + x0, y * w + x1 + 1);
  return m;
}

// 두 가림막 합치기
export function orMask(a, b) { const m = new Uint8Array(a.length); for (let i = 0; i < a.length; i++) m[i] = a[i] | b[i]; return m; }
