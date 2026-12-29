# DT-OCR Web

A local browser application for scanned pages, PDF files and cropped regions. It runs the DT-OCR 1.0 vision encoder and language decoder on WebGPU or CPU WASM, with PP-DocLayoutV4 on CPU WASM for page layout. The application interface is in Chinese.

[Chinese guide](../README.zh-CN.md) · [WebGPU run](WEBGPU.md) · [Page output](../evidence/webgpu/page-1.md) · [Execution trace](../evidence/webgpu/inference.json) · [Provenance](../evidence/model-provenance.json)

## Windows x64

Extract the complete Windows ZIP into a writable folder on a local drive. Launch **Start-DT-OCR-WebGPU.cmd** for graphics hardware or **Start-DT-OCR.cmd** for CPU. A recent 64-bit Chrome or Edge installation is required. The tested browser is Chrome 159. The ZIP includes the three model files and a Node.js executable that serves static files over loopback. It can start with the internet disconnected.

1. Drop a PDF or image into the open window, paste a screenshot, or try the built-in **双页 PDF** sample.
2. Use **自动分区** for page layout, or choose a single-region mode for text (文字), tables (表格) or formulas (公式). **手动框选** lets you draw your own rectangles. Press Escape to leave drawing mode.
3. Click **开始识别**. The application initially verifies and caches about 1.15 GB of models. Use the top-right settings to disable the extra browser copy if storage is limited.
4. Check reading order, edit the text or individual table cells, then click **导出** to save the ZIP in the application’s `exports/` folder. Export before closing. Unsaved pages are held in memory.

Version 0.2.0 was tested in a fresh offline Chrome process on a physical RTX 4060 Ti 8 GB. The runtime offloaded 25/25 layers including the output layer and used WebGPU for the visual encoder. During three image crops, we observed 80 WebGPU graph calls and zero CPU graph calls after initialization. A CPU control using the same Chinese crop recorded 13 CPU graph calls after initialization and no GPU submissions. Optional K/V row fusion was disabled. Standard attention ran on WebGPU.

The application shows device placement and native logs under **模型与设置**. Select **改用 CPU** to release graphics memory and use the CPU for the next run. This keeps the current results. Layout, preprocessing, tokenization and sampling still use CPU resources. An independent, uninstrumented UI run exported [one PDF page with a table and formula](../evidence/webgpu/page-1.zip). The operator trace applies only to the three small crops and this build.

The default static host uses 127.0.0.1 on port 18743. No Python process or remote inference endpoint is needed to run the Windows package. The launcher provides the security headers required for threaded WASM. Opening `web/index.html` as a local file will not work.

Each input is limited to 512 MiB. Pages are rasterized near 200 dpi with dimension and pixel limits. Check small print, formulas, long tables and multi-column pages against the source. The examples are functional checks using synthetic material and do not measure accuracy on a corpus.

## Offline upgrade from the 0.1.0 Windows ZIP

Extract the 0.2.0 source archive in its own directory. From this new folder run `.\Reuse-DT-OCR.cmd "V:\Apps\DT-OCR-Web-0.1.0"` with the actual path of the trusted earlier installation. It uses the older bundled Node.js to check and copy 279 pinned runtime files and build the new offline index. It skips profiles and exports, preserves the old installation, and requires no download. You can also invoke `node tools/reuse-runtime.mjs <old-folder>` using your own Node.js installation.

## Developer setup

The source ZIP includes tests, license texts and recorded output. Use Node 24.14 with npm, curl and, for the original-checkpoint conversion, tar and uv with Python 3.14. Run `Setup-DT-OCR.cmd convert` in the project root for a CPU conversion. Alternatively `Setup-DT-OCR.cmd public` installs an independently published GGUF pair of the same model without Python. Model revisions, filenames and SHA-256 checksums are pinned in `tools/`.

After setup, use `node tools/models.mjs verify` and `node tools/serve.mjs`. Rebuild the offline index after editing the web application. Developer checks include `node --test tests/core.test.mjs tests/backend.test.mjs` and, sequentially, `node tests/ui.mjs`, `node tests/browser-document.mjs` and `node tests/cold-start.mjs`.

For a new hardware run on the specified RTX 4060 Ti, see [the acceptance notes](WEBGPU.md). Running `npm run test:gpu` needs a sufficiently idle card, Chrome, nvidia-smi and the pinned dependencies. It updates the recorded examples inside your working copy.

This is an independent port. See [LICENSE](../LICENSE) and [NOTICE](../NOTICE) for attribution and third-party terms.
