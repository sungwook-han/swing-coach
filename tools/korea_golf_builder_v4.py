#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
대한민국 골프장 무료 데이터 구축기 v4
v3 대비 수정:
  - 이름만이 아니라 '위치'로도 매칭 (CSV에 위도·경도 또는 좌표정보 X·Y가 있으면 사용)
    · 공식 좌표가 OSM 골프장 경계 안에 있으면 이름이 달라도 같은 곳으로 봄
    · 3km 이내 후보 중에서 이름 점수 + 거리 점수로 가장 맞는 곳 선택
    · 좌표가 없으면 이름만으로 매칭하되 기준을 더 엄격하게(0.8) + '확인 필요' 표시
  - 주소 칸 고르기: 도로명 주소 → 소재지(지번) 주소 → 기타 주소 순서
  - 이름 칸 고르기: 골프장명/사업장명/시설명/업소명/명칭/name 순서 (업태구분명 같은 칸은 제외)
  - 폐업·취소·말소된 골프장은 기본으로 제외 (--include-closed 로 포함 가능)
  - 같은 OSM 골프장에 공식 목록 여러 곳이 매칭되면 '중복 매칭' 경고
  - 점검표 만드는 속도 개선 (골프장별 객체 수를 미리 세어 둠)
  - '내 스윙 코치' 거리측정기에 바로 넣을 수 있는 가벼운 JSON(korea_golf_app.json) 생성
출처: © OpenStreetMap contributors (ODbL 1.0)

사용법:
  python korea_golf_builder_v4.py --courses-csv "전국골프장목록.csv"
  python korea_golf_builder_v4.py --courses-csv "목록.csv" --raw-json korea_golf_data_v4/osm_raw.json   # 다시 받지 않고 재사용
좌표정보(X·Y)가 위경도가 아닌 평면좌표(예: 지방행정 인허가 데이터의 EPSG:5174)라면
  pip install pyproj 후 --xy-crs 5174 처럼 좌표계를 알려 주면 변환해서 씀
"""
import argparse, csv, io, json, math, re, sys, time, unicodedata
from datetime import date
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from difflib import SequenceMatcher

SERVERS = [   # 공개 Overpass 서버들 (한 곳이 바쁘거나 안 되면 다음 곳)
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
]
QUERY = """
[out:json][timeout:300];
area["ISO3166-1"="KR"][admin_level=2]->.kr;
(
  nwr["leisure"="golf_course"](area.kr);
  nwr["golf"~"^(hole|fairway|green|bunker|tee|water_hazard|rough|pin|driving_range|cartpath|lateral_water_hazard|out_of_bounds)$"](area.kr);
);
out body geom;
"""
NAME_KEYS = ("name", "name:ko", "name:en", "official_name", "alt_name", "short_name")
GRID = 0.05            # 격자 크기(도, 약 5km)
NEAR_M = 3000          # 위치 매칭 후보 반경(m)
NAME_ONLY_MIN = 0.8    # 좌표 없이 이름만으로 매칭할 때 최소 점수
NAME_WITH_LOC_MIN = 0.5  # 3km 이내일 때 이름 최소 점수

# 한국 영역(대략) — 위경도인지 판단용
KR_LAT = (33.0, 39.0)
KR_LON = (124.0, 132.0)


def norm(s):
    s = unicodedata.normalize("NFKC", str(s or "")).lower()
    s = re.sub(r"[\s·ㆍ_\-()（）,，.&]+", "", s)
    for suffix in ("컨트리클럽", "골프클럽", "골프장", "골프앤리조트", "골프리조트",
                   "countryclub", "golfclub", "golfcourse", "cc", "gc"):
        if s.endswith(suffix):
            s = s[: -len(suffix)]
    return s


def name_score(a, b):
    a, b = norm(a), norm(b)
    if not a or not b:
        return 0.0
    if a == b:
        return 1.0
    return SequenceMatcher(None, a, b).ratio()


def haversine(a, b):
    """a, b = [경도, 위도]"""
    lon1, lat1 = a; lon2, lat2 = b
    r = 6371008.8
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def fetch_overpass():
    body = urlencode({"data": QUERY}).encode()
    last = None
    for server in SERVERS:
        for n in range(3):
            try:
                req = Request(server, data=body, headers={
                    "User-Agent": "KoreaGolfFreeDataBuilder/4.0 (OpenStreetMap research)",
                    "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8"})
                with urlopen(req, timeout=400) as r:
                    text = r.read().decode("utf-8")
                data = json.loads(text)   # 바쁠 때는 JSON 대신 안내 페이지가 와서 여기서 실패 → 재시도
                if "elements" not in data:
                    raise ValueError("elements 없음")
                print(f"   받음: {server} ({len(data['elements'])}개)")
                return data
            except Exception as e:
                last = e
                print(f"[Overpass 재시도 {n+1}/3] {server} {str(e)[:120]}")
                time.sleep(20 * (n + 1))
    raise RuntimeError(f"Overpass 요청 실패: {last}")


# ---------------- OSM 도형 다루기 ----------------
def way_coords(g):
    return [[p["lon"], p["lat"]] for p in (g or []) if p and "lon" in p and "lat" in p]


def all_points(el):
    if el["type"] == "node":
        return [[el["lon"], el["lat"]]]
    if el["type"] == "way":
        return way_coords(el.get("geometry"))
    pts = []
    for m in el.get("members", []):
        if m.get("type") == "node" and "lon" in m:
            pts.append([m["lon"], m["lat"]])
        else:
            pts += way_coords(m.get("geometry"))
    return pts


def center(el):
    c = all_points(el)
    if not c:
        return None
    return [sum(p[0] for p in c) / len(c), sum(p[1] for p in c) / len(c)]


def geom_for(el):
    if el["type"] == "node":
        return {"type": "Point", "coordinates": [el["lon"], el["lat"]]}
    if el["type"] == "way":
        c = way_coords(el.get("geometry"))
        if not c:
            return None
        if len(c) >= 4 and c[0] == c[-1]:
            return {"type": "Polygon", "coordinates": [c]}
        return {"type": "LineString", "coordinates": c}
    lines = [way_coords(m.get("geometry")) for m in el.get("members", []) if m.get("type") == "way"]
    lines = [l for l in lines if len(l) >= 2]
    return {"type": "MultiLineString", "coordinates": lines} if lines else None


def rings_of(el):
    """경계 판정용 닫힌 링 목록"""
    if el["type"] == "way":
        c = way_coords(el.get("geometry"))
        return [c] if len(c) >= 4 and c[0] == c[-1] else []
    out = []
    for m in el.get("members", []):
        if m.get("type") == "way" and m.get("role") in ("outer", ""):
            c = way_coords(m.get("geometry"))
            if len(c) >= 4 and c[0] == c[-1]:
                out.append(c)
    return out


def in_ring(p, ring):
    x, y = p; inside = False
    for i in range(len(ring) - 1):
        x1, y1 = ring[i]; x2, y2 = ring[i + 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def inside_course(p, b):
    x0, y0, x1, y1 = b["bbox"]
    if not (x0 <= p[0] <= x1 and y0 <= p[1] <= y1):
        return False
    return (not b["rings"]) or any(in_ring(p, r) for r in b["rings"])


# ---------------- 공식 목록 CSV ----------------
def decode_csv(path):
    raw = Path(path).read_bytes()
    for enc in ("utf-8-sig", "cp949", "euc-kr"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def pick_key(keys, prefer, exclude=()):
    """prefer 순서대로, 칸 이름에 그 단어가 들어간 첫 칸"""
    for p in prefer:
        for k in keys:
            kl = (k or "").lower()
            if p in kl and not any(e in kl for e in exclude):
                return k
    return None


def to_float(v):
    try:
        return float(str(v).replace(",", "").strip())
    except (TypeError, ValueError):
        return None


def make_xy_converter(crs):
    if not crs:
        return None
    try:
        from pyproj import Transformer
    except ImportError:
        print(f"[알림] --xy-crs {crs} 를 쓰려면 'pip install pyproj' 가 필요해요. 평면좌표는 무시할게요.")
        return None
    t = Transformer.from_crs(f"EPSG:{crs}", "EPSG:4326", always_xy=True)
    return lambda x, y: t.transform(x, y)


def read_courses(path, include_closed, xy_conv):
    rows, skipped = [], 0
    if not path:
        return rows, skipped, {}
    text = decode_csv(path)
    try:
        dialect = csv.Sniffer().sniff(text[:4096], delimiters=",;\t")
    except csv.Error:
        dialect = csv.excel
    reader = csv.DictReader(io.StringIO(text, newline=""), dialect=dialect)
    keys = [k for k in (reader.fieldnames or []) if k]
    k_name = pick_key(keys, ("골프장명", "사업장명", "시설명", "업소명", "명칭", "이름", "name"), exclude=("구분", "업태", "상태", "지역", "시군", "시도", "사업자"))
    k_road = pick_key(keys, ("도로명",), exclude=("우편",))
    k_jibun = pick_key(keys, ("소재지", "지번"), exclude=("우편", "면적", "전화"))
    k_addr = pick_key(keys, ("주소", "address"), exclude=("우편", "전화"))
    k_status = pick_key(keys, ("영업상태명", "상세영업상태명", "영업상태"), exclude=("행정구역",))
    k_lat = pick_key(keys, ("위도", "latitude", "lat"))
    k_lon = pick_key(keys, ("경도", "longitude", "lon", "lng"))
    k_x = pick_key(keys, ("좌표정보(x)", "좌표정보x", "x좌표", "좌표x"))
    k_y = pick_key(keys, ("좌표정보(y)", "좌표정보y", "y좌표", "좌표y"))
    k_holes = pick_key(keys, ("홀수", "홀"), exclude=("홀딩",))
    k_region = pick_key(keys, ("시도명", "지역"), exclude=("코드",))
    used = {"이름": k_name, "홀수": k_holes, "지역": k_region, "도로명주소": k_road, "지번주소": k_jibun, "기타주소": k_addr,
            "영업상태": k_status, "위도": k_lat, "경도": k_lon, "X": k_x, "Y": k_y}
    for r in reader:
        name = (r.get(k_name) or "").strip() if k_name else ""
        if not name:
            vals = [v for v in r.values() if v and len(str(v)) < 80]
            name = str(vals[0]).strip() if vals else ""
        if not name:
            continue
        status = (r.get(k_status) or "").strip() if k_status else ""
        if not include_closed and any(w in status for w in ("폐업", "취소", "말소", "말소/취소")):
            skipped += 1
            continue
        addr = next(((r.get(k) or "").strip() for k in (k_road, k_jibun, k_addr) if k and (r.get(k) or "").strip()), "")
        lonlat = None
        lat, lon = to_float(r.get(k_lat)) if k_lat else None, to_float(r.get(k_lon)) if k_lon else None
        if lat is not None and lon is not None:
            if KR_LAT[0] <= lon <= KR_LAT[1] and KR_LON[0] <= lat <= KR_LON[1]:
                lat, lon = lon, lat   # 위도·경도 칸이 뒤바뀐 경우
            if KR_LAT[0] <= lat <= KR_LAT[1] and KR_LON[0] <= lon <= KR_LON[1]:
                lonlat = [lon, lat]
        if lonlat is None and k_x and k_y:
            x, y = to_float(r.get(k_x)), to_float(r.get(k_y))
            if x is not None and y is not None:
                if KR_LON[0] <= x <= KR_LON[1] and KR_LAT[0] <= y <= KR_LAT[1]:
                    lonlat = [x, y]          # 이미 경도·위도
                elif xy_conv:
                    try:
                        lo, la = xy_conv(x, y)
                        if KR_LAT[0] <= la <= KR_LAT[1] and KR_LON[0] <= lo <= KR_LON[1]:
                            lonlat = [lo, la]
                    except Exception:
                        pass
        holes = to_float(r.get(k_holes)) if k_holes else None
        region = (r.get(k_region) or "").strip() if k_region else ""
        if region and addr and not addr.startswith(region[:2]):
            addr = f"{region} {addr}"   # 소재지에 시도가 빠져 있으면 붙여 줌
        rows.append({"official_name": name, "address": addr, "status": status, "lonlat": lonlat,
                     "holes": int(holes) if holes else "",
                     "source_row": json.dumps(r, ensure_ascii=False)})
    return rows, skipped, used


# ---------------- 메인 ----------------
def main():
    ap = argparse.ArgumentParser(description="대한민국 골프장 무료 데이터 구축기 v4 (OpenStreetMap)")
    ap.add_argument("--courses-csv", help="공공데이터포털/지자체 골프장 목록 CSV 경로")
    ap.add_argument("--out", default="korea_golf_data_v4", help="출력 폴더")
    ap.add_argument("--raw-json", help="이미 받은 osm_raw.json 재사용(다시 다운로드 안 함)")
    ap.add_argument("--include-closed", action="store_true", help="폐업·취소된 골프장도 목록에 포함")
    ap.add_argument("--xy-crs", help="CSV의 좌표정보 X·Y 좌표계 EPSG 번호 (예: 5174). pyproj 필요")
    args = ap.parse_args()
    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)

    if args.raw_json:
        print("1/5 기존 OSM 파일 사용...")
        raw = json.loads(Path(args.raw_json).read_text(encoding="utf-8"))
    else:
        print("1/5 OSM 한국 데이터 요청 중... (몇 분 걸릴 수 있어)")
        raw = fetch_overpass()
        (out / "osm_raw.json").write_text(json.dumps(raw, ensure_ascii=False), encoding="utf-8")
    els = raw.get("elements", [])
    course_elems = [e for e in els if e.get("tags", {}).get("leisure") == "golf_course"]

    # 골프장 경계 + 격자 인덱스
    boundaries, grid = [], {}
    for e in course_elems:
        pts = all_points(e)
        if not pts:
            continue
        t = e.get("tags", {})
        xs = [p[0] for p in pts]; ys = [p[1] for p in pts]
        b = {"id": f'{e["type"]}/{e["id"]}',
             "name": next((t[k] for k in NAME_KEYS if t.get(k)), ""),
             "names": [t[k] for k in NAME_KEYS if t.get(k)],
             "center": center(e), "rings": rings_of(e),
             "bbox": (min(xs), min(ys), max(xs), max(ys))}
        b["area"] = (b["bbox"][2] - b["bbox"][0]) * (b["bbox"][3] - b["bbox"][1])
        boundaries.append(b)
        pad = 0.03
        for gx in range(int((b["bbox"][0] - pad) / GRID), int((b["bbox"][2] + pad) / GRID) + 1):
            for gy in range(int((b["bbox"][1] - pad) / GRID), int((b["bbox"][3] + pad) / GRID) + 1):
                grid.setdefault((gx, gy), []).append(b)
    by_id = {b["id"]: b for b in boundaries}

    def cands_near(p):
        return grid.get((int(p[0] / GRID), int(p[1] / GRID)), [])

    def find_course(el):
        p = center(el)
        if not p:
            return None, ""
        cands = cands_near(p)
        hits = [b for b in cands if inside_course(p, b)]
        if hits:
            return min(hits, key=lambda b: b["area"]), "경계 내부"
        near = [(haversine(p, b["center"]), b) for b in cands if b["center"]]
        near = [x for x in near if x[0] <= 1500]
        if near:
            return min(near, key=lambda x: x[0])[1], "근접(1.5km 이내)"
        return None, ""

    print("2/5 홀·그린 등을 골프장에 연결하는 중...")
    features, detail = [], []
    for e in els:
        g = geom_for(e)
        if not g:
            continue
        tags = e.get("tags", {})
        eid = f'{e["type"]}/{e["id"]}'
        props = {**tags, "osm_type": e["type"], "osm_id": e["id"], "osm_url": f"https://www.openstreetmap.org/{eid}"}
        if tags.get("golf") == "hole" and g["type"] == "LineString":
            c = g["coordinates"]
            props["mapped_line_length_m"] = round(sum(haversine(c[i - 1], c[i]) for i in range(1, len(c))), 1)
        if tags.get("leisure") == "golf_course":
            cid, how = (eid if eid in by_id else ""), "골프장 자체"
        else:
            b, how = find_course(e)
            cid = b["id"] if b else ""
        props["course_id"] = cid
        features.append({"type": "Feature", "id": eid, "properties": props, "geometry": g})
        detail.append({"osm_type": e["type"], "osm_id": e["id"], "name": tags.get("name", ""),
                       "golf": tags.get("golf", ""), "leisure": tags.get("leisure", ""),
                       "ref": tags.get("ref", ""), "par": tags.get("par", ""),
                       "hole": tags.get("ref:hole", tags.get("hole", "")),
                       "course_id": cid, "course_name": by_id[cid]["name"] if cid in by_id else "",
                       "match_how": how, "geometry_type": g["type"],
                       "coordinates_json": json.dumps(g["coordinates"], ensure_ascii=False),
                       "osm_url": props["osm_url"]})

    # 골프장별 객체 수 미리 세기 (v3는 골프장마다 전체를 다시 훑어서 느렸음)
    counts = {}
    for d in detail:
        if d["course_id"] and d["leisure"] != "golf_course":
            c = counts.setdefault(d["course_id"], {})
            key = "hazard" if "hazard" in d["golf"] else d["golf"]
            c[key] = c.get(key, 0) + 1

    print("3/5 공식 골프장 목록 불러오는 중...")
    xy_conv = make_xy_converter(args.xy_crs)
    official, skipped, used = read_courses(args.courses_csv, args.include_closed, xy_conv)
    if used:
        print("   사용한 칸: " + ", ".join(f"{k}={v}" for k, v in used.items() if v))
    if skipped:
        print(f"   폐업·취소로 제외: {skipped}곳 (--include-closed 로 포함 가능)")
    if not official:
        official = [{"official_name": b["name"], "address": "", "status": "", "lonlat": b["center"], "source_row": "OSM only"} for b in boundaries]
    with_xy = sum(1 for c in official if c["lonlat"])
    print(f"   공식 목록 {len(official)}곳 중 좌표 있음 {with_xy}곳")

    print("4/5 골프장별 완성도 점검표 생성 중...")
    bnames = {b["id"]: b["names"] or [b["name"]] for b in boundaries}
    report = []
    for c in official:
        nm = c["official_name"]; p = c["lonlat"]
        best, score, dist, how, check = None, 0.0, None, "", ""
        if p:
            # 위치 + 이름: 경계 안이면 큰 가산점, 3km 이내면 거리 가산점
            cand = []
            for b in cands_near(p):
                d = haversine(p, b["center"]) if b["center"] else 1e9
                ins = inside_course(p, b)
                if not ins and d > NEAR_M:
                    continue
                s = max((name_score(nm, n) for n in bnames[b["id"]]), default=0.0)
                total = s + (0.6 if ins else 0.0) + max(0.0, 0.3 * (1 - d / NEAR_M))
                cand.append((total, s, d, ins, b))
            if cand:
                total, s, d, ins, b = max(cand, key=lambda x: x[0])
                if ins or s >= NAME_WITH_LOC_MIN:
                    best, score, dist = b, s, d
                    how = "위치(경계 안)+이름" if ins and s >= NAME_WITH_LOC_MIN else ("위치(경계 안)" if ins else "이름+위치(3km 이내)")
                    if ins and s < NAME_WITH_LOC_MIN:
                        check = "경계 안이지만 이름이 많이 다름"
        if best is None:
            # 좌표가 없거나 근처에 없으면 이름만으로 (더 엄격하게)
            for b in boundaries:
                s = max((name_score(nm, n) for n in bnames[b["id"]]), default=0.0)
                if s > score:
                    best, score = b, s
            if best is not None and score >= NAME_ONLY_MIN:
                how = "이름만"
                dist = haversine(p, best["center"]) if p and best["center"] else None
                check = "좌표로 확인 못 함" if not p else ("공식 좌표와 멀리 떨어짐" if dist and dist > NEAR_M else "")
            else:
                best = None
        cnt = counts.get(best["id"], {}) if best else {}
        report.append({
            "골프장명": nm, "주소": c.get("address", ""), "영업상태": c.get("status", ""), "공식홀수": c.get("holes", ""),
            "공식좌표": f'{c["lonlat"][1]:.6f},{c["lonlat"][0]:.6f}' if c["lonlat"] else "",
            "OSM골프장매칭": best["name"] if best else "", "OSM_ID": best["id"] if best else "",
            "매칭방법": how, "이름매칭점수": round(score, 3) if best else "",
            "거리_m": round(dist) if best and dist is not None else "",
            "홀객체수": cnt.get("hole", 0), "그린객체수": cnt.get("green", 0), "티객체수": cnt.get("tee", 0),
            "페어웨이객체수": cnt.get("fairway", 0), "벙커객체수": cnt.get("bunker", 0), "해저드객체수": cnt.get("hazard", 0),
            "홀데이터비율": (f'{min(100, round(100 * cnt.get("hole", 0) / c["holes"]))}%' if c.get("holes") else ""),
            "데이터상태": ("홀·그린 있음" if cnt.get("hole") and cnt.get("green") else
                         "상세 객체 일부 있음" if cnt else ("골프장 경계만 있음" if best else "OSM 미매칭/미등록")),
            "확인필요": check,
        })
    # 같은 OSM 골프장에 여러 곳이 매칭되면 경고
    seen = {}
    for r in report:
        if r["OSM_ID"]:
            seen.setdefault(r["OSM_ID"], []).append(r)
    for rs in seen.values():
        if len(rs) > 1:
            for r in rs:
                r["확인필요"] = (r["확인필요"] + "; " if r["확인필요"] else "") + f"중복 매칭({len(rs)}곳이 같은 OSM 골프장)"

    print("5/5 파일 저장 중...")
    (out / "osm_golf_features.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": features}, ensure_ascii=False), encoding="utf-8")

    def write(name, rows):
        if not rows:
            return
        keys = []
        for r in rows:
            for k in r:
                if k not in keys:
                    keys.append(k)
        with open(out / name, "w", encoding="utf-8-sig", newline="") as f:
            w = csv.DictWriter(f, fieldnames=keys); w.writeheader(); w.writerows(rows)

    write("osm_golf_features.csv", detail)
    write("golf_course_completeness.csv", report)
    write("official_golf_courses_input.csv", [{**{k: v for k, v in c.items() if k != "lonlat"}, "lonlat": json.dumps(c["lonlat"])} for c in official])

    # 거리측정기용 가벼운 JSON ([위도, 경도], 소수점 6자리 ≈ 10cm)
    R6 = lambda c: [round(c[1], 6), round(c[0], 6)]
    app = {}
    for f in features:
        pr, g = f["properties"], f["geometry"]
        cid = pr.get("course_id")
        if not cid or cid not in by_id:
            continue
        a = app.setdefault(cid, {"id": cid, "name": by_id[cid]["name"], "c": R6(by_id[cid]["center"]), "holes": [], "greens": []})
        if pr.get("golf") == "hole" and g["type"] == "LineString":
            a["holes"].append({"ref": pr.get("ref", ""), "par": pr.get("par", ""), "l": [R6(c) for c in g["coordinates"]]})
        elif pr.get("golf") == "green" and g["type"] == "Polygon":
            a["greens"].append([R6(c) for c in g["coordinates"][0]])
    app_courses = [a for a in app.values() if a["holes"] or a["greens"]]
    (out / "korea_golf_app.json").write_text(json.dumps({
        "v": 1, "generated": date.today().isoformat(),
        "attribution": "© OpenStreetMap contributors, ODbL 1.0 (https://www.openstreetmap.org/copyright)",
        "courses": app_courses}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    matched = sum(1 for r in report if r["OSM골프장매칭"])
    full = sum(1 for r in report if r["데이터상태"] == "홀·그린 있음")
    need = sum(1 for r in report if r["확인필요"])
    (out / "README_먼저읽기.txt").write_text(f"""대한민국 골프장 무료 데이터 구축기 v4 결과 ({date.today().isoformat()})

OSM 전체 요소: {len(els)}
OSM 골프장 경계/위치: {len(course_elems)}
기준 목록 골프장 수: {len(official)} (폐업 등 제외 {skipped})
  - OSM과 매칭: {matched}
  - 홀·그린까지 있음: {full}
  - 확인 필요 표시: {need}
거리측정기용 골프장(홀 또는 그린 있음): {len(app_courses)}

파일:
- golf_course_completeness.csv: 골프장별 매칭 방법·거리·누락/완성도 점검 ('확인필요' 칸을 먼저 보세요)
- official_golf_courses_input.csv: 기준 목록
- osm_golf_features.geojson: 지도(GIS)용
- osm_golf_features.csv: 객체별 좌표 (course_id로 골프장 연결)
- korea_golf_app.json: '내 스윙 코치' 거리측정기용 가벼운 데이터 ([위도, 경도])
- osm_raw.json: Overpass 원본 (--raw-json 으로 재사용 가능)

좌표계: WGS84 / EPSG:4326
출처: © OpenStreetMap contributors https://www.openstreetmap.org/copyright
라이선스: ODbL 1.0 (이 데이터를 고쳐서 다시 배포하면 같은 ODbL로 공개해야 해요)
OSM에 매핑된 데이터만 추출. mapped_line_length_m은 지도상 선 길이이지 공식 야디지가 아님.
""", encoding="utf-8")
    print(f"\n완료: {out.resolve()}")
    print(f"OSM 요소 {len(els)} / 골프장 경계 {len(boundaries)} / 기준목록 {len(official)} (매칭 {matched}, 홀·그린 있음 {full}, 확인필요 {need})")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("중단됨"); sys.exit(1)
    except Exception as ex:
        print(f"오류: {ex}"); sys.exit(2)
