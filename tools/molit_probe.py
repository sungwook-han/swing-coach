"""국토부 골프장현황도(브이월드 LT_P_SGISGOLF) 연결 시험. 키는 출력하지 않음."""
import json, os, sys
from urllib.request import urlopen, Request
from urllib.parse import urlencode
key = os.environ.get("MOLIT_GOLF_KEY", "").strip()
print("키 길이:", len(key))
if not key:
    sys.exit("MOLIT_GOLF_KEY 시크릿이 비어 있음")
for base, dom in [("http://api.vworld.kr/req/data",""),("http://api.vworld.kr/req/data","https://sungwook-han.github.io"),("https://api.vworld.kr/req/wfs","")]:
    if base.endswith("wfs"):
        q = {"key": key, "SERVICE": "WFS", "REQUEST": "GetFeature", "TYPENAME": "lt_p_sgisgolf", "VERSION": "1.1.0", "MAXFEATURES": 3, "OUTPUT": "application/json", "SRSNAME": "EPSG:4326"}
    else:
      q = {"service": "data", "request": "GetFeature", "data": "LT_P_SGISGOLF", "key": key, "format": "json",
           "size": 5, "geomFilter": "BOX(124,33,132,39)", "crs": "EPSG:4326"}
      if dom: q["domain"] = dom
    try:
        with urlopen(Request(base + "?" + urlencode(q), headers={"User-Agent": "swing-coach"}), timeout=40) as r:
            txt = r.read().decode("utf-8", "replace")
    except Exception as e:
        txt = f"오류 {e}"
    print(f"\n=== {base} domain={dom or '(없음)'} ===")
    print(txt.replace(key, "***")[:2500])
