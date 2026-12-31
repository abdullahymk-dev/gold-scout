import {readFile} from 'node:fs/promises';
import {parseFeed,parseBls,parseFomc} from './news.mjs';
const feeds=[
  ['Federal Reserve','https://www.federalreserve.gov/feeds/press_all.xml'],
  ['BBC World','https://feeds.bbci.co.uk/news/world/rss.xml'],
  ['UN News','https://news.un.org/feed/subscribe/en/news/all/rss.xml'],
  ['ECB','https://www.ecb.europa.eu/rss/press.html']
];
const blsUrl='https://www.bls.gov/schedule/news_release/bls.ics';
const fomcUrl='https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm';
export async function fetchNews(get,{now=Date.now(),snapshot}={}){
  if(!snapshot){
    try{snapshot=JSON.parse(await readFile(new URL('../resources/calendar-snapshot.json',import.meta.url),'utf8'));}
    catch{snapshot={};}
  }
  const tasks=feeds.map(async ([source,url])=>({source,items:parseFeed(await get(url),source)}));
  tasks.push(get(blsUrl).then(parseBls),get(fomcUrl).then(parseFomc));
  const results=await Promise.allSettled(tasks);
  const coverage={};
  const headlines=[];
  for(let i=0;i<feeds.length;i++){
    const r=results[i],name=feeds[i][0];
    const items=r.status==='fulfilled'?r.value.items:[];
    coverage[name]=items.some(h=>h.date<=now+300000&&now-h.date<72*3600000)?'live':'unavailable';
    headlines.push(...items.filter(h=>h.date<=now+300000&&now-h.date<72*3600000));
  }
  const snapshotFresh=Number.isFinite(snapshot.checkedAt)&&now>=snapshot.checkedAt&&now-snapshot.checkedAt<7*86400000;
  function calendar(result,fallback,label){
    const live=result.status==='fulfilled'&&Array.isArray(result.value)&&result.value.some(e=>e.time>now);
    const items=live?result.value:snapshotFresh&&Array.isArray(fallback)?fallback:[];
    coverage[label]=live?'live':items.some(e=>e.time>now)?'snapshot':'unavailable';
    return items;
  }
  const bls=calendar(results[4],snapshot.bls,'BLS'),fomc=calendar(results[5],snapshot.fomc,'FOMC');
  const unique=[...new Map(headlines.sort((a,b)=>b.date-a.date).map(h=>[h.title.toLowerCase(),h])).values()];
  const events=[...bls,...fomc].filter(e=>e.time>now-86400000&&e.time<now+8*86400000);
  return {headlines:unique,events,checkedAt:now,coverage,
    ready:Object.values(coverage).slice(0,4).some(x=>x==='live')&&coverage.BLS!=='unavailable'&&coverage.FOMC!=='unavailable'};
}
