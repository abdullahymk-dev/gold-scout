import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {analyzeBars} from './lib/analysis.mjs';
import {getMarket} from './lib/market.mjs';
import {parseFeed,parseBls,parseFomc,newsBlocked} from './lib/news.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const configuredCost=Number(process.env.ESTIMATED_COST_USD ?? 0.30);
const estimatedCost=Number.isFinite(configuredCost)&&configuredCost>=0?configuredCost:1.5;
const apiKey=process.env.TWELVE_DATA_API_KEY || '';
let cache=null, cacheTime=0, pending=null;
const get=async url=>{
  const r=await fetch(url,{signal:AbortSignal.timeout(15000)});
  if(!r.ok)throw Error('Source unavailable');
  return r.text();
};
async function getNews(){
  try{
    const [fed,world,bls,fomc]=await Promise.all([
      get('https://www.federalreserve.gov/feeds/press_all.xml'),
      get('https://feeds.bbci.co.uk/news/world/rss.xml'),
      get('https://www.bls.gov/schedule/news_release/bls.ics'),
      get('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm')
    ]);
    const headlines=[...parseFeed(fed,'Federal Reserve'),...parseFeed(world,'BBC World')]
      .sort((a,b)=>b.date-a.date).slice(0,50);
    const fe=parseFomc(fomc), be=parseBls(bls), now=Date.now();
    const events=[...fe,...be].filter(e=>e.time>now-86400000&&e.time<now+8*86400000);
    return {headlines,events,checkedAt:now,ready:headlines.length>0&&
      fe.some(e=>e.time>now)&&be.some(e=>e.time>now)&&/BEGIN:VCALENDAR/.test(bls)};
  }catch{return {headlines:[],events:[],checkedAt:Date.now(),ready:false};}
}
async function refresh(){
  const newsPromise=getNews();
  let market=null, marketError='';
  if(apiKey){
    try{market=await getMarket(apiKey,async u=>JSON.parse(await get(u)));}
    catch{marketError='تعذر جلب الشموع من Twelve Data. تحقق من توفر XAU/USD في خطتك.';}
  }
  if(!market?.quote){
    try{
      const q=JSON.parse(await get('https://api.gold-api.com/price/XAU'));
      const time=Date.parse(q.updatedAt),price=Number(q.price);
      if(!Number.isFinite(time)||!Number.isFinite(price)||price<=0)throw Error();
      market={quote:{time,price},points:[]};
    }catch{market={quote:null,points:[]};}
  }
  const news=await newsPromise;
  const now=Date.now();
  const state=market.bars ?
    analyzeBars(market.bars,market.quote,{now,cost:estimatedCost,newsReady:news.ready,blocked:newsBlocked(news,now)}) :
    {status:'wait',trade:null,levels:null,counts:null,
      reason:marketError||'يلزم مصدر شموع دقيقة لإظهار فرص السكالبينغ. السعر الفوري للعرض فقط.'};
  return {...state,quote:market.quote,points:market.points,news,estimatedCost,serverTime:now,
    source:market.bars?'Twelve Data':'Gold API',hasCandleProvider:!!market.bars};
}
async function requestedRefresh(){
  if(cache && Date.now()-cacheTime<60000)return {...cache,cached:true};
  if(!pending)pending=refresh().then(s=>{cache=s;cacheTime=Date.now();return s;}).finally(()=>{pending=null;});
  return pending;
}
const files=new Map([['/','index.html'],['/app.js','app.js'],['/style.css','style.css'],
  ['/sw.js','sw.js'],['/manifest.webmanifest','manifest.webmanifest'],['/icon.svg','icon.svg'],
  ['/icon-192.png','icon-192.png'],['/icon-512.png','icon-512.png']]);
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png'};
function json(res,code,obj){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(obj));}
const server=http.createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');
    if(req.method==='POST'&&url.pathname==='/api/refresh')return json(res,200,await requestedRefresh());
    if(req.method==='GET'&&files.has(url.pathname)){
      const f=files.get(url.pathname),data=await readFile(path.join(root,'public',f));
      res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});return res.end(data);
    }
    json(res,404,{error:'Not found'});
  }catch{json(res,500,{error:'تعذر تحديث البيانات'});}
});
server.listen(Number(process.env.PORT||3000),()=>console.log('Gold Scout listening on port '+server.address().port));
