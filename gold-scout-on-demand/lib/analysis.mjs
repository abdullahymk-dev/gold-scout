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
// Conditional study levels, separate from confirmed trade signals.
function candleVote(bars,weight){
  if(bars.length<6)return null;
  const six=bars.slice(-6),range=avg(six.map(b=>b.high-b.low));
  const delta=avg(six.slice(3).map(b=>b.close))-avg(six.slice(0,3).map(b=>b.close));
  const threshold=Math.max(0.005,range*0.12);
  return Math.abs(delta)<threshold?0:Math.sign(delta)*weight;
}
export function assessCandleDirection({m1=[],m5=[],m15=[],h1=[],h4=[]}={}){
  const votes={m1:candleVote(m1,1),m5:candleVote(m5,2),m15:candleVote(m15,2),
    h1:candleVote(h1,3),h4:candleVote(h4,4)};
  const net=Object.values(votes).reduce((sum,vote)=>sum+(vote||0),0);
  const higher=[h4,h1,m15].some(b=>b.length>=6);
  const preferredSide=higher&&Math.abs(net)>=2?(net>0?'BUY':'SELL'):null;
  const confidence=preferredSide?Math.min(90,50+Math.abs(net)*6):0;
  return {preferredSide,confidence,score:net,
    timeframes:Object.fromEntries(Object.entries(votes).map(([name,vote])=>
      [name,{bars:{m1,m5,m15,h1,h4}[name].length,bias:vote==null?'insufficient':vote>0?'BUY':vote<0?'SELL':'neutral'}])),
    reason:preferredSide
      ? (preferredSide==='BUY'?'ميل صاعد':'ميل هابط')+' في الأطر المتاحة، مع وزن أكبر لأطر الساعة و4 ساعات.'
      : 'لا يوجد اتفاق كافٍ بين أطر الشموع لترجيح BUY أو SELL.'};
}
export function watchScenarios(m1,{now=Date.now(),fresh=false,cost=0.30,ounces=1,riskLimit=1.5,
  direction={preferredSide:null,confidence:0,reason:'لا توجد بيانات كافية'}}={}){
  if(m1.length<8)return [];
  const bars=m1.slice(-8);
  if(bars.some((b,i)=>![b.time,b.high,b.low].every(Number.isFinite)||
    b.high<b.low||(i>0&&b.time-bars[i-1].time!==60000)))return [];
  const high=Math.max(...bars.slice(-3).map(b=>b.high));
  const low=Math.min(...bars.slice(-3).map(b=>b.low));
  const pad=Math.max(0.01,avg(bars.map(b=>b.high-b.low))*0.1);
  const width=Math.max(0.01,Math.min(0.05,Math.floor(pad*100)/100));
  const up=n=>Math.ceil((n-1e-9)*100)/100, down=n=>Math.floor((n+1e-9)*100)/100;
  const asOf=bars.at(-1).time+60000;
  const historical=!fresh||asOf!==Math.floor(now/60000)*60000;
  return ['BUY','SELL'].map(side=>{
    const buy=side==='BUY';
    const entryLow=buy?up(high+0.01):down(low-0.01-width);
    const entryHigh=buy?up(entryLow+width):down(low-0.01);
    const stop=buy?down(Math.min(...bars.slice(-3).map(b=>b.low))-pad):
      up(Math.max(...bars.slice(-3).map(b=>b.high))+pad);
    const worst=buy?entryHigh:entryLow,distance=buy?worst-stop:stop-worst;
    const risk=distance*ounces+cost;
    return {side,entryLow,entryHigh,stop,
      tp1:buy?up(worst+distance*2):down(worst-distance*2),
      tp2:buy?up(worst+distance*3):down(worst-distance*3),
      risk,riskWithinLimit:risk<=riskLimit,asOf,historical,
      preferred:direction.preferredSide===side,confidence:direction.confidence,
      directionReason:direction.reason};
  });
}
export function analyze(samples, {now=Date.now(), riskLimit=1.5, cost=0.30, ounces=1, newsReady=false, blocked=false}={}) {
  const m1=candles(samples,1,now), m5=candles(samples,5,now), m15=candles(samples,15,now), h1=candles(samples,60,now), h4=candles(samples,240,now);
  return analyzeBars({m1,m5,m15,h1,h4},samples.at(-1),{now,riskLimit,cost,ounces,newsReady,blocked});
}
export function analyzeBars({m1=[],m5=[],m15=[],h1=[],h4=[]},last,
  {now=Date.now(),riskLimit=1.5,cost=0.30,ounces=1,newsReady=false,blocked=false}={}) {
  const fresh=!!last && last.kind!=='candle_close' && now-last.time>=-10000 && now-last.time<=90000;
  const latestClosed=m1.at(-1)?.time+60000===Math.floor(now/60000)*60000;
  let levels=null;
  const levelSource=m15.length>=2?{bars:m15.slice(-8),width:900000,target:8}:
    m5.length>=2?{bars:m5.slice(-12),width:300000,target:12}:
    m1.length>=5?{bars:m1.slice(-60),width:60000,target:60}:null;
  if(levelSource){
    const recent=levelSource.bars, fast=m5.length?m5.slice(-12):m1.length?m1.slice(-60):recent;
    const fastWidth=m5.length?300000:m1.length?60000:levelSource.width;
    const support=Math.min(...recent.map(c=>c.low)), resistance=Math.max(...recent.map(c=>c.high));
    const band=avg(recent.map(c=>c.high-c.low))*0.15;
    levels={support,resistance,supportLow:support-band,supportHigh:support+band,
      resistanceLow:resistance-band,resistanceHigh:resistance+band,
      high:Math.max(...fast.map(c=>c.high)),low:Math.min(...fast.map(c=>c.low)),
      asOf:Math.max(recent.at(-1).time+levelSource.width,fast.at(-1).time+fastWidth),
      historical:!fresh||!latestClosed,
      limited:recent.length<levelSource.target,
      timeframeMinutes:levelSource.width/60000,sampleCount:recent.length};
  }
  const direction=assessCandleDirection({m1,m5,m15,h1,h4});
  const base={status:'wait', fresh, counts:{m1:m1.length,m5:m5.length,m15:m15.length,h1:h1.length,h4:h4.length},
    reason:'الشموع المتاحة غير كافية للتحليل أو توجد فجوات فيها', levels, trade:null,
    direction,scenarios:watchScenarios(m1,{now,fresh:fresh&&latestClosed,cost,ounces,riskLimit,direction})};
  if (!fresh) return {...base,status:'stale',reason:last?.kind==='candle_close'
    ? 'لم يؤكد المزود سعر الدقيقة الحالية. قد تكون البيانات متأخرة أو السوق مغلقًا.'
    : 'السعر غير حديث أو غير متاح'};
  if (m1.length<8 || m5.length<12 || m15.length<8 || h1.length<6 || h4.length<6) return base;
  if(!latestClosed || m5.at(-1).time+300000!==Math.floor(now/300000)*300000 ||
    m15.at(-1).time+900000!==Math.floor(now/900000)*900000 ||
    h1.at(-1).time+3600000!==Math.floor(now/3600000)*3600000 ||
    h4.at(-1).time+14400000!==Math.floor(now/14400000)*14400000)
    return {...base,status:'watch',reason:'آخر شمعة دقيقة مغلقة متأخرة. انتظر وصولها قبل التحليل.'};
  const h=h1.slice(-6), f=m5.slice(-6);
  const up=direction.preferredSide==='BUY' && direction.timeframes.h4.bias==='BUY' &&
    direction.timeframes.h1.bias==='BUY' && direction.timeframes.m15.bias==='BUY' &&
    avg(h.slice(-3).map(c=>c.close))>avg(h.slice(0,3).map(c=>c.close)) &&
    avg(f.slice(-3).map(c=>c.close))>avg(f.slice(0,3).map(c=>c.close));
  const down=direction.preferredSide==='SELL' && direction.timeframes.h4.bias==='SELL' &&
    direction.timeframes.h1.bias==='SELL' && direction.timeframes.m15.bias==='SELL' &&
    avg(h.slice(-3).map(c=>c.close))<avg(h.slice(0,3).map(c=>c.close)) &&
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
