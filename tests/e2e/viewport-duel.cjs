const { chromium } = require('playwright'); const out=[]; let bad=0;
async function audit(p,l){const r=await p.evaluate(()=>({over:document.documentElement.scrollWidth-innerWidth,small:[...document.querySelectorAll('button,a[href],input')].filter(e=>{const b=e.getBoundingClientRect();return b.width>0&&!e.disabled&&!e.closest('.skip')&&e.className!=='skip'&&(b.height<43.5||b.width<43.5)}).map(e=>e.tagName+'.'+e.className)}));const f=r.over>1||r.small.length;if(f)bad++;out.push(`${f?'FAIL':'OK  '} ${l} over=${r.over} kecil=${r.small.join(',')}`)}
(async()=>{const b=await chromium.launch();
for(const [w,h,fs] of [[320,568,150],[667,375,100]]){
 const ctx=await b.newContext({viewport:{width:w,height:h}});const A=await ctx.newPage(),B=await ctx.newPage();
 for(const [n,p] of [['A',A],['B',B]]){await p.goto('http://localhost:4174/');await p.waitForSelector('.cards');if(fs!==100)await p.addStyleTag({content:`html{font-size:${fs}%}`});await p.click('[data-profile].chip');await p.fill('.modal input',n);await p.click('.modal [data-i="1"]');await p.waitForFunction(x=>document.querySelector('.chip')?.textContent.includes(x),n);await p.click('a[data-go="advmath"]');await p.waitForSelector('[data-duel-create]:not([disabled])');}
 const L=`${w}x${h} f${fs}`;await audit(A,L+' dashboard+duel');
 await A.click('[data-count="10"]');await A.click('[data-duel-create]');await A.waitForSelector('.code');await audit(A,L+' lobby host');
 const code=(await A.locator('.code').innerText()).trim();
 await B.click('[data-duel-join]');await B.waitForSelector('.modal input');await audit(B,L+' modal gabung');
 await B.fill('.modal input',code);await B.click('.modal [data-i="1"]');await A.waitForSelector('.countdown',{timeout:8000});await B.waitForSelector('[data-opt]',{timeout:9000});await audit(B,L+' main duel');
 await ctx.close();}
await b.close();console.log(out.join('\n'));console.log('bad=',bad)})().catch(e=>{console.log(out.join('\n'));console.log('CRASH',e.message.slice(0,200))});
