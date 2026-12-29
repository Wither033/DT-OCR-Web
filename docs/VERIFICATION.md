# 复现转换与浏览器验证

## 0.2.0 显卡验证

[RTX 4060 Ti 记录](WEBGPU.md)包含 WebGPU 语言与视觉后端、显卡管线、CPU 对照、离线重启和用户界面导出的 PDF 首页面。0.2.0 的模型及运行时来自已验证的 0.1.0 Windows 包。两版使用相同的模型修订和转换结果。新版本后端显示和离线升级没有改动模型数据。

## 保留的 0.1.0 CPU 运行记录

2026-12-29 在 Windows x64、Chrome 159.0.8154.113 上运行。使用真实 Chromium 进程的无界面模式，关闭 GPU，DT-OCR 使用 4 个 WASM 线程。页面处于跨源隔离环境，模型日志记录 `offloaded 0/25 layers to GPU` 和 `using CPU backend`。未使用远程识别服务。

| 记录 | 如何核对 |
| --- | --- |
| [扫描 PDF](../web/samples/field-notes.pdf) | 2 页合成样张。每页只含一张栅格图片，生成脚本用 pypdf 检查无可提取文本 |
| [浏览器与模型记录](../evidence/browser-document/verification.json) | 已保存浏览器副本，关闭静态服务，Playwright 设置网络离线，再开新标签页读取本地模型和 PDF |
| [完整 Markdown](../evidence/browser-document/document.md) 和 [结构化 JSON](../evidence/browser-document/result.json) | 两页共定位 17 区，默认跳过 4 个页脚或页码，13 个区域正常结束。可从 JSON 的 raw 字段核对原始生成 |
| [程序导出 ZIP](../evidence/browser-document/document.zip) | 一张含跨行与跨列表头的表格、两道公式、两页文字，包含 HTML、CSV、OTSL 和 TeX |
| [随机裁切输入](../evidence/browser-document/challenge.png) 和 [原始返回](../evidence/browser-document/challenge.json) | 断网后用浏览器随机生成六位数，在画布上绘制，再把 PNG 字节交给文字任务。测试只在生成结果后比较数字 |
| [浏览器重启](../evidence/browser-document/restart.json) 和 [界面导出 ZIP](../evidence/browser-document/from-ui.zip) | 在前一进程退出后重新启动同一测试配置。首次导航前已关闭静态服务，浏览器离线，从界面重新导入随机截图与双页样张 |
| [交互测试](../evidence/ui/verification.json) | 覆盖页码与旋转、分区与排序、手绘缩放、停止后重试、逐格校对和恢复、Markdown、JSON、CSV、TeX、ZIP 下载 |

这次断网后生成的六位数为 `323874`，模型的原始回复是 `Code 323874`。重新运行时数字会变化。识别结果中的“近岸水质观测记录”、北湾 17 份和南港 25 份样本均可直接与输入页核对。合并表头在 Markdown 内对应 `rowspan="2"` 和 `colspan="2"`。公式在 JSON 中保留模型返回的空格和定界符，预览时交给 KaTeX 排版。整套浏览器进程退出并离线重启后，通过界面重新识别两页，实际下载的 ZIP 中 Markdown 与前一轮逐字节相同，全部区域的原始输出也一致。识别可能改变字符间距和单位的写法，例如图中的 `°C` 被识别为 `℃`。

`normalStops` 表示模型正常生成结束。`externalRequests` 和 `errors` 是测试期间观察到的应用请求和未捕获页面错误。这组旧版用例仅覆盖 CPU，未衡量真实文档准确率。

## 模型来源与校验

| 用途 | 上游文件和转换 | 发布文件字节数 |
| --- | --- | ---: |
| 语言解码 | inclusionAI/DT-OCR-1.0 的 model.safetensors，转为 Q8_0 | 811,841,472 |
| 视觉编码 | 同一检查点的视觉权重，转为 F16 mmproj | 204,986,912 |
| 版面 | PaddlePaddle/PP-DocLayoutV4_onnx 的 inference.onnx，原样保留 | 136,832,715 |

- [官方原始文件逐项 SHA-256](../tools/source-sha256.txt) 固定在 `5013ff115d34528a2b99fe664cc7c03041f9bb15`。主文件为 1,706,030,528 字节。
- [交付文件的修订和 SHA-256](../tools/official-models.json)、[可选公开 GGUF 清单](../tools/public-models.json)、[实际运行时清单](../web/models.json) 分开保存。切换模型来源后，以运行时清单为准。
- 采用 [llama.cpp 08c00f2](https://github.com/ggml-org/llama.cpp/tree/08c00f2becc85024ef5cb4d705e402bf9a65b0a0) 的转换器，下载归档的校验值也在 `tools/models.mjs` 中固定。环境使用 Python 3.14.3、PyTorch 2.11.0+cpu、Transformers 5.9.0 和 [锁定依赖](../tools/convert-requirements.txt)。
- 配置中 `mtp_num_hidden_layers` 为 1，原始 safetensors 去除元数据后有 473 个实际张量，未找到 MTP 权重。语言转换显式指定 `--no-mtp`。保留 Qwen3.5 的 24 层主体与单独的视觉编码器。
- 上游脚本对 RoPE 类型 `default` 给出了提示，导出时使用无缩放和 `[11,11,10,0]` 的 M-RoPE 分段。Q8_0 转换报告部分除法、舍入及强制转换的 NumPy 数值警告。对此做了下面的独立核对。

**实测重建和张量核对**。再次从相同官方源文件运行 `convert --rebuild-check` 后，两份 GGUF 的字节数和 SHA-256 与安装目录相同。[张量审计记录](../evidence/model-provenance.json) 中的浮点权重和 23,496,704 个 Q8_0 块的缩放值全部为有限数，448 个缩放值为零。与 bartowski 公开版本的 151 个 Q8_0 张量逐字节相同。133 个 F32 张量中有 7 个 `ssm_a` 数组共 8 个数存在差异，最大绝对差约 2.98 × 10⁻⁸。公开版还包含额外的量化元数据。视觉 GGUF 的整文件校验值一致。

## 重建命令

在工程根目录运行。已安装同来源文件时，普通安装会检查并复用现有模型。需要验证重新转换时，请使用专门的重建选项。

```powershell
.\Setup-DT-OCR.cmd build
node tools/models.mjs source
node tools/models.mjs convert
node tools/models.mjs verify
node tools/models.mjs convert --rebuild-check
```

`source` 用于单独下载和校验官方源文件，`convert` 会自动执行此步骤。脚本把虚拟环境、下载和转换结果放在 `.work/` 中，完成后才将验证通过的结果安装进 `web/models/`。重建检查将中间结果留在 `.work/install-convert/`，保持当前安装不变。以下是脚本实际调用的两个转换命令在 Windows 下的等价写法，通常无需另行执行。

```powershell
.\.work\venv\Scripts\python.exe -B .work\converter\convert_hf_to_gguf.py .work\source\DT-OCR-1.0 --outfile .work\install-convert\DT-OCR-1.0-Q8_0.gguf --outtype q8_0 --no-mtp
.\.work\venv\Scripts\python.exe -B .work\converter\convert_hf_to_gguf.py .work\source\DT-OCR-1.0 --outfile .work\install-convert\mmproj-DT-OCR-1.0-f16.gguf --outtype f16 --mmproj
```

若目标文件与待安装模型不同，工具默认停止。确需换来源时，在 `public` 或 `convert` 后增加 `--replace`，原文件将备份到 `.work/previous-models/`。不同机器或数学库可能影响浮点末位。工具默认拒绝未知散列。仅当已核查本地工具链和差异后，才可用 `--accept-local-build` 记录本机散列。标准 Windows 打包仍要求与发布清单完全匹配。

独立检查模型张量时可使用以下命令。如需对比公开 GGUF，将 [公开清单](../tools/public-models.json) 中前两个文件放入 `.work/verified-public/`，再追加 `--compare .work/verified-public`。脚本会先校验每个文件的摘要。

```powershell
.\.work\venv\Scripts\python.exe -B tools\inspect-gguf.py --out .work\model-audit.json
```

## 复跑界面与离线测试

测试依赖 `playwright-core` 和本机 Chrome。可用 `DT_CHROME` 指向已安装的浏览器。测试按下面顺序运行，会更新 `evidence/` 中的演示材料。测试浏览器单独使用 `.work/browser-offline-probe/` 和端口 18746。请按顺序执行，重启用例复用上一步离线缓存。

```powershell
node tools/index-offline.mjs
node --test tests/core.test.mjs tests/backend.test.mjs
node tests/ui.mjs
node tests/browser-document.mjs
node tests/cold-start.mjs
node tools/launch.mjs --headless-check
```

0.2.0 在原 15 项基础上增加 10 项检查，共 25 项。覆盖模型清单、离线索引、表格与几何处理、导出包、回环服务、设备校验、WASM 函数名、实际图调度记录、CPU 对照和离线升级清单。复核已有 WebGPU 记录可仅运行测试命令。重新生成显卡记录需要独立硬件验收，步骤见 [WebGPU 验收](WEBGPU.md)。

浏览器整页用例将每区输出限制为 1,024 个令牌。实际界面默认允许 4,096 个令牌。两条路径都只使用浏览器运行时。`tests/sample-pages.mjs` 可以重建两张合成的示例页，`tests/sample-pdf.py` 用 reportlab 和 pypdf 把它们制作为纯图片 PDF 并检查结构。成品已带生成好的样张，运行和测试无需再生成。

## 打包与验证

`tools/pack.mjs` 按白名单创建轻量源码 ZIP 和完整 Windows x64 ZIP，排除开发缓存、浏览器配置、虚拟环境、原始检查点和用户导出目录。仅打源码包可运行 `node tools/pack.mjs --source-only`。Windows 包会对照 279 项固定清单，逐个核对模型、浏览器运行库和 Node.js，另行检查离线索引与打包文件是否一致。完整发布使用如下命令。

```powershell
node tools/index-offline.mjs
node tools/node-runtime.mjs
node tools/pack.mjs
.\tools\verify-package.ps1 -Archive .\release\DT-OCR-Web-0.2.0-source.zip
.\tools\verify-package.ps1 -Archive .\release\DT-OCR-Web-0.2.0-windows-x64.zip
Get-FileHash .\release\*.zip -Algorithm SHA256
```

`release/SHA256SUMS.txt` 记录整包摘要。每个 ZIP 根目录也有一份 `SHA256SUMS.txt`，供独立的 .NET 校验脚本逐项读取、解压并复算。校验值用于检查文件是否一致，不能证明文件来自某个可信身份。
