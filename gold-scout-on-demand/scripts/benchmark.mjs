import {performance} from 'node:perf_hooks';
import {analyze} from '../lib/analysis.mjs';
const now=Date.now();
const samples=Array.from({length:48*120},(_,i)=>({
  time:now-(48*120-i)*30000,
  price:3000+Math.sin(i/31)*2+i*0.001
}));
const times=[];
for(let i=0;i<30;i++){
  const start=performance.now();
  analyze(samples,{now,newsReady:true});
  times.push(performance.now()-start);
}
times.sort((a,b)=>a-b);
console.log(JSON.stringify({samples:samples.length,runs:times.length,
  medianMs:+times[15].toFixed(2),p95Ms:+times[28].toFixed(2),
  heapMB:+(process.memoryUsage().heapUsed/1048576).toFixed(1)},null,2));
