// Pruebas de Generar › Truchet y Filotaxis, Crestas de Nubes, y de los presets de patrones y los colores del Mapa de degradado en los presets.
// Uso: node tests/filterlab/patrones-truchet-filotaxis.test.cjs   (necesita Node 18+ y Playwright con Chromium; OUT=carpeta guarda una captura)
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
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),S=400;
  const render=(type,params,s=S)=>{loadGraph({nodes:[{uid:1,type:'start',x:0,y:0,params:{custom:1,w:S,h:S}},{uid:2,type,x:260,y:0,params},{uid:3,type:'output',x:520,y:0}],edges:[{from:2,to:3,port:'in'}]});return nodePixels(outputNode().uid,s,s,{w:S,h:S});};
  const light=b=>{let t=0;for(let i=0;i<b.length;i+=4)t+=b[i];return t/(b.length/4)/255;};
  const diff=(a,b)=>{let t=0;for(let i=0;i<a.length;i+=4)t+=Math.abs(a[i]-b[i])>40;return t/(a.length/4);};
  const at=(b,x,y)=>b[(y*S+x)*4];

  /* Truchet */
  for(const [mode,name] of [[0,'Curvas'],[1,'Relleno'],[2,'Laberinto']]){
    const a=render('p_truchet',{mode}),b=render('p_truchet',{mode}),c=render('p_truchet',{mode,seed:7});
    ok('Truchet '+name+': dibuja figura y fondo',light(a)>.1&&light(a)<.9,light(a).toFixed(2));
    ok('Truchet '+name+': la misma receta da lo mismo',diff(a,b)===0);
    ok('Truchet '+name+': Variante cambia el dibujo',diff(a,c)>.1,diff(a,c).toFixed(2));}
  ok('Truchet: más Grosor, más figura',light(render('p_truchet',{thick:.6}))>light(render('p_truchet',{thick:.2}))+.2);
  {/* en Relleno, los dos colores siguen de una casilla a la otra: sin saltos en los bordes (casillas de 50 px, centradas) */
    const a=render('p_truchet',{mode:1,size:50});let bad=0;for(let e=50;e<S;e+=50)for(let k=0;k<S;k++){const m=k%50;if(Math.abs(m-25)<4)continue;if(Math.abs(at(a,e-1,k)-at(a,e,k))>60)bad++;if(Math.abs(at(a,k,e-1)-at(a,k,e))>60)bad++;}
    ok('Truchet Relleno: sin cortes entre casillas',bad===0,bad);}

  /* Filotaxis: se compara con la misma espiral calculada punto por punto */
  {const n=300,a=render('p_phyllo',{n,thick:.6}),c=.9*S/2/Math.sqrt(n);let hit=0;for(let k=0;k<n;k++){const R=Math.sqrt(k+.5)*c,t=k*137.51*Math.PI/180;const x=Math.floor(S/2+R*Math.cos(t)),y=Math.floor(S/2-R*Math.sin(t));hit+=at(a,x,y)>200||at(a,x,S-1-y)>200;}
    ok('Filotaxis: todos los puntos están en su lugar',hit===n,hit+' de '+n);}
  {const f=n=>light(render('p_phyllo',{n,thick:.5}));const a=f(200),b=f(3000);ok('Filotaxis: Cantidad cambia la densidad, no el tamaño del disco',Math.abs(a-b)<.04&&a>.05,a.toFixed(3)+' / '+b.toFixed(3));}
  ok('Filotaxis: un solo punto no falla',light(render('p_phyllo',{n:1,size:20}))>0);
  {const a=render('p_phyllo',{grow:1}),b=render('p_phyllo',{grow:-1});const cen=p=>{let t=0;for(let y=150;y<250;y++)for(let x=150;x<250;x++)t+=at(p,x,y);return t/1e4/255;};ok('Filotaxis: Crecimiento agranda hacia afuera o hacia el centro',cen(b)>cen(a)+.15,cen(a).toFixed(2)+' / '+cen(b).toFixed(2));}
  /* Nubes: las recetas viejas (sin Forma) siguen en Suave */
  {const v=render('t_clouds',{}),s0=render('t_clouds',{mode:0}),c=render('t_clouds',{mode:1,c1:'#000000',c2:'#ffffff'}),c7=render('t_clouds',{mode:1,seed:7,c1:'#000000',c2:'#ffffff'});
    ok('Nubes: sin Forma es Suave',diff(v,s0)===0);ok('Nubes: Crestas dibuja líneas claras sobre oscuro',light(c)>.1&&light(c)<.5,light(c).toFixed(2));ok('Nubes: Variante cambia las Crestas',diff(c,c7)>.1);}

  /* Presets de patrones: abren sin errores, tienen contraste y no salen lisos */
  for(const n of ['Turing','Fibras','Moiré','Giroide']){const q=PRESETS.flatMap(c=>c.items).find(q=>q.n===n);loadGraph(JSON.parse(JSON.stringify(q.g)));const b=nodePixels(outputNode().uid,512,512,docSize());let lo=0,hi=0;for(let i=0;i<b.length;i+=4){const l=b[i]*.21+b[i+1]*.72+b[i+2]*.07;if(l<70)lo++;if(l>130)hi++;}
    ok('Preset '+n+': dibuja',lo>12000&&hi>12000&&errs.size===0,lo+' / '+hi+' '+[...errs.values()].join());}
  ok('sin errores de cálculo',errs.size===0,[...errs.values()].join());

  /* Presets: n del Mapa de degradado es la posición en la lista (0 = 2 colores) */
  const mal=[];const rev=(n,g)=>((g&&g.nodes)||[]).forEach(q=>{if(q.type!=='gradmap'||!q.params||q.params.n==null)return;const cs=[1,2,3,4,5].filter(i=>q.params['c'+i]).length;if(+q.params.n!==cs-2)mal.push(n);});
  PRESETS.forEach(c=>c.items.forEach(q=>rev(q.n,q.g)));BUILTIN_G.forEach(q=>rev(q.n,q.g));
  ok('los presets usan solo los colores que definen',mal.length===0,mal.join(', '));
  {const g=PRESETS.flatMap(c=>c.items).find(q=>q.n==='Contorno de estrella').g;loadGraph(JSON.parse(JSON.stringify(g)));const b=nodePixels(outputNode().uid,S,S,docSize());let v=0,o=0;for(let i=0;i<b.length;i+=4)if(b[i+1]>150){if(b[i+2]<100)v++;else o++;}ok('Contorno de estrella sale verde',v>50&&o===0,v+' verdes, '+o+' de otro color');}
  if(window.__OUT){const g=PRESETS.flatMap(c=>c.items).find(q=>q.n==='Turing').g;loadGraph(JSON.parse(JSON.stringify(g)));curCat='texturas';buildTabs();buildGraphDOM();frameAll();scheduleRender();await wait(2500);}
  return out;}

(async()=>{const srv=await serve();const port=srv.address().port;let failed=0;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1600,height:900},deviceScaleFactor:process.env.OUT?2:1});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});
    await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    await p.evaluate(v=>{window.__OUT=v;},!!process.env.OUT);
    const res=await p.evaluate(suite);
    if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,'turing-mesa.png')});}
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${res.length-failed} de ${res.length} pasaron`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
