import koffi from 'koffi';import {readdir,lstat} from 'node:fs/promises';import {join} from 'node:path';
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
const k=koffi.load('kernel32.dll'),pri=k.func('intptr_t __stdcall FindFirstFileExW(str16 r, int n, _Out_ uint8_t *d, int q, void *f, uint32_t m)'),otro=k.func('int __stdcall FindNextFileW(intptr_t h, _Out_ uint8_t *d)'),cer=k.func('int __stdcall FindClose(intptr_t h)');
const resto=(h,d,r)=>{const l=[];let n=0;if(Number(h)===-1)return[0,l];do{let f=44;while(f<564&&d.readUInt16LE(f))f+=2;const x=d.toString('utf16le',44,f),a=d.readUInt32LE(0);if(x==='.'||x==='..')continue;if(a&0x10){if(!(a&0x400))l.push(join(r,x))}else n++}while(otro(h,d));cer(h);return[n,l]};
const sinc=r=>{const d=Buffer.alloc(592);return resto(pri('\\\\?\\'+join(r,'*'),1,d,0,null,2),d,r)};
const asin=r=>new Promise(s=>{const d=Buffer.alloc(592);pri.async('\\\\?\\'+join(r,'*'),1,d,0,null,2,(e,h)=>s(resto(h,d,r)))});
const nodo=async r=>{const l=[];let n=0;for(const h of await readdir(r,{withFileTypes:true}).catch(()=>[])){if(h.isSymbolicLink())continue;if(h.isDirectory())l.push(join(r,h.name));else{await lstat(join(r,h.name)).catch(()=>0);n++}}return[n,l]};
if(!isMainThread)parentPort.on('message',r=>parentPort.postMessage(sinc(r)));
else{const [,,modo,c]=process.argv,N=+c;let hacer={sinc:async r=>sinc(r),asin,nodo}[modo],libres=[];
if(modo==='hilos'){libres=Array.from({length:N},()=>new Worker(new URL(import.meta.url)));hacer=r=>new Promise(s=>{const w=libres.pop();w.once('message',x=>{libres.push(w);s(x)});w.postMessage(r)})}
const cola=['C:\\Program Files','C:\\Program Files (x86)','C:\\ProgramData','C:\\Users'];let n=0,ds=0,vivos=0;const t=Date.now();let u=t;
const fin=m=>{console.log(`RESULTADO ${modo} ${N}: ${n} archivos, ${ds} carpetas en ${(Date.now()-t)/1000} s ${m}`);process.exit()};
setTimeout(()=>fin('(sin acabar)'),60000);
const tirar=()=>{if(!cola.length&&!vivos)fin('ENTERO');while(cola.length&&vivos<N&&Date.now()-t<60000){vivos++;hacer(cola.pop()).then(([a,l])=>{n+=a;ds++;for(const x of l)cola.push(x);vivos--;setImmediate(tirar)})}};tirar()}
