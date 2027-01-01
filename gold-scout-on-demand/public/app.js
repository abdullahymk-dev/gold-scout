const $=id=>document.getElementById(id);
const fmt=n=>Number.isFinite(n)?n.toFixed(2):'—';
const date=n=>Number.isFinite(n)?new Date(n).toLocaleString('ar-JO',{timeZone:'Asia/Amman',hour:'2-digit',minute:'2-digit',day:'numeric',month:'short'}):'—';
let data=null, minutes=60, installPrompt=null, expiryTimer;
function tile(label,value){
  const box=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('strong');
  small.textContent=label;strong.textContent=value;box.append(small,strong);return box;
}
function draw(){
  const canvas=$('chart'),rect=canvas.getBoundingClientRect(),dpr=window.devicePixelRatio||1;
  if(!rect.width)return;
  canvas.width=rect.width*dpr;canvas.height=rect.height*dpr;
  const ctx=canvas.getContext('2d');ctx.scale(dpr,dpr);
  const w=rect.width,h=rect.height;
  ctx.strokeStyle='#ffffff13';
  for(let i=1;i<4;i++){ctx.beginPath();ctx.moveTo(0,h*i/4);ctx.lineTo(w,h*i/4);ctx.stroke();}
  const end=data?.quote?.time||Date.now();
  const pts=(data?.points||[]).filter(p=>p.time>=end-minutes*60000);
  if(pts.length<2){ctx.fillStyle='#a1afbe';ctx.font='12px Tahoma';ctx.textAlign='center';ctx.fillText('اطلب التحديث لعرض الرسم',w/2,h/2);return;}
  let min=Math.min(...pts.map(p=>p.price)),max=Math.max(...pts.map(p=>p.price));
  if(max===min){min-=0.1;max+=0.1;}
  const t0=pts[0].time,t1=pts.at(-1).time;
  const xy=p=>[8+(w-16)*(p.time-t0)/Math.max(1,t1-t0),h-12-(h-24)*(p.price-min)/(max-min)];
  ctx.beginPath();pts.forEach((p,i)=>{const [x,y]=xy(p);i?ctx.lineTo(x,y):ctx.moveTo(x,y);});
  ctx.strokeStyle='#efc36a';ctx.lineWidth=2;ctx.stroke();
}
function render(){
  if(!data){draw();return;}
  const q=data.quote, fresh=q && q.kind!=='candle_close' && data.fresh!==false && Date.now()-q.time>=-10000 && Date.now()-q.time<=90000;
  $('price').textContent=q?fmt(q.price):'—';
  $('quoteTime').textContent=q?(q.kind==='candle_close'?'إغلاق آخر شمعة ':q.kind==='minute_quote'?'سعر شمعة الدقيقة، بدايتها ':q.kind==='stream_tick'?'وقت السعر اللحظي ':'وقت السعر ')+date(q.time)+' · '+data.source:'السعر غير متاح';
  $('connection').textContent=fresh?'بيانات حديثة':'بيانات غير مؤكدة';
  $('connection').className='pill'+(fresh?' live':'');
  $('dataSource').textContent=data.candlesAvailable
    ? (data.fresh?'تم جلب شموع السوق مباشرة من '+data.source+'.':'تم جلب شموع '+data.source+'، لكن سعر الدقيقة الحالية غير مؤكد.')
    : data.candleProviderConfigured
      ? 'تعذر الحصول على شموع حديثة من مزود البيانات. أعد التحديث لاحقًا.'
      : 'مصدر الشموع غير مفعّل على الخادم. يلزم إعداد مفتاح Twelve Data للحصول على تحليل الشموع.';
  if(data.streamInfo&&data.streamInfo!=='ready'){
    const streamLabels={subscription_rejected:'رفض المزود اشتراك الرمز في البث',timeout:'لم يصل سعر خلال المهلة',
      stale_tick:'وصل سعر بث قديم',unsupported:'البث غير متاح على الخادم',connection_error:'تعذر الاتصال بالبث',closed:'أغلق المزود الاتصال'};
    $('dataSource').textContent+=' · '+(streamLabels[data.streamInfo]||'البث غير متاح');
  }
  $('costNote').textContent='التكلفة الإضافية المفترضة '+fmt(data.estimatedCost)+'$ وقد تختلف فعليًا.';
  const expired=data.trade && Date.now()>=data.trade.expires;
  const status=!fresh?'stale':expired?'watch':data.status;
  const labels={signal:data.trade?.side||'إشارة',watch:'انتظار',wait:'انتظار',stale:'بيانات قديمة'};
  $('statusBadge').textContent=labels[status]||'انتظار';$('statusBadge').className='badge '+status;
  $('statusTitle').textContent=status==='signal'?'شروط فنية متحققة':status==='watch'?'لا يوجد دخول مؤكد الآن':status==='stale'?'تعذر تأكيد السعر':'لا توجد إشارة حاليًا';
  $('reason').textContent=expired?'انتهت صلاحية الإشارة. اطلب تحديثًا جديدًا.':data.reason;
  const tr=$('trade');tr.replaceChildren();tr.hidden=status!=='signal';
  if(status==='signal' && data.trade){
    const t=data.trade;
    for(const [k,v] of [['منطقة الدخول',fmt(t.entryLow)+' – '+fmt(t.entryHigh)],['وقف الخسارة SL',fmt(t.stop)],['الهدف الأول TP1',fmt(t.tp1)],['الهدف الثاني TP2',fmt(t.tp2)],['مخاطرة تقديرية',fmt(t.risk)+' $'],['الصلاحية حتى',date(t.expires)]])tr.append(tile(k,v));
  }
  const scenarios=$('scenarios');scenarios.replaceChildren();
  const bias=$('timeframeBias');bias.replaceChildren();
  const timeframeLabels={m1:'1 دقيقة',m5:'5 دقائق',m15:'15 دقيقة',h1:'ساعة',h4:'4 ساعات'};
  for(const [key,label] of Object.entries(timeframeLabels)){
    const item=data.direction?.timeframes?.[key],side=item?.bias;
    const value=side==='BUY'?'صاعد · شراء':side==='SELL'?'هابط · بيع':side==='neutral'?'محايد':'بيانات غير كافية';
    bias.append(tile(label+(item?.bars!=null?' · '+item.bars+' شموع':''),value));
  }
  const plans=data.scenarios||[];
  $('scenarioStatus').textContent=plans.length
    ? (data.direction?.preferredSide
      ? 'أفضلية الشموع: '+(data.direction.preferredSide==='BUY'?'شراء':'بيع')+
        ' · قوة ترجيح حسابية '+data.direction.confidence+'% · '
      : 'لا أفضلية واضحة · ')+
      (plans[0].historical||!fresh?'تاريخية · ':'للمراقبة · ')+date(plans[0].asOf)
    : 'شموع غير كافية';
  if(status!=='signal')for(const p of plans){
    const card=document.createElement('div');card.className='newsItem';
    const title=document.createElement('strong');
    title.textContent=(p.preferred?'الأفضل فنيًا · ':'')+
      (p.side==='BUY'?'شراء مشروط BUY':'بيع مشروط SELL');
    const grid=document.createElement('div');grid.className='tradeGrid';
    for(const [k,v] of [['نطاق الدخول المشروط',fmt(p.entryLow)+' – '+fmt(p.entryHigh)],
      ['وقف الخسارة SL',fmt(p.stop)],['الهدف TP1',fmt(p.tp1)],['الهدف TP2',fmt(p.tp2)],
      ['مخاطرة تقديرية عند أسوأ دخول',fmt(p.risk)+' $']])grid.append(tile(k,v));
    const note=document.createElement('p');note.className='muted';
    note.textContent=p.riskWithinLimit
      ? p.directionReason+' للمراقبة فقط. يلزم تأكيد السعر والشموع والأخبار.'
      : p.directionReason+' المخاطرة تتجاوز حد 1.50$. السيناريو غير مؤهل للدخول.';
    card.append(title,grid,note);scenarios.append(card);
  }
  $('warmup').textContent='';
  const l=data.levels;
  $('levelStatus').textContent=l
    ? (l.historical?'مستويات تاريخية · ':'شموع مغلقة · ')+date(l.asOf)+
      (l.limited?' · تاريخ محدود':'')+' · '+l.sampleCount+' × '+l.timeframeMinutes+'د'
    : 'شموع غير كافية';
  $('levels').replaceChildren(tile('منطقة الدعم',l?fmt(l.supportLow)+' – '+fmt(l.supportHigh):'—'),
    tile('منطقة المقاومة',l?fmt(l.resistanceLow)+' – '+fmt(l.resistanceHigh):'—'),
    tile('القمة الأخيرة',l?fmt(l.high):'—'),tile('القاع الأخير',l?fmt(l.low):'—'));
  $('newsStatus').textContent=data.news.ready?'تحديث '+date(data.news.checkedAt):'تغطية جزئية';
  const coverage=Object.entries(data.news.coverage||{}).map(([name,s])=>name+' '+(s==='live'?'✓':s==='snapshot'?'· محفوظ':'· غير متاح'));
  $('coverage').textContent=coverage.join(' | ');
  $('events').replaceChildren();
  for(const e of data.news.events.filter(e=>e.time>Date.now()-1800000).sort((a,b)=>a.time-b.time).slice(0,4)){
    const el=document.createElement('div');el.className='newsItem';el.textContent=date(e.time)+' · '+e.title;$('events').append(el);
  }
  $('headlines').replaceChildren();
  for(const h of data.news.headlines.filter(h=>h.relevant).slice(0,5)){
    const el=document.createElement('div');el.className='newsItem';
    const a=document.createElement('a');a.textContent=h.title;a.href=h.link||'#';a.target='_blank';a.rel='noopener noreferrer';
    const small=document.createElement('small');small.textContent=h.category+' · '+h.impact+' · '+h.source+' · '+date(h.date);
    el.append(a,small);$('headlines').append(el);
  }
  const ai=data.ai||{};
  const aiLabels={ready:'تم التلخيص',not_configured:'غير مفعّل',no_news:'لا أخبار حديثة',daily_limit:'بلغ الحد اليومي',unavailable:'تعذر التلخيص'};
  $('aiStatus').textContent=aiLabels[ai.status]||'غير متاح';
  $('aiSummary').textContent=ai.summary||'يتطلب الملخص مفتاح OpenAI API على الخادم وأخبارًا حديثة.';
  $('aiCost').textContent=ai.status==='ready'?'تكلفة الطلب التقديرية $'+Number(ai.estimatedCost).toFixed(6)+(ai.cached?' · ملخص محفوظ':''):'';
  draw();
  clearTimeout(expiryTimer);
  const end=Math.min(data.trade?.expires||Infinity,q?q.time+90000:Infinity);
  if(Number.isFinite(end)&&end>Date.now())expiryTimer=setTimeout(render,end-Date.now()+100);
}
$('refresh').onclick=async()=>{
  $('refresh').disabled=true;$('message').textContent='جار جلب السعر والشموع والأخبار…';
  try{
    const r=await fetch('/api/refresh',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(75000)});
    if(!r.ok)throw Error();
    data=await r.json();render();
    $('message').textContent=data.cached?'عرض آخر تحديث خلال الدقيقة الماضية.':'اكتمل التحليل عند الطلب.';
  }catch{
    data=null;clearTimeout(expiryTimer);
    $('price').textContent='—';$('quoteTime').textContent='السعر غير متاح';
    $('costNote').textContent='التكاليف تقديرية.';
    $('dataSource').textContent='تعذر جلب الشموع.';
    $('levels').replaceChildren(...['منطقة الدعم','منطقة المقاومة','القمة الأخيرة','القاع الأخير'].map(label=>tile(label,'—')));
    $('levelStatus').textContent='تعذر التحديث';
    $('events').replaceChildren();$('headlines').replaceChildren();
    $('coverage').textContent='';$('newsStatus').textContent='غير متاح';
    $('aiStatus').textContent='غير متاح';$('aiSummary').textContent='تعذر تحديث الملخص.';$('aiCost').textContent='';
    $('trade').replaceChildren();$('trade').hidden=true;$('statusTitle').textContent='تعذر التحديث';
    $('scenarios').replaceChildren();$('scenarioStatus').textContent='تعذر التحديث';
    $('statusBadge').textContent='غير متصل';$('reason').textContent='أعد المحاولة عند توفر الاتصال.';
    $('statusBadge').className='badge';$('connection').className='pill';
    $('connection').textContent='غير متصل';$('message').textContent='لم تصل بيانات جديدة.';draw();
  }finally{$('refresh').disabled=false;}
};
document.querySelectorAll('[data-min]').forEach(b=>b.onclick=()=>{
  minutes=Number(b.dataset.min);document.querySelectorAll('[data-min]').forEach(x=>x.classList.toggle('active',x===b));draw();
});
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('install').hidden=false;});
$('install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('install').hidden=true;}};
if('serviceWorker' in navigator)navigator.serviceWorker.register('/sw.js').catch(()=>{});
window.addEventListener('resize',draw);draw();
