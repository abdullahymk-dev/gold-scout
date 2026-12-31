import {deflateSync} from 'node:zlib';
import {writeFile} from 'node:fs/promises';
const table=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
function crc(b){let c=0xffffffff;for(const x of b)c=table[(c^x)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
function chunk(type,data){const t=Buffer.from(type),len=Buffer.alloc(4),check=Buffer.alloc(4);len.writeUInt32BE(data.length);check.writeUInt32BE(crc(Buffer.concat([t,data])));return Buffer.concat([len,t,data,check]);}
for(const size of [192,512]){
  const rows=Buffer.alloc((size*4+1)*size);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const X=x/size*100,Y=y/size*100;
    const bar1=Y>=47&&Y<=68&&X>=32-(Y-47)*9/21&&X<=68+(Y-47)*9/21;
    const bar2=Y>=28&&Y<=43&&X>=41-(Y-28)*7/15&&X<=59+(Y-28)*7/15;
    const line=Y>=72&&Y<=75&&X>=23&&X<=77;
    const col=bar1||bar2?[239,195,106]:line?[179,130,54]:[32,43,54];
    const i=y*(size*4+1)+1+x*4;rows.set([...col,255],i);
  }
  const ih=Buffer.alloc(13);ih.writeUInt32BE(size,0);ih.writeUInt32BE(size,4);ih[8]=8;ih[9]=6;
  const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ih),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
  await writeFile(new URL('../public/icon-'+size+'.png',import.meta.url),png);
}
