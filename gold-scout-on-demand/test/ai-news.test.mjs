import test from 'node:test';
import assert from 'node:assert/strict';
import {createNewsAI,estimateCost} from '../lib/ai.mjs';
import {fetchNews} from '../lib/news-service.mjs';
import {parseCsv} from '../lib/market.mjs';
test('AI does not call a provider without a key or headlines',async()=>{
  let called=false;
  const ai=createNewsAI({fetcher:async()=>{called=true;}});
  assert.equal((await ai([])).status,'not_configured');assert.equal(called,false);
});
test('AI summarizes once and reuses identical headlines',async()=>{
  let calls=0;
  const ai=createNewsAI({apiKey:'test',clock:()=>Date.UTC(2026,11,31),fetcher:async()=>{
    calls++;return {ok:true,json:async()=>({status:'completed',output:[{type:'message',content:[{type:'output_text',text:'أثر غير محسوم'}]}],usage:{input_tokens:1000,output_tokens:100}})};
  }});
  const h=[{title:'Federal Reserve rates',source:'Fed',date:Date.UTC(2026,11,30),relevant:true}];
  assert.equal((await ai(h)).status,'ready');assert.equal((await ai(h)).cached,true);assert.equal(calls,1);
  assert.equal(estimateCost({input_tokens:1000,output_tokens:100}),0.00009);
});
test('news sources fail independently and use a recent calendar snapshot',async()=>{
  const now=Date.UTC(2026,11,31);
  const get=async url=>{
    if(url.includes('bbci.co'))return '<rss><channel><item><title>Gold inflation</title><link>https://example.com</link><pubDate>Thu, 31 Dec 2026 00:00:00 GMT</pubDate></item></channel></rss>';
    throw Error('unavailable');
  };
  const snapshot={checkedAt:now-1000,bls:[{title:'CPI',time:now+60000}],fomc:[{title:'FOMC',time:now+3600000}]};
  const n=await fetchNews(get,{now,snapshot});
  assert.equal(n.ready,true);assert.equal(n.coverage.BLS,'snapshot');assert.equal(n.coverage['BBC World'],'live');
});
test('CSV requires explicit time zones and rejects incomplete bars',()=>{
  const now=Date.UTC(2026,11,31,12,0,30);
  const m=parseCsv('time,open,high,low,close\n2026-12-31T11:59:00Z,3000,3002,2999,3001\n2026-12-31T12:00:00Z,3000,3002,2999,3001',now);
  assert.equal(m.bars.m1.length,1);
  assert.equal(parseCsv('time,open,high,low,close\n2026-12-31T11:59:00,3000,3002,2999,3001',now).quote,null);
});
