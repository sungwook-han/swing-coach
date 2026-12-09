// 골프 스윙 분석 로직 (화면과 분리된 순수 계산 부분)
// pts: 프레임별 33개 관절 [x픽셀, y픽셀, 신뢰도] 배열, 사람이 없으면 null
export const J = { NOSE: 0, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
  L_HIP: 23, R_HIP: 24, L_KN: 25, R_KN: 26, L_AN: 27, R_AN: 28 };
export const BONES = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];

const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const deg = r => r * 180 / Math.PI;

export function angle3(a, b, c) {
  const ba = [a[0] - b[0], a[1] - b[1]], bc = [c[0] - b[0], c[1] - b[1]];
  const cos = (ba[0] * bc[0] + ba[1] * bc[1]) / (Math.hypot(...ba) * Math.hypot(...bc) + 1e-9);
  return deg(Math.acos(Math.max(-1, Math.min(1, cos))));
}

// 사람을 못 찾은 프레임은 앞뒤 값으로 채우기
export function fillMissing(pts) {
  const ok = pts.map((p, i) => p ? i : -1).filter(i => i >= 0);
  if (!ok.length) throw new Error('영상에서 사람을 찾지 못했어요. 전신이 다 나오게 찍어 주세요.');
  return pts.map((p, i) => {
    if (p) return p;
    let a = -1, b = -1;
    for (const k of ok) { if (k < i) a = k; else { b = k; break; } }
    if (a < 0) return pts[b]; if (b < 0) return pts[a];
    const t = (i - a) / (b - a);
    return pts[a].map((q, j) => q.map((v, k) => v + (pts[b][j][k] - v) * t));
  });
}

function smooth(x, k = 5) {
  if (x.length < k) return x.slice();
  const h = k >> 1;
  return x.map((_, i) => {
    let s = 0;
    for (let d = -h; d <= h; d++) s += x[Math.min(x.length - 1, Math.max(0, i + d))];
    return s / k;
  });
}

// 무릎 사이 간격 (발목 사이 간격 대비 %) — 정면 영상에서 의미 있음
export function kneeGap(p) {
  return Math.abs(p[J.L_KN][0] - p[J.R_KN][0]) / Math.max(1, Math.abs(p[J.L_AN][0] - p[J.R_AN][0])) * 100;
}

export function frameMetrics(p, handed) {
  const lead = handed === 'right' ? [J.L_SH, J.L_EL, J.L_WR] : [J.R_SH, J.R_EL, J.R_WR];
  const sh = mid(p[J.L_SH], p[J.R_SH]), hip = mid(p[J.L_HIP], p[J.R_HIP]);
  return {
    spine: deg(Math.atan2(Math.abs(sh[0] - hip[0]), Math.abs(sh[1] - hip[1]))),
    leadArm: angle3(p[lead[0]], p[lead[1]], p[lead[2]]),
    knee: (angle3(p[J.L_HIP], p[J.L_KN], p[J.L_AN]) + angle3(p[J.R_HIP], p[J.R_KN], p[J.R_AN])) / 2,
    shW: dist(p[J.L_SH], p[J.R_SH]), sh, hip, nose: p[J.NOSE], hands: mid(p[J.L_WR], p[J.R_WR]),
  };
}

// 손 높이로 어드레스 / 백스윙 탑 / 임팩트 찾기 (화면 y는 위로 갈수록 작아짐)
export function findPhases(pts) {
  const n = pts.length;
  const rawY = pts.map(p => (p[J.L_WR][1] + p[J.R_WR][1]) / 2);
  const handsY = smooth(rawY);
  const shY = smooth(pts.map(p => (p[J.L_SH][1] + p[J.R_SH][1]) / 2));
  const shWs = pts.map(p => dist(p[J.L_SH], p[J.R_SH])).sort((a, b) => a - b);
  const shW = shWs[n >> 1];
  let start = handsY.findIndex((y, i) => y < shY[i]);
  if (start < 0) throw new Error('손이 어깨 위로 올라가는 장면이 없어요. 풀스윙 영상인지 확인해 주세요.');
  let end = start;
  while (end + 1 < n && handsY[end + 1] < shY[end + 1]) end++;
  let top = start;
  for (let i = start; i <= end; i++) if (rawY[i] < rawY[top]) top = i;

  let low = -Infinity;
  for (let i = 0; i <= top; i++) low = Math.max(low, handsY[i]);
  const tol = 0.06 * shW;
  let address = 0;
  for (let i = 0; i < top; i++) if (handsY[i] >= low - tol) address = i;

  let searchEnd = n;
  for (let i = end + 1; i < n; i++) if (handsY[i] < shY[i]) { searchEnd = i; break; }
  if (searchEnd <= top + 1) searchEnd = n;
  let impact = top;
  for (let i = top; i < searchEnd; i++) if (rawY[i] > rawY[impact]) impact = i;
  if (impact <= top) throw new Error('임팩트 장면을 못 찾았어요. 스윙이 끝까지 찍혔는지 확인해 주세요.');
  return { address, top, impact };
}

export function evaluate(pts, fps, view, handed, ph) {
  const m = pts.map(p => frameMetrics(p, handed));
  const A = m[ph.address], T = m[ph.top], I = m[ph.impact], sw = A.shW;
  let headMax = 0;
  for (let k = ph.address; k <= ph.impact; k++) headMax = Math.max(headMax, dist(m[k].nose, A.nose) / sw * 100);
  const backT = (ph.top - ph.address) / fps, downT = (ph.impact - ph.top) / fps;
  const r = {
    backT, downT, tempo: downT > 0 ? backT / downT : NaN,
    headMax, headUp: (A.nose[1] - I.nose[1]) / sw * 100,
    leadArmTop: T.leadArm, kneeAddr: A.knee, spineAddr: A.spine, spineImp: I.spine,
  };
  if (view === 'front') {
    r.hipSway = Math.abs(T.hip[0] - A.hip[0]) / sw * 100;
    r.shTurn = deg(Math.acos(Math.max(0, Math.min(1, T.shW / sw))));
    r.kneeGapAddr = kneeGap(pts[ph.address]); r.kneeGapTop = kneeGap(pts[ph.top]); r.kneeGapImp = kneeGap(pts[ph.impact]);
  }
  return r;
}

// 결과를 화면에 보여줄 항목들로 정리. ok: true(좋음) / false(고칠 점)
export function makeItems(r, view, handed) {
  const lead = handed === 'right' ? '왼팔' : '오른팔';
  const trailKnee = handed === 'right' ? '오른쪽' : '왼쪽';
  const items = [];
  const t = r.tempo;
  items.push({ title: '템포', value: `${t.toFixed(1)} : 1`,
    sub: `백스윙 ${r.backT.toFixed(2)}초 · 다운스윙 ${r.downT.toFixed(2)}초`,
    ok: t >= 2.5 && t <= 3.5,
    tip: t >= 2.5 && t <= 3.5 ? '프로 평균(약 3:1)에 가까운 좋은 템포예요.'
      : t < 2.5 ? '백스윙이 급해요. 천천히, 끝까지 올린 뒤 내려오세요.'
      : '백스윙이 너무 느려요. 리듬을 일정하게 가져가 보세요.' });
  const headOk = r.headMax <= 25 && r.headUp <= 10;
  items.push({ title: '머리 고정', value: `${Math.round(r.headMax)}%`, sub: '스윙 중 머리 최대 이동 (어깨너비 대비)',
    ok: headOk,
    tip: r.headUp > 10 ? `임팩트 때 머리가 들려요(헤드업). 탑핑의 원인이 될 수 있어요. 공 뒤쪽을 끝까지 보세요.`
      : r.headMax > 25 ? '머리가 많이 움직여요. 노란 원 안에 머리가 머물게 해보세요.'
      : '머리가 노란 원 안에서 잘 고정돼 있어요.' });
  items.push({ title: `탑에서 ${lead}`, value: `${Math.round(r.leadArmTop)}°`, sub: '팔꿈치 각도 (180°가 쭉 편 상태)',
    ok: r.leadArmTop >= 155,
    tip: r.leadArmTop >= 155 ? '팔이 잘 펴져서 스윙 아크가 커요.' : '팔이 많이 굽어요. 아크가 작아져서 비거리가 줄 수 있어요.' });
  const k = r.kneeAddr;
  items.push({ title: '어드레스 무릎', value: `${Math.round(k)}°`, sub: '무릎 굽힘 각도',
    ok: k >= 145 && k <= 170,
    tip: k > 170 ? '무릎이 너무 펴져 있어요. 살짝 굽혀서 하체를 안정시키세요.'
      : k < 145 ? '무릎이 너무 많이 굽었어요. 앉은 자세가 되지 않게 해보세요.' : '적당히 굽혀져 있어요.' });
  if (view === 'side') {
    const d = r.spineAddr - r.spineImp;
    items.push({ title: '척추 각도 유지', value: `${Math.round(r.spineAddr)}° → ${Math.round(r.spineImp)}°`,
      sub: '어드레스 → 임팩트 (수직선 기준 숙인 각도)', ok: Math.abs(d) <= 6,
      tip: Math.abs(d) <= 6 ? '숙인 각도가 잘 유지되고 있어요.'
        : d > 6 ? `임팩트 때 상체가 ${Math.round(d)}° 일어나요(얼리 익스텐션). 엉덩이 위치를 지켜 보세요.`
        : '임팩트 때 상체가 더 숙여져요. 어드레스 자세를 유지해 보세요.' });
  } else {
    items.push({ title: '골반 스웨이', value: `${Math.round(r.hipSway)}%`, sub: '백스윙 때 골반 좌우 이동 (어깨너비 대비)',
      ok: r.hipSway <= 15,
      tip: r.hipSway <= 15 ? '골반이 제자리에서 잘 돌고 있어요.' : `골반이 옆으로 밀려요. ${trailKnee} 무릎으로 버틴다는 느낌으로 해보세요.` });
    items.push({ title: '어깨 회전', value: `약 ${Math.round(r.shTurn)}°`, sub: '정면 영상에서 추정한 참고값',
      ok: r.shTurn >= 60,
      tip: r.shTurn >= 60 ? '어깨가 충분히 돌아가고 있어요.' : '회전이 부족해 보여요. 등이 타깃을 향할 때까지 돌려 보세요.' });
  }
  return items;
}
