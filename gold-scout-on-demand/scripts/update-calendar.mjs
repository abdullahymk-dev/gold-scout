import {mkdir,writeFile} from 'node:fs/promises';
import {parseBls,parseFomc} from '../lib/news.mjs';
const urls=['https://www.bls.gov/schedule/news_release/bls.ics',
  'https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'];
const texts=await Promise.all(urls.map(async u=>{
  const r=await fetch(u,{signal:AbortSignal.timeout(20000)});
  if(!r.ok)throw Error('Calendar unavailable');return r.text();
}));
const bls=parseBls(texts[0]),fomc=parseFomc(texts[1]),now=Date.now();
if(!bls.some(e=>e.time>now)||!fomc.some(e=>e.time>now))throw Error('Future calendar missing');
await mkdir(new URL('../resources/',import.meta.url),{recursive:true});
await writeFile(new URL('../resources/calendar-snapshot.json',import.meta.url),
  JSON.stringify({checkedAt:now,sources:urls,bls:bls.filter(e=>e.time>now-86400000),
    fomc:fomc.filter(e=>e.time>now-86400000)},null,2));
console.log('Calendar snapshot updated',bls.length,fomc.length);
