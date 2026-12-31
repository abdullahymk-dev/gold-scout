import test from 'node:test';
import assert from 'node:assert/strict';
import {parseStreamTick,getStreamQuote} from '../lib/stream-quote.mjs';

test('stream ticks require the right symbol and a recent timestamp',()=>{
  const now=Date.UTC(2027,0,1,12);
  const tick={event:'price',symbol:'XAU/USD',price:3000,timestamp:now/1000};
  assert.equal(parseStreamTick(tick,now).kind,'stream_tick');
  assert.equal(parseStreamTick({...tick,symbol:'EUR/USD'},now),null);
  assert.equal(parseStreamTick({...tick,timestamp:(now-31000)/1000},now),null);
});
test('short stream subscribes, returns a tick and closes',async()=>{
  const now=Date.UTC(2027,0,1,12);
  let instance;
  class FakeSocket{
    constructor(){instance=this;this.readyState=1;this.handlers={};this.sent=[];queueMicrotask(()=>this.handlers.open());}
    addEventListener(name,fn){this.handlers[name]=fn;}
    send(data){this.sent.push(JSON.parse(data));if(this.sent.length===1)queueMicrotask(()=>this.handlers.message({
      data:JSON.stringify({event:'price',symbol:'XAU/USD',price:3000,timestamp:now/1000})}));}
    close(){this.closed=true;this.readyState=3;this.handlers.close?.();}
  }
  const result=await getStreamQuote('test',{Socket:FakeSocket,clock:()=>now,timeout:1000});
  assert.equal(result.status,'ready');assert.equal(result.quote.price,3000);
  assert.equal(instance.sent[0].action,'subscribe');assert.equal(instance.sent[1].action,'unsubscribe');assert.equal(instance.closed,true);
});
test('stream rejection and timeout never produce a quote',async()=>{
  class RejectSocket{
    constructor(){this.readyState=1;this.handlers={};queueMicrotask(()=>this.handlers.open());}
    addEventListener(n,f){this.handlers[n]=f;}
    send(s){if(JSON.parse(s).action==='subscribe')queueMicrotask(()=>this.handlers.message({data:'{"event":"subscribe-status","fails":[{}]}'}));}
    close(){this.readyState=3;}
  }
  assert.equal((await getStreamQuote('test',{Socket:RejectSocket,timeout:1000})).status,'subscription_rejected');
  class SilentSocket{constructor(){this.readyState=0;}addEventListener(){}close(){}}
  assert.equal((await getStreamQuote('test',{Socket:SilentSocket,timeout:5})).status,'timeout');
});
