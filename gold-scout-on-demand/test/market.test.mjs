import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMinuteSeries,aggregateBars,getMarket} from '../lib/market.mjs';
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
test('provider failures are not converted into fabricated candles',async()=>{
  await assert.rejects(getMarket('test',async()=>({status:'error'})));
});
