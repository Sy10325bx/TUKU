# 第三方声明

本项目包含以下第三方软件和模型。它们不适用本项目的 MIT 许可证，版权和许可仍归各自作者所有。

| 组件 | 项目内位置 | 许可证 | 版权 / 来源 |
| --- | --- | --- | --- |
| sql.js | `vendor/sql-wasm.js`、`vendor/sql-wasm.wasm` | MIT | Copyright (c) 2017 sql.js authors；内含 SQLite（Public Domain） |
| fflate | `vendor/fflate.js` | MIT | Copyright (c) 2026 Arjun Barrett |
| Konva | `vendor/konva.min.js` | MIT | Copyright (c) 2011-2013 Eric Rowell (KineticJS)；Copyright (c) 2014-present Anton Lavrenov (Konva) |
| ONNX Runtime Web | `vendor/semantic/ort.wasm.min.mjs`、`ort-wasm-simd-threaded.mjs`、`ort-wasm-simd-threaded.wasm` | MIT | Copyright (c) Microsoft Corporation |
| Hugging Face Tokenizers | `vendor/semantic/tokenizers.min.mjs` | Apache-2.0 | Hugging Face |
| BAAI BGE-small-zh-v1.5 | `models/bge-small-zh-v1.5/` | MIT（模型卡） | BAAI / FlagEmbedding；ONNX 量化转换来自 Xenova |
| SQLite | 内嵌于 sql.js 的 WASM | Public Domain | SQLite authors |

## 许可证原文

- [SQLite copyright](https://www.sqlite.org/copyright.html)
- [sql.js LICENSE](licenses/sql.js-LICENSE)
- [fflate LICENSE](licenses/fflate-LICENSE)
- [Konva LICENSE](licenses/konva-LICENSE)
- [ONNX Runtime LICENSE](licenses/onnxruntime-LICENSE)
- [ONNX Runtime ThirdPartyNotices](licenses/onnxruntime-ThirdPartyNotices.txt)
- [Hugging Face Tokenizers LICENSE (Apache-2.0)](licenses/tokenizers-LICENSE)
- [BAAI FlagEmbedding LICENSE (MIT)](licenses/FlagEmbedding-LICENSE)
- BGE 模型卡：<https://huggingface.co/BAAI/bge-small-zh-v1.5>
- ONNX 转换版：<https://huggingface.co/Xenova/bge-small-zh-v1.5>

## 说明

- ONNX Runtime Web 以官方构建原样分发；其 `ThirdPartyNotices` 中包含上游组件及其许可声明，请勿删除。
- ONNX Runtime 的第三方清单里包含 Eigen 等 MPL-2.0 组件；官方清单也给出了第三方源码获取方式。若只是原样分发官方构建，保留清单即可；如果修改 ONNX Runtime 本身，需要按其上游条款处理。
- 分发本项目时，请同时保留本文件、`licenses/` 目录和 [LICENSE](LICENSE)。
