// Pruebas: guardar todo el proyecto en un .json, con sus imágenes, y volver a abrirlo (filterLab).
// Uso: node tests/filterlab/proyecto-json.test.cjs   (necesita Node 18+ y Playwright con Chromium)
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const f=path.join(ROOT,path.normalize(u));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});

/* Dentro de la página */
async function suite(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});
  const png=async(color,name,w=64)=>{const c=document.createElement('canvas');c.width=w;c.height=48;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,48);return new File([await new Promise(r=>c.toBlob(r,'image/png'))],name+'.png',{type:'image/png'});};
  const imgs=()=>G.nodes.filter(n=>n.type==='image'),nm=i=>(images.get(imgs()[i].uid)||{}).name;
  const pixels=()=>{const o=outputNode(),{res,memo}=evaluate(o.uid,64,48,false);const b=new Uint8Array(64*48*4);readPx(res,0,0,64,48,b);releaseAll(memo);return b.join();};
  const bytes=async f=>new Uint8Array(await f.arrayBuffer()).join();
  const asFile=(x,n='respaldo.json')=>new File([x],n,{type:'application/json'});
  const g={nodes:[{uid:5,type:'image',x:0,y:0,params:{}},{uid:6,type:'image',x:0,y:200,params:{}},{uid:7,type:'image',x:0,y:400,params:{}},{uid:8,type:'image',x:0,y:600,params:{},bypass:true},
    {uid:9,type:'blend',x:300,y:0,params:{}},{uid:10,type:'output',x:600,y:0,params:{}}],
    edges:[{from:5,to:9,port:'a'},{from:6,to:9,port:'b'},{from:9,to:10,port:'in'}].map(e=>e.to===9?Object.assign(e,{port:allIns(NT.blend)[e.port==='a'?0:1].k}):e),frames:[{id:1,x:-20,y:-20,w:300,h:300,title:'Año ñandú',c:1}],groups:[],seed:77};
  loadGraph(g);const roja=await png('#f00','roja'),azul=await png('#00f','azul ñ "x"');
  await setNodeImage(imgs()[0].uid,roja);await setNodeImage(imgs()[1].uid,azul);images.delete(imgs()[2].uid);images.set(imgs()[3].uid,images.get(imgs()[0].uid));
  setCfgName('Mi proyecto');CHAIN=EzLab.recipe({ezpatterns:{code:'ezp1~abc'}});
  const norm=()=>{const s=serialize(),m=new Map(s.nodes.map((n,i)=>[n.uid,i]));return JSON.stringify({n:s.nodes.map(n=>Object.assign({},n,{uid:m.get(n.uid)})),e:s.edges.map(e=>Object.assign({},e,{from:m.get(e.from),to:m.get(e.to)})),f:s.frames,s:s.seed});};
  const before=norm(),px=pixels(),b=await projectBlob(),j=JSON.parse(await b.text());
  ok('la imagen usada dos veces va una sola vez',j.images.length===2&&j.nodeImages.join()==='0,1,,0',j.nodeImages.join());

  newProject();ok('mesa nueva: otro resultado',pixels()!==px);
  await importFiles([asFile(b)]);
  ok('vuelven nodos, cables, ajustes, marcos y semilla',norm()===before);
  ok('vuelven las imágenes en su nodo',nm(0)==='roja'&&nm(1)==='azul ñ "x"'&&nm(3)==='roja',[0,1,3].map(nm).join());
  ok('el nodo Imagen vacío sigue vacío',!images.has(imgs()[2].uid));
  ok('el archivo original vuelve byte a byte',await bytes(images.get(imgs()[1].uid).file)===await bytes(azul));
  ok('la salida es idéntica',pixels()===px);
  ok('vuelve el nombre y el vínculo con ezPatterns',$('#cfgName').textContent==='Mi proyecto'&&CHAIN&&CHAIN.ezpatterns.code==='ezp1~abc');
  ok('no queda nada para deshacer hacia el proyecto anterior',hi===0&&hist.length===1);
  G.nodes[0].x+=30;pushHistory();undo();ok('deshacer conserva la imagen',nm(0)==='roja');

  /* Archivos dañados */
  const was=norm();await importFiles([asFile('{roto')]);await importFiles([asFile('{"app":"filterlab-proyecto","images":[]}')]);
  ok('un archivo roto no toca la mesa',norm()===was&&nm(0)==='roja');
  const d=JSON.parse(await b.text());d.images[1].data='@@@';await importFiles([asFile(JSON.stringify(d))]);
  ok('una imagen dañada no impide abrir el resto',nm(0)==='roja'&&!images.has(imgs()[1].uid));

  /* Grafos sueltos viejos y la imagen de ejemplo */
  await importFiles([asFile(JSON.stringify(g),'viejo.json')]);ok('un grafo viejo (sin imágenes) se sigue abriendo y usa la imagen de la mesa',nm(0)==='roja'&&$('#cfgName').textContent==='viejo');
  newProject();loadGraph(chainGraph([]));images.set(imgs()[0].uid,Object.assign(makeSourceTex(sampleImage()),{name:'ejemplo'}));const px2=pixels(),b2=await projectBlob();
  loadGraph(g);await importFiles([asFile(b2)]);ok('la imagen de ejemplo vuelve sin pesar en el archivo',nm(0)==='ejemplo'&&pixels()===px2&&b2.size<20000,b2.size);
  return out;}

(async()=>{let failed=0;await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1280,height:800}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${srv.address().port}/filter/`);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    const res=await p.evaluate(suite);for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    /* Con la interfaz: descargar con el botón y abrir lo descargado con el otro */
    const say=(n,c)=>{console.log((c?'ok  ':'FALLA')+' '+n);if(!c)failed++;};
    await p.click('#viewTabs [data-v=lib]');const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#projSave')]);const tmp=await dl.path(),file={name:dl.suggestedFilename(),mimeType:'application/json',buffer:fs.readFileSync(tmp)};
    say('Guardar JSON descarga un .json',/\.json$/.test(file.name));
    await p.evaluate(()=>{newProject();showView('lib');});const [fc]=await Promise.all([p.waitForEvent('filechooser'),p.click('#projOpen')]);await fc.setFiles(file);
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.startsWith('Proyecto abierto'));say('Abrir JSON lo abre y vuelve a la mesa',await p.evaluate(()=>!document.querySelector('#app').classList.contains('libmode')));
    await p.evaluate(t=>{newProject();const d=new DataTransfer();d.items.add(new File([t],'soltado.json',{type:'application/json'}));document.querySelector('#toast').textContent='';document.querySelector('#graph').dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}));},file.buffer.toString());
    await p.waitForFunction(()=>document.querySelector('#toast').textContent.startsWith('Proyecto abierto'));say('soltar el .json en el mapa también lo abre',true);
    if(process.env.SHOT){await p.evaluate(()=>showView('lib'));await p.waitForTimeout(3500);await p.screenshot({path:process.env.SHOT});}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${failed?'Hubo '+failed+' fallas':'Todo pasó'} (${res.length} pruebas)`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
