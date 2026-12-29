# DT-OCR 1.0 在 RTX 4060 Ti 上的浏览器离线推理

**2026-12-29 · DT-OCR Web 0.2.0 · Windows x64 · Chrome 159.0.8154.113**

[直接看 PDF 结果](../evidence/webgpu/page-1.md) · [下载界面导出的 ZIP](../evidence/webgpu/page-1.zip) · [原始加载日志](../evidence/webgpu/device.log.txt) · [逐图计算记录](../evidence/webgpu/inference.json)

![浏览器显示的实际设备和层数](../evidence/webgpu/backend.png)

## 在本机使用

从完整包启动 `Start-DT-OCR-WebGPU.cmd`。先试首页的「中文」，再试「双页 PDF」并选「当前页」。加载前右上角会显示「WebGPU · 待加载」。加载后，在「模型与设置」里可以核对实际适配器、语言模型层数、视觉编码、版面设备和加载日志。

没有硬件适配器、图形驱动不支持，或无法确认模型部署时，程序会报错。点「改用 CPU」后，下次识别会加载多线程 WASM。也可以直接运行 `Start-DT-OCR.cmd`。两种方式共用本版本的模型和离线副本。切换设备保留当前区域结果，关闭文档前仍需导出。

## 实际运行了什么

- [显卡预检](../evidence/webgpu/preflight.json)与 Chrome DevTools 的设备列表给出 NVIDIA GeForce RTX 4060 Ti，PCI `10DE:2803`。驱动 610.47，显存总量 8,188 MiB。Chrome 同时列出了 Microsoft Basic Render Driver。实际识别 Worker 的 `requestDevice` 记录为 `nvidia / lovelace`，`isFallbackAdapter=false`，与默认及高性能适配器一致。设备支持 `shader-f16` 与 `subgroups`。浏览器对网页隐藏了精确产品名，因此界面显示 NVIDIA · Lovelace。
- [官方检查点](https://huggingface.co/inclusionAI/DT-OCR-1.0/tree/5013ff115d34528a2b99fe664cc7c03041f9bb15)由本地转换器生成 Q8_0 语言模型和 F16 视觉投影。与 0.1.0 使用相同字节。三份模型的大小、修订号与 SHA-256 见[清单](../tools/official-models.json)和[转换核对](VERIFICATION.md)。
- [浏览器代码](../web/src/recognizer.mjs)通过 wllama 4.1.0 和 llama.cpp `b13358-08c00f2` 设置 `n_gpu_layers=999`、`mmproj_offload=true`、`offload_kqv=true`。实测只使用 2 个推理 CPU 线程。请求参数仅表示意图，[后端显示](../web/src/backend.mjs)取自加载日志。部分层或视觉编码在 CPU 时会标成「混合」。
- 语言模型元数据为 24 个 Transformer 块。原生日志报告 `offloaded 25/25 layers to GPU`，计数包含输出层。另有 `mtmd_backends: using WebGPU: WebGPU backend` 确认视觉后端。WebGPU 模型缓冲区为 763.79 MiB，KV 为 96.00 MiB，循环状态为 19.27 MiB，计算缓冲区为 31.09 MiB。这些是分项分配记录，不能按其和推断显存峰值。
- [版面 Worker](../web/src/layout-worker.mjs)单独使用 PP-DocLayoutV4 ONNX 和 CPU WASM，最多 3 个线程。PDF 光栅化、裁切、图像预处理、分词、控制流、采样、结果读回以及导出也有 CPU 工作。加载日志中保留了 CPU 输出和计算缓冲区信息。

## 从实际调度判断回退

用[测试观察器](../tests/gpu-trace.mjs)记录识别 Worker 的实际设备、计算管线、工作组派发、队列提交和 ggml 后端计算图入口。以下全部为每个输入开始前到模型正常结束后的增量。已扣掉加载阶段 1 次 WebGPU 计算图、919 次派发和 22 次提交。次数仅用于核对计算位置。

| 实际输入 | 输出摘录 | WebGPU 图 | CPU 图 | GPU 派发 | 队列提交 |
| --- | --- | ---: | ---: | ---: | ---: |
| [中文 544 × 128](../web/samples/chinese.png) | 离线测试 24680 | 13 | 0 | 9,544 | 165 |
| [公式 544 × 128](../web/samples/formula.png) | `\[x ^ { 2 } + y ^ { 2 } = z ^ { 2 }\]` | 27 | 0 | 20,802 | 362 |
| [表格 420 × 210](../web/samples/table.png) | Item / Qty、Tea / 12、Rice / 7 | 40 | 0 | 31,279 | 544 |
| 合计 | 三次均 `stop` | **80** | **0** | **61,625** | **1,071** |

[原始记录](../evidence/webgpu/inference.json)的 `loaded` 和 `after` 是累积值，`cases[].during` 和 `duringOcr` 分别为逐图和总增量。可查到视觉相关的 `im2col`、`mul_mat_reg_tile_f16_f32_vectorized`，以及解码的 `mul_mat_vec_q8_0_f32_sg_reduce`、`ssm_conv_f32_vec4`、`gated_delta_net_f32` 和 `flash_attn_*` 等 WebGPU 管线。计算图节点与实际管线可能融合，二者不会一一对应。

[CPU 对照](../evidence/webgpu/cpu-control.json)使用完全相同的中文图和模型。CPU 图计数从 1 增至 14，实际识别增量 13，WebGPU 图和队列提交均为 0。结果也是「离线测试 24680」。同一观察器可以检出 CPU 后端工作。

**结论范围。** 三张小图的 DT-OCR 计算图中未观察到 CPU 模型算子回退。该检查覆盖这版 ggml 的两个后端计算图入口。未逐条审计驱动内部实现，也不能推断任意尺寸或设备的算子分配。日常界面只报告加载时的设备分配，不会插入逐算子观察器。

### K/V 行融合警告

日志中出现 `layer 3 is assigned to device WebGPU but Flash Attention over K/V rows is assigned to device CPU`，紧接着是 `Flash Attention over K/V rows not supported, set to disabled`。对应版本的 [resolve_fused_ops](https://github.com/ggml-org/llama.cpp/blob/08c00f2becc85024ef5cb4d705e402bf9a65b0a0/src/llama-context.cpp#L712-L774) 在预留计算图时检查可选融合，设备不匹配就关闭这一项，改用覆盖统一缓存的稠密掩码。常规 Flash Attention 仍可用，三次实际输入均有 WebGPU 的 `FLASH_ATTN_EXT` 节点及 `flash_attn_vec_*`、`flash_attn_tile_*` 派发。

### 观察器如何复核

`tests/gpu-trace.mjs` 只在测试进程中包装 Worker 的初始化、WebGPU API 与 WebAssembly 间接函数表。它调用原计算函数并返回原值。磁盘上的 WASM 与权重保持原样。[自动检查](../tests/backend.test.mjs)读取固定版 WASM 的 `name` 自定义段，核对函数编号 10286 和 10401 分别对应 `ggml_backend_webgpu_graph_compute` 与 `ggml_backend_cpu_graph_compute`。观察器按同版 ggml 的 WASM32 结构读取有计算标记的节点，排除视图与纯形状变换。WASM 摘要不一致时诊断会停止，升级运行库后要重新核对结构和函数索引。

## 无诊断代码的单页验收

[缓存记录](../evidence/webgpu/cache.json)显示三份模型和静态页面均已保存。关闭独立测试浏览器后，每个离线步骤都用同一专用配置新建 Chrome 进程，在首次导航前设置 Playwright 离线并关闭本机静态服务。页面报告 `navigator.onLine=false`，Service Worker 已接管，跨源隔离有效。测试拦截应用的非本源 HTTP 请求，记录中的 `foreign` 和 `errors` 均为空。未修改系统网络设置。

使用[无文本层 PDF](../web/samples/field-notes.pdf)第一页，在正式界面中点击识别与导出。共定位 8 区，6 区正常结束，默认跳过页脚及页码。标题为「近岸水质观测记录」。表格含跨行与跨列表头，北湾为 17、18.5，南港为 25、19.2。公式为 `\bar {T} = \frac {1 7 T _ {1} + 2 5 T _ {2}}{4 2}`。保留了模型生成的数字间空格，原图的 °C 在表格中被写成 ℃。导出后已检查手动切回 CPU 仍能查看原结果。该页使用设备日志和最终操作结果核对，没有逐算子采样。

[界面记录](../evidence/webgpu/ui.json) · [截图](../evidence/webgpu/review.png) · [含原始 OTSL 的 JSON](../evidence/webgpu/page-1.json) · [Markdown](../evidence/webgpu/page-1.md) · [完整 ZIP](../evidence/webgpu/page-1.zip)

## 开发者复现

普通使用无需运行这些测试。复跑需要本机 Chrome、Node.js、安装过锁定依赖的工程和完整模型。若只有源码，按 [README](../README.md) 准备模型和 npm 依赖。下列脚本针对这台 RTX 4060 Ti 的验收条件，调用 `nvidia-smi` 检查余量，要求启动时可用显存至少 3,200 MiB 且 GPU 负载不高于 65%。其他显卡正常使用时没有这个测试限制。

在独立副本中、显卡空闲时顺序执行。命令会写入 `evidence/webgpu/` 和 `.work/gpu-acceptance/`，使用回环端口 18749。只验证现有记录可单独执行最后一行，无需运行推理。

```powershell
node tools/index-offline.mjs
node tests/gpu-cache.mjs
node tests/gpu-cpu-control.mjs
node tests/gpu-ocr.mjs
node tests/gpu-ui.mjs
node --test tests/core.test.mjs tests/backend.test.mjs
```

没有强制忽略图形驱动禁用列表。脚本禁止软件光栅器，使用项目内测试配置，不连接用户的浏览器。所有实测仅限这批输入、硬件与浏览器版本，不能由此推断其他环境的性能或识别准确率。
