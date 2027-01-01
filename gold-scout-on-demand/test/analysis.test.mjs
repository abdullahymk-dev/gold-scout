import test from 'node:test';
import assert from 'node:assert/strict';
import {analyze,analyzeBars,candles,watchScenarios,assessCandleDirection} from '../lib/analysis.mjs';
import {marketFromMinutes} from '../lib/market.mjs';
import {parseBls,parseFeed,parseFomc,newsBlocked} from '../lib/news.mjs';
test('empty and stale prices never yield a signal',()=>{
  assert.equal(analyze([]).status,'stale');
  assert.equal(analyze([{time:1,price:3000}],{now:1000000,newsReady:true}).status,'stale');
});
test('a candle close cannot confirm a current quote',()=>{
  const now=Date.UTC(2026,11,30,12,0,10);
  assert.equal(analyzeBars({}, {time:now,price:3000,kind:'candle_close'}, {now,newsReady:true}).status,'stale');
});
test('historical levels remain visible without a fresh quote or a trade',()=>{
  const end=Date.UTC(2026,11,30,12),now=end+86400000;
  const minutes=Array.from({length:720},(_,i)=>({
    time:end-(720-i)*60000,open:3000+i/100,high:3001+i/100,
    low:2999+i/100,close:3000.5+i/100}));
  const market=marketFromMinutes(minutes,now);
  const result=analyzeBars(market.bars,market.quote,{now,newsReady:true});
  assert.equal(result.status,'stale');assert.equal(result.trade,null);
  assert.ok(result.levels);assert.equal(result.levels.historical,true);
  assert.equal(result.levels.asOf,end);
});
test('limited history shows provisional levels without a trade',()=>{
  const now=Date.UTC(2027,0,1,12,2,10),end=Math.floor(now/60000)*60000;
  const minutes=Array.from({length:62},(_,i)=>({
    time:end-(62-i)*60000,open:3000+i/100,high:3001+i/100,
    low:2999+i/100,close:3000.5+i/100}));
  const market=marketFromMinutes(minutes,now);
  const result=analyzeBars(market.bars,{time:now,price:3001,kind:'stream_tick'},{now,newsReady:true});
  assert.ok(result.levels);assert.equal(result.levels.limited,true);
  assert.equal(result.trade,null);assert.notEqual(result.status,'signal');
});
test('conditional scenarios have directional stops, targets and risk limits',()=>{
  const now=Date.UTC(2027,0,1,12),bars=Array.from({length:8},(_,i)=>({
    time:now-(8-i)*60000,high:3000+i*0.01+0.1,low:3000+i*0.01}));
  const [buy,sell]=watchScenarios(bars,{now,fresh:true});
  assert.equal(buy.side,'BUY');assert.ok(buy.stop<buy.entryLow && buy.entryHigh<buy.tp1 && buy.tp1<buy.tp2);
  assert.equal(sell.side,'SELL');assert.ok(sell.stop>sell.entryHigh && sell.entryLow>sell.tp1 && sell.tp1>sell.tp2);
  assert.equal(buy.historical,false);
  assert.equal(watchScenarios(bars,{now,fresh:false,cost:2})[0].riskWithinLimit,false);
  assert.deepEqual(watchScenarios(bars.slice(1),{now}),[]);
});
test('candle direction prefers the aligned higher-timeframe scenario',()=>{
  const trend=(count,step)=>Array.from({length:count},(_,i)=>({
    time:i*60000,open:3000+i*step,close:3000+i*step+0.08,
    high:3000+i*step+0.1,low:3000+i*step}));
  const result=assessCandleDirection({h1:trend(8,0.2),m15:trend(8,0.1),m5:trend(8,0.06),m1:trend(8,0.02)});
  assert.equal(result.preferredSide,'BUY');assert.ok(result.confidence>50);
  const flat=trend(8,0);
  assert.equal(assessCandleDirection({h1:flat,m15:flat,m5:flat,m1:flat}).preferredSide,null);
});
test('candles exclude open bars and do not bridge gaps',()=>{
  const samples=[0,1,3,4].map(i=>({time:i*60000+1000,price:100+i}));
  assert.equal(candles(samples,1,5*60000).length,2);
  assert.equal(candles(samples,1,4*60000).length,1);
});
test('insufficient history stays in warmup',()=>{
  const now=Date.now(),s=Array.from({length:50},(_,i)=>({time:now-(50-i)*30000,price:3000+i}));
  assert.equal(analyze(s,{now,newsReady:true}).status,'wait');
});
test('BLS Eastern daylight and standard time conversion',()=>{
  const ics='BEGIN:VEVENT\nDTSTART;TZID=US-Eastern:20260710T083000\nSUMMARY:Employment Situation\nEND:VEVENT\nBEGIN:VEVENT\nDTSTART;TZID=US-Eastern:20260110T083000\nSUMMARY:Consumer Price Index\nEND:VEVENT';
  assert.deepEqual(parseBls(ics).map(x=>new Date(x.time).toISOString()),['2026-07-10T12:30:00.000Z','2026-01-10T13:30:00.000Z']);
});
test('news pause and headline parsing',()=>{
  const h=parseFeed('<rss><channel><item><title>Federal Reserve interest rate decision</title><link>https://example.com</link><pubDate>Mon, 01 Jun 2026 12:00:00 GMT</pubDate></item></channel></rss>','Fed');
  assert.equal(h.length,1);assert.equal(h[0].urgent,true);
  assert.equal(newsBlocked({events:[{time:1000}],headlines:[]},2000),true);
});
test('FOMC decision calendar parsing',()=>{
  const html='<h4><a id="1">2027 FOMC Meetings</a></h4><div class="row fomc-meeting"><div class="fomc-meeting__month"><strong>January</strong></div><div class="fomc-meeting__date">26-27</div>';
  assert.equal(new Date(parseFomc(html)[0].time).toISOString(),'2027-01-27T19:00:00.000Z');
});
test('signals respect news and risk limits',()=>{
  const now=Date.UTC(2026,11,30,12,0,10);
  const start=Math.floor(now/3600000)*3600000-36*3600000;
  const s=Array.from({length:36*120+1},(_,i)=>({time:start+i*30000,price:3000+i*0.001}));
  const signal=analyze(s,{now,newsReady:true,cost:0.3});
  assert.equal(signal.status,'signal');
  assert.equal(signal.trade.side,'BUY');
  assert.ok(signal.trade.risk<=1.5);
  assert.notEqual(analyze(s,{now,newsReady:false}).status,'signal');
  assert.notEqual(analyze(s,{now,newsReady:true,cost:2}).status,'signal');
  assert.notEqual(analyze(s,{now,newsReady:true,blocked:true}).status,'signal');
});
test('sell targets and stop are oriented correctly',()=>{
  const now=Date.UTC(2026,11,30,12,0,10);
  const start=Math.floor(now/3600000)*3600000-36*3600000;
  const s=Array.from({length:36*120+1},(_,i)=>({time:start+i*30000,price:3100-i*0.001}));
  const result=analyze(s,{now,newsReady:true});
  assert.equal(result.status,'signal');
  const t=result.trade;
  assert.equal(t.side,'SELL');
  assert.ok(t.stop>t.entryHigh && t.entryLow>t.tp1 && t.tp1>t.tp2);
  assert.ok(t.risk<=1.5);
  assert.ok(Math.abs((t.stop-t.price)*2-(t.price-t.tp1))<1e-8);
});
test('direction reports all requested timeframes including four hours',()=>{
  const trend=(minutes,count,step)=>Array.from({length:count},(_,i)=>({
    time:i*minutes*60000,open:3000+i*step,close:3000+i*step+0.08,
    high:3000+i*step+0.1,low:3000+i*step}));
  const result=assessCandleDirection({m1:trend(1,8,0.02),m5:trend(5,8,0.03),
    m15:trend(15,8,0.04),h1:trend(60,8,0.05),h4:trend(240,8,0.06)});
  assert.equal(result.preferredSide,'BUY');
  assert.deepEqual(Object.keys(result.timeframes),['m1','m5','m15','h1','h4']);
  assert.equal(result.timeframes.h4.bias,'BUY');
});
test('missing most recent closed bar cannot reuse old signals',()=>{
  const now=Date.UTC(2026,11,30,12,0,10);
  const start=now-8*3600000;
  const s=Array.from({length:960},(_,i)=>({time:start+i*30000,price:3000+i*0.015}))
    .filter(x=>x.time<now-180000);
  assert.notEqual(analyze(s,{now,newsReady:true}).status,'signal');
});
test('stale quotes are rejected even with sufficient history',()=>{
  const now=Date.UTC(2026,11,30,12,0,10);
  const start=now-8*3600000;
  const s=Array.from({length:960},(_,i)=>({time:start+i*30000,price:3000+i*0.015}))
    .filter(x=>x.time<now-120000);
  assert.equal(analyze(s,{now,newsReady:true}).status,'stale');
});
