const intervals=[1,5,15,60];
export function parseMinuteSeries(values,now=Date.now()) {
  if(!Array.isArray(values)) return [];
  const byTime=new Map();
  for(const v of values){
    const time=Date.parse(String(v.datetime).replace(' ','T').replace(/Z?$/,'Z'));
    const [open,high,low,close]=[v.open,v.high,v.low,v.close].map(Number);
    if(!Number.isFinite(time)||time%60000!==0||time+60000>now||
      ![open,high,low,close].every(n=>Number.isFinite(n)&&n>0)||
      high<Math.max(open,close)||low>Math.min(open,close))continue;
    byTime.set(time,{time,open,high,low,close});
  }
  const bars=[...byTime.values()].sort((a,b)=>a.time-b.time);
  let start=0;
  for(let i=1;i<bars.length;i++)if(bars[i].time-bars[i-1].time!==60000)start=i;
  return bars.slice(start);
}
export function aggregateBars(minutes,period,now=Date.now()) {
  if(period===1)return minutes;
  const width=period*60000, groups=new Map();
  for(const b of minutes){
    const t=Math.floor(b.time/width)*width;
    if(t+width>now)continue;
    if(!groups.has(t))groups.set(t,{...b,time:t,count:1});
    else {const c=groups.get(t);c.high=Math.max(c.high,b.high);c.low=Math.min(c.low,b.low);c.close=b.close;c.count++;}
  }
  const valid=[...groups.values()].filter(b=>b.count===period);
  if(valid.at(-1)?.time!==Math.floor(now/width)*width-width)return [];
  return valid;
}
export async function getMarket(apiKey,getJson,now=Date.now()) {
  const params=new URLSearchParams({symbol:'XAU/USD',interval:'1min',outputsize:'720',timezone:'UTC',apikey:apiKey});
  const data=await getJson('https://api.twelvedata.com/time_series?'+params);
  if(data.status==='error'||!Array.isArray(data.values))throw Error('Market data unavailable');
  const m1=parseMinuteSeries(data.values,now);
  const bars=Object.fromEntries(intervals.map(n=>[({1:'m1',5:'m5',15:'m15',60:'h1'})[n],aggregateBars(m1,n,now)]));
  const last=m1.at(-1);
  return {bars,quote:last?{time:last.time+60000,price:last.close}:null,
    points:m1.slice(-500).map(b=>({time:b.time+60000,price:b.close}))};
}
