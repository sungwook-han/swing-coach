"""
국토교통부 골프장현황도(브이월드 LT_P_SGISGOLF) 내려받기 — 한국 PC에서 한 번 실행
  브이월드 서버가 해외(GitHub) 접속을 막아서, 집 PC에서 받아 파일로 올리는 방식이야.

실행:  python molit_golf_fetch.py
  → 인증키를 물어보면 붙여넣기 (마우스 오른쪽 클릭 또는 Ctrl+V)
  → 같은 폴더에 국토부_골프장현황도.csv, 국토부_골프장현황도_원본.json 이 생김
"""
import csv, json, os, sys, time
from urllib.request import urlopen, Request
from urllib.parse import urlencode

URL = "https://api.vworld.kr/req/data"
DOMAINS = ["", "https://sungwook-han.github.io", "sungwook-han.github.io", "http://localhost"]


def call(key, dom, page):
    q = {"service": "data", "request": "GetFeature", "data": "LT_P_SGISGOLF", "key": key, "format": "json",
         "size": 1000, "page": page, "geomFilter": "BOX(124,33,132,39)", "crs": "EPSG:4326", "geometry": "true", "attribute": "true"}
    if dom:
        q["domain"] = dom
    with urlopen(Request(URL + "?" + urlencode(q), headers={"User-Agent": "swing-coach-golf"}), timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))["response"]


def main():
    if len(sys.argv) > 1:
        key = sys.argv[1]
    elif os.path.exists("vworld_key.txt"):          # 같은 폴더에 키만 적은 메모장 파일이 있으면 그걸 사용
        key = open("vworld_key.txt", encoding="utf-8-sig").read()
        print("vworld_key.txt 에서 키를 읽었어")
    else:
        key = input("브이월드 인증키 붙여넣기 (마우스 오른쪽 클릭 또는 Ctrl+V) 후 엔터: ")
    key = key.strip().strip('"').strip("'")
    print(f"키 확인: {key[:4]}…{key[-4:]} ({len(key)}글자)")
    dom_ok, first = None, None
    for dom in DOMAINS:
        try:
            res = call(key, dom, 1)
        except Exception as e:
            print(f"  연결 실패({dom or '도메인 없음'}): {e}")
            continue
        if res.get("status") == "OK":
            dom_ok, first = dom, res
            break
        print(f"  거절({dom or '도메인 없음'}): {json.dumps(res.get('error', res), ensure_ascii=False)[:200]}")
    if first is None:
        input("\n키가 안 받아졌어. 위 메시지를 Claude한테 보여줘. (엔터 누르면 닫힘)")
        return
    pages = int(first.get("page", {}).get("total", 1))
    feats = first["result"]["featureCollection"]["features"]
    print(f"총 {first.get('record', {}).get('total')}곳, {pages}쪽")
    for p in range(2, pages + 1):
        time.sleep(0.5)
        feats += call(key, dom_ok, p)["result"]["featureCollection"]["features"]
    with open("국토부_골프장현황도_원본.json", "w", encoding="utf-8") as f:
        json.dump(feats, f, ensure_ascii=False)
    cols = []
    for ft in feats:
        for k in ft.get("properties", {}):
            if k not in cols:
                cols.append(k)
    with open("국토부_골프장현황도.csv", "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(cols + ["경도", "위도"])
        for ft in feats:
            g = ft.get("geometry") or {}
            c = g.get("coordinates") or [None, None]
            while c and isinstance(c[0], list):   # 멀티포인트면 첫 점
                c = c[0]
            w.writerow([ft["properties"].get(k, "") for k in cols] + c[:2])
    input(f"\n완료! {len(feats)}곳 저장 → 국토부_골프장현황도.csv 를 Claude한테 올려줘. (엔터 누르면 닫힘)")


if __name__ == "__main__":
    main()
