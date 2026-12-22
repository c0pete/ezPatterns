// Pruebas de la Salida en grises (un solo canal, 8 y 16 bits), el conector Alfa y los formatos TIFF y PSD.
// Uso: node tests/filterlab/salida-grises-alfa.test.cjs   (necesita Node 18+, git y Playwright con Chromium)
// Con OUT=carpeta guarda ahí los archivos exportados, para abrirlos con otros programas.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execSync}=require('node:child_process');
const {chromium}=require('playwright');
const REPO=path.resolve(__dirname,'../..'),ROOT=path.join(REPO,'netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
function serve(root,indexFile){return new Promise(res=>{const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';
  let f=path.join(root,path.normalize(u));if(indexFile&&path.normalize(u)===path.normalize('/filter/index.html'))f=indexFile;
  if(!f.startsWith(root)&&f!==indexFile||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
  srv.listen(0,'127.0.0.1',()=>res(srv));});}

/* Archivos de la Salida que no tienen que cambiar: RGB sin Alfa, en los formatos que ya estaban */
async function oldSet(){const T=window.__taller,out=[];const c=document.createElement('canvas');c.width=96;c.height=64;const x=c.getContext('2d');const g=x.createLinearGradient(0,0,96,64);g.addColorStop(0,'#102040');g.addColorStop(1,'rgba(240,208,128,.3)');x.fillStyle=g;x.fillRect(0,0,96,64);
  T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'halftone',params:{size:9}},{uid:4,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:4,port:'in'}]});const rec=makeSourceTex(c);rec.name='p';images.set(G.nodes.find(n=>n.type==='image').uid,rec);
  const o=outputNode();let got=null;window.saveFile=async(n,b)=>{got={n,b};};
  for(let f=0;f<5;f++){o.params.fmt=f;got=null;await exportOutput();const a=new Uint8Array(await got.b.arrayBuffer());let h=2166136261>>>0;for(const v of a){h^=v;h=Math.imul(h,16777619)>>>0;}
    /* el PNG lleva la receta adentro, que ahora tiene un ajuste más: se compara la imagen decodificada */
    if(f===0){const bm=await createImageBitmap(got.b),k=document.createElement('canvas');k.width=bm.width;k.height=bm.height;const y=k.getContext('2d');y.drawImage(bm,0,0);h=[...y.getImageData(0,0,bm.width,bm.height).data].reduce((s,v)=>Math.imul(s^v,16777619)>>>0,1);out.push(got.n+' '+h);}
    else out.push(got.n+' '+a.length+' '+h);}
  return out;}

async function suite(){const out=[],files=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});const T=window.__taller;
  let got=null;window.saveFile=async(n,b)=>{got={n,b};};
  const W=100,H=60;
  /* color con zonas de luz conocida; al costado, un degradado para el alfa */
  const cvs=f=>{const c=document.createElement('canvas');c.width=W;c.height=H;f(c.getContext('2d'));return c;};
  const setImg=(uid,c)=>{const r=makeSourceTex(c);r.name='prueba';images.set(uid,r);};
  const scene=(params,alpha=true)=>{T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'image'},{uid:3,type:'output',params}],edges:[{from:1,to:3,port:'in'}].concat(alpha?[{from:2,to:3,port:'alpha'}]:[])});
    const [a,b]=G.nodes.filter(n=>n.type==='image').sort((p,q)=>p.uid-q.uid);
    setImg(a.uid,cvs(x=>{x.fillStyle='#ff0000';x.fillRect(0,0,W,H/2);x.fillStyle='#3060c0';x.fillRect(0,H/2,W,H/2);}));
    setImg(b.uid,cvs(x=>{x.fillStyle='#000';x.fillRect(0,0,W,H);x.fillStyle='#fff';x.fillRect(W/2,0,W/2,H);x.fillStyle='#808080';x.fillRect(W/2,H/2,W/2,H/2);}));return outputNode();};
  const run=async(label)=>{got=null;await exportOutput();const a=new Uint8Array(await got.b.arrayBuffer());files.push({label,name:got.n,b64:btoa(Array.from(a,v=>String.fromCharCode(v)).join(''))});return a;};
  const F={PNG:0,JPG:1,WebP:2,TGA:3,LPSD:4,TIFF:7,PSD:8};
  const inflate=async a=>{const dv=new DataView(a.buffer);let p=8;const parts=[];while(p<a.length){const l=dv.getUint32(p),t=String.fromCharCode(...a.subarray(p+4,p+8));if(t==='IDAT')parts.push(a.slice(p+8,p+8+l));p+=12+l;}
    return new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());};
  /* PNG propio (filtro Up en todas las filas) → muestras por píxel */
  const png=async a=>{const dv=new DataView(a.buffer),w=dv.getUint32(16),h=dv.getUint32(20),bits=a[24],type=a[25],n={0:1,2:3,4:2,6:4}[type],bp=bits/8,rb=w*n*bp,raw=await inflate(a);const px=new Uint8Array(rb*h);
    for(let y=0;y<h;y++)for(let i=0;i<rb;i++)px[y*rb+i]=raw[y*(rb+1)+1+i]+(y?px[(y-1)*rb+i]:0);
    return{w,h,bits,type,n,filt:raw[0],at:(x,y,c)=>{const o=y*rb+(x*n+c)*bp;return bp===2?px[o]<<8|px[o+1]:px[o];}};};
  const lum=(r,g,b)=>r*.2126+g*.7152+b*.0722,L1=lum(255,0,0),L2=lum(0x30,0x60,0xc0),near=(a,b,t=1)=>Math.abs(a-b)<=t;
  /* gris de 8 y 16 bits, con y sin alfa */
  {scene({fmt:F.PNG,col:1},false);let p=await png(await run('png-g8'));ok('PNG gris 8 bits: un solo canal',p.type===0&&p.bits===8&&p.w===W&&p.h===H,`tipo ${p.type}, ${p.bits} bits`);
    ok('…la luz se toma por luminancia y no queda dada vuelta',near(p.at(5,5,0),L1)&&near(p.at(5,50,0),L2),`${p.at(5,5,0)} / ${p.at(5,50,0)}`);
    scene({fmt:F.PNG,col:2},false);p=await png(await run('png-g16'));ok('PNG gris 16 bits: un solo canal',p.type===0&&p.bits===16&&near(p.at(5,5,0),L1*257,3),`${p.at(5,5,0)}`);
    const o=scene({fmt:F.PNG,col:2});p=await png(await run('png-ga16'));ok('PNG gris 16 bits + Alfa',p.type===4&&p.at(5,5,1)===0&&p.at(90,5,1)===65535&&near(p.at(90,50,1),0x80*257,3)&&near(p.at(5,5,0),L1*257,3),`alfa ${p.at(5,5,1)} ${p.at(90,5,1)} ${p.at(90,50,1)}`);
    const g=await readGraphFromPNG(new Blob([await got.b.arrayBuffer()]));ok('…y conserva la receta adentro, con el cable de Alfa',g&&g.edges.some(e=>e.port==='alpha')&&g.nodes.find(n=>n.type==='output').params.col===2);
    ok('…al volver a abrirla queda igual',T.loadGraph(g)&&!!edgeInto(outputNode().uid,'alpha')&&+outputNode().params.col===2);}
  /* RGB + alfa: el color bajo lo transparente se conserva */
  {scene({fmt:F.PNG});const p=await png(await run('png-rgba'));ok('PNG RGB + Alfa: conserva el color donde es transparente',p.type===6&&p.at(5,5,0)===255&&p.at(5,5,3)===0&&p.at(90,5,3)===255,`${[0,1,2,3].map(c=>p.at(5,5,c))}`);}
  for(const [f,lab] of [[F.TIFF,'tiff'],[F.PSD,'psd']])for(const col of [0,1,2])for(const al of [false,true]){scene({fmt:f,col},al);await run(`${lab}-${col}-${al?'a':'x'}`);}
  {scene({fmt:F.TGA,col:1},false);let a=await run('tga-1-x');ok('TGA gris: tipo 3, 8 bits',a[2]===3&&a[16]===8&&a.length===18+W*H);
    scene({fmt:F.TGA});a=await run('tga-0-a');ok('TGA RGB + Alfa: 32 bits',a[2]===2&&a[16]===32&&a[17]===0x28&&a[18+3]===0&&a[18+90*4+3]===255);
    scene({fmt:F.TGA,col:1});ok('TGA gris con Alfa conectado: avisa en la ficha',/TGA en grises no admite canal alfa\./.test(nodeEl(outputNode().uid).textContent));}
  {scene({fmt:F.WebP});const bm=await createImageBitmap(new Blob([await run('webp-a')],{type:'image/webp'}));const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');x.drawImage(bm,0,0);ok('WebP con Alfa',x.getImageData(5,5,1,1).data[3]===0&&x.getImageData(90,5,1,1).data[3]===255);}
  /* vista previa */
  {const o=scene({fmt:F.PNG,col:1}),px=nodePixels(o.uid,W,H),i=(5*W+90)*4,j=(5*W+5)*4;ok('la Salida se ve en gris y con el Alfa',px[i]===px[i+1]&&near(px[i],L1)&&px[i+3]===255&&px[j+3]===0,`${px.slice(i,i+4)}`);
    o.params.fmt=F.JPG;NT.output.onParam(o.params);buildGraphDOM();const q=nodePixels(o.uid,W,H);ok('en JPG vuelve a RGB, sin alfa, y la ficha lo avisa',+o.params.col===0&&q[i]===255&&q[i+1]===0&&q[j+3]===255&&/JPG no admite canal alfa\./.test(nodeEl(o.uid).textContent));}
  /* conector: apagado con su cable si ya tiene algo, escondido si no; vuelve al elegir un formato que lo admite */
  {const o=scene({fmt:F.JPG}),pin=()=>nodeEl(o.uid).querySelector('.pin[data-port=alpha]'),st=()=>getComputedStyle(pin()),warn=()=>!nodeEl(o.uid).querySelector('.outnoalpha').hidden;
    ok('JPG con Alfa conectado: conector y cable apagados, con aviso',st().display!=='none'&&+st().opacity<.5&&document.querySelectorAll('.wire.offalpha').length===1&&warn());
    const e=edgeInto(o.uid,'alpha');G.edges=G.edges.filter(x=>x!==e);drawWires();ok('…al desconectarlo se esconde y se va el aviso',st().display==='none'&&!warn());
    ok('…y el combo Color queda apagado: solo RGB',nodeEl(o.uid).querySelector('.prm[data-k=col] select').disabled);
    o.params.fmt=F.PNG;buildGraphDOM();ok('…en PNG vuelve a aparecer',st().display!=='none'&&st().opacity==='1'&&!nodeEl(o.uid).querySelector('.prm[data-k=col] select').disabled);}
  /* ficha */
  {const o=scene({fmt:F.PNG});const d=nodeEl(o.uid);ok('la ficha tiene Entrada y, debajo, Alfa',[...d.querySelectorAll('.pin')].map(e=>e.dataset.port).join()==='in,alpha');
    const sel=()=>[...nodeEl(o.uid).querySelectorAll('.prm[data-k=col] option')].map(x=>x.disabled).join();const s1=sel();o.params.fmt=F.TGA;buildGraphDOM();const s2=sel();o.params.fmt=F.JPG;buildGraphDOM();const s3=sel();o.params.fmt=F.LPSD;buildGraphDOM();
    ok('Color ofrece solo lo que admite el formato, y no aparece en los lotes',s1==='false,false,false'&&s2==='false,false,true'&&s3==='false,true,true'&&sel()==='',[s1,s2,s3].join(' | '));}
  /* lo transparente de lo conectado a Alfa cuenta como negro; la transparencia propia de la imagen pasa al gris */
  {const o=scene({fmt:F.PNG,col:1});setImg(G.edges.find(e=>e.port==='alpha').from,cvs(x=>{x.fillStyle='#fff';x.fillRect(0,0,50,H);}));const p=await png(await run('png-ga8'));ok('Alfa desde una imagen con transparencia: lo transparente queda en 0',p.type===4&&p.at(5,5,1)===255&&p.at(90,5,1)===0);
    scene({fmt:F.PNG,col:1},false);setImg(edgeInto(outputNode().uid,'in').from,cvs(x=>{x.fillStyle='#fff';x.fillRect(0,0,50,H);}));const q=await png(await run('png-own'));ok('sin Alfa conectado, un recorte en gris sigue transparente',q.type===4&&q.at(5,5,1)===255&&q.at(90,5,1)===0);}
  /* 16 bits de verdad: un degradado calculado en coma flotante da muchos más de 256 grises */
  {T.loadGraph({nodes:[{uid:1,type:'start',params:{custom:1,w:1024,h:16}},{uid:2,type:'coord',params:{out:0,unit:1}},{uid:3,type:'output',params:{fmt:F.PNG,col:2}}],edges:[{from:2,to:3,port:'in'}]});
    const p=await png(await run('png-ramp'));/* X va de −0,5 a 0,5: la mitad negativa sale en negro */const s=new Set();for(let x=512;x<p.w;x++)s.add(p.at(x,3,0));ok('16 bits: un degradado calculado sale sin escalones (un gris distinto por píxel)',s.size===512&&p.at(0,3,0)===0,`${s.size} grises en 512 px`);}
  /* diálogo y renderFull (lote de imágenes) */
  {const o=scene({fmt:F.PNG,col:2},false);Object.assign(expState,{node:o.uid,fmt:'png',scale:1,width:0,alpha:'',embed:true});const r=await png(new Uint8Array(await (await renderExport()).blob.arrayBuffer()));const r2=await png(new Uint8Array(await (await renderFull(1,o.uid)).blob.arrayBuffer()));
    ok('desde el diálogo y desde el lote de imágenes también sale en gris de 16 bits',r.type===0&&r.bits===16&&r2.type===0&&r2.bits===16);}
  return{out,files};}

(async()=>{let failed=0;const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'fl-main-')),mainIdx=path.join(tmp,'index.html');let haveMain=true;
  try{fs.writeFileSync(mainIdx,execSync('git show origin/main:netlify/filter/index.html',{cwd:REPO,maxBuffer:64<<20}));}catch(e){haveMain=false;console.log('aviso: no se pudo leer origin/main, se salta la comparación con main');}
  const srvNew=await serve(ROOT),srvOld=haveMain?await serve(ROOT,mainIdx):null;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const open=async port=>{const p=await b.newPage({viewport:{width:1280,height:800}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});return{p,errs};};
  try{const N=await open(srvNew.address().port);
    if(srvOld){const O=await open(srvOld.address().port);const a=await O.p.evaluate(oldSet),c=await N.p.evaluate(oldSet);const same=JSON.stringify(a)===JSON.stringify(c);if(!same){failed++;console.log(a,c);}console.log(`${same?'ok  ':'FALLA'} RGB sin Alfa en PNG, JPG, WebP, TGA y Lote PSD: igual que main`);}
    const {out,files}=await N.p.evaluate(suite);
    for(const r of out){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info.slice(0,200)})`:''}`);if(!r.pass)failed++;}
    /* TIFF y PSD: cabecera y muestras leídas acá, sin usar el código de la página */
    const check=(name,cond,info)=>{console.log(`${cond?'ok  ':'FALLA'} ${name}  (${info})`);if(!cond)failed++;};
    for(const f of files){const d=Buffer.from(f.b64,'base64');if(process.env.OUT)fs.writeFileSync(path.join(process.env.OUT,f.label+path.extname(f.name)),d);const m=/^(tiff|psd)-(\d)-(.)$/.exec(f.label);if(!m)continue;
      const col=+m[2],al=m[3]==='a',n=(col?1:3)+(al?1:0),bits=col===2?16:8,bp=bits/8;let get,got;
      if(m[1]==='tiff'){const t={},k=d.readUInt16LE(8);for(let i=0;i<k;i++){const o=10+i*12;t[d.readUInt16LE(o)]={c:d.readUInt32LE(o+4),v:d.readUInt32LE(o+8),s:d.readUInt16LE(o+8),o:o+8};}
        const b0=t[258].c>2?d.readUInt16LE(t[258].v):t[258].s;got=[t[256].v,t[257].v,t[277].s,b0,t[262].s,t[338]?t[338].s:0].join();get=(x,y,c)=>{const o=t[273].v+((y*100+x)*n+c)*bp;return bp===2?d.readUInt16LE(o):d[o];};
        check(`TIFF ${col?'gris '+bits+' bits':'RGB'}${al?' + Alfa':''}`,got===[100,60,n,bits,col?1:2,al?2:0].join()&&d.length===t[273].v+6000*n*bp&&smp(get,col,al,n,bits),got);}
      else{got=[d.readUInt32BE(18),d.readUInt32BE(14),d.readUInt16BE(12),d.readUInt16BE(22),d.readUInt16BE(24)].join();get=(x,y,c)=>{const o=40+(c*6000+y*100+x)*bp;return bp===2?d.readUInt16BE(o):d[o];};
        check(`PSD ${col?'gris '+bits+' bits':'RGB'}${al?' + Alfa':''}`,got===[100,60,n,bits,col?1:3].join()&&d.length===40+6000*n*bp&&smp(get,col,al,n,bits),got);}}
    if(N.errs.length){console.log('Errores de la página:',N.errs);failed++;}console.log(failed?`\nHubo ${failed} fallas`:'\nTodo pasó');}
  finally{await b.close();srvNew.close();if(srvOld)srvOld.close();fs.rmSync(tmp,{recursive:true,force:true});}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
function smp(get,col,al,n,bits){const k=bits===16?257:1,L=(r,g,b)=>(r*.2126+g*.7152+b*.0722)*k,nr=(a,b)=>Math.abs(a-b)<=k+2;
  const c=col?nr(get(5,5,0),L(255,0,0))&&nr(get(5,50,0),L(48,96,192)):get(5,5,0)===255&&get(5,5,1)===0&&get(5,50,2)===192;return c&&(!al||(get(5,5,n-1)===0&&get(90,5,n-1)===255*k&&nr(get(90,50,n-1),128*k)));}
