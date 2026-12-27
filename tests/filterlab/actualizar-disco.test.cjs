// Pruebas de regresión: el botón Actualizar del nodo Imagen vuelve a leer el archivo del disco (File System Access, Chrome y Edge).
// Los archivos de prueba viven en el disco privado del navegador (OPFS), que da los mismos FileSystemFileHandle que el selector.
// Uso: node tests/filterlab/actualizar-disco.test.cjs   (necesita Node 18+ y Playwright con Chromium)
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
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),until=async f=>{const t=Date.now();while(Date.now()-t<10000){if(await f())return true;await wait(30);}return false;};
  const root=await navigator.storage.getDirectory();
  const write=async(name,color,w=64)=>{const c=document.createElement('canvas');c.width=w;c.height=48;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,w,48);
    const h=await root.getFileHandle(name,{create:true}),s=await h.createWritable();await s.write(await new Promise(r=>c.toBlob(r,'image/png')));await s.close();return h;};
  let next=null,asked=0,opts=null;window.showOpenFilePicker=async o=>{asked++;opts=o;if(!next)throw new DOMException('x','AbortError');return [next];};
  const img=()=>G.nodes.find(n=>n.type==='image'),rec=()=>images.get(img().uid);
  const btn=l=>[...nodeEl(img().uid).querySelectorAll('.imgrow .ib')].find(b=>b.getAttribute('aria-label').startsWith(l));
  const pixel=(uid=img().uid)=>{const {res,memo}=evaluate(uid,8,8,false);const b=new Uint8Array(8*8*4);readPx(res,0,0,8,8,b);releaseAll(memo);return [...b.slice(144,147)].map(v=>v>127?1:0).join('');};
  const one={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'output',x:300,y:0,params:{}}],edges:[{from:1,to:2,port:'in'}]};
  const click=async()=>{const r=rec();btn('Actualizar').click();await until(()=>rec()!==r);};

  loadGraph(one);ok('la imagen de ejemplo no tiene botón',rec()&&rec().name==='ejemplo'&&!btn('Actualizar'));
  next=await write('foto.png','#f00');btn('C').click();await until(()=>rec().name==='foto');await rec().disk;
  ok('Cargar imagen usa el selector y aparece el botón',asked===1&&btn('Actualizar')&&pixel()==='100',pixel());
  await write('foto.png','#00f');const n0=hist.length;await click();
  ok('Actualizar lee la versión nueva sin preguntar',asked===1&&pixel()==='001',pixel());
  ok('es un solo paso del historial',hist.length===n0+1);undo();ok('deshacer trae la versión anterior',pixel()==='100',pixel());redo();
  {const r=rec(),h=hist.length;btn('Actualizar').click();await wait(400);ok('si el archivo no cambió no toca nada',rec()===r&&hist.length===h);}
  {await write('foto.png','#0f0');let t='';try{t=await EzCloud.files.idOf(rec().file);}catch(e){}ok('la imagen cargada se puede guardar aunque el archivo haya cambiado',t);}
  pview.zoom=2;await click();ok('mismo tamaño: conserva el zoom',pview.zoom===2&&pixel()==='010',pview.zoom);
  await write('foto.png','#f00',128);await click();ok('otro tamaño: toma el nuevo y encuadra',rec().w===128&&pview.zoom==='fit',rec().w);

  /* Dos nodos con la misma imagen */
  {const c=addNode('image',0,300);images.set(c.uid,rec());pushHistory();buildGraphDOM();await write('foto.png','#00f');await click();ok('actualiza todos los nodos con esa imagen',pixel(c.uid)==='001'&&images.get(c.uid)===rec());}

  /* Abrir un proyecto otro día: el archivo se encuentra por el contenido */
  await rec().disk;{const f=new File([await rec().file.arrayBuffer()],'foto',{type:'image/png'});loadGraph(one);await cloudApply({'img:0':f});}
  await write('foto.png','#0f0');await click();ok('un proyecto abierto recuerda su archivo',asked===1&&pixel()==='010',pixel());

  /* Sin archivo recordado (pegada) */
  {const c=document.createElement('canvas');c.width=c.height=20;await setNodeImage(img().uid,new File([await new Promise(r=>c.toBlob(r,'image/png'))],'pegada.png',{type:'image/png'}));}
  await click();ok('una imagen sin archivo lo pide una vez',asked===2&&rec().name==='foto',asked);
  await write('foto.png','#f00');await click();ok('…y después actualiza sola',asked===2&&pixel()==='100',asked);
  next=null;btn('C').click();await wait(200);ok('cancelar el selector no cambia nada',asked===3&&rec().name==='foto');ok('Cambiar imagen abre en la carpeta del archivo',opts.startIn&&opts.startIn.name==='foto.png');

  /* Archivo borrado y permiso negado */
  {const r=rec(),h=await r.disk;const q=FileSystemHandle.prototype;q.queryPermission=async()=>'prompt';q.requestPermission=async()=>'denied';await write('foto.png','#00f');btn('Actualizar').click();await wait(300);ok('sin permiso no cambia nada',rec()===r);
    q.requestPermission=async()=>'granted';await click();ok('con permiso, sí',pixel()==='001',pixel());}
  {const r=rec();await root.removeEntry('foto.png');btn('Actualizar').click();await wait(300);ok('archivo borrado: queda la imagen y avisa',rec()===r&&document.body.textContent.includes('No encuentro foto.png'));}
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
