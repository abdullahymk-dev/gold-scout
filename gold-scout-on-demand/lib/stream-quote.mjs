export function parseStreamTick(message,now=Date.now()){
  if(message?.event!=='price'||message.symbol!=='XAU/USD')return null;
  const price=Number(message.price),stamp=Number(message.timestamp);
  const time=stamp<1e12?stamp*1000:stamp;
  if(!Number.isFinite(price)||price<=0||!Number.isFinite(time)||now-time>30000||time-now>10000)return null;
  return {price,time,kind:'stream_tick'};
}

// One short subscription, opened only during a requested refresh.
export function getStreamQuote(apiKey,{Socket=globalThis.WebSocket,timeout=10000,clock=Date.now}={}){
  if(!apiKey||!Socket)return Promise.resolve({status:'unsupported',quote:null});
  return new Promise(resolve=>{
    let socket,done=false,subscribed=false,stale=false;
    const finish=(status,quote=null)=>{
      if(done)return;
      done=true;clearTimeout(timer);
      try{
        if(socket?.readyState===1){
          if(subscribed)socket.send(JSON.stringify({action:'unsubscribe',params:{symbols:'XAU/USD'}}));
          socket.close();
        }else if(socket?.readyState===0)socket.close();
      }catch{}
      resolve({status,quote});
    };
    const timer=setTimeout(()=>finish(stale?'stale_tick':'timeout'),timeout);
    try{
      socket=new Socket('wss://ws.twelvedata.com/v1/quotes/price?apikey='+encodeURIComponent(apiKey));
      socket.addEventListener('open',()=>{
        try{socket.send(JSON.stringify({action:'subscribe',params:{symbols:'XAU/USD'}}));subscribed=true;}
        catch{finish('connection_error');}
      });
      socket.addEventListener('message',event=>{
        let data;
        try{data=JSON.parse(String(event.data));}catch{return;}
        if(data.event==='subscribe-status'&&Array.isArray(data.fails)&&data.fails.length){
          finish('subscription_rejected');return;
        }
        const quote=parseStreamTick(data,clock());
        if(quote)finish('ready',quote);
        else if(data.event==='price'&&data.symbol==='XAU/USD')stale=true;
      });
      socket.addEventListener('error',()=>finish('connection_error'));
      socket.addEventListener('close',()=>finish('closed'));
    }catch{finish('connection_error');}
  });
}
