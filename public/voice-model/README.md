# Offline voice model

Bundled for「长按记一笔 → 语音记录」. Downloaded into Cache Storage on first launch
after the app shell loads, so audio never leaves the device.

- Runtime: [`@sherpaw/asr`](https://www.npmjs.com/package/@sherpaw/asr) 0.3.0 (sherpa-onnx WASM), `asr.wasm`
- Model: `sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23` (int8 encoder/decoder/joiner + `tokens.txt`)
  - Mirror: https://hf-mirror.com/csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23
  - Upstream: https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23
- License: Apache-2.0 (see `LICENSE-sherpa-onnx-apache2.txt`)

Total download: ~39 MB (`asr.wasm` 13.8 MB + int8 weights 25.3 MB + tokens 48 KB).
