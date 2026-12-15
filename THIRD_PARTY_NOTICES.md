# 사용한 오픈소스 (Third-Party Notices)

이 저장소에는 아래의 다른 저작자 파일이 포함되어 있거나, 웹페이지에서 불러와 사용합니다.
각 파일은 원래의 라이선스를 따르며, 이 저장소의 MIT 라이선스는 적용되지 않습니다.

## 1. MediaPipe Tasks Vision (Google LLC)

- 포함된 파일: `vision_bundle.mjs`, `wasm/vision_wasm_internal.js`, `wasm/vision_wasm_internal.wasm`
- 출처: npm 패키지 `@mediapipe/tasks-vision` 1.2.3 (https://www.npmjs.com/package/@mediapipe/tasks-vision)
- 저작권: Copyright Google LLC
- 라이선스: Apache License 2.0 → 전문은 [`third_party/MEDIAPIPE_LICENSE.txt`](third_party/MEDIAPIPE_LICENSE.txt)
- 변경 사항: 없음 (원본 그대로 포함)

## 2. MediaPipe Pose Landmarker 모델 (Full) (Google LLC)

- 포함된 파일: `pose_landmarker_full.task`
- 원본: https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task
- 모델 설명: BlazePose GHUM (https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker)
- 저작권: Copyright Google LLC
- 라이선스: Apache License 2.0 → 전문은 [`third_party/MEDIAPIPE_LICENSE.txt`](third_party/MEDIAPIPE_LICENSE.txt)
- 변경 사항: 없음 (원본 그대로 포함)

## 3. Leaflet (지도 표시 라이브러리)

- 포함된 파일: `vendor/leaflet/` (leaflet.js, leaflet.css, images)
- 출처: npm 패키지 `leaflet` 1.9.4 (https://leafletjs.com)
- 저작권: Copyright (c) 2010-2023, Volodymyr Agafonkin; Copyright (c) 2010-2011, CloudMade
- 라이선스: BSD 2-Clause → 전문은 [`vendor/leaflet/LICENSE.txt`](vendor/leaflet/LICENSE.txt)
- 변경 사항: 없음

## 4. OpenStreetMap 지도 타일과 골프장 데이터 (저장소에는 포함되지 않음)

- 거리측정기에서 지도 그림은 OpenStreetMap 타일 서버, 골프장 그린·홀 정보는 Overpass API를 통해 사용할 때 불러옵니다.
- 데이터: © OpenStreetMap 기여자, Open Database License (ODbL) 1.0 — https://www.openstreetmap.org/copyright
- 지도 화면 오른쪽 아래에 출처를 표시합니다.

## 5. 글꼴 (Google Fonts에서 불러옴, 저장소에는 포함되지 않음)

- Black Han Sans — Copyright Zess Type, SIL Open Font License 1.1
- Noto Sans KR — Copyright Google LLC / Adobe, SIL Open Font License 1.1
- 출처: https://fonts.google.com

---

MediaPipe는 Google LLC의 상표입니다. 이 프로젝트는 Google과 관련이 없으며, Google이 보증하지 않습니다.

## 국토교통부 브이월드 (공간정보 오픈플랫폼)
- 거리측정기 위성지도(Satellite/Hybrid WMTS), 골프장현황도 좌표. 출처: 국토교통부 브이월드 https://www.vworld.kr
