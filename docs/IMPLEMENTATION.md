# 浏览器移植说明

## 范围和来源

2026-12-29 开始开发前，在 GitHub 项目搜索、Hugging Face 的 DT-OCR 模型列表和公开网页中检索了 DT-OCR、WebGPU、WASM、ONNX、browser 和离线运行等组合。检索范围内，尚未找到已经成熟、同时提供 DT-OCR 1.0 浏览器推理和整页离线解析的成品。搜索有覆盖范围和时间限制。

- [DT-OCR 参考项目](https://github.com/ant-research/DT-OCR)定义了各任务提示词、裁切与文档输出。其常规整页流程使用 Python、PP-DocLayoutV4 与 vLLM。
- [inclusionAI 官方模型](https://huggingface.co/inclusionAI/DT-OCR-1.0/tree/5013ff115d34528a2b99fe664cc7c03041f9bb15)提供本项目实际使用的 0.8B 视觉语言模型。权重、分词器和配置均固定到同一修订。
- [bartowski 的 GGUF](https://huggingface.co/bartowski/DT-OCR-1.0-GGUF)用于早期运行验证、独立核对和可选快速安装。发布包使用本地重新转换的官方检查点。
- [PP-DocLayoutV4 官方 ONNX](https://huggingface.co/PaddlePaddle/PP-DocLayoutV4_onnx/tree/beb3488e0d7f3a3610d5dc9c2277de8fbdf40d1c)负责版面分类、框坐标、顺序和几何参数。所有区域文字均由 DT-OCR 生成。
- [PaddleX](https://github.com/PaddlePaddle/PaddleX) 和 [OmniDoc 的解码代码](https://github.com/omnidocai/PP-DocLayoutV4/blob/main/v4_layout.py)是几何校正和版面后处理的参考。
- 采用 [wllama](https://github.com/ngxson/wllama) 基于 llama.cpp 的浏览器多模态接口。它可同时载入 Qwen3.5 混合注意力语言模型和视觉编码器，天然支持本项目需要的图像输入与增量解码。其他 Qwen3.5 的 ONNX 发布物没有进入推理路径。

## 数据路径

1. `web/src/raster.mjs` 用浏览器解码图片，或把本地 PDF 的字节交给 PDF.js。按页渲染到白底画布，目标 200 dpi，单页限制 1,600 万像素及 8,192 像素长边。页面切换会释放上张画布。没有调用 PDF 的文本提取接口。
2. `layout-worker.mjs` 在专用 Worker 中创建 ONNX Runtime Web 的 WASM 会话。原图经 RGB 双三次缩放、除以 255、转为 CHW。输入为 `image[1,3,800,800]`、`im_shape=[800,800]` 与 `scale_factor=[800/H,800/W]`。
3. `layout-core.mjs` 解析检测结果、数量、查询索引、相对顺序、相邻关系和几何参数。关系矩阵与后继矩阵为 300 × 300。保留分数大于 0.25 的区域，对后继图断环和拓扑排序，结合相对顺序确定组间次序。滤除重复框与明显嵌套的文字。25 类标签映射至标题、正文、表格、公式、插图或忽略。
4. 自动框按相邻区域距离保留少量边缘。表格右侧和底部最多多取 4 和 5 像素。几何预测可信时按区域执行旋转与透视逆采样。手动画框直接使用用户指定的矩形。单个送入模型的裁切图长边限制为 2,048 像素。
5. `recognizer.mjs` 把任务指令放在图像前，通过本地 PNG 字节和聊天模板调用 wllama，关闭思考和跨区域提示缓存。视觉预处理及编码由本地 llama.cpp 的多模态模块执行。权重对应 patch 16、空间合并 2、均值和标准差各为 0.5，详见 [处理器配置](processor_config.json)。浏览器侧视觉令牌范围设为 64–1,024。
6. 语言模型 24 层，词表 248,320。加载时检查 `qwen35`、层数、词表和图像能力。以温度 0、重复惩罚 1 逐区串行解码，界面流式显示。浏览器上下文 8,192，界面每区最多生成 4,096 个令牌。保留原始返回、结束原因、耗时和用量，输出上限、空结果和异常重复都会标记。
7. `pipeline.mjs` 管理页面、顺序和逐区重试。`format.mjs` 读取 OTSL 的 fcel、ecel、lcel、ucel、xcel、nl，检查跨行列的矩形约束。无法可靠复原的表格保留原文并提示。合并表头用 HTML 表格嵌入 Markdown。CSV 将合并区的延伸位置留空，并对疑似电子表格公式加单引号。公式通过本地 KaTeX 预览，失败时显示原文。

## WebGPU 与 CPU 设备选择

`Start-DT-OCR-WebGPU.cmd` 将 `?device=webgpu` 传给本版本回环页面，`Start-DT-OCR.cmd` 默认选 CPU。浏览器必须在安全上下文内运行。使用 WebGPU 时，`backend.mjs` 检查默认硬件适配器，`recognizer.mjs` 请求卸载所有可用语言层、KQV 与视觉投影，再检查原生层数、模型缓冲区与视觉后端。设备不符、仅软件适配器、未确认语言或视觉设备时会终止本次加载。用户可以主动切回 CPU。

面板根据实际加载日志生成，运行时不安装任何测试观察器。`engine.device` 是引擎最后一次加载的设备快照，`engine.deviceLog` 是筛选后的初始化日志。若用户先后切换后端重试区域，不应仅凭这份文档级快照判断每个旧区域的计算来源。逐图实测数据与观察方法见 [WebGPU 验收](WEBGPU.md)。

## 输出约定

`result.json` 的 `schema` 为 `dt-ocr-web/1`。文档包含来源文件名、模型清单、执行后端及页面列表。每页记录页码、画布尺寸、手动旋转角度、模式、变换参数和区域数组。

| 字段 | 含义 |
| --- | --- |
| `order`、`task`、`label` | 从 1 起的阅读顺序、最终区域类型、原始版面标签 |
| `source`、`score` | 版面模型或手动来源，分数只表示类别检测置信度 |
| `box`、`quad` | 旋转后画布的像素坐标，原点在左上。矩形为左、上、右、下，右下为开边界 |
| `raw`、`edited` | 原始生成和校对稿分别保存。导出展示使用校对稿优先 |
| `finish`、`warning` | 解码结束原因和需要复核的问题。`stop` 只表示模型正常结束 |
| `table.cells` | 从零起算的行列位置、文本、rowspan、colspan |
| `formula`、`image` | 去除外层定界符的 LaTeX，或完整 ZIP 内的相对图片路径 |

## 离线机制和边界

本机 Node 进程提供 `web/` 下的 GET 和 HEAD，只监听 127.0.0.1。COOP 与 COEP 提供多线程 WASM 所需的跨源隔离。页面的 `connect-src` 限定到同源和 blob。启动器用专用浏览器目录，测试还拦截外部 HTTP 请求。

程序、字体、示例与浏览器运行时由 Service Worker 按构建散列缓存。三份模型经流式 SHA-256 和长度校验后写入 OPFS，以散列和文件名作为键。再次加载已缓存文件时检查文件名和长度。如对副本存疑，清除模型副本后重新保存，或执行 `node tools/models.mjs verify` 核对安装目录。

应用不把打开的文档、裁切、识别结果写入离线缓存。导出、剪贴板和浏览器自身的进程管理由本机处理。此设计不提供系统级隔离或加密存储。处理敏感内容时，应使用可信设备并妥善保管导出文件。

浏览器对内存、视觉令牌数和解码长度作了约束。页面规则、标题推断、重叠过滤、几何采样和重试策略与参考 Python 流程有差异。当前未实现跨页续表合并、所有公式自动重试规则、图表数据反演、密码解锁或版面复刻。长文档建议按页码范围分批并及时导出。
