# 공식 골프장 목록

- 파일: 문화체육관광부_전국골프장현황_20241231.csv (541곳, 기준일 2024-12-31)
- 출처: 문화체육관광부, 공공데이터포털 https://www.data.go.kr/data/15118920/fileData.do
- 이용허락범위: 제한 없음

이 폴더에 CSV가 있으면 .github/workflows/golf-data.yml 이 OSM 데이터와 비교한 점검표(data/golf_course_completeness.csv)를 만들어요.
새 목록으로 바꾸려면 이 폴더의 CSV를 교체하면 돼요(첫 번째 CSV 하나만 사용).

## 국토부_골프장현황도.csv
- 국토교통부 골프장현황도(브이월드 LT_P_SGISGOLF), 528개 점 좌표. 2026-12-15 내려받음 (tools/molit_golf_fetch.py, 한국 PC에서 실행)
- 이용허락범위 제한 없음. 공식 목록에 정확한 위치를 붙이는 데 사용
