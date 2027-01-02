import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { isOffer, walk } from '../src/engine/analyze';
import { Live, closeBrowser, openContext } from '../src/engine/capture';
import { quizRules, type Step } from '../src/engine/quiz';
import { DEMO_PROFILE } from '../src/engine/demo';

// Квиз как у настоящих сервисов: отзывы посередине, «Skip» рядом с «Continue», неактивная кнопка до ответа, загрузка, итог и тарифы.
const PAGE = `<body style="margin:0;font:16px sans-serif"><div id="a"></div><script>
const q=(t,n,o,pre)=>({t,n,o,pre}),S=[q('Pick your age','1/4',['18-24','25-34','35+']),{t:'Loved by people like you',info:1},q('Where do you want to post?','2/4',['TikTok','Shorts','Reels']),q('How many posts a day do you want?','3/4',['1 post','3 posts','5 posts'],1),{t:'How we fix that',tabs:['No ideas','No time','No money']},q('Pick a style','4/4',['Photo','Anime','Neon'],0),{t:'Building your plan…',load:1},{t:'Your plan is ready to view',cta:'See my plan'},{t:'Choose your plan',pay:1}];
window.clicks=[];let i=0;const B=(t,f,x='')=>'<button '+x+' onclick="clicks.push(this.innerText);'+f+'" style="display:block;width:300px;height:50px;margin:8px">'+t+'</button>';
function go(){i++;draw()}function pick(e){document.querySelectorAll('.o').forEach(x=>x.setAttribute('aria-pressed',x===e));document.getElementById('c').disabled=false}
function draw(){const s=S[i],top=(s.n?'<span>'+s.n+'</span>':'')+B('Skip','i=S.length-1;draw()');let h=(s.load||s.pay||s.cta?'':top)+'<h1>'+s.t+'</h1>';
if(s.o)h+=s.o.map((o,k)=>B(o,i?'pick(this)':'go()','class="o" aria-pressed="'+(s.pre===k)+'"')).join('')+(i?B('Continue','go()','id="c" '+(s.pre===undefined?'disabled':'')):'');
if(s.tabs)h+=s.tabs.map((o,k)=>B(o,'','class="o" aria-pressed="'+(k===0)+'"')).join('')+B('Continue','go()');if(s.info)h+='<p>“It works”, says Ann</p>'+B('Continue','go()');
if(s.load){h+='<p id="p">0%</p>';let n=0;const t=setInterval(()=>{n+=5;document.getElementById('p').textContent=n+'%';if(n>=100){clearInterval(t);go()}},130)}
if(s.cta)h+=B(s.cta,'go()');if(s.pay)h+='<p>3-day trial</p>'+B('1 month $4.99 for 3 days','','class="o"')+B('3 months $18.99/mo','','class="o"')+B('Continue','');document.getElementById('a').innerHTML=h}draw()</script>`;
let dir = ''; afterAll(async () => { await closeBrowser(); if (dir) await rm(dir, { recursive: true, force: true }); });

it('квиз проходится целиком и останавливается перед оплатой', async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'iianaliz-walk-')); const ctx = await openContext('phone'), page = await ctx.newPage(), steps: Step[] = [];
  await ctx.route('https://quiz.example/**', r => r.fulfill({ body: PAGE, contentType: 'text/html; charset=utf-8' }));
  await walk(new Live(page, dir, 'phone'), 'https://quiz.example/', async s => { steps.push(s); });
  expect(steps.map(s => s.role)).toEqual(['question', 'info', 'question', 'question', 'info', 'question', 'result', 'offer']);
  const clicks = await page.evaluate('clicks') as string[]; expect(clicks).not.toContain('Skip'); expect(clicks.at(-1)).toBe('See my plan');
  const r = quizRules(steps, DEMO_PROFILE), rules = r.drafts.map(d => d.draft.rule); expect(rules).not.toContain('quiz-twins'); expect(rules).not.toContain('quiz-progress'); expect(r.notes.join()).toContain('stopped at the pricing screen'); await ctx.close();
}, 60_000);
it('вопрос о бюджете не путается с тарифами', () => { expect(isOffer('What is your monthly budget? $100–500 $500–1000 Continue')).toBe(false); expect(isOffer('How much do you earn? $2,000 a month')).toBe(false); expect(isOffer('1 Month $24.99 $0.83 per day 3 Months $18.99/mo')).toBe(true); expect(isOffer('Try 7 days free trial, then $9')).toBe(true); });
