// Candles are built from sampled spot prices, not exchange ticks.
export function candles(samples, minutes, now = Date.now()) {
  const width = minutes * 60000;
  const bins = new Map();
  for (const s of [...samples].sort((a,b) => a.time-b.time)) {
    if (!Number.isFinite(s.price) || !Number.isFinite(s.time)) continue;
    const t = Math.floor(s.time / width) * width;
    if (t + width > now) continue;
    const c = bins.get(t);
    if (!c) bins.set(t, {time:t, open:s.price, high:s.price, low:s.price, close:s.price, count:1});
    else { c.high=Math.max(c.high,s.price); c.low=Math.min(c.low,s.price); c.close=s.price; c.count++; }
  }
  // Require at least one observation per minute and retain only the latest continuous run.
  const valid = [...bins.values()].filter(c => c.count >= minutes);
  if(valid.at(-1)?.time !== Math.floor(now/width)*width-width) return [];
  let start=0;
  for (let i=1;i<valid.length;i++) if (valid[i].time-valid[i-1].time !== width) start=i;
  return valid.slice(start);
}
const avg = a => a.reduce((s,x)=>s+x,0)/a.length;
export function analyze(samples, {now=Date.now(), riskLimit=1.5, cost=0.30, ounces=1, newsReady=false, blocked=false}={}) {
  const m1=candles(samples,1,now), m5=candles(samples,5,now), m15=candles(samples,15,now), h1=candles(samples,60,now);
  return analyzeBars({m1,m5,m15,h1},samples.at(-1),{now,riskLimit,cost,ounces,newsReady,blocked});
}
export function analyzeBars({m1=[],m5=[],m15=[],h1=[]},last,
  {now=Date.now(),riskLimit=1.5,cost=0.30,ounces=1,newsReady=false,blocked=false}={}) {
  const fresh=!!last && last.kind!=='candle_close' && now-last.time>=-10000 && now-last.time<=90000;
  const latestClosed=m1.at(-1)?.time+60000===Math.floor(now/60000)*60000;
  let levels=null;
  if(m5.length>=12 && m15.length>=8){
    const recent=m15.slice(-8), recent5=m5.slice(-12);
    const support=Math.min(...recent.map(c=>c.low)), resistance=Math.max(...recent.map(c=>c.high));
    const band=avg(recent.map(c=>c.high-c.low))*0.15;
    levels={support,resistance,supportLow:support-band,supportHigh:support+band,
      resistanceLow:resistance-band,resistanceHigh:resistance+band,
      high:Math.max(...recent5.map(c=>c.high)),low:Math.min(...recent5.map(c=>c.low)),
      asOf:Math.max(recent.at(-1).time+900000,recent5.at(-1).time+300000),
      historical:!fresh||!latestClosed||
        recent5.at(-1).time+300000!==Math.floor(now/300000)*300000||
        recent.at(-1).time+900000!==Math.floor(now/900000)*900000};
  }
  const base={status:'wait', fresh, counts:{m1:m1.length,m5:m5.length,m15:m15.length,h1:h1.length},
    reason:'الشموع المتاحة غير كافية للتحليل أو توجد فجوات فيها', levels, trade:null};
  if (!fresh) return {...base,status:'stale',reason:last?.kind==='candle_close'
    ? 'لم يؤكد المزود سعر الدقيقة الحالية. قد تكون البيانات متأخرة أو السوق مغلقًا.'
    : 'السعر غير حديث أو غير متاح'};
  if (m1.length<8 || m5.length<12 || m15.length<8 || h1.length<6) return base;
  if(!latestClosed || m5.at(-1).time+300000!==Math.floor(now/300000)*300000 ||
    m15.at(-1).time+900000!==Math.floor(now/900000)*900000 ||
    h1.at(-1).time+3600000!==Math.floor(now/3600000)*3600000)
    return {...base,status:'watch',reason:'آخر شمعة دقيقة مغلقة متأخرة. انتظر وصولها قبل التحليل.'};
  const h=h1.slice(-6), f=m5.slice(-6);
  const up=avg(h.slice(-3).map(c=>c.close))>avg(h.slice(0,3).map(c=>c.close)) &&
    avg(f.slice(-3).map(c=>c.close))>avg(f.slice(0,3).map(c=>c.close));
  const down=avg(h.slice(-3).map(c=>c.close))<avg(h.slice(0,3).map(c=>c.close)) &&
    avg(f.slice(-3).map(c=>c.close))<avg(f.slice(0,3).map(c=>c.close));
  const trigger=m1.at(-1), prev=m1.slice(-4,-1);
  const buy=up && trigger.close>Math.max(...prev.map(c=>c.high));
  const sell=down && trigger.close<Math.min(...prev.map(c=>c.low));
  if (!buy && !sell) return {...base,levels,status:'watch',reason:'لا يوجد كسر مؤكد على شمعة دقيقة مغلقة'};
  const side=buy?'BUY':'SELL', price=last.price;
  const range=avg(m1.slice(-8).map(c=>c.high-c.low));
  const rawStop=buy?Math.min(...m1.slice(-4).map(c=>c.low))-range*0.1:Math.max(...m1.slice(-4).map(c=>c.high))+range*0.1;
  const stop=buy?Math.floor(rawStop*100)/100:Math.ceil(rawStop*100)/100;
  const distance=buy?price-stop:stop-price;
  if (!(distance>0) || Math.abs(price-trigger.close)>Math.max(range,0.01))
    return {...base,levels,status:'watch',reason:'السعر ابتعد عن التأكيد'};
  const risk=distance*ounces+cost;
  const width=Math.floor(Math.min(range*0.1,0.20)*100)/100;
  const trade={side,price,entryLow:buy?Math.floor((price-width)*100)/100:price,
    entryHigh:buy?price:Math.ceil((price+width)*100)/100,stop,tp1:price+(buy?1:-1)*distance*2,
    tp2:price+(buy?1:-1)*distance*3,risk,expires:Math.floor(now/60000)*60000+60000};
  if (risk>riskLimit) return {...base,levels,status:'watch',reason:'المخاطرة المقدرة تتجاوز الحد',trade:null};
  if (!newsReady || blocked) return {...base,levels,status:'watch',reason:blocked?'فترة حذر بسبب الأخبار':'تعذر التحقق من تغطية الأخبار',trade:null};
  return {...base,levels,status:'signal',reason:'اتجاه متوافق وكسر شمعة مغلقة ضمن حد المخاطرة التقديري',trade};
}
