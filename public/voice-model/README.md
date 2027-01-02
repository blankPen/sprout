# Offline voice model

Bundled for「长按记一笔 → 语音记录」. Downloaded into Cache Storage on first launch
after the app shell loads, so audio never leaves the device.

- Runtime: [`@sherpaw/asr`](https://www.npmjs.com/package/@sherpaw/asr) 0.3.0 (sherpa-onnx WASM), `asr.wasm`
- Model: `sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01` (single int8 CTC model + `tokens.txt`, byte-BPE)
  - Mirror: https://hf-mirror.com/csukuangfj/sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01
  - Upstream: https://huggingface.co/csukuangfj/sherpa-onnx-streaming-zipformer-small-ctc-zh-int8-2025-04-01
- License: Apache-2.0 (see `LICENSE-sherpa-onnx-apache2.txt`)

Total download: ~40 MB (`asr.wasm` 13.8 MB + int8 weights 26.3 MB + tokens 13 KB).
