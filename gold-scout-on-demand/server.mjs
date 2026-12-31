import http from 'node:http';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {analyzeBars} from './lib/analysis.mjs';
import {getMarket,parseCsv} from './lib/market.mjs';
import {newsBlocked} from './lib/news.mjs';
import {fetchNews} from './lib/news-service.mjs';
import {createNewsAI} from './lib/ai.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const configuredCost=Number(process.env.ESTIMATED_COST_USD ?? 0.30);
const estimatedCost=Number.isFinite(configuredCost)&&configuredCost>=0?configuredCost:1.5;
const apiKey=process.env.TWELVE_DATA_API_KEY || '';
let cache=null, cacheTime=0, pending=null;
const summarizeNews=createNewsAI({apiKey:process.env.OPENAI_API_KEY||''});
const get=async url=>{
  const r=await fetch(url,{signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('Source unavailable');
  return r.text();
};
async function refresh(){
  const newsPromise=fetchNews(get);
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
  return complete(market,news,marketError);
}
async function complete(market,news,marketError=''){
  const ai=await summarizeNews(news.headlines);
  const now=Date.now();
  const state=market.bars ?
    analyzeBars(market.bars,market.quote,{now,cost:estimatedCost,newsReady:news.ready,blocked:newsBlocked(news,now)}) :
    {status:'wait',trade:null,levels:null,counts:null,
      reason:marketError||'يلزم مصدر شموع دقيقة لإظهار فرص السكالبينغ. السعر الفوري للعرض فقط.'};
  return {...state,quote:market.quote,points:market.points,news,ai,estimatedCost,serverTime:now,
    source:market.source||(market.bars?'Twelve Data':'Gold API'),hasCandleProvider:!!market.bars};
}
async function readBody(req){
  let body='';
  for await(const chunk of req){body+=chunk;if(body.length>400000)throw Error('Too large');}
  return JSON.parse(body);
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
    if(req.method==='POST'&&url.pathname==='/api/analyze-csv'){
      const body=await readBody(req);
      if(typeof body.csv!=='string')return json(res,400,{error:'ملف غير صالح'});
      let market;
      try{market={...parseCsv(body.csv),source:'CSV'};}catch{return json(res,400,{error:'تنسيق CSV غير صالح'});}
      if(!market.quote)return json(res,400,{error:'لا توجد شموع صالحة بتوقيت واضح'});
      return json(res,200,await complete(market,await fetchNews(get)));
    }
    if(req.method==='GET'&&files.has(url.pathname)){
      const f=files.get(url.pathname),data=await readFile(path.join(root,'public',f));
      res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream'});return res.end(data);
    }
    json(res,404,{error:'Not found'});
  }catch{json(res,500,{error:'تعذر تحديث البيانات'});}
});
server.listen(Number(process.env.PORT||3000),()=>console.log('Gold Scout listening on port '+server.address().port));
