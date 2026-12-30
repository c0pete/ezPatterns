// Pruebas de Para cada con un Aleatorio en un nodo que no cuelga del Inicio (Lunares → Mezclar): un valor por elemento.
// Uso: node tests/filterlab/para-cada-aleatorio.test.cjs   (necesita Node 18+ y Playwright con Chromium)
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};

function serve(){return new Promise(res=>{const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';
  const f=path.join(ROOT,path.normalize(u));if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
  srv.listen(0,'127.0.0.1',()=>res(srv));});}

/* Todo lo que sigue corre dentro de la página */
async function suite(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),W=480,H=480,by=t=>G.nodes.find(n=>n.type===t);
  const forma=x0=>{const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');x.fillStyle='#fff';x.fillRect(x0,60,200,360);return c;};
  const put=async(n,c)=>setNodeImage(n.uid,new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'}));
  const px=e=>nodePixels(e,W,H,{w:W,h:H}),dif=(a,b)=>{let m=0;for(let i=0;i<a.length;i++)m=Math.max(m,Math.abs(a[i]-b[i]));return m;};
  /* Dos formas -> Para cada -> Mezclar (frente: Lunares con el tamaño al azar, recortado al fondo) -> Fin */
  loadGraph({nodes:[{uid:1,type:'image',x:0,y:0},{uid:2,type:'image',x:0,y:300},{uid:3,type:'eachin',x:300,y:0},{uid:4,type:'rand',x:0,y:600,params:{lo:52,hi:200,seed:37,per:1}},{uid:5,type:'p_dots',x:300,y:400},{uid:6,type:'blend',x:600,y:0,params:{clip:1}},{uid:7,type:'eachout',x:900,y:0},{uid:8,type:'output',x:1200,y:0}],
    edges:[{from:3,to:6,port:'a'},{from:5,to:6,port:'b'},{from:6,to:7,port:'in'},{from:7,to:8,port:'in'}]});
  const I=G.nodes.filter(n=>n.type==='image'),A=by('eachin'),Z=by('eachout'),R=by('rand'),D=by('p_dots'),M=by('blend');
  /* la misma forma dos veces: si salen distintas es por los lunares */
  await put(I[0],forma(140));await put(I[1],forma(140));I.forEach((n,i)=>connect(n.uid,A.uid,'e'+i));ok('el Aleatorio se conecta al Tamaño',connect(R.uid,D.uid,'p:size'));await wait(400);
  const L=()=>[0,1].map(i=>px({from:Z.uid,os:i}));
  const tam=i=>{const a=loopIter,b=loopN;loopIter=i;loopN=2;try{return valOf(R.uid);}finally{loopIter=a;loopN=b;}};
  const v=L();ok('Aleatorio en cada vuelta: cada forma con otro tamaño',dif(v[0],v[1])>50,[tam(0),tam(1)].join());
  /* cada salida es la que daría ese tamaño puesto a mano */
  for(const i of [0,1]){const s=tam(i);R.params.per=0;const lo=R.params.lo,hi=R.params.hi;R.params.lo=R.params.hi=s;const f=L();ok(`la forma ${'AB'[i]} usa el tamaño de su vuelta`,dif(f[i],v[i])<=1,dif(f[i],v[i]));Object.assign(R.params,{per:1,lo,hi});}
  R.params.per=0;{const f=L();ok('en Nunca (fijo) las dos salen iguales',dif(f[0],f[1])===0);}R.params.per=1;
  {const a=L();ok('la misma semilla repite el resultado',dif(a[0],v[0])===0&&dif(a[1],v[1])===0);}
  /* un nodo entre Lunares y el cuerpo también se recalcula */
  {const e=G.edges.find(e=>e.from===D.uid);const r=addNode('reroute',0,0);e.from=r.uid;G.edges.push({from:D.uid,to:r.uid,port:'in'});pushHistory();buildGraphDOM();const a=L();ok('con un nodo en el medio también cambia',dif(a[0],v[0])<=1&&dif(a[1],v[1])<=1,[dif(a[0],v[0]),dif(a[1],v[1])].join());e.from=D.uid;G.edges=G.edges.filter(x=>x.to!==r.uid);deleteNode(r.uid,true);}
  /* un Bucle completo que llega de afuera conserva sus propias vueltas */
  {const e=G.edges.find(e=>e.from===D.uid);const a=addNode('loopin',0,0),b=addNode('loopout',0,0),m=addNode('blend',0,0);a.params.n=3;b.params.acc=2;
   e.from=b.uid;G.edges.push({from:D.uid,to:a.uid,port:'in'},{from:a.uid,to:m.uid,port:'a'},{from:D.uid,to:m.uid,port:'b'},{from:m.uid,to:b.uid,port:'in'});pushHistory();buildGraphDOM();
   ok('un Bucle aparte no entra al Para cada',!loopBody(Z).body.some(u=>[a.uid,b.uid,m.uid,D.uid].includes(u)));const f=L();ok('y da lo mismo para las dos formas',dif(f[0],f[1])===0&&errs.size===0,[...errs.values()].join());}
  await wait(300);ok('no quedan texturas tomadas',pool.items.filter(i=>i.busy).length===0,pool.items.filter(i=>i.busy).length);
  return out;}

(async()=>{const srv=await serve();const port=srv.address().port;let failed=0;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1600,height:900},deviceScaleFactor:process.env.OUT?2:1});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});
    await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    await p.evaluate(v=>{window.__OUT=v;},!!process.env.OUT);
    const res=await p.evaluate(suite);
    if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,'para-cada-aleatorio.png')});}
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${res.length-failed} de ${res.length} pasaron`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
