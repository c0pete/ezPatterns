// Pruebas de regresión de E01 (exportar un nodo a su tamaño) y E02 (SVG del semitono) de la auditoría de filterLab.
// Uso: node tests/filterlab/exportar-nodos.test.cjs   (necesita Node 18+, git y Playwright con Chromium)
// Sirve netlify/ en un puerto local y abre /filter/ con WebGL2 por software (SwiftShader). También abre una copia con el
// filter/index.html de origin/main: lo que se exporta en el marco del documento (la Salida, PSD con capas) tiene que salir igual.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execSync}=require('node:child_process');
const {chromium}=require('playwright');
const REPO=path.resolve(__dirname,'../..'),ROOT=path.join(REPO,'netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
function serve(root,indexFile){return new Promise(res=>{const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';
  let f=path.join(root,path.normalize(u));if(indexFile&&path.normalize(u)===path.normalize('/filter/index.html'))f=indexFile;
  if(!f.startsWith(root)&&f!==indexFile||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
  srv.listen(0,'127.0.0.1',()=>res(srv));});}

/* En las dos versiones: una mesa con imagen de 512² → Semitono → Recortar 256² → Salida, y lo que se exporta en el marco del documento */
async function docSet(){const T=window.__taller,out=[];
  const c=document.createElement('canvas');c.width=c.height=512;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,512,512);g.addColorStop(0,'#102040');g.addColorStop(1,'#f0d080');x.fillStyle=g;x.fillRect(0,0,512,512);
  T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'halftone',params:{size:9,angle:30}},{uid:3,type:'canvas',params:{w:256,h:256}},{uid:4,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
  const im=G.nodes.find(n=>n.type==='image');const rec=makeSourceTex(c);rec.name='prueba';images.set(im.uid,rec);
  const hash=async b=>{const a=new Uint8Array(await b.arrayBuffer());let h=2166136261>>>0;for(let i=0;i<a.length;i++){h^=a[i];h=Math.imul(h,16777619)>>>0;}return a.length+':'+h.toString(16);};
  const o=G.nodes.find(n=>n.type==='output');
  for(const fmt of ['png','jpg','webp','psd']){Object.assign(expState,{node:o.uid,fmt,scale:1,width:0,alpha:'',embed:false,layers:G.nodes.filter(n=>n.type==='image').map(n=>String(n.uid))});
    const r=await renderExport();out.push({name:'Salida '+fmt,h:await hash(r.blob),dims:r.W+'×'+r.H});}
  /* PSD con capas de otro nodo (siempre en el marco del documento) */
  Object.assign(expState,{node:im.uid,fmt:'psd',layers:[String(G.nodes.find(n=>n.type==='halftone').uid)]});const r=await renderExport();out.push({name:'PSD del nodo Imagen con capas',h:await hash(r.blob),dims:r.W+'×'+r.H});
  /* Exportar la Salida desde el botón (exportOutput no cambia) */
  out.push({name:'nodePixels de la Salida',h:await hash(new Blob([nodePixels(o.uid,256,256)])),dims:'256×256'});
  return out;}

async function suite(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});const T=window.__taller;
  const toasts=[];const ot=window.toast;window.toast=m=>toasts.push(String(m));
  const grad=(W,H)=>{const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,W,H);g.addColorStop(0,'#000000');g.addColorStop(1,'#ffffff');x.fillStyle=g;x.fillRect(0,0,W,H);
    const r=x.createRadialGradient(W*.3,H*.6,0,W*.3,H*.6,W*.4);r.addColorStop(0,'rgba(20,40,200,1)');r.addColorStop(1,'rgba(20,40,200,0)');x.fillStyle=r;x.fillRect(0,0,W,H);return c;};
  const setImg=(uid,c)=>{const rec=makeSourceTex(c);rec.name='prueba';images.set(uid,rec);return rec;};
  const same=(a,b)=>{if(!a||!b||a.length!==b.length)return false;for(let i=0;i<a.length;i++)if(a[i]!==b[i])return false;return true;};
  const own=(uid,W,H)=>{const {res,memo}=evaluate(uid,W,H,false);const b=new Uint8Array(W*H*4);readPx(res,0,0,W,H,b);const dims=[res.w,res.h];releaseAll(memo);
    const o=new Uint8ClampedArray(W*H*4);for(let y=0;y<H;y++)o.set(b.subarray((H-1-y)*W*4,(H-y)*W*4),y*W*4);return{px:o,dims};};
  const decode=async blob=>{const bm=await createImageBitmap(blob);const c=document.createElement('canvas');c.width=bm.width;c.height=bm.height;const x=c.getContext('2d');x.drawImage(bm,0,0);return{W:bm.width,H:bm.height,px:x.getImageData(0,0,bm.width,bm.height).data};};
  try{
  /* ===== E01 ===== */
  T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'canvas',params:{w:256,h:256}},{uid:3,type:'output'},{uid:4,type:'gray'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:1,to:4,port:'in'}]});
  const im=G.nodes.find(n=>n.type==='image'),gr=G.nodes.find(n=>n.type==='gray'),o=G.nodes.find(n=>n.type==='output');setImg(im.uid,grad(1024,768));
  Object.assign(expState,{node:im.uid,fmt:'png',scale:1,width:0,alpha:'',embed:false,layers:null,frame:'node'});
  {const D=expDims(im.uid);ok('E01: exportar la Imagen (1024×768) a 1× ofrece su tamaño, no el de la Salida (256²)',D.W===1024&&D.H===768,`${D.W}×${D.H}`);
    const r=await renderExport();const d=await decode(r.blob);const ref=own(im.uid,1024,768);
    ok('…el archivo sale de 1024×768',d.W===1024&&d.H===768,`${d.W}×${d.H}`);
    let diff=0;for(let i=0;i<d.px.length;i++)diff=Math.max(diff,Math.abs(d.px[i]-ref.px[i]));ok('…y es la imagen entera, igual que el nodo a su tamaño',diff<=1,`diferencia máxima ${diff}`);}
  {expState.scale=2;const D=expDims(im.uid);ok('…a 2×: 2048×1536',D.W===2048&&D.H===1536,`${D.W}×${D.H}`);expState.scale=1;
    expState.width=512;const D2=expDims(im.uid);ok('…con ancho en px: mantiene la proporción del nodo',D2.W===512&&D2.H===384,`${D2.W}×${D2.H}`);expState.width=0;}
  {const D=expDims(gr.uid);const px=nodePixels(gr.uid,D.W,D.H,D.ref);ok('un nodo que sigue a la Imagen (Escala de grises) también sale a su tamaño',D.W===1024&&D.H===768&&px.length===1024*768*4);}
  {expState.frame='doc';const D=expDims(im.uid);ok('Marco "Documento": la Imagen sale en el marco de la Salida (256²), como antes',D.W===256&&D.H===256,`${D.W}×${D.H}`);
    const a=nodePixels(im.uid,256,256),b=nodePixels(im.uid,256,256,docSize());ok('…con los mismos píxeles que el camino de siempre',same(a,b));expState.frame='node';}
  {expState.fmt='psd';const D=expDims(im.uid);ok('PSD con capas: siempre en el marco del documento (todas las capas en el mismo lienzo)',D.W===256&&D.H===256,`${D.W}×${D.H}`);expState.fmt='png';}
  {const D=expDims(o.uid);ok('la Salida: los dos marcos son el documento',D.W===256&&D.H===256);}
  {expState.alpha=String(gr.uid);const r=await renderExport();const d=await decode(r.blob);expState.alpha='';
    ok('transparencia tomada de otro nodo: sale alineada en el marco del nodo',d.W===1024&&d.H===768&&d.px[3]<20&&d.px[(768*1024-1)*4+3]>230,`alfa arriba-izq ${d.px[3]}, abajo-der ${d.px[(768*1024-1)*4+3]}`);}
  {let got=null;const oc=navigator.clipboard;Object.defineProperty(navigator,'clipboard',{value:{write:async items=>{got=await items[0].getType('image/png');}},configurable:true});
    try{await copyNode(im.uid,false);const d=await decode(got);ok('Copiar un nodo: a su tamaño',d.W===1024&&d.H===768,`${d.W}×${d.H}`);
      got=null;await copyNode(im.uid,true);const v=await decode(got);ok('Copiar lo visible: en el marco del documento, como antes',v.W===256&&v.H===256,`${v.W}×${v.H}`);}
    finally{Object.defineProperty(navigator,'clipboard',{value:oc,configurable:true});}}
  {openExport(im.uid);await new Promise(r=>setTimeout(r,30));const row=document.querySelector('#exFrameRow'),fr=document.querySelector('#exFrame');
    ok('diálogo: muestra el marco con los dos tamaños para un nodo de otro tamaño',!row.hidden&&/1024×768/.test(fr.options[0].textContent)&&/256×256/.test(fr.options[1].textContent)&&/1024×768/.test(document.querySelector('#exDims').textContent),fr.options[0].textContent+' / '+fr.options[1].textContent);
    fr.value='doc';fr.dispatchEvent(new Event('change'));ok('…al elegir Documento, el tamaño pasa a 256×256',/256×256/.test(document.querySelector('#exDims').textContent));
    fr.value='node';fr.dispatchEvent(new Event('change'));
    document.querySelector('#exNode').value=String(o.uid);document.querySelector('#exNode').dispatchEvent(new Event('change'));ok('…y lo oculta para la Salida',row.hidden);
    document.querySelector('#expDlg').close();}
  /* ===== E02 ===== */
  const htG=(params,extra)=>{T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'halftone',params},{uid:3,type:'output'},...(extra||[])],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]});
    setImg(G.nodes.find(n=>n.type==='image').uid,grad(320,240));return G.nodes.find(n=>n.type==='halftone');};
  const raster=async(svgBlob,W,H)=>{const url=URL.createObjectURL(svgBlob);const img=new Image();await new Promise((r,j)=>{img.onload=r;img.onerror=j;img.src=url;});const c=document.createElement('canvas');c.width=W;c.height=H;
    const x=c.getContext('2d');x.drawImage(img,0,0,W,H);URL.revokeObjectURL(url);return x.getImageData(0,0,W,H).data;};
  const lumMAD=(a,b)=>{let s=0,n=0;for(let i=0;i<a.length;i+=4){const la=(a[i]*.2126+a[i+1]*.7152+a[i+2]*.0722)*a[i+3]/255,lb=(b[i]*.2126+b[i+1]*.7152+b[i+2]*.0722)*b[i+3]/255;s+=Math.abs(la-lb);n++;}return s/n;};
  /* Comparación a escala de celda: se promedia en bloques del tamaño de una celda (el borde suave del shader no es vectorial) */
  /* sobre blanco: lo transparente cuenta como papel blanco en los dos */
  const onW=(p,i)=>{const al=p[i+3]/255;return (p[i]*.2126+p[i+1]*.7152+p[i+2]*.0722)*al+255*(1-al);};
  const blockMAD=(a,b,W,H,B)=>{let s=0,n=0;for(let by=0;by+B<=H;by+=B)for(let bx=0;bx+B<=W;bx+=B){let la=0,lb=0;for(let y=by;y<by+B;y++)for(let x=bx;x<bx+B;x++){const i=(y*W+x)*4;la+=onW(a,i);lb+=onW(b,i);}s+=Math.abs(la-lb)/(B*B);n++;}return s/n;};
  const names=['Punto','Línea','Cruz','Cuadrado','Elipse'],svgs=[];const W=320,H=240;
  for(let sh=0;sh<5;sh++){const n=htG({size:14,angle:30,shape:sh,ink:'#000000',paper:'#ffffff'});const ref=expFrame(n,'node');
    const blob=halftoneSVG(n,W,H,ref);const txt=await blob.text();svgs.push(txt);const v=await raster(blob,W,H);const r=nodePixels(n.uid,W,H,ref);
    const m=lumMAD(v,r),bm=blockMAD(v,r,W,H,14);
    ok(`E02 ${names[sh]}: el SVG se parece al semitono de la vista (ángulo 30°)`,bm<6&&m<20,`por celda ${bm.toFixed(2)}, por píxel ${m.toFixed(2)} de 255`);
    /* con el giro al revés tiene que dar peor (comprueba el sentido del ángulo, salvo el punto que no tiene dirección) */
    if(sh===1||sh===4){const n2=htG({size:14,angle:-30+180,shape:sh,ink:'#000000',paper:'#ffffff'});const r2=nodePixels(n2.uid,W,H,ref);ok(`…${names[sh]}: el giro va para el mismo lado que en la vista`,blockMAD(v,r2,W,H,14)>bm*1.5,`${blockMAD(v,r2,W,H,14).toFixed(2)} vs ${bm.toFixed(2)}`);}}
  ok('E02: las 5 formas dan SVG distintos',new Set(svgs).size===5);
  ok('…con su elemento: círculos, franjas, cruces, cuadrados y elipses',/<circle/.test(svgs[0])&&/<path/.test(svgs[1])&&/z M|zM/.test(svgs[2].replace(/"/g,''))&&/<path/.test(svgs[3])&&/<ellipse/.test(svgs[4]));
  {const n=htG({size:12,angle:45,shape:2,cmode:1,transp:1});const ref=expFrame(n,'node');const blob=halftoneSVG(n,W,H,ref);const v=await raster(blob,W,H);const r=nodePixels(n.uid,W,H,ref);
    ok('Cruz con tinta de la imagen y sin fondo: se parece',blockMAD(v,r,W,H,12)<8,blockMAD(v,r,W,H,12).toFixed(2));}
  /* Avisos */
  {const n=htG({size:12,angle:45,shape:0});ok('sin nada raro: no avisa',svgWarnings(n)===null,svgWarnings(n));
    n.params._mix=.5;ok('intensidad 50 %: avisa',/intensidad/.test(svgWarnings(n)||''));n.params._mix=1;
    n.bypass=true;ok('nodo apagado: avisa',/apagado/.test(svgWarnings(n)||''));n.bypass=false;
    if(NT.halftone.inputs.some(i=>i.k==='mask')){const lm=T.addNode('lumamask',0,300);G.edges.push({from:G.nodes.find(q=>q.type==='image').uid,to:lm.uid,port:'in'},{from:lm.uid,to:n.uid,port:'mask'});ok('con máscara: avisa',/máscara/.test(svgWarnings(n)||''),svgWarnings(n));}
    else ok('el Semitono tiene entrada de máscara',false);
    openExport(n.uid);const sel=document.querySelector('#exFmt');sel.value='svg';sel.dispatchEvent(new Event('change'));const note=document.querySelector('#exSvgNote');
    ok('diálogo en SVG: muestra lo que el SVG no puede llevar',!note.hidden&&/máscara/.test(note.textContent),note.textContent);
    sel.value='png';sel.dispatchEvent(new Event('change'));ok('…y en PNG no',note.hidden);document.querySelector('#expDlg').close();
    expState.node=n.uid;expState.fmt='svg';const r=await renderExport();expState.fmt='png';ok('renderExport devuelve el aviso para mostrarlo al guardar',/máscara/.test(r.warn||''),r.warn);}
  {const c=document.createElement('canvas');c.width=c.height=200;const x=c.getContext('2d');x.fillStyle='#333';x.fillRect(50,50,100,100);/* el resto transparente */
    T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'halftone',params:{transp:0}},{uid:3,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]});setImg(G.nodes.find(n=>n.type==='image').uid,c);
    const n=G.nodes.find(q=>q.type==='halftone');ok('entrada con transparencia y papel: avisa',/transparencia/.test(svgWarnings(n)||''),svgWarnings(n));
    n.params.transp=1;ok('…sin fondo no hace falta avisar',svgWarnings(n)===null,svgWarnings(n));}
  /* SVG de un semitono más grande que el documento: en su marco */
  {T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'halftone',params:{size:10}},{uid:3,type:'canvas',params:{w:128,h:128}},{uid:4,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
    setImg(G.nodes.find(n=>n.type==='image').uid,grad(400,300));const n=G.nodes.find(q=>q.type==='halftone');Object.assign(expState,{node:n.uid,fmt:'svg',frame:'node',scale:1,width:0});
    const r=await renderExport();const t=await r.blob.text();expState.fmt='png';const v=await raster(r.blob,400,300),px=nodePixels(n.uid,400,300,expFrame(n,'node'));
    ok('SVG de un Semitono de 400×300 con la Salida en 128²: sale de 400×300 y coincide',/width="400" height="300"/.test(t)&&blockMAD(v,px,400,300,10)<6,blockMAD(v,px,400,300,10).toFixed(2));}
  /* SVG en el marco del Documento: misma escala, centrado y recorte que placeInto, con documentos mayores y menores que el nodo */
  {const cases=[['mayor que el nodo',640,480,1],['menor que el nodo',128,128,1],['menor y de otra proporción',300,120,1],['mayor, al doble',500,420,2],['menor, ancho de 90 px',200,160,0,90]];
    for(const [lab,cw,ch,sc,wpx] of cases){T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'halftone',params:{size:9,angle:20,shape:1,ink:'#000000',paper:'#ffffff'}},{uid:3,type:'canvas',params:{w:cw,h:ch}},{uid:4,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
      setImg(G.nodes.find(n=>n.type==='image').uid,grad(400,300));const n=G.nodes.find(q=>q.type==='halftone');Object.assign(expState,{node:n.uid,fmt:'svg',frame:'doc',scale:sc||1,width:wpx||0,alpha:''});
      const D=expDims(n.uid);const r=await renderExport();const t=await r.blob.text();const v=await raster(r.blob,D.W,D.H),px=nodePixels(n.uid,D.W,D.H,D.ref);const B=Math.max(4,Math.round(9*D.W/D.ref.w));
      /* tope 4 (7 con celdas de menos de 6 px, donde el borde suave pesa más); el código anterior daba 5,6 a 16 */
      const bm=blockMAD(v,px,D.W,D.H,B);ok(`SVG en el marco del documento ${lab} (${D.W}×${D.H}): coincide con el raster`,new RegExp(`width="${D.W}" height="${D.H}"`).test(t)&&bm<(B<6?7:4),`por bloque de ${B} px: ${bm.toFixed(2)}`);}
    Object.assign(expState,{fmt:'png',frame:'node',scale:1,width:0});}
  /* Copiar nodo: a su tamaño aunque el último formato elegido sea PSD */
  {T.loadGraph({nodes:[{uid:1,type:'image'},{uid:3,type:'canvas',params:{w:256,h:256}},{uid:4,type:'output'}],edges:[{from:1,to:3,port:'in'},{from:3,to:4,port:'in'}]});const im=G.nodes.find(n=>n.type==='image');setImg(im.uid,grad(1024,768));
    Object.assign(expState,{fmt:'psd',frame:'node',scale:1,width:0,layers:[String(im.uid)]});let got=null;const oc=navigator.clipboard;Object.defineProperty(navigator,'clipboard',{value:{write:async items=>{got=await items[0].getType('image/png');}},configurable:true});
    try{await copyNode(im.uid,false);const d=await decode(got);ok('Copiar un nodo con PSD como último formato: igual a su tamaño',d.W===1024&&d.H===768,`${d.W}×${d.H}`);
      expState.frame='doc';got=null;await copyNode(im.uid,false);const d2=await decode(got);ok('…y aunque el último marco elegido haya sido Documento',d2.W===1024&&d2.H===768,`${d2.W}×${d2.H}`);}
    finally{Object.defineProperty(navigator,'clipboard',{value:oc,configurable:true});Object.assign(expState,{fmt:'png',frame:'node'});}}
  }finally{window.toast=ot;}
  return out;}

(async()=>{let failed=0;
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'fl-main-'));const mainIdx=path.join(tmp,'index.html');
  let haveMain=true;try{fs.writeFileSync(mainIdx,execSync('git show origin/main:netlify/filter/index.html',{cwd:REPO,maxBuffer:64<<20}));}catch(e){haveMain=false;console.log('aviso: no se pudo leer origin/main, se salta la comparación con main');}
  const srvNew=await serve(ROOT),srvOld=haveMain?await serve(ROOT,mainIdx):null;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const open=async port=>{const p=await b.newPage({viewport:{width:1280,height:800}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});return{p,errs};};
  try{
    const N=await open(srvNew.address().port);
    if(srvOld){const O=await open(srvOld.address().port);const a=await O.p.evaluate(docSet),c=await N.p.evaluate(docSet);let d=0;
      a.forEach((r,i)=>{const x=c[i];const okk=x&&x.h===r.h&&x.dims===r.dims;if(!okk){d++;console.log(`FALLA igual a main: ${r.name} (${r.dims} ${r.h} / ${x&&x.dims} ${x&&x.h})`);}});
      console.log(`${d?'FALLA':'ok  '} marco del documento (Salida en PNG/JPG/WebP/PSD, PSD con capas, Salida): ${a.length} archivos idénticos a main byte a byte`);if(d)failed++;}
    const res=await N.p.evaluate(suite);
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info.slice(0,200)})`:''}`);if(!r.pass)failed++;}
    if(N.errs.length){console.log('Errores de la página:',N.errs);failed++;}
    console.log(`\n${failed?'Hubo '+failed+' fallas':'Todo pasó'} (${res.length+(srvOld?1:0)} pruebas)`);}
  finally{await b.close();srvNew.close();if(srvOld)srvOld.close();fs.rmSync(tmp,{recursive:true,force:true});}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
