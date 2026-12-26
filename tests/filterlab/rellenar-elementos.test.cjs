// Pruebas de Composición › Rellenar elementos (Flood Fill).
// Uso: node tests/filterlab/rellenar-elementos.test.cjs   (necesita Node 18+ y Playwright con Chromium; OUT=carpeta guarda una captura)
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
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),S=400,CE={mode:1,scale:100,c1:'#000000',c2:'#ffffff'};
  const mount=(f,cp,type)=>loadGraph({nodes:[{uid:1,type:'start',x:0,y:0,params:{custom:1,w:S,h:S}},{uid:2,type:type||'t_cells',x:260,y:0,params:cp||CE},{uid:3,type:'flood',x:520,y:0,params:f},{uid:4,type:'output',x:780,y:0}],edges:[{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
  const uid=t=>G.nodes.find(n=>n.type===t).uid,px=(u,s=S)=>nodePixels(u,s,s,{w:S,h:S});
  const render=(f,cp,type)=>{mount(f,cp,type);return px(outputNode().uid);};
  const diff=(a,b)=>{let t=0;for(let i=0;i<a.length;i+=4)t+=Math.max(Math.abs(a[i]-b[i]),Math.abs(a[i+1]-b[i+1]),Math.abs(a[i+2]-b[i+2]))>24;return t/(a.length/4);};

  /* La búsqueda, contra un dibujo hecho a mano: dos marcos encastrados, una U y una mota */
  {const W=40,H=30,b=new Uint8Array(W*H*4);for(let i=3;i<b.length;i+=4)b[i]=255;const r=(x0,y0,x1,y1,v)=>{for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)b.fill(v,(y*W+x)*4,(y*W+x)*4+3);};
    r(1,1,19,19,255);r(3,3,17,17,0);r(6,6,12,12,255);/* marco y cuadrado adentro */r(22,2,38,20,255);r(26,6,34,20,0);/* U: se une recién en la última fila */r(5,25,6,26,255);/* mota */
    const f=floodLabels(b,W,H,0,.5,0),L=(x,y)=>f.lab[y*W+x];
    ok('encuentra 3 elementos y descarta la mota',f.n===3&&L(5,25)===0,f.n);ok('las dos puntas de la U son el mismo elemento',L(23,19)===L(37,19)&&L(23,19)>0);ok('el cuadrado de adentro es otro',L(8,8)!==L(1,1)&&L(8,8)>0);
    const o=(L(8,8)-1)*32;ok('centro y extremos del cuadrado',f.info[o]===9&&f.info[o+1]===9&&f.info[o+4]===-2.5&&f.info[o+5]===2.5);
    const k=floodLabels(b,W,H,1,.5,0);ok('Zonas oscuras toma lo contrario',k.n===2&&k.lab[0]>0&&k.lab[8*W+8]===0,k.n);}

  /* Cada celda, un solo relleno */
  const cells=()=>{const s=nodePixels(uid('t_cells'),S,S,{w:S,h:S});return floodLabels(s,S,S,0,.5,0);};
  const inner=(f,i)=>{const l=f.lab[i],x=i%S,y=i/S|0;if(!l||x<2||y<2||x>S-3||y>S-3)return 0;for(const d of[1,-1,S,-S,S+1,S-1,-S+1,-S-1])if(f.lab[i+d]!==l)return 0;return l;};
  for(const [fill,name] of [[0,'Color al azar'],[1,'Colores elegidos'],[2,'Gris al azar']]){const b=render({fill}),f=cells(),col=new Map();let bad=0;for(let i=0;i<S*S;i++){const l=inner(f,i);if(!l)continue;const v=b[i*4]<<16|b[i*4+1]<<8|b[i*4+2];if(!col.has(l))col.set(l,v);else if(col.get(l)!==v)bad++;}
    const set=new Set(col.values());ok(name+': cada celda es pareja',bad===0&&col.size>10,col.size+' celdas');ok(name+': hay variedad',fill===1?set.size===4:set.size>col.size*.7,set.size+' colores');}
  {const b=render({fill:3}),f=cells(),lo=new Map(),hi=new Map();for(let i=0;i<S*S;i++){const l=inner(f,i);if(!l)continue;lo.set(l,Math.min(lo.get(l)??255,b[i*4]));hi.set(l,Math.max(hi.get(l)??0,b[i*4]));}
    let g=0,n=0;lo.forEach((v,l)=>{if(f.info[(l-1)*32+2]<900)return;n++;if(v<45&&hi.get(l)>210)g++;});ok('Degradado: cada celda va de oscuro a claro',g===n&&n>8,g+' de '+n);}
  {const b=render({fill:3,rnd:0,angle:0}),f=cells();let bad=0;for(let i=0;i<S*S-1;i++)if(inner(f,i)&&inner(f,i+1)&&f.lab[i]===f.lab[i+1]&&b[i*4+4]<b[i*4]-1)bad++;ok('Degradado sin azar: todas en la misma dirección',bad===0,bad);}
  ok('Variante cambia los colores',diff(render({fill:0}),render({fill:0,seed:9}))>.4);

  /* Vista previa y exportación: mismos rellenos a otro tamaño */
  for(const fill of [0,1,3]){mount({fill});const a=px(outputNode().uid,S),b=px(outputNode().uid,S*2);let bad=0;for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=(y*S+x)*4,j=(y*2*S*2+x*2)*4;if(Math.abs(a[i]-b[j])>40||Math.abs(a[i+1]-b[j+1])>40)bad++;}ok('al doble de tamaño da lo mismo (relleno '+fill+')',bad/(S*S)<.05,(bad/(S*S)*100).toFixed(1)+' %');}

  /* Miniatura: aunque las líneas midan menos de un píxel, son las mismas celdas */
  {loadGraph({nodes:[{uid:1,type:'start',x:0,y:0,params:{custom:1,w:1600,h:1600}},{uid:2,type:'t_cells',x:260,y:0,params:CE},{uid:3,type:'flood',x:520,y:0,params:{fill:0}},{uid:4,type:'output',x:780,y:0}],edges:[{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
    const u=outputNode().uid,D={w:1600,h:1600},a=nodePixels(u,160,160,D),b=nodePixels(u,1600,1600,D);let bad=0,n=0;for(let y=0;y<160;y++)for(let x=0;x<160;x++){const c=(X,Y)=>{const i=(Y*1600+X)*4;return[b[i],b[i+1],b[i+2]].join();},m=c(x*10+5,y*10+5);if([[0,0],[9,0],[0,9],[9,9]].some(([p,q])=>c(x*10+p,y*10+q)!==m))continue;n++;const i=(y*160+x)*4,v=m.split(',');if(Math.abs(a[i]-v[0])>40||Math.abs(a[i+1]-v[1])>40||Math.abs(a[i+2]-v[2])>40)bad++;}
    ok('la miniatura encuentra las mismas celdas',n>5000&&bad/n<.05,(bad/n*100).toFixed(1)+' %');}

  /* Colores distintos, transparencia, sin entrada, caché */
  {const b=render({by:2,fill:0},{mode:2,scale:100,c1:'#000000',c2:'#ffffff'});let k=0;for(let i=0;i<b.length;i+=4)k+=b[i]+b[i+1]+b[i+2]<20;ok('Colores distintos: celdas pegadas, sin huecos',k<40,k);}
  {const b=render({bg:1});let t=0,o=0;for(let i=3;i<b.length;i+=4){t+=b[i]===0;o+=b[i]===255;}ok('Fondo transparente',t>500&&o>S*S*.7);}
  {mount({});const u=uid('flood');px(outputNode().uid);const n0=floodCache.size,r0=readPx;const F=G.nodes.find(n=>n.uid===u);let ms=0;for(let k=0;k<5;k++){F.params.seed=k;F.params.fill=k%4;px(u);}ok('mover color o variante no vuelve a buscar',floodCache.size===n0);F.params.thr=.7;px(u);ok('mover el umbral sí',floodCache.size===n0+1);
    for(let k=0;k<20;k++){F.params.thr=.2+k*.03;px(u);}ok('la caché tiene tope',floodCache.size<=FLOOD_MAX&&floodBytes<=FLOOD_BUDGET,floodCache.size);
    G.edges=G.edges.filter(e=>e.to!==u);const b=px(u);ok('sin entrada queda negro',b.every((v,i)=>i%4===3?v===255:v===0));}

  /* Con Separar ID: una salida por elemento */
  {const E=[[110,110,70],[290,100,50],[120,300,60],[300,290,75]],c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d');x.fillRect(0,0,S,S);x.fillStyle='#fff';E.forEach(([a,b,r])=>{x.beginPath();x.arc(a,b,r,0,7);x.fill();});
    loadGraph({nodes:[{uid:1,type:'image',x:0,y:0},{uid:2,type:'flood',x:300,y:0,params:{fill:0}},{uid:3,type:'idsplit',x:600,y:0},{uid:4,type:'output',x:900,y:0}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]});
    await setNodeImage(uid('image'),new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'}));await wait(700);const n=idSlots(G.nodes.find(n=>n.type==='idsplit')).length;ok('Separar ID después: una salida por elemento',n===4,n);}
  ok('sin errores de cálculo',errs.size===0,[...errs.values()].join());await wait(200);ok('no quedan texturas tomadas',pool.items.filter(i=>i.busy).length===0);
  {const W=2048,b=new Uint8Array(W*W*4).fill(255);for(let y=0;y<W;y++)for(let x=0;x<W;x++)if(x%64<4||y%64<4)b.fill(0,(y*W+x)*4,(y*W+x)*4+3);const t=performance.now(),f=floodLabels(b,W,W,0,.5,0);ok('1024 elementos a 2048 px',f.n===1024,(performance.now()-t).toFixed(0)+' ms');}
  if(window.__OUT){const g=PRESETS.flatMap(c=>c.items).find(q=>q.n==='Celdas con degradados').g;loadGraph(JSON.parse(JSON.stringify(g)));curCat='composicion';buildTabs();buildGraphDOM();frameAll();scheduleRender();await wait(2500);}
  return out;}

(async()=>{const srv=await serve();const port=srv.address().port;let failed=0;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1600,height:900},deviceScaleFactor:process.env.OUT?2:1});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});
    await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    await p.evaluate(v=>{window.__OUT=v;},!!process.env.OUT);
    const res=await p.evaluate(suite);
    if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,'rellenar-elementos-mesa.png')});}
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${res.length-failed} de ${res.length} pasaron`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
