# 在浏览器项目中复用

界面与推理代码是独立的原生 ES 模块。以下示例假定当前页面由 `tools/serve.mjs` 提供，模型和前端依赖已经安装，`file` 来自用户选择的本地 File 对象。示例使用与程序相同的推理路径。当前接口为 0.2 版，后续版本可能调整。

## 识别一个区域

```js
import {Recognizer} from './src/recognizer.mjs'
import {openSource, crop, manualRegion} from './src/raster.mjs'

export async function readRegion(file, task, box, signal) {
  const source = await openSource(file)
  const engine = new Recognizer()
  try {
    const page = await source.render(1)
    const bounds = box ?? [0, 0, page.width, page.height]
    const image = crop(page, manualRegion(bounds, task))
    await engine.load({backend: 'cpu', threads: 4, signal})
    return await engine.recognize(image, task, {
      signal,
      maxTokens: 4096,
      onText: text => {
        // Each update is the whole decoded prefix.
        const out = document.getElementById('transcript')
        if (out) out.textContent = text
      }
    })
  } finally {
    await source.destroy()
    await engine.close()
  }
}
```

任务名可选 `text`、`table` 或 `formula`。矩形坐标使用渲染后的画布像素。请保证范围在图内。返回对象中的 `raw` 是原始内容，`finish` 是结束原因，`issue` 为空表示未触发内置异常检查。表格原始结果可传给 `format.mjs` 的 `parseOTSL`，公式可用 `latex` 去除外层定界符。

连续处理多个区域时，建议复用已加载的 Recognizer 并逐个等待解码完成。任务取消时可传入同一 `AbortController.signal`，调用 `abort()` 后等待当前调用结束。

## 选择 WebGPU

上例的 `engine.load` 可替换为以下代码。请求失败时向用户说明原因，让用户决定是否以 `backend: 'cpu'` 再次加载。已经加载的实例需要先 `await engine.close()` 才能更换后端。

```js
const info = await engine.load({backend: 'webgpu', threads: 2, signal})
const {adapter, offloaded, total, vision, language, kvRowsFusion} = info.device
console.log(info.backend, adapter, offloaded, total, language, vision, kvRowsFusion)
```

`info.layers` 是隐藏层数量，`device.total` 还计入输出层。`device.adapter` 来自浏览器，可能隐去具体型号。`info.deviceLog` 只包含启动过程中的设备与缓冲区信息。版面固定使用 CPU WASM。详情见 [后端验证](WEBGPU.md)。

## 按阅读顺序处理 PDF

```js
import {models} from './src/assets.mjs'
import {Recognizer} from './src/recognizer.mjs'
import {Layout} from './src/layout.mjs'
import {openSource} from './src/raster.mjs'
import {DocumentSession} from './src/pipeline.mjs'
import {markdown, structured, bundle} from './src/format.mjs'

export async function parseDocument(file, signal) {
  const source = await openSource(file)
  const engine = new Recognizer()
  const layout = new Layout()
  const doc = new DocumentSession(source, engine, layout)
  try {
    await engine.load({backend: 'cpu', signal})
    const numbers = Array.from({length: source.count}, (_, i) => i + 1)
    await doc.run({numbers, mode: 'auto', margins: false, signal})
    const pages = doc.exported
    const data = structured(pages, source.name, engine.info, await models())
    return {
      markdown: markdown(pages),
      json: data,
      archive: await bundle(pages, data)
    }
  } finally {
    layout.close()
    await doc.destroy()
    await engine.close()
  }
}
```

`numbers` 从 1 起算。`archive` 为浏览器 Blob，里面的 Markdown 使用相对路径引用插图。需要交互调整时，先运行 `await doc.prepare(1)`，编辑 `doc.current.regions` 的顺序或任务类型，再对同一会话调用 `run`。`run` 会复用已准备的分区和已经完成的结果。

## 脱离静态服务

首次准备离线副本时，从 `./src/assets.mjs` 导入并等待 `saveOffline()`。完成后在同一浏览器配置和同一源下调用 `cachedState()` 检查。程序及模型都驻留在浏览器存储中。整个配置目录和本机服务器端口都会影响缓存可见性。

采用自定义静态服务器时，需正确提供 `application/wasm`、模块 MIME 类型、`Cross-Origin-Opener-Policy: same-origin` 和 `Cross-Origin-Embedder-Policy: require-corp`。应用依赖 Web Workers、WebAssembly SIMD 和共享内存。Service Worker 和 OPFS 需要安全上下文。本地可用回环地址。

可执行的完整用例见 [离线页面测试](../tests/browser-document.mjs) 与 [进程重启测试](../tests/cold-start.mjs)。