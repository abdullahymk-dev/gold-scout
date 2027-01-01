const intervals=[1,5,15,60,240];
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
export function parsePeriodSeries(values,periodMinutes,now=Date.now()) {
  if(!Array.isArray(values)||!Number.isInteger(periodMinutes)||periodMinutes<1)return [];
  const width=periodMinutes*60000,bars=new Map();
  for(const v of values){
    const time=Date.parse(String(v.datetime).replace(' ','T').replace(/Z?$/,'Z'));
    const [open,high,low,close]=[v.open,v.high,v.low,v.close].map(Number);
    if(!Number.isFinite(time)||time%width!==0||time+width>now||
      ![open,high,low,close].every(n=>Number.isFinite(n)&&n>0)||
      high<Math.max(open,close)||low>Math.min(open,close))continue;
    bars.set(time,{time,open,high,low,close});
  }
  return [...bars.values()].sort((a,b)=>a.time-b.time);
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
  return valid;
}
export async function getMarket(apiKey,getJson,now=Date.now()) {
  // Keep enough 1-minute history for several closed 4-hour candles.
  const params=new URLSearchParams({symbol:'XAU/USD',interval:'1min',outputsize:'5000',timezone:'UTC',apikey:apiKey});
  const data=await getJson('https://api.twelvedata.com/time_series?'+params);
  if(data.status==='error'||!Array.isArray(data.values))throw Error('Market data unavailable');
  const market=marketFromMinutes(parseMinuteSeries(data.values,now),now);
  if(!market.quote)return market;
  market.quoteInfo={status:'unavailable'};
  try{
    const historyParams=new URLSearchParams({symbol:'XAU/USD',interval:'4h',outputsize:'30',timezone:'UTC',apikey:apiKey});
    const history=await getJson('https://api.twelvedata.com/time_series?'+historyParams);
    const h4=parsePeriodSeries(history.values,240,now);
    if(h4.length)market.bars.h4=h4;
  }catch{/* Keep aggregated 4-hour bars when direct history is unavailable. */}
  const quoteParams=new URLSearchParams({symbol:'XAU/USD',interval:'1min',timezone:'UTC',apikey:apiKey});
  try{
    const latest=await getJson('https://api.twelvedata.com/quote?'+quoteParams);
    market.quoteInfo={status:latest?.status==='error'?'provider_error':'unrecognized',
      hasClose:latest?.close!=null,hasLastUpdate:latest?.last_update_at!=null,
      hasDatetime:latest?.datetime!=null,hasTimestamp:latest?.timestamp!=null};
    const quote=parseLatestQuote(latest,now);
    if(quote){market.quote=quote;market.quoteInfo.status='ready';}
    else if(latest?.timestamp!=null){
      const stamp=Number(latest.timestamp),time=stamp<1e12?stamp*1000:stamp;
      if(Number.isFinite(time)&&time<Math.floor(now/60000)*60000)
        market.quoteInfo.status='older_minute';
    }
  }catch{/* Keep the closed candle for display only. */}
  return market;
}
export function parseLatestQuote(data,now=Date.now()){
  if(!data||data.status==='error')return null;
  const price=Number(data.close),raw=data.last_update_at;
  let time=NaN;
  if(typeof raw==='number'||(typeof raw==='string'&&/^\d{10,13}$/.test(raw))){
    const n=Number(raw);time=n<1e12?n*1000:n;
  }else if(typeof raw==='string'&&raw){
    const iso=raw.trim().replace(' ','T');
    time=Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso)?iso:iso+'Z');
  }
  if(Number.isFinite(price)&&price>0&&Number.isFinite(time))return {price,time,kind:'live'};
  // With interval=1min, timestamp identifies the opening of the quote's minute.
  const stamp=Number(data.timestamp),minuteTime=stamp<1e12?stamp*1000:stamp;
  if(Number.isFinite(price)&&price>0&&Number.isFinite(minuteTime)&&
    minuteTime===Math.floor(now/60000)*60000)
    return {price,time:minuteTime,kind:'minute_quote'};
  return null;
}
export function marketFromMinutes(m1,now=Date.now()){
  const bars=Object.fromEntries(intervals.map(n=>[({1:'m1',5:'m5',15:'m15',60:'h1',240:'h4'})[n],aggregateBars(m1,n,now)]));
  const last=m1.at(-1);
  return {bars,quote:last?{time:last.time+60000,price:last.close,kind:'candle_close'}:null,
    points:m1.slice(-500).map(b=>({time:b.time+60000,price:b.close}))};
}
export function parseCsv(text,now=Date.now()){
  const lines=String(text).trim().split(/\r?\n/);
  if(lines.length>2001||lines.length<2)throw Error('Invalid row count');
  const header=lines.shift().replace(/^\uFEFF/,'').split(',').map(s=>s.trim().toLowerCase());
  const names=['time','open','high','low','close'];
  const indexes=names.map(n=>header.indexOf(n));
  if(indexes.some(i=>i<0))throw Error('Invalid columns');
  const values=lines.filter(Boolean).map(line=>{
    const cells=line.split(',').map(s=>s.trim());
    const [datetime,open,high,low,close]=indexes.map(i=>cells[i]);
    // CSV timestamps must explicitly identify UTC or an offset.
    if(!/(Z|[+-]\d\d:\d\d)$/.test(datetime||''))return {};
    return {datetime:new Date(datetime).toString()==='Invalid Date'?'':new Date(datetime).toISOString(),open,high,low,close};
  });
  return marketFromMinutes(parseMinuteSeries(values,now),now);
}
