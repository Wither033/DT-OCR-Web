// Synthetic test sheets. They contain no answer files and no PDF text layer.
import {inChrome} from './chrome.mjs';
import {mkdir} from 'node:fs/promises';
await mkdir('web/samples',{recursive:true});
const style=`
*{box-sizing:border-box}
html,body{margin:0;background:white;font-family:Arial,"Microsoft YaHei",sans-serif;color:#172529}
article{width:1140px;height:1460px;padding:108px 108px 85px;position:relative}
h1{font-size:55px;letter-spacing:.015em;margin:0 0 48px;line-height:1.25;font-weight:700;color:#142f34}
h2{font-size:34px;letter-spacing:.02em;margin:55px 0 23px;line-height:1.25}
p{font-size:31px;line-height:1.8;margin:0 0 32px}
table{border-collapse:collapse;width:100%;margin:54px 0 65px;table-layout:fixed}
th,td{border:2px solid #354e53;font-size:29px;height:79px;text-align:center;padding:9px 10px}
th{background:#e6efef;font-weight:600}
.eq{font:44px Georgia;text-align:center;margin:58px 0}
hr{height:8px;border:0;background:#177365;margin:0 0 58px}
.foot{border-top:2px solid #96aaa8;color:#476060;position:absolute;bottom:62px;left:108px;right:108px;padding-top:18px;font:23px Arial;letter-spacing:.08em}
.foot span{float:right}
`;
const pages=[
  `<hr><h1>近岸水质观测记录</h1>
  <p>2026 年 12 月，研究小组在两处观测站完成了 42 次采样。下表列出了各站的样本数量和平均水温。</p>
  <table>
    <tr><th rowspan="2">观测站</th><th colspan="2">观测结果</th></tr>
    <tr><th>样本数</th><th>平均水温 (°C)</th></tr>
    <tr><td>北湾</td><td>17</td><td>18.5</td></tr>
    <tr><td>南港</td><td>25</td><td>19.2</td></tr>
  </table>
  <h2>加权平均值</h2>
  <p>以各站的样本数为权重，计算全区的平均水温。</p>
  <div class="eq"></div>
  <div class="foot">FIELD NOTES &nbsp; / &nbsp; 2026<span>01</span></div>`,
  `<hr><h1>Coastal Water Survey</h1>
  <p>The field team collected 42 samples at two stations in December. North Bay supplied 17 samples and South Harbor supplied 25.</p>
  <h2>Sampling procedure</h2>
  <p>At each location, the team rinsed the bottle twice before taking a sample. The labels include the station code, date and time.</p>
  <h2>Variation across sites</h2>
  <p>The following expression describes the spread of individual measurements around their mean.</p>
  <div class="eq"></div>
  <div class="foot">FIELD NOTES &nbsp; / &nbsp; 2026<span>02</span></div>`
];
await inChrome(async({page})=>{
  for(const [i,content] of pages.entries()) {
    await page.setContent(`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/vendor/math/katex.min.css"><style>${style}</style><article>${content}</article>`);
    await page.evaluate(async i=>{
      const katex=(await import('/vendor/math/katex.mjs')).default;
      katex.render(i===0?String.raw`\bar{T}=\frac{17T_1+25T_2}{42}`:String.raw`s^2=\frac{1}{n-1}\sum_{i=1}^{n}(x_i-\bar{x})^2`,document.querySelector('.eq'),{displayMode:true,trust:false});
      await document.fonts.ready;
    },i);
    await page.locator('article').screenshot({path:'web/samples/page-'+(i+1)+'.png'});
  }
},{profile:'fixtures',viewport:{width:1140,height:1460}});
