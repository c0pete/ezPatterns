// Pruebas de regresión: Ctrl+Z trae de vuelta la imagen anterior al pegar, cargar o soltar otra encima (nodo Imagen de filterLab).
// Uso: node tests/filterlab/deshacer-imagen.test.cjs   (necesita Node 18+ y Playwright con Chromium)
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
  const until=async f=>{const t=Date.now();while(Date.now()-t<10000){if(f())return true;await new Promise(r=>setTimeout(r,30));}return false;};
  const png=async(color,name,w=64)=>{const c=document.createElement('canvas');c.width=w;c.height=48;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,48);return new File([await new Promise(r=>c.toBlob(r,'image/png'))],name+'.png',{type:'image/png'});};
  const img=()=>G.nodes.find(n=>n.type==='image'),rec=()=>images.get(img().uid),name=()=>img()&&rec()&&rec().name;
  const paste=async(color,nm)=>{const d=new DataTransfer();d.items.add(await png(color,nm));document.body.dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true}));await until(()=>name()===nm);await new Promise(r=>setTimeout(r,50));};
  const key=shift=>document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'z',ctrlKey:true,shiftKey:!!shift,bubbles:true}));
  const pixel=()=>{const {res,memo}=evaluate(img().uid,8,8,false);const b=new Uint8Array(8*8*4);readPx(res,0,0,8,8,b);releaseAll(memo);return [...b.slice(144,147)].map(v=>v>127?1:0).join('');};
  const one={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'output',x:300,y:0,params:{}}],edges:[{from:1,to:2,port:'in'}]};
  const fresh=()=>{loadGraph(one);images.delete(img().uid);hist=[];hi=-1;pushHistory();};

  loadGraph(one);const first=name();
  await paste('#f00','roja');await paste('#00f','azul');
  const red=[...histRecs.values()].find(r=>r.name==='roja');
  ok('la imagen reemplazada no ocupa memoria de GPU',red&&!gl.isTexture(red.tex));
  key();ok('Ctrl+Z vuelve a la imagen anterior',name()==='roja',name());ok('…y se dibuja',pixel()==='100',pixel());
  key();ok('otro Ctrl+Z vuelve a la primera',name()===first,name());
  key(true);key(true);ok('rehacer trae la última pegada',name()==='azul'&&pixel()==='001',name()+' '+pixel());
  key();gcAssets();key(true);key();ok('la limpieza no se lleva lo que nombra el historial',name()==='roja'&&pixel()==='100',name()+' '+pixel());
  await paste('#0f0','verde');gcAssets();
  ok('lo que se podía rehacer se suelta al pegar otra',![...histRecs.values()].some(r=>r.name==='azul'));
  key();ok('después de pegar otra, Ctrl+Z sigue andando',name()==='roja',name());
  G.nodes[0].x+=40;pushHistory();key();ok('deshacer un movimiento no toca la imagen',name()==='roja',name());

  fresh();await setNodeImage(img().uid,await png('#f00','roja'));undo();ok('deshacer la primera imagen deja el nodo vacío',img()&&!rec());redo();ok('…y rehacer la trae',name()==='roja');

  /* Nodo nuevo con su imagen: un solo paso */
  loadGraph({nodes:[one.nodes[1]],edges:[]});const n0=hist.length;const steps=()=>hist.length-n0;
  openIntoPrimary(await png('#f00','nueva'));await until(()=>name()==='nueva');await new Promise(r=>setTimeout(r,50));
  ok('pegar sin nodo Imagen suma un solo paso',steps()===1,steps());undo();ok('…deshacer saca el nodo',!img());redo();ok('…rehacer lo trae con su imagen',name()==='nueva'&&pixel()==='100',name());

  /* Abrir un proyecto: sus imágenes no son un paso aparte ni se vuelve a la del proyecto anterior */
  loadGraph(one);await cloudApply({'img:0':await png('#00f','proyecto')});
  ok('abrir un proyecto: no hay nada para deshacer',hi===0&&name()==='proyecto',hi);
  G.nodes[0].x+=10;pushHistory();undo();ok('…y deshacer conserva la imagen del proyecto',name()==='proyecto',name());
  await receiveRecipe({recipe:{filterlab:{graph:one}},image:await png('#0f0','x')});
  ok('receta con imagen: tampoco deja un paso con la imagen anterior',hi===0&&hist.length===1&&pixel()==='010',hist.length+' '+pixel());

  /* De dónde vino la imagen (ezPatterns) vuelve junto con ella: si no, Guardar regeneraría otra imagen */
  CHAIN={ezpatterns:{code:'abc'}};hist=[];hi=-1;pushHistory();await setNodeImage(img().uid,await png('#f00','otra'));
  ok('pegar encima corta el vínculo con ezPatterns',CHAIN===null);undo();ok('deshacer lo recupera',CHAIN&&CHAIN.ezpatterns.code==='abc');redo();ok('rehacer lo vuelve a cortar',CHAIN===null);
  return out;}

(async()=>{let failed=0;await new Promise(r=>srv.listen(0,'127.0.0.1',r));
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1280,height:800}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${srv.address().port}/filter/`);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    const res=await p.evaluate(suite);for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${failed?'Hubo '+failed+' fallas':'Todo pasó'} (${res.length} pruebas)`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
