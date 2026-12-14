# 내 스윙 코치

골프 스윙 영상을 넣거나 직접 촬영하면 관절선을 그려서 템포, 머리 고정, 팔·무릎·척추 각도를 분석해 주는 웹앱.
분석은 브라우저 안에서만 이루어지고 영상은 어디에도 업로드되지 않음.

- 사이트: https://sungwook-han.github.io/swing-coach/
- 사용 방법: https://sungwook-han.github.io/swing-coach/guide.html

## 기능
- 갤러리 영상 분석 / 앱 안에서 직접 촬영(전신 체크, 카운트다운·자동 시작)
- 어드레스·백스윙 탑·임팩트 자동 인식, 슬로모션 재생
- 템포, 머리 고정, 리드팔, 무릎, 척추 각도, 골반 스웨이, 어깨 회전 평가
- 프로 영상과 비교(겹쳐 보기, 나란히 보기, 수치 비교)

## 라이선스
- 이 프로젝트의 코드(index.html, guide.html, analysis.mjs): [MIT License](LICENSE) © 2026 한성욱
- 자세 인식 엔진과 모델(Google MediaPipe): Apache License 2.0 — [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 참고

## 라이선스

- 이 저장소에서 직접 작성한 코드(index.html, guide.html, rangefinder.html, analysis.mjs, ball.mjs, stab.mjs): MIT 라이선스 (`LICENSE` 파일)
- 함께 들어 있는 다른 저작자의 파일에는 MIT가 적용되지 않고, 각자의 라이선스를 따름
- 함께 포함된 Google MediaPipe 엔진·모델: Apache License 2.0 (`THIRD_PARTY_NOTICES.md`, `third_party/MEDIAPIPE_LICENSE.txt`)
- 함께 포함된 Leaflet 지도 라이브러리: BSD 2-Clause (`vendor/leaflet/LICENSE.txt`)
- 거리측정기의 지도·골프장 데이터: © OpenStreetMap 기여자, ODbL
