import {XMLParser} from 'fast-xml-parser';
const parser=new XMLParser({ignoreAttributes:false,processEntities:false});
const asArray=x=>x ? (Array.isArray(x)?x:[x]) : [];
const clean=x=>String(x??'').replace(/<!\[CDATA\[|\]\]>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').trim();
export function parseFeed(xml,source) {
  return asArray(parser.parse(xml)?.rss?.channel?.item).slice(0,35).map(i=>{
    const title=clean(i.title), date=Date.parse(i.pubDate);
    const link=clean(i.link);
    const urgent=/\b(missile|invasion|airstrike|nuclear attack|war declared|emergency rate|interest rate decision)\b/i.test(title);
    const geo=/\b(war|attack|missile|invasion|airstrike|sanctions|conflict|military)\b/i.test(title);
    const monetary=/\b(fed|federal reserve|inflation|rates|dollar|jobs)\b/i.test(title);
    const relevant=urgent || geo || monetary || /\b(tariff|gold|economy)\b/i.test(title);
    const impact=geo?'حذر بسبب التوترات':/\b(rate cuts?|dovish|cuts rates)\b/i.test(title)?'دعم محتمل للذهب':
      /\b(rate hikes?|hawkish|raises rates)\b/i.test(title)?'ضغط محتمل على الذهب':'أثر غير محسوم';
    return {title,source,date,link:/^https?:\/\//.test(link)?link:'',urgent,relevant,
      geo,impact,category:geo?'جيوسياسي':monetary?'اقتصاد ونقدي':'اقتصاد'};
  }).filter(i=>i.title && Number.isFinite(i.date));
}
// BLS publishes local Eastern times. Resolve them using the IANA time zone database.
export function easternTime(raw) {
  const m=raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})?(Z)?$/);
  if (!m) return NaN;
  const [,y,mo,d,h,mi,se='00',z]=m;
  const target=Date.UTC(+y,+mo-1,+d,+h,+mi,+se);
  if(z) return target;
  const fmt=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  let guess=target;
  for(let i=0;i<3;i++){
    const p=Object.fromEntries(fmt.formatToParts(guess).map(v=>[v.type,v.value]));
    const local=Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);
    guess+=target-local;
  }
  return guess;
}
export function parseBls(ics) {
  return ics.replace(/\r?\n[ \t]/g,'').split('BEGIN:VEVENT').slice(1).map(e=>{
    const raw=e.match(/DTSTART(?:;[^:\r\n]+)?:([^\r\n]+)/)?.[1]??'';
    const title=clean(e.match(/(?:^|\n)SUMMARY:([^\r\n]+)/)?.[1]);
    return {title,time:easternTime(raw)};
  }).filter(e=>Number.isFinite(e.time) && /consumer price index|employment situation|producer price index|job openings|employment cost index/i.test(e.title));
}
export function parseFomc(html) {
  const months=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const sections=html.split(/(\d{4}) FOMC Meetings<\/a>/);
  const result=[];
  for(let i=1;i<sections.length;i+=2){
    const year=Number(sections[i]), section=sections[i+1];
    for(const row of section.split(/<div class="[^"]*\brow fomc-meeting"[^>]*>/).slice(1)){
      const month=row.match(/fomc-meeting__month[^>]*>\s*<strong>([^<]+)<\/strong>/)?.[1];
      const days=row.match(/fomc-meeting__date[^>]*>\s*([\d* -]+)<\/div>/)?.[1];
      if(!month||!days)continue;
      const mon=months.indexOf(month.split('/').at(-1)), day=Number(days.replace(/\*/g,'').trim().split('-').at(-1));
      if(mon<0||!day||day>31)continue;
      const time=easternTime(String(year)+String(mon+1).padStart(2,'0')+String(day).padStart(2,'0')+'T140000');
      if(Number.isFinite(time))result.push({title:'قرار الفيدرالي المتوقع',time,windowMinutes:60});
    }
  }
  return result;
}
export function newsBlocked(news,now=Date.now()) {
  return news.events.some(e=>Math.abs(e.time-now)<=(e.windowMinutes||15)*60000) ||
    news.headlines.some(h=>(h.urgent||h.geo) && h.date<=now && now-h.date<20*60000);
}
