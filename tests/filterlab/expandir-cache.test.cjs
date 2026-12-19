// Pruebas de regresión del caché de contorno de Expandir / Contraer con Puntas en punta (miterExpand).
// Uso: node tests/filterlab/expandir-cache.test.cjs   (necesita Node 18+ y Playwright con Chromium)
// Sirve netlify/ en un puerto local, abre /filter/ con WebGL2 por software (SwiftShader) y compara,
// píxel a píxel, el resultado con caché contra el cálculo de siempre (caché vacía).
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};

function serve(){return new Promise(res=>{const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';
  const f=path.join(ROOT,path.normalize(u));if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
  srv.listen(0,'127.0.0.1',()=>res(srv));});}

/* Todo lo que sigue corre dentro de la página */
function suite(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});
  const clear=()=>{miterCache.forEach(v=>gl.deleteTexture(v.tex));miterCache.clear();miterCacheBytes=0;};
  /* Alfa sintético: una estrella dibujada en un canvas 2D (con borde suave), opcionalmente con un píxel cambiado */
  const shape=(W,H,poke)=>{const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');x.fillStyle='#d83';x.beginPath();
    const R=Math.min(W,H)*.38,r=R*.45,cx=W/2,cy=H/2;for(let i=0;i<10;i++){const a=i*Math.PI/5-Math.PI/2,rr=i%2?r:R;x.lineTo(cx+Math.cos(a)*rr,cy+Math.sin(a)*rr);}x.closePath();x.fill();
    const d=x.getImageData(0,0,W,H).data;if(poke){const i=(poke[1]*W+poke[0])*4;d[i+3]=poke[2];}return new Uint8Array(d.buffer);};
  const tex=(W,H,data)=>mkTex(W,H,data);
  const run=(P,inT,W,H)=>{const o=acquire(W,H);miterExpand(P,inT,o,W,H,1);const b=new Uint8Array(W*H*4);readPx(o,0,0,W,H,b);release(o);return b;};
  const same=(a,b)=>{if(a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};
  const cold=(P,inT,W,H)=>{clear();return run(P,inT,W,H);};
  const base={amt:10,miter:6,fill:0,color:'#ffffff'};

  /* 1. Con caché = sin caché, en varios parámetros */
  {const W=320,H=240,t=tex(W,H,shape(W,H));
    for(const P of [base,{amt:-6,miter:4,fill:0},{amt:14,miter:10,fill:1},{amt:5,miter:1,fill:0}]){const c=cold(P,t,W,H),w=run(P,t,W,H);
      ok(`reusar = calcular (amt ${P.amt}, límite ${P.miter}, relleno ${P.fill})`,same(c,w)&&miterCache.size===1,`entradas ${miterCache.size}`);}
    gl.deleteTexture(t);}

  /* 2. Cambio de dimensiones: otra clave y el mismo resultado que en frío */
  {clear();const sizes=[[320,240],[321,239],[240,320],[1000,701]];const keys=new Set();
    for(const [W,H] of sizes){const t=tex(W,H,shape(W,H));const w=run(base,t,W,H);keys.add([...miterCache.keys()].pop());const c=(()=>{const keep=new Map(miterCache),kb=miterCacheBytes;miterCache.clear();miterCacheBytes=0;const r=run(base,t,W,H);clear();keep.forEach((v,k)=>miterCache.set(k,v));miterCacheBytes=kb;return r;})();
      ok(`cambio de tamaño ${W}×${H}: igual que en frío`,same(c,w));gl.deleteTexture(t);}
    ok('cada tamaño tiene su propia entrada',keys.size===sizes.length&&miterCache.size===sizes.length,`claves ${keys.size}`);}

  /* 3. Un solo píxel distinto en el alfa: otra huella y resultado igual al cálculo en frío */
  {const W=257,H=191,A=tex(W,H,shape(W,H));
    for(const poke of [[0,0,1],[W-1,H-1,200],[128,95,0],[W-1,0,7],[17,H-1,128]]){const B=tex(W,H,shape(W,H,poke));
      const ha=alphaHash(A,W,H),hb=alphaHash(B,W,H);ok(`un píxel (${poke[0]},${poke[1]}) cambia la huella`,ha&&hb&&ha!==hb);
      clear();run(base,A,W,H);const wb=run(base,B,W,H);ok(`un píxel (${poke[0]},${poke[1]}): no reusa el trazo viejo`,miterCache.size===2&&same(wb,cold(base,B,W,H)));gl.deleteTexture(B);}
    ok('misma entrada, misma huella',alphaHash(A,W,H)===alphaHash(A,W,H));gl.deleteTexture(A);}

  /* 4. Dimensiones no divisibles por 16 (y bordes de la reducción) */
  for(const [W,H] of [[1,1],[15,17],[16,16],[17,33],[255,257],[4097,3]]){const t=tex(W,H,shape(W,H));const c=cold(base,t,W,H),w=run(base,t,W,H);
    const t2=tex(W,H,shape(W,H,[W-1,H-1,(shape(W,H)[(W*H-1)*4+3]+77)%256]));const hd=alphaHash(t,W,H)!==alphaHash(t2,W,H);
    ok(`${W}×${H}: reusar = calcular y la última fila/columna cuenta`,same(c,w)&&hd);gl.deleteTexture(t);gl.deleteTexture(t2);}

  /* 5. Invalidación: cambiar cantidad, signo o límite recalcula; el relleno no cambia el trazo pero sí el resultado */
  {const W=300,H=300,t=tex(W,H,shape(W,H));clear();run(base,t,W,H);
    for(const [nm,P] of [['cantidad',{...base,amt:11}],['signo',{...base,amt:-10}],['límite',{...base,miter:2}]]){const n0=miterCache.size;const w=run(P,t,W,H);
      ok(`cambiar ${nm} recalcula`,miterCache.size===n0+1&&same(w,cold(P,t,W,H)));run(base,t,W,H);}
    clear();run(base,t,W,H);const P2={...base,fill:1};const w=run(P2,t,W,H);ok('cambiar el relleno reusa el trazo y da igual que en frío',miterCache.size===1&&same(w,cold(P2,t,W,H)));
    gl.deleteTexture(t);}

  /* 6. Límites de memoria */
  {const saved=miterBudget;
    try{miterBudget=1048576;clear();const W=600,H=600,t=tex(W,H,shape(W,H));run(base,t,W,H);/* primera vuelta: el pool y la huella ya tienen sus texturas */let nc=0,nd=0;const oc=gl.createTexture,od=gl.deleteTexture;
      gl.createTexture=function(){nc++;return oc.call(gl);};gl.deleteTexture=function(x){nd++;return od.call(gl,x);};
      const w=run(base,t,W,H);delete gl.createTexture;delete gl.deleteTexture;
      ok('un trazo más grande que el presupuesto se usa y no se guarda',miterCache.size===0&&miterCacheBytes===0&&same(w,cold(base,t,W,H)),`entradas ${miterCache.size}`);
      ok('…y su textura se borra (sin pérdidas)',nc===nd,`creadas ${nc} borradas ${nd}`);gl.deleteTexture(t);
      clear();let peak=0;const ts=[];for(let i=0;i<10;i++){const s=200+i*7;const tt=tex(s,s,shape(s,s));ts.push(tt);run(base,tt,s,s);peak=Math.max(peak,miterCacheBytes);}
      ok('los bytes guardados nunca pasan el presupuesto',peak<=miterBudget,`pico ${peak} de ${miterBudget}`);
      let sum=0;miterCache.forEach(v=>sum+=v.bytes);ok('la cuenta de bytes coincide con las entradas',sum===miterCacheBytes);
      ts.forEach(x=>gl.deleteTexture(x));
      miterBudget=saved;clear();const t3=tex(64,64,shape(64,64));for(let i=0;i<MITER_MAX+6;i++)run({...base,amt:3+i},t3,64,64);
      ok(`nunca más de ${MITER_MAX} trazos`,miterCache.size===MITER_MAX,`entradas ${miterCache.size}`);gl.deleteTexture(t3);
      alphaHashFree();const t4=tex(1000,700,shape(1000,700)),t5=tex(40,30,shape(40,30));alphaHash(t4,1000,700);const b1=alphaHashBytes();alphaHash(t5,40,30);const b2=alphaHashBytes();
      ok('la huella usa solo dos texturas del tamaño del primer nivel',b1===2*63*44*16&&b2===b1,`${b1} / ${b2}`);
      alphaHashFree();ok('alphaHashFree libera la huella',alphaHashBytes()===0);gl.deleteTexture(t4);gl.deleteTexture(t5);}
    finally{miterBudget=saved;clear();}}

  /* 7. Fallos de la huella: se calcula como antes, sin caché */
  {const W=310,H=230,t=tex(W,H,shape(W,H));const ref=cold(base,t,W,H);clear();
    const orig=window.alphaHash;window.alphaHash=()=>{throw new Error('falla simulada');};const w1=run(base,t,W,H);window.alphaHash=orig;
    ok('si la huella tira un error: mismo resultado y nada guardado',same(w1,ref)&&miterCache.size===0);
    alphaHashFree();const oc=gl.checkFramebufferStatus;gl.checkFramebufferStatus=()=>0;const w2=run(base,t,W,H);delete gl.checkFramebufferStatus;
    ok('si el framebuffer no está completo: mismo resultado, nada guardado y sin huella',same(w2,ref)&&miterCache.size===0&&alphaHashBroken===true&&alphaHashBytes()===0);
    alphaHashBroken=false;const w3=run(base,t,W,H);ok('al volver a andar, guarda de nuevo',same(w3,ref)&&miterCache.size===1);
    /* fallos sin excepción: readPixels que no escribe nada, o un error de WebGL que solo se ve con getError */
    clear();const orp=gl.readPixels;gl.readPixels=function(x,y,w,h,f){if(f===gl.RGBA_INTEGER)return;return orp.apply(gl,arguments);};
    const h1=alphaHash(t,W,H);const w4=run(base,t,W,H);delete gl.readPixels;
    ok('readPixels que falla en silencio: huella null, mismo resultado y nada guardado',h1===null&&same(w4,ref)&&miterCache.size===0);
    clear();const oda=gl.drawArrays,oge=gl.getError;let bad=false;
    gl.drawArrays=function(){if(gl.getParameter(gl.CURRENT_PROGRAM)===alphaHashProg.p){bad=true;return;}return oda.apply(gl,arguments);};
    gl.getError=function(){if(bad){bad=false;return gl.INVALID_OPERATION;}return oge.call(gl);};
    const h2=alphaHash(t,W,H);const w5=run(base,t,W,H);delete gl.drawArrays;delete gl.getError;
    ok('drawArrays que falla en silencio (error de WebGL): huella null, mismo resultado y nada guardado',h2===null&&same(w5,ref)&&miterCache.size===0);
    const prev=oge.call(gl);/* un error viejo que quedó de otra cosa no anula la huella */
    gl.getError=(()=>{let once=true;return function(){if(once){once=false;return gl.INVALID_ENUM;}return oge.call(gl);};})();
    const h3=alphaHash(t,W,H);delete gl.getError;ok('un error viejo de otra parte no anula la huella',h3&&h3===alphaHash(t,W,H),prev);
    /* costo de la validación: getError real contra uno que no hace nada */
    {const N=30,tb=tex(1024,1024,shape(1024,1024));alphaHash(tb,1024,1024);
      const bench=()=>{const s=performance.now();for(let i=0;i<N;i++)alphaHash(tb,1024,1024);return (performance.now()-s)/N;};
      const A=[],B=[];for(let r=0;r<9;r++){A.push(bench());gl.getError=()=>gl.NO_ERROR;B.push(bench());delete gl.getError;}
      const med=x=>x.sort((p,q)=>p-q)[x.length>>1],a=med(A),b=med(B);
      ok('la validación no pesa (menos de 1 ms por huella a 1024 px; leer la imagen entera costaba ~25 ms)',a-b<1,`mediana con validación ${a.toFixed(3)} ms, sin ${b.toFixed(3)} ms`);gl.deleteTexture(tb);}
    gl.deleteTexture(t);clear();}
  return out;}

(async()=>{const srv=await serve();const port=srv.address().port;let failed=0;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1280,height:800}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});
    await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    const res=await p.evaluate(suite);
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${res.length-failed} de ${res.length} pasaron`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
