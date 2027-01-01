import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMinuteSeries,parsePeriodSeries,aggregateBars,getMarket,parseLatestQuote,marketFromMinutes} from '../lib/market.mjs';
test('minute series excludes open, invalid and disjoint bars',()=>{
  const now=Date.UTC(2026,11,30,12,0,30);
  const bar=minute=>({datetime:'2026-12-30 11:'+String(minute).padStart(2,'0')+':00',open:'3000',high:'3002',low:'2999',close:'3001'});
  const result=parseMinuteSeries([bar(55),bar(56),bar(58),bar(59),{...bar(57),high:'1'},
    {...bar(59),datetime:'2026-12-30 12:00:00'}],now);
  assert.equal(result.length,2);
  assert.equal(new Date(result[0].time).getUTCMinutes(),58);
});
test('aggregation preserves OHLC and excludes partial periods',()=>{
  const start=Date.UTC(2026,11,30,11,55);
  const m=Array.from({length:5},(_,i)=>({time:start+i*60000,open:3000+i,high:3002+i,low:2999+i,close:3001+i}));
  const out=aggregateBars(m,5,start+300000);
  assert.equal(out.length,1);
  assert.deepEqual([out[0].open,out[0].high,out[0].low,out[0].close],[3000,3006,2999,3005]);
  assert.equal(aggregateBars(m,5,start+240000).length,0);
});
test('market builds complete four-hour candles from minute data',()=>{
  const start=Date.UTC(2026,11,30,0,0);
  const minutes=Array.from({length:480},(_,i)=>({time:start+i*60000,open:3000+i,
    high:3002+i,low:2999+i,close:3001+i}));
  const market=marketFromMinutes(minutes,start+480*60000);
  assert.equal(market.bars.h4.length,2);
  assert.deepEqual([market.bars.h4[0].open,market.bars.h4[0].close],[3000,3240]);
  assert.equal(market.bars.h4[0].count,240);
});
test('four-hour history parser keeps only completed valid candles',()=>{
  const now=Date.UTC(2026,11,30,12,0,30);
  const bar=(hour,close='3001')=>({datetime:`2026-12-30 ${String(hour).padStart(2,'0')}:00:00`,
    open:'3000',high:'3002',low:'2999',close});
  const result=parsePeriodSeries([bar(0),bar(4),bar(8,'2998'),bar(12)],240,now);
  assert.deepEqual(result.map(b=>new Date(b.time).getUTCHours()),[0,4]);
});
test('provider failures are not converted into fabricated candles',async()=>{
  await assert.rejects(getMarket('test',async()=>({status:'error'})));
});
test('latest quote requires a valid update time, not the candle opening time',()=>{
  const time=Date.UTC(2026,11,30,11,59,40);
  assert.deepEqual(parseLatestQuote({close:'3001',last_update_at:time/1000}),{price:3001,time,kind:'live'});
  assert.deepEqual(parseLatestQuote({close:'3001',last_update_at:'2026-12-30 11:59:40'}),{price:3001,time,kind:'live'});
  assert.equal(parseLatestQuote({close:'3001',timestamp:time/1000},time),null);
  assert.equal(parseLatestQuote({close:'0',last_update_at:time}),null);
});
test('minute quote uses only the current minute opening time',()=>{
  const now=Date.UTC(2026,11,30,12,0,30),time=now-30000;
  assert.deepEqual(parseLatestQuote({close:'3001',timestamp:time/1000},now),{price:3001,time,kind:'minute_quote'});
  assert.equal(parseLatestQuote({close:'3001',timestamp:(time-60000)/1000},now),null);
});
test('quote failure leaves a clearly marked candle close',async()=>{
  const now=Date.UTC(2026,11,30,12,0,30);
  const result=await getMarket('test',async url=>{
    if(url.includes('/quote?'))throw Error('unavailable');
    if(new URL(url).searchParams.get('interval')==='4h')return {status:'error'};
    assert.equal(new URL(url).searchParams.get('outputsize'),'5000');
    return {values:[{datetime:'2026-12-30 11:59:00',open:'3000',high:'3002',low:'2999',close:'3001'}]};
  },now);
  assert.equal(result.quote.kind,'candle_close');
});
test('latest quote replaces the closed candle for display and analysis',async()=>{
  const now=Date.UTC(2026,11,30,12,0,30);
  const result=await getMarket('test',async url=>url.includes('/quote?')
    ? {close:'3001.25',last_update_at:now/1000}
    : {values:[{datetime:'2026-12-30 11:59:00',open:'3000',high:'3002',low:'2999',close:'3001'}]},now);
  assert.equal(result.quote.price,3001.25);assert.equal(result.quote.time,now);
});
test('market uses direct four-hour history when available',async()=>{
  const now=Date.UTC(2026,11,30,12,0,30);
  const result=await getMarket('test',async url=>{
    const params=new URL(url).searchParams;
    if(url.includes('/quote?'))return {close:'3001',last_update_at:now/1000};
    if(params.get('interval')==='4h')return {values:[0,4,8].map(hour=>({
      datetime:`2026-12-30 ${String(hour).padStart(2,'0')}:00:00`,
      open:'3000',high:'3002',low:'2999',close:'3001'}))};
    return {values:[{datetime:'2026-12-30 11:59:00',open:'3000',high:'3002',low:'2999',close:'3001'}]};
  },now);
  assert.equal(result.bars.h4.length,3);
  assert.equal(result.bars.h4[2].time,Date.UTC(2026,11,30,8));
});
