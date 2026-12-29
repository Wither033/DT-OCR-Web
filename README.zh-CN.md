# DT-OCR Web

在浏览器里把扫描页、截图和 PDF 转成可校对的 Markdown、表格和 LaTeX。文字、表格结构和公式都来自 [DT-OCR 1.0](https://huggingface.co/inclusionAI/DT-OCR-1.0)。[PP-DocLayoutV4](https://huggingface.co/PaddlePaddle/PP-DocLayoutV4_onnx) 在本地找区域并决定阅读顺序。

**独立社区移植 · 0.2.0 · Apache-2.0**　[English](docs/README.en.md) · [WebGPU 实机记录](docs/WEBGPU.md) · [实际输出](evidence/webgpu/page-1.md) · [转换与验证](docs/VERIFICATION.md) · [实现与边界](docs/IMPLEMENTATION.md) · [浏览器调用示例](docs/API.md)

![扫描文档识别与校对](evidence/webgpu/review.png)

**0.2.0 已在 RTX 4060 Ti 8 GB 上完成断网识别。** Chrome 159 的 WebGPU 后端加载 25/25 层（含输出层），视觉编码也使用 WebGPU。三张样图的模型计算图中未观察到 CPU 回退。版面分析使用 CPU WASM。[PDF 导出包](evidence/webgpu/page-1.zip)和[设备日志](evidence/webgpu/device.log.txt)可以直接核对。

## Windows 离线包

1. 从 [v0.2.0 Release](https://github.com/Wither033/DT-OCR-Web/releases/tag/v0.2.0) 下载 `DT-OCR-Web-0.2.0-windows-x64.zip`，完整解压到可写的固定目录，例如 `V:\Apps\DT-OCR-Web`。电脑上需要较新的 64 位 Chrome 或 Edge。实测环境为 Windows x64 和 Chrome 159。
2. 双击 **Start-DT-OCR-WebGPU.cmd** 使用显卡，或双击 **Start-DT-OCR.cmd** 使用 CPU。程序会打开独立的浏览器窗口。保持启动窗口开启，完成后关闭浏览器窗口即可退出。
3. 先点首页的 **中文** 示例，再点 **开始识别**。首次启动要校验和加载约 1.15 GB 权重，慢速磁盘可能需要几分钟。看到“离线测试 24680”后，可以试用 **双页 PDF**。
4. 选择 **完整包 ZIP** 并导出。专用窗口默认将文件保存到项目的 `exports/` 目录。刷新、替换或关闭文档前请先导出，未保存的校对稿不会自动恢复。

离线包内含已转换的语言和视觉权重、版面模型、浏览器组件以及用于提供本机静态文件的 Node.js。**首次打开也可以断开互联网**，无需安装 Python、Node.js 或其他推理服务。启动器只在 `127.0.0.1:18743` 提供静态资源，原始文件在浏览器中读取和识别。直接双击 `web/index.html` 无法启用所需的跨源隔离。

默认保存一份约 1.2 GB 的浏览器离线副本。解压后请再留出足够的缓存、临时空间和导出空间。右上角 **模型与设置** 可取消自动保存、移除副本或释放模型。取消缓存后仍可使用本机静态文件。浏览器可能因存储压力回收副本，请保留安装目录。

### 确认显卡和改用 CPU

加载后，右上角显示运行库实际报告的设备和层数。打开 **模型与设置** 可单独查看显卡、语言层数、视觉后端与加载日志。Chrome 可能只提供显卡厂商和架构。部分层或视觉编码使用 CPU 时，界面会显示「混合」。加载失败时请点 **改用 CPU**，再次开始识别。程序不会把单纯存在 WebGPU API 当成模型已在显卡上运行。

本机测试的可选 K/V 行融合优化不可用，常规注意力仍在 WebGPU 上运行。文档预处理、版面定位、分词和采样仍有 CPU 工作。测试覆盖范围、设备身份、推理日志和限制见 [WebGPU 记录](docs/WEBGPU.md)。

### 已有 0.1.0 完整包，离线升级

原版本可以保留在原目录。把新版 `DT-OCR-Web-0.2.0-source.zip` **单独解压**，与已经解压的 `DT-OCR-Web-0.1.0` 文件夹并排。在新版目录打开 PowerShell，执行下面两行。模型不需要重新下载或转换。

```powershell
.\Reuse-DT-OCR.cmd
.\Start-DT-OCR-WebGPU.cmd
```

旧文件夹不在相邻位置时，改用 `.\Reuse-DT-OCR.cmd "V:\Apps\DT-OCR-Web-0.1.0"`。请只指定可信的旧版 Windows 完整包，因为此命令使用它自带的 Node.js。也可以使用已安装的 Node.js 调用 `node tools/reuse-runtime.mjs "V:\Apps\DT-OCR-Web-0.1.0"`。

工具按[固定清单](tools/runtime-sha256.txt)检查并复制 279 个文件到新目录，包括 3 份模型、275 个浏览器组件和 Node.js。原版保持不变，新版已有文件若校验不符将停止。不会拷贝浏览器配置、文档或导出目录。请额外预留约 1.4 GB 安装空间和可选的浏览器副本空间。仅使用程序无需安装 npm 依赖，重新打包或执行开发测试时需要。

## 识别和校对

| 输入 | 操作 |
| --- | --- |
| 整页或多页 PDF | 选择自动分区。先查看分区，可指定当前页、全部页面或 `1, 3-5`。默认跳过页眉、页脚和页码 |
| 已裁好的截图 | 拖入、粘贴或选择文件，再切换到单区文字、表格或公式 |
| 只需要几个区域 | 选手动框选和区域类型，拖出矩形。按 Esc 退出绘制，点选方框后可拖动或拉四角调整 |
| 分区不准确 | 在右边改类型、忽略多余区域或调整顺序。单击重试按钮只重新识别该区 |
| 表格与公式 | 逐个单元格编辑，可切换 OTSL 源码。公式可编辑 LaTeX，应用后本地预览。Ctrl+Enter 应用，Esc 取消 |
| 较长任务 | 可以停止和继续，已完成区域保留在当前页面中。完成后再次识别有覆盖提示 |

完整 ZIP 内有 `document.md` 和 `result.json`，并按内容附带 `tables/` 中的 CSV、HTML、OTSL，`formulas/` 中的 TeX 和 `images/` 中的 PNG。HTML 表格保留合并表头，JSON 保留区域坐标、原始输出和校对稿。单独导出 Markdown 时，插图使用文字占位。

## 运行限制

- 支持 PDF、PNG、JPEG、WebP、BMP 和 AVIF。一次一个文件，最大 512 MiB。加密 PDF 请先在本机解锁。
- WebGPU 入口默认最多 2 个推理 CPU 线程，CPU 入口默认最多 4 个。显存紧张时可以改用 CPU，内存紧张时可以分批、减少线程。暂未实测其他显卡或浏览器。
- 页面按约 200 dpi 渲染，有像素上限。小字、模糊扫描、复杂多栏和超长表格可能漏识别或截断。必要时把大区域拆为多个框。金额、编号和公式请对照原图复核。
- 本次验证使用自制图片和无文本层 PDF。结果只说明测试输入的实际表现。没有在此浏览器版本上复现官方评测指标。

## 从源码安装

从头构建时需要联网准备依赖与模型。已有 0.1.0 完整包可按上节在本地复制全部运行文件。建议使用 Node.js 24.14.0 和 npm，至少 Node.js 22.15。准备好 `curl`。官方转换还要有 `tar`、[uv](https://github.com/astral-sh/uv) 和可供 uv 使用的 Python 3.14。脚本在项目 `.work/` 下创建开发环境、临时目录和下载缓存。

在源码根目录打开 PowerShell，按需要选一种模型来源。

**使用官方原始权重转换**。本次发行包采用这一路径。转换在 CPU 完成，建议为源码、缓存和中间文件留出 10 GB 以上空间。

```powershell
.\Setup-DT-OCR.cmd convert
.\Start-DT-OCR-WebGPU.cmd
```

**快速安装同一模型的公开 GGUF**。此路径不需要 Python，下载的是 [bartowski 的 DT-OCR GGUF](https://huggingface.co/bartowski/DT-OCR-1.0-GGUF) 和同一份官方版面模型。不同来源的语言文件校验值不同，界面导出的 JSON 会注明实际来源。

```powershell
.\Setup-DT-OCR.cmd public
.\Start-DT-OCR.cmd
```

只构建前端可运行 `.\Setup-DT-OCR.cmd build`。已安装依赖后，以下跨平台 Node 命令可单独使用。其他操作系统的启动器和转换结果尚未验证，可直接通过命令打印的本机地址打开应用。

```sh
node tools/vendor.mjs
node tools/models.mjs convert
node tools/index-offline.mjs
node tools/models.mjs verify
node tools/serve.mjs
```

原始文件、转换器版本、实际执行参数、重新构建、端到端测试和生成 ZIP 的步骤见 [验证与复现](docs/VERIFICATION.md)。开发时修改 `web/` 内容后，请运行 `node tools/index-offline.mjs`，重新打开启动器并刷新，以更新离线程序。

## 常见问题

- **无法找到浏览器**。在启动前为当前 PowerShell 会话设置 `$env:DT_CHROME`，值为浏览器可执行文件的完整路径。
- **显卡不可用**。检查浏览器是否支持硬件 WebGPU。可直接打开 CPU 入口或在设置中选择 **改用 CPU**。无需更改系统显卡配置。
- **端口被占用**。先确认程序是否已经打开。也可设置 `$env:DT_PORT='18753'` 再启动。更换端口会使用独立的浏览器存储空间。
- **副本保存失败**。确认目录和存储配额，关闭隐私模式。可在设置里取消保存副本后重试。校验失败时从完整包恢复模型文件。
- **放错目录或旧版界面未更新**。请完整解压新版本到独立目录。专用配置首次启动时会记录导出目录。移动旧安装时请检查浏览器下载位置。

## 许可与致谢

原创部分采用 [Apache License 2.0](LICENSE)。模型、参考实现、浏览器库和 Node.js 分别遵循其上游许可。详见 [NOTICE](NOTICE) 与 [licenses/](licenses/)。感谢 [蚂蚁数科 DT-OCR](https://github.com/ant-research/DT-OCR)、PaddlePaddle、llama.cpp、wllama、ONNX Runtime Web 和 PDF.js 的贡献者。
