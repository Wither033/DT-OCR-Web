# DT-OCR Web

**Offline document recognition in your browser, powered by DT-OCR 1.0.**

[中文](README.zh-CN.md) · [WebGPU verification](docs/WEBGPU.md) · [Example output](evidence/webgpu/page-1.md) · [Implementation](docs/IMPLEMENTATION.md) · [API](docs/API.md)

DT-OCR Web is an independent browser-native port of [DT-OCR 1.0](https://huggingface.co/inclusionAI/DT-OCR-1.0). It reconstructs scanned documents as editable Markdown, structured tables and LaTeX using **WebGPU or multithreaded WebAssembly**, with [PP-DocLayoutV4](https://huggingface.co/PaddlePaddle/PP-DocLayoutV4_onnx) for page layout.

Once the application and models are cached, document recognition works offline, entirely inside the browser.

![Document recognition and editing in DT-OCR Web](evidence/webgpu/review.png)

## Features

- **On-device inference:** DT-OCR vision and language processing on WebGPU or CPU WASM, with local ONNX document layout.
- **PDF and image recognition:** multi-page PDFs, scans, pasted screenshots and manual region selection.
- **Structured output:** reading order, merged table cells, formula LaTeX, Markdown, JSON, CSV, HTML and ZIP export.
- **Interactive review:** adjust detected regions, retry individual crops, reorder content, and correct text, tables or formulas.
- **Offline use:** persistent local model cache and static application; no document upload or remote inference endpoint.

## Hardware and verification

| Component | Browser runtime | Tested configuration |
| --- | --- | --- |
| DT-OCR language | wllama / llama.cpp WebGPU or WASM | Q8_0; 25/25 layers on WebGPU including output |
| DT-OCR vision | WebGPU or WASM | F16 vision projector |
| PP-DocLayoutV4 | ONNX Runtime Web | CPU WASM |

On a physical **NVIDIA RTX 4060 Ti (8 GB)** with Chrome 159, three image crops produced 80 WebGPU model graph calls and zero CPU model graph calls after initialization. A separate offline browser restart successfully processed a scanned PDF page including a merged table and a LaTeX formula. CPU fallback was also verified.

![Actual WebGPU device and layer placement](evidence/webgpu/backend.png)

These are functional runs on the included samples; see the [device logs and validation details](docs/WEBGPU.md), [recognized PDF page](evidence/webgpu/page-1.md) and [exported ZIP](evidence/webgpu/page-1.zip). Layout, preprocessing, tokenization and sampling still use the CPU.

## Quick start

### Windows portable package

Download the [v0.2.0 Windows portable package](https://github.com/Wither033/DT-OCR-Web/releases/tag/v0.2.0) (about 1.2 GB), which includes the browser runtime, local Node.js static launcher and all three model files. Extract it into a writable folder and launch:

- **Start-DT-OCR-WebGPU.cmd** for hardware acceleration.
- **Start-DT-OCR.cmd** for CPU WASM.

Use a recent 64-bit Chrome or Edge. The application serves local static assets at loopback; the inference runs in the browser. The interface is currently in Chinese.

### Build from source

Requires Node.js 22.15+ (tested Node 24.14), npm, and curl. The Windows setup script prepares browser libraries and verifies model files.

```powershell
git clone https://github.com/Wither033/DT-OCR-Web.git
cd DT-OCR-Web
.\Setup-DT-OCR.cmd public
.\Start-DT-OCR-WebGPU.cmd
```

This downloads the independently published GGUF conversion of DT-OCR 1.0 and the pinned layout model. To reproduce the official-checkpoint conversion used for our verified release, use `Setup-DT-OCR.cmd convert` instead (additional Python/uv and conversion dependencies required). The [Chinese guide](README.zh-CN.md) covers setup, offline reuse and model conversion in detail.

### Recognize a document

1. Open a PDF or image, paste a screenshot or select the built-in sample.
2. Pick automatic layout or a manual text, table or formula region.
3. Select **开始识别** (Recognize).
4. Review regions and select **导出** (Export) to save Markdown, JSON or a structured ZIP.

## Model files

| Component | Format | Approximate size |
| --- | --- | ---: |
| DT-OCR language model | GGUF Q8_0 | 812 MB |
| DT-OCR vision projector | GGUF F16 | 205 MB |
| PP-DocLayoutV4 | ONNX | 137 MB |

The official-checkpoint conversion and public GGUF options use pinned revisions and hashes. See [model provenance](evidence/model-provenance.json) and [verification](docs/VERIFICATION.md). Model weights and generated runtime dependencies are downloaded or built during setup, rather than stored in the Git repository.

## Development

```bash
npm ci
npm run build
npm test
```

The browser app is in `web/`, inference, layout and document assembly modules in `web/src/`, conversion and packaging utilities in `tools/`, and tests in `tests/`.

- [Browser integration API](docs/API.md)
- [Architecture and implementation](docs/IMPLEMENTATION.md)
- [Reproduction and verification](docs/VERIFICATION.md)
- [WebGPU and CPU execution details](docs/WEBGPU.md)

Current support: PDF, PNG, JPEG, WebP, BMP and AVIF, one file up to 512 MiB. Review generated content before using it for technical documents or records.

## Credits

Built on [DT-OCR](https://github.com/ant-research/DT-OCR) by Ant Digital Technologies, [PP-DocLayoutV4](https://github.com/omnidocai/PP-DocLayoutV4), [wllama](https://github.com/ngxson/wllama), [llama.cpp](https://github.com/ggml-org/llama.cpp), [ONNX Runtime Web](https://onnxruntime.ai/docs/get-started/with-javascript/web.html), [PDF.js](https://github.com/mozilla/pdf.js) and [KaTeX](https://github.com/KaTeX/KaTeX).

This community port is released under [Apache 2.0](LICENSE); models and third-party components retain their respective licenses. See [NOTICE](NOTICE).
