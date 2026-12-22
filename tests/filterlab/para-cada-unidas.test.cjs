// Pruebas de Para cada —Fin › Unidas: cómo se juntan los elementos en Automático y con Separar ID + Bisel.
// Uso: node tests/filterlab/para-cada-unidas.test.cjs   (necesita Node 18+ y Playwright con Chromium; OUT=carpeta guarda una captura)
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
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),W=480,H=480;
  const SH=[x=>{x.beginPath();x.ellipse(170,170,130,100,0,0,7);x.fill();},x=>x.fillRect(330,60,90,60),x=>{x.beginPath();x.arc(380,380,35,0,7);x.fill();}],P=[[170,170],[375,90],[380,380]];
  const cv=(bg,fg,k)=>{const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');if(bg){x.fillStyle=bg;x.fillRect(0,0,W,H);}[].concat(k).forEach((i,j)=>{x.fillStyle=[].concat(fg)[j]||fg;SH[i](x);});return c;};
  const put=async(n,c)=>setNodeImage(n.uid,new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'}));
  const at=(b,[x,y])=>[...b.slice((y*W+x)*4,(y*W+x)*4+4)];
  const px=e=>nodePixels(e,W,H,{w:W,h:H}),same=(a,b,t=1)=>{let m=0;for(let i=0;i<a.length;i++)m=Math.max(m,Math.abs(a[i]-b[i]));return[m<=t,'diferencia '+m];};

  /* 1. El caso de Fernando: Separar ID → Para cada —Inicio → Bisel con Inflar → Para cada —Fin → Unidas */
  loadGraph({nodes:[{uid:1,type:'image',x:0,y:0},{uid:2,type:'idsplit',x:300,y:0},{uid:3,type:'eachin',x:600,y:0},{uid:4,type:'bevel',x:850,y:0,params:{full:1,soft:.3}},{uid:5,type:'eachout',x:1100,y:0},{uid:6,type:'output',x:1350,y:0}],
    edges:[{from:3,to:4,port:'in'},{from:4,to:5,port:'in'},{from:5,to:6,port:'in'}]});
  const by=t=>G.nodes.find(n=>n.type===t),im=by('image'),id=by('idsplit'),a=by('eachin'),bv=by('bevel'),z=by('eachout'),o=outputNode();
  await put(im,cv('#e8e8e8',['#8800ff','#ff0000','#c8ff00'],[0,1,2]));connect(im.uid,id.uid,'in');await wait(500);
  const sl=idSlots(id);ok('el mapa da 3 objetos',sl.length===3);sl.forEach((s,i)=>connect(id.uid,a.uid,'e'+i,undefined,s));pushHistory();buildGraphDOM();scheduleRender();await wait(400);
  ok('una receta sin el ajuste arranca en Automático',+z.params.acc===0);
  const U=px({from:z.uid}),S=px(o.uid),L=sl.map((s,i)=>px({from:z.uid,os:i}));
  ok('Unidas muestra los 3 elementos',P.every(p=>at(U,p)[0]>200),P.map(p=>at(U,p)[0]).join());
  {const e=U.map((v,i)=>i%4===3?255:Math.max(L[0][i],L[1][i],L[2][i]));ok('es lo más claro de cada salida',...same(U,e));ok('y llega igual a la Salida',...same(U,S));}
  ok('cada letra sigue siendo un solo elemento',P.every((p,i)=>L.filter(l=>at(l,p)[0]>200).length===1));
  const tops=L.map(l=>l.reduce((m,v,i)=>i%4===3?m:Math.max(m,v),0));
  ok('con Inflar, cada elemento llega a blanco',tops.every(v=>v>=240),tops.join());
  z.params.acc=1;{const n=px({from:z.uid});ok('Juntar en Normal: el último tapa, como antes',...same(n,L[2]));}z.params.acc=0;
  {const r=validateGraph(JSON.parse(JSON.stringify(serialize())));ok('la receta guarda el ajuste',r.g.nodes.find(n=>n.type==='eachout').params.acc===0);}

  /* 2. Automático con otros elementos: imágenes directas con un Ajuste neutro (Desvío) en el medio */
  loadGraph({nodes:[{uid:1,type:'image',x:0,y:0},{uid:2,type:'image',x:0,y:200},{uid:3,type:'image',x:0,y:400},{uid:4,type:'eachin',x:300,y:0},{uid:5,type:'reroute',x:500,y:0},{uid:6,type:'eachout',x:700,y:0},{uid:7,type:'output',x:900,y:0}],
    edges:[{from:4,to:5,port:'in'},{from:5,to:6,port:'in'},{from:6,to:7,port:'in'}]});
  const I=G.nodes.filter(n=>n.type==='image'),A=by('eachin'),Z=by('eachout');
  const probar=async cs=>{for(let i=0;i<3;i++)await put(I[i],cs[i]);await wait(200);I.forEach((n,i)=>connect(n.uid,A.uid,'e'+i));Z.params.acc=0;const u=px({from:Z.uid});Z.params.acc=1;const n=px({from:Z.uid});Z.params.acc=0;return[u,n];};
  {const [u,n]=await probar(['#f00','#0f0','#00f'].map((c,i)=>cv(null,c,i)));ok('recortes con transparencia: idéntico a antes',...same(u,n,0));ok('y se ven todos',P.every(p=>at(u,p)[3]===255)&&at(u,[240,440])[3]===0);}
  {const [u]=await probar(['#000','#000','#000'].map((c,i)=>cv('#fff',c,i)));ok('negro sobre blanco: se ven todos',P.every(p=>at(u,p)[0]===0)&&at(u,[240,440])[0]===255);}
  {const [u,n]=await probar(['#345','#843','#686'].map((c,i)=>cv(c,'#ccc',i)));ok('opacos con otro fondo (fotos): idéntico a antes',...same(u,n,0));}
  {const f=cv('#fff','#fff',0);const x=f.getContext('2d');x.fillStyle='#000';x.fillRect(300,30,150,120);x.fillRect(320,320,120,120);const [u]=await probar([f,cv('#000','#fff',1),cv('#000','#fff',2)]);ok('un elemento que cubre todo el borde no rompe la detección',P.every(p=>at(u,p)[0]===255));}
  I.forEach(n=>deleteNode(n.uid,true));ok('sin elementos no falla',!!px({from:Z.uid})&&errs.size===0,[...errs.values()].join());
  await wait(300);ok('no quedan texturas tomadas',pool.items.filter(i=>i.busy).length===0,pool.items.filter(i=>i.busy).length);
  /* queda en pantalla el caso 1 */
  if(window.__OUT){loadGraph({nodes:[{uid:1,type:'image',x:0,y:0},{uid:2,type:'idsplit',x:300,y:0},{uid:3,type:'eachin',x:600,y:0},{uid:4,type:'bevel',x:850,y:0,params:{full:1,soft:.3}},{uid:5,type:'eachout',x:1130,y:0},{uid:6,type:'output',x:1400,y:0}],edges:[{from:3,to:4,port:'in'},{from:4,to:5,port:'in'},{from:5,to:6,port:'in'}]});
    await put(by('image'),cv('#e8e8e8',['#8800ff','#ff0000','#c8ff00'],[0,1,2]));connect(by('image').uid,by('idsplit').uid,'in');await wait(500);idSlots(by('idsplit')).forEach((s,i)=>connect(by('idsplit').uid,by('eachin').uid,'e'+i,undefined,s));sel=null;selSet.clear();pushHistory();buildGraphDOM();frameAll();scheduleRender();await wait(1500);}
  return out;}

(async()=>{const srv=await serve();const port=srv.address().port;let failed=0;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1600,height:900},deviceScaleFactor:process.env.OUT?2:1});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});
    await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    await p.evaluate(v=>{window.__OUT=v;},!!process.env.OUT);
    const res=await p.evaluate(suite);
    if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,'para-cada-unidas.png')});}
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${res.length-failed} de ${res.length} pasaron`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
