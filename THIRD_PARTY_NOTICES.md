# Third-Party Notices / 사용한 오픈소스

이 프로젝트는 아래 오픈소스 구성 요소를 사용합니다.
This project includes or uses the following third-party components.

---

## 1. MediaPipe Tasks Vision (`@mediapipe/tasks-vision` 1.2.3)

- Files in this repository:
  - `vision_bundle.mjs`
  - `wasm/vision_wasm_internal.js`
  - `wasm/vision_wasm_internal.wasm`
- Copyright: Google LLC and the MediaPipe Authors
- Source: https://github.com/google-ai-edge/mediapipe
- Package: https://www.npmjs.com/package/@mediapipe/tasks-vision
- License: Apache License 2.0 — full text in [`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt)
- Modifications: none. The files are redistributed unmodified.

## 2. MediaPipe Pose Landmarker model (BlazePose GHUM, Full)

- File in this repository: `pose_landmarker_full.task`
- Copyright: Google LLC and the MediaPipe Authors
- Source: https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker
- License: Apache License 2.0 — full text in [`LICENSES/Apache-2.0.txt`](LICENSES/Apache-2.0.txt)
- Modifications: none. The model file is redistributed unmodified.
- Model citation: V. Bazarevsky, I. Grishchenko, K. Raveendran, T. Zhu, F. Zhang, M. Grundmann,
  "BlazePose: On-device Real-time Body Pose tracking", CVPR Workshop on Computer Vision for
  Augmented and Virtual Reality, 2020.

## 3. Fonts (loaded from Google Fonts, not redistributed in this repository)

- Black Han Sans — Copyright Zess Type. SIL Open Font License 1.1
- Noto Sans KR — Copyright Google LLC / Adobe. SIL Open Font License 1.1
- https://fonts.google.com — https://openfontlicense.org

---

The `LICENSES/Apache-2.0.txt` file is copied verbatim from the MediaPipe repository's
`LICENSE` file, including any additional notices it contains.
