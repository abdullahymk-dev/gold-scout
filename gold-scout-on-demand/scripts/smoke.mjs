// Optional live check. Requires internet access.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const child=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:'0'},stdio:['ignore','pipe','pipe']});
try{
  const port=await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Startup timeout')),20000);
    child.stdout.on('data',b=>{const m=String(b).match(/port (\d+)/);if(m){clearTimeout(timer);resolve(+m[1]);}});
    child.once('exit',c=>{clearTimeout(timer);reject(Error('Server exited '+c));});
  });
  const base='http://127.0.0.1:'+port;
  const page=await fetch(base+'/');if(!page.ok)throw Error('Page unavailable');
  const response=await fetch(base+'/api/refresh',{method:'POST'});if(!response.ok)throw Error('Refresh failed');
  const state=await response.json();
  console.log(JSON.stringify({quote:!!state.quote,newsReady:state.news.ready,coverage:state.news.coverage,
    ai:state.ai.status,source:state.source,status:state.status},null,2));
  if(!state.quote)process.exitCode=1;
}finally{
  if(child.exitCode===null&&child.signalCode===null){child.kill();await once(child,'exit').catch(()=>{});}
}
