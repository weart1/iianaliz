// Учебный креатив вымышленного бренда. Запуск из корня: node film/ad.mjs
import { chromium } from 'playwright'; import { readFileSync } from 'fs';
const R='public/landing/',b=f=>readFileSync(f).toString('base64');
const br=await chromium.launch(),p=await br.newPage({viewport:{width:1080,height:1350}});
await p.setContent(`<style>@font-face{font-family:Inter;src:url(data:font/woff2;base64,${b(R+'fonts/inter.woff2')});font-weight:100 900}*{margin:0}body{width:1080px;height:1350px;background:#d9dcdc;font-family:Inter;position:relative;overflow:hidden;color:#1f2a2e}
.i{position:absolute;left:0;bottom:0;width:1080px;height:1010px;background:url(data:image/webp;base64,${b(R+'inhouse.webp')}) 24% 50%/auto 1010px;-webkit-mask:linear-gradient(transparent,#000 130px)}
#h{position:absolute;left:72px;top:150px;font:650 104px/1.02 Inter;letter-spacing:-.045em}#l{position:absolute;left:72px;top:66px;font:600 36px/1.2 Inter;letter-spacing:-.02em;display:flex;gap:12px;align-items:center}#l i{width:30px;height:30px;border-radius:50%;background:#7a4a2b}
.g{position:absolute;left:0;right:0;bottom:0;height:260px;background:linear-gradient(transparent,#1a1410cc)}#s{position:absolute;left:72px;bottom:58px;color:#fff;font:450 25px/1.35 Inter}</style>
<div class="i"></div><div class="g"></div><div id="l"><i></i>Nord Coffee</div><div id="h">Better mornings<br>start here</div><div id="s">Fresh coffee beans every month, roasted the day we ship</div>`);
await p.evaluate(()=>document.fonts.ready);await p.waitForTimeout(300);
console.log(await p.evaluate(()=>['l','h','s'].map(i=>{const r=document.createRange();r.selectNodeContents(document.getElementById(i));const q=r.getBoundingClientRect();return[i,q.x|0,q.y|0,q.width|0,q.height|0]})));
const png=await p.screenshot();await br.close();
const sharp=(await import('sharp')).default;await sharp(png).webp({quality:90}).toFile('public/demo/creative.webp');
