// Pruebas de regresión de M01 (límite de textura por nodo) y M02 (imágenes viejas en memoria) de la auditoría de filterLab.
// Uso: node tests/filterlab/memoria-texturas.test.cjs   (necesita Node 18+, git y Playwright con Chromium)
// Sirve netlify/ en un puerto local y abre /filter/ con WebGL2 por software (SwiftShader).
// Además sirve una copia con el filter/index.html de origin/main para comprobar que, sin pasarse del límite,
// los resultados son idénticos píxel a píxel a los de antes.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execSync}=require('node:child_process');
const {chromium}=require('playwright');
const REPO=path.resolve(__dirname,'../..'),ROOT=path.join(REPO,'netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};

/* Sirve `root`, pero filter/index.html sale de `indexFile` si se da (para la versión de main) */
function serve(root,indexFile){return new Promise(res=>{const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';
  let f=path.join(root,path.normalize(u));if(indexFile&&path.normalize(u)===path.normalize('/filter/index.html'))f=indexFile;
  if(!f.startsWith(root)&&f!==indexFile||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
  srv.listen(0,'127.0.0.1',()=>res(srv));});}

/* ---------- Dentro de la página: grafos de prueba (los mismos en main y en la rama) ---------- */
function renderSet(){
  const out=[];const T=window.__taller;
  const px=(uid,W,H,kFix)=>{const {res,memo}=evaluate(uid,W,H,false,kFix);const b=new Uint8Array(W*H*4);readPx(res,0,0,W,H,b);releaseAll(memo);
    let h=2166136261>>>0;for(let i=0;i<b.length;i++){h^=b[i];h=Math.imul(h,16777619)>>>0;}return h.toString(16);};
  const run=(name,g,W)=>{T.loadGraph(g);const o=G.nodes.find(n=>n.type==='output');const d=docSize();const H=Math.max(1,Math.round(d.h*W/d.w));
    out.push({name,hash:px(o.uid,W,H)});
    /* también como lo pide Exportar (kFix) y una ficha chica */
    out.push({name:name+' (exportar nodo)',hash:px(o.uid,W,H,W/d.w)});out.push({name:name+' (ficha)',hash:px(o.uid,96,Math.max(1,Math.round(96*d.h/d.w)),96/d.w)});};
  BUILTIN_G.forEach(p=>run(p.n,p.g,320));
  const crop={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'canvas',x:200,y:0,params:{w:300,h:200}},{uid:3,type:'output',x:400,y:0,params:{}}],
    edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]};
  run('Recortar',crop,600);
  const exp={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'expand',x:200,y:0,params:{mode:1,pct:3}},{uid:3,type:'expand',x:400,y:0,params:{mode:0,pct:2,join:0}},{uid:4,type:'output',x:600,y:0,params:{}}],
    edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]};
  run('Expandir por luminancia y alfa',exp,400);
  return out;}

/* ---------- Dentro de la página: pruebas de la rama ---------- */
function suite(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});const T=window.__taller;
  /* Imagen sintética suave (degradados): al estirarla se nota poco, así se puede comparar con tolerancia */
  const smooth=(W,H)=>{const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,'#203080');g.addColorStop(.5,'#e0a040');g.addColorStop(1,'#30c090');
    x.fillStyle=g;x.fillRect(0,0,W,H);const r=x.createRadialGradient(W/2,H/2,0,W/2,H/2,W/2);r.addColorStop(0,'rgba(255,255,255,.6)');r.addColorStop(1,'rgba(255,255,255,0)');x.fillStyle=r;x.fillRect(0,0,W,H);return c;};
  const setImg=(uid,W,H)=>{const rec=makeSourceTex(smooth(W,H));rec.name='prueba';images.set(uid,rec);return rec;};
  const read=(uid,W,H,kFix)=>{const {res,memo}=evaluate(uid,W,H,false,kFix);const b=new Uint8Array(W*H*4);readPx(res,0,0,W,H,b);const dims=[res.w,res.h];releaseAll(memo);return{b,dims};};
  const mad=(a,b)=>{let s=0;for(let i=0;i<a.length;i++)s+=Math.abs(a[i]-b[i]);return s/a.length;};
  /* Registra el lado más grande que se pide al pool y a la GPU */
  const watch=fn=>{let mx=0;const oa=window.acquire,ot=gl.texImage2D;window.acquire=function(W,H){mx=Math.max(mx,W,H);return oa.apply(this,arguments);};
    gl.texImage2D=function(){const a=arguments;if(typeof a[3]==='number'&&typeof a[4]==='number')mx=Math.max(mx,a[3],a[4]);return ot.apply(gl,a);};
    try{return{r:fn(),max:()=>mx};}finally{window.acquire=oa;delete gl.texImage2D;}};
  const realMax=texLimit();

  /* ===== M01 ===== */
  /* Entrada 1024² → Recortar 256² → Salida. A 4× la entrada pedía 4096²: con límite 512 tiene que quedar todo ≤ 512 */
  const g1={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'canvas',x:200,y:0,params:{w:256,h:256}},{uid:3,type:'output',x:400,y:0,params:{}}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]};
  T.loadGraph(g1);const im1=G.nodes.find(n=>n.type==='image'),o1=G.nodes.find(n=>n.type==='output');setImg(im1.uid,1024,1024);
  try{
    texMaxV=8192;const S0=exportSize(4,o1.uid);ok('sin pasarse: exportar a 4× da 1024² y no avisa',S0.W===1024&&S0.H===1024&&!S0.clamped,`${S0.W}×${S0.H}`);
    const ref=read(o1.uid,1024,1024);const c0=evalClamps;
    ok('sin pasarse: el cálculo no se baja',evalClamps===c0);
    texMaxV=512;
    const S1=exportSize(4,o1.uid);ok('preflight: exportSize ve el intermedio (entrada a 4×) y limita antes',S1.clamped&&S1.W*4<=512&&S1.W>100,`${S1.W}×${S1.H} (pedía 1024², la entrada iba a 4096²)`);
    /* Pedido directo de 512² (la salida entra, pero la entrada iría a 2048²) */
    const c1=evalClamps;const w=watch(()=>read(o1.uid,512,512));
    ok('seguro en evaluate: con 512² pedidos (entrada a 2048²) nada pasa de 512',w.max()<=512,`lado más grande pedido ${w.max()}`);
    ok('…y se cuenta como cálculo bajado',evalClamps===c1+1&&lastClamp&&lastClamp.peak===2048,JSON.stringify(lastClamp));
    ok('…el resultado tiene el tamaño pedido',w.r.dims[0]===512&&w.r.dims[1]===512,w.r.dims.join('×'));
    texMaxV=8192;const ref5=read(o1.uid,512,512);texMaxV=512;
    const d=mad(ref5.b,w.r.b);ok('…y se parece al cálculo completo (solo pierde resolución)',d<3,`diferencia media ${d.toFixed(2)} de 255`);
    const w2=watch(()=>read(o1.uid,S1.W,S1.H));ok('a lo que dice exportSize, nada pasa del límite',w2.max()<=512,`lado más grande ${w2.max()}`);
    /* Como lo pide Exportar → nodo (kFix): la Salida a 1024 con escala 4 respecto del documento */
    const w3=watch(()=>read(o1.uid,512,512,2));ok('exportar un nodo (kFix): nada pasa del límite y sale del tamaño pedido',w3.max()<=512&&w3.r.dims[0]===512,`lado ${w3.max()}, salida ${w3.r.dims.join('×')}`);
    ok('…igual al camino normal',mad(w3.r.b,w.r.b)<1,mad(w3.r.b,w.r.b).toFixed(2));
    /* Exportar con ancho fijo (diálogo Exportar): expDims también ve el intermedio */
    expState.node=o1.uid;expState.width=1024;expState.scale=1;const E=expDims();expState.width=0;expState.node=null;
    ok('diálogo Exportar: expDims limita por el intermedio y avisa',E.clamped&&E.W*4<=512,`${E.W}×${E.H}`);
  }finally{texMaxV=0;}
  /* Expandir por forma usa un temporal más ancho (W + 2·radio): también cuenta */
  const g2={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'expand',x:200,y:0,params:{mode:1,rel:1,pct:20}},{uid:3,type:'output',x:400,y:0,params:{}}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]};
  T.loadGraph(g2);const im2=G.nodes.find(n=>n.type==='image'),o2=G.nodes.find(n=>n.type==='output');setImg(im2.uid,400,400);
  try{texMaxV=512;const S2=exportSize(1,o2.uid);ok('Expandir por forma: el margen del temporal entra en el preflight',S2.clamped&&S2.W<400,`${S2.W}×${S2.H} (400 + 2·80 = 560 > 512)`);
    const w=watch(()=>read(o2.uid,400,400));ok('Expandir por forma: el temporal con margen no pasa del límite',w.max()<=512,`lado ${w.max()}`);
  }finally{texMaxV=0;}
  /* Contraer (cantidad negativa) también ensancha el temporal: el radio es el valor absoluto */
  const g3={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'expand',x:200,y:0,params:{mode:1,rel:1,pct:-20}},{uid:3,type:'output',x:400,y:0,params:{}}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]};
  T.loadGraph(g3);setImg(G.nodes.find(n=>n.type==='image').uid,400,400);
  try{texMaxV=512;const o=G.nodes.find(n=>n.type==='output');const S3=exportSize(1,o.uid);ok('Contraer (−20 %): el preflight usa |cantidad|',S3.clamped&&S3.W<400,`${S3.W}×${S3.H}`);
    const w=watch(()=>read(o.uid,400,400));ok('Contraer (−20 %): el temporal no pasa del límite',w.max()<=512,`lado ${w.max()}`);
    texMaxV=8192;const S4=exportSize(1,o.uid);ok('Contraer con límite de sobra: no avisa',!S4.clamped&&S4.W===400);
  }finally{texMaxV=0;}
  /* Radio que cambia en cada vuelta: Progresión 0 → 20 % conectada a la cantidad. La primera vuelta no ensancha, la última sí */
  const loopG=(kind)=>{const nodes=[{uid:1,type:'image',x:0,y:0,params:{}}],edges=[];
    if(kind==='bucle'){nodes.push({uid:2,type:'loopin',x:200,y:0,params:{n:4,src:0}},{uid:4,type:'loopout',x:600,y:0,params:{acc:0}});edges.push({from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'});}
    else{nodes.push({uid:6,type:'image',x:0,y:200,params:{}},{uid:2,type:'eachin',x:200,y:0,params:{}},{uid:4,type:'eachout',x:600,y:0,params:{}});edges.push({from:1,to:2,port:'e0'},{from:6,to:2,port:'e1'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'});}
    nodes.push({uid:3,type:'expand',x:400,y:0,params:{mode:1,rel:1,pct:0}},{uid:5,type:'prog',x:400,y:300,params:{curve:1,a:0,b:20}},{uid:7,type:'output',x:800,y:0,params:{}});
    edges.push({from:5,to:3,port:'p:pct',slot:0},{from:4,to:7,port:'in'});return{nodes,edges};};
  for(const kind of ['bucle','para cada']){T.loadGraph(loopG(kind));G.nodes.filter(n=>n.type==='image').forEach(n=>setImg(n.uid,400,400));
    const ex=G.nodes.find(n=>n.type==='expand'),o=G.nodes.find(n=>n.type==='output');
    ok(`${kind}: el grafo de prueba está bien armado`,valEdges(ex.uid).length===1&&paramVariants(ex).length>2,`variantes ${paramVariants(ex).length}`);
    const pk=paramVariants(ex).map(P=>+P.pct);ok(`${kind}: se ven los radios de todas las vueltas`,Math.max(...pk)===20&&Math.min(...pk)===0,pk.join(', '));
    try{texMaxV=512;const S=exportSize(1,o.uid);ok(`${kind}: el preflight toma el radio más grande de las vueltas`,S.clamped&&S.W<400,`${S.W}×${S.H}`);
      const w=watch(()=>read(o.uid,400,400));ok(`${kind}: ninguna vuelta pasa del límite`,w.max()<=512,`lado ${w.max()}`);
    }finally{texMaxV=0;}}
  /* PSD: todas las capas elegidas entran en el preflight, aunque no lleguen a la Salida */
  {const gp={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'canvas',x:200,y:0,params:{w:256,h:256}},{uid:3,type:'output',x:400,y:0,params:{}},{uid:4,type:'image',x:0,y:300,params:{}}],
      edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]};T.loadGraph(gp);const ims=G.nodes.filter(n=>n.type==='image');setImg(ims[0].uid,300,300);setImg(ims[1].uid,1024,1024);
    const o=G.nodes.find(n=>n.type==='output');const keep={node:expState.node,fmt:expState.fmt,layers:expState.layers,width:expState.width,scale:expState.scale};
    try{texMaxV=512;Object.assign(expState,{node:o.uid,width:0,scale:1,fmt:'png',layers:[String(ims[1].uid)]});const P=expDims();
      expState.fmt='psd';const Q=expDims();
      ok('PNG: la capa suelta no cuenta (no se exporta)',!P.clamped&&P.W===256,`${P.W}×${P.H}`);
      ok('PSD: la capa elegida de 1024² limita la exportación',Q.clamped&&Q.W*4<=512,`${Q.W}×${Q.H}`);
      const w=watch(()=>{const r=[];for(const u of [o.uid,ims[1].uid]){const {res,memo}=evaluate(u,Q.W,Q.H,false,Q.W/docSize().w);r.push(res.w);releaseAll(memo);}return r;});
      ok('PSD: cada capa a ese tamaño queda dentro del límite',w.max()<=512,`lado ${w.max()}`);
    }finally{texMaxV=0;Object.assign(expState,keep);}}
  /* Con el límite real no cambia nada para tamaños normales */
  ok('límite real de esta GPU leído una vez',realMax>=2048&&texLimit()===realMax,realMax);

  /* ===== M02 ===== */
  const live=()=>G.nodes.filter(n=>n.type==='image').length;
  const delCount=fn=>{let n=0;const od=gl.deleteTexture;gl.deleteTexture=function(t){n++;return od.call(gl,t);};try{fn();}finally{delete gl.deleteTexture;}return n;};
  /* 1. Reemplazar el grafo 5 veces dentro del mismo proyecto (grafo de ejemplo, PNG soltado: keepHist, se puede deshacer), con una imagen nueva cada vez */
  const one={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'output',x:300,y:0,params:{}}],edges:[{from:1,to:2,port:'in'}]};
  T.loadGraph(one);hist=[];hi=-1;pushHistory();gcAssets();const base=images.size;
  const recs=[];for(let i=0;i<5;i++){T.loadGraph(one,{keepHist:true});const u=G.nodes.find(n=>n.type==='image').uid;const old=images.get(u);recs.push(setImg(u,64+i,64));if(old&&old!==recs[recs.length-1])freeImageIfUnused(old);pushHistory();}
  ok('antes de limpiar: quedan entradas de los proyectos anteriores',images.size>live(),`${images.size} entradas, ${live()} nodo Imagen`);
  const kept=images.size;gcAssets();
  ok('con el historial que todavía los incluye, no se borra nada (deshacer sigue andando)',images.size===kept,`${images.size} de ${kept}`);
  T.loadGraph(one);/* abrir otro proyecto: historial nuevo (PR 98) */
  const nd=delCount(()=>gcAssets());
  ok('historial nuevo: queda una sola entrada por nodo Imagen',images.size===live(),`${images.size} entradas, ${live()} nodo Imagen`);
  ok('…y se liberan las texturas de los proyectos anteriores (las 4 anteriores y la del primer grafo; la última pasó al nodo nuevo)',nd===5&&recs.slice(0,4).every(r=>!gl.isTexture(r.tex))&&gl.isTexture(recs[4].tex)&&images.get(G.nodes.find(n=>n.type==='image').uid)===recs[4],`texturas borradas ${nd}`);
  G.nodes[0].x+=1;pushHistory();ok('la limpieza queda programada después de pushHistory',gcT!==0);gcAssets();
  /* 2. Deshacer: borrar un nodo Imagen y volver a traerlo con su imagen */
  {T.loadGraph(one);hist=[];hi=-1;pushHistory();gcAssets();const u=G.nodes.find(n=>n.type==='image').uid;const rec=setImg(u,80,60);pushHistory();
    G.edges=G.edges.filter(e=>e.from!==u&&e.to!==u);G.nodes=G.nodes.filter(n=>n.uid!==u);pushHistory();gcAssets();
    ok('nodo borrado que sigue en el historial: conserva su imagen',images.get(u)===rec&&gl.isTexture(rec.tex));
    T.undo();const back=G.nodes.find(n=>n.uid===u);ok('deshacer lo trae con la misma imagen',back&&images.get(u)===rec&&gl.isTexture(rec.tex));
    const o=G.nodes.find(n=>n.type==='output');const r=read(o.uid,80,60);let nz=0;for(let i=0;i<r.b.length;i+=4)if(r.b[i]+r.b[i+1]+r.b[i+2]>0)nz++;ok('…y se dibuja',nz>80*60*.9,`${nz} píxeles con color`);
    /* 3. El historial tiene tope (120): cuando ninguna foto lo incluye, se libera */
    T.redo();for(let i=0;i<125;i++){G.nodes[0].x=i+1;pushHistory();}gcAssets();
    ok('fuera del historial (más de 120 pasos): se libera',!images.has(u)&&!gl.isTexture(rec.tex));}
  /* 4. Una textura compartida por una entrada vieja y una viva no se borra */
  {T.loadGraph(one);const u1=G.nodes.find(n=>n.type==='image').uid;const rec=setImg(u1,50,50);T.loadGraph(one);const u2=G.nodes.find(n=>n.type==='image').uid;
    ok('loadGraph pasa la imagen al nodo nuevo (misma textura)',images.get(u2)===rec);hist=[];hi=-1;pushHistory();gcAssets();
    ok('la entrada vieja se borra pero la textura compartida queda',!images.has(u1)&&images.get(u2)===rec&&gl.isTexture(rec.tex));}
  /* 5. El portapapeles (copiar un nodo Imagen) también retiene su textura */
  {T.loadGraph(one);hist=[];hi=-1;pushHistory();const u=G.nodes.find(n=>n.type==='image').uid;const rec=setImg(u,40,40);selSet=new Set([u]);sel=u;copySel(false);
    T.loadGraph(one);const u2=G.nodes.find(n=>n.type==='image').uid;const r2=setImg(u2,41,41);hist=[];hi=-1;pushHistory();gcAssets();
    ok('imagen en el portapapeles: no se borra su textura',!images.has(u)&&gl.isTexture(rec.tex));
    clipImgs=null;}
  /* 6. Textos: las texturas de un nodo Texto que ya no está se liberan */
  {const tg={nodes:[{uid:1,type:'text',x:0,y:0,params:{text:'Hola'}},{uid:2,type:'output',x:300,y:0,params:{}}],edges:[{from:1,to:2,port:'in'}]};
    T.loadGraph(tg);const tu=G.nodes.find(n=>n.type==='text').uid;const o=G.nodes.find(n=>n.type==='output');read(o.uid,200,100);
    ok('el Texto guarda su textura',textRecs.has(tu));T.loadGraph(one);hist=[];hi=-1;pushHistory();gcAssets();
    ok('Texto que ya no está en la mesa ni en el historial: se libera',!textRecs.has(tu));}
  /* 7. Lo de siempre no se paga: sin entradas viejas la limpieza ni mira el historial */
  {T.loadGraph(one);hist=[];hi=-1;pushHistory();gcAssets();for(let i=0;i<120;i++){G.nodes[0].x=i+1;pushHistory();}
    const op=JSON.parse;let np=0;JSON.parse=function(){np++;return op.apply(this,arguments);};const s=performance.now();for(let i=0;i<50;i++)gcAssets();const t=(performance.now()-s)/50;JSON.parse=op;
    ok('sin nada para limpiar no lee el historial',np===0,`JSON.parse ${np} veces, ${t.toFixed(3)} ms por pasada`);}
  return out;}

(async()=>{let failed=0;
  /* Copia de filter/index.html de main para comparar */
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'fl-main-'));const mainIdx=path.join(tmp,'index.html');
  let haveMain=true;try{fs.writeFileSync(mainIdx,execSync('git show origin/main:netlify/filter/index.html',{cwd:REPO,maxBuffer:64<<20}));}catch(e){haveMain=false;console.log('aviso: no se pudo leer origin/main, se salta la comparación con main');}
  const srvNew=await serve(ROOT),srvOld=haveMain?await serve(ROOT,mainIdx):null;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const open=async port=>{const p=await b.newPage({viewport:{width:1280,height:800}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});return{p,errs};};
  try{
    const N=await open(srvNew.address().port);
    if(srvOld){const O=await open(srvOld.address().port);const a=await O.p.evaluate(renderSet),c=await N.p.evaluate(renderSet);let diff=0;
      a.forEach((r,i)=>{const same=c[i]&&c[i].hash===r.hash;if(!same){diff++;console.log(`FALLA igual a main: ${r.name}  (${r.hash} / ${c[i]&&c[i].hash})`);}});
      console.log(`${diff?'FALLA':'ok  '} sin pasarse del límite, ${a.length} resultados idénticos a main píxel a píxel${diff?` (${diff} distintos)`:''}`);if(diff)failed++;
      if(O.errs.length){console.log('Errores de la página (main):',O.errs);}}
    const res=await N.p.evaluate(suite);
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(N.errs.length){console.log('Errores de la página:',N.errs);failed++;}
    console.log(`\n${failed?'Hubo '+failed+' fallas':'Todo pasó'} (${res.length+(srvOld?1:0)} pruebas)`);}
  finally{await b.close();srvNew.close();if(srvOld)srvOld.close();fs.rmSync(tmp,{recursive:true,force:true});}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
