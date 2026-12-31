# Speech to text

`tinyasr.wasm` and `tinyasr-relaxed.wasm` are unmodified builds of [tinyasr](https://github.com/dkaraush/tinyasr)
(commit `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`, library version 10), Apache License 2.0 — see `LICENSE`.

The model files (`fa.tzf`, `en-ru-uk.tzf`, `silero_vad.onnx`, `tinypar.tpar`) are not in this repository: the browser downloads them
once, checks their SHA-256 and keeps them (see «ویس به متن» in `src/app.js`). Models: tinyasr, Apache License 2.0;
Silero VAD, MIT.
