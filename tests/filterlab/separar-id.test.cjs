// Pruebas de Separar ID: detección de colores, máscaras, cables atados al color, exportación y grupos.
// Uso: node tests/filterlab/separar-id.test.cjs   (necesita Node 18+ y Playwright con Chromium; OUT=carpeta guarda una captura)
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
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  const COL={rojo:'#e02020',verde:'#20c040',azul:'#3050e0',ama:'#f0d020'};
  const FONDO='#202020';
  /* Mapa con bordes suavizados: un disco, un cuadrado girado, un rectángulo y una línea de 1 px */
  const map=(o={})=>{const c=document.createElement('canvas');c.width=480;c.height=360;const x=c.getContext('2d');if(!o.transp){x.fillStyle=FONDO;x.fillRect(0,0,480,360);}
    x.fillStyle=o.rojo||COL.rojo;x.beginPath();x.arc(130,120,80,0,7);x.fill();
    if(!o.sinVerde){x.save();x.translate(330,130);x.rotate(.4);x.fillStyle=COL.verde;x.fillRect(-60,-60,120,120);x.restore();}
    x.fillStyle=COL.azul;x.fillRect(150,150,120,150);if(!o.sinLinea){x.fillStyle=COL.ama;x.fillRect(20,330,440,1);}return c;};
  const foto=()=>{const c=document.createElement('canvas');c.width=480;c.height=360;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,480,360);g.addColorStop(0,'#ff8800');g.addColorStop(1,'#0088ff');x.fillStyle=g;x.fillRect(0,0,480,360);return c;};
  const put=async(n,c)=>setNodeImage(n.uid,new File([await new Promise(r=>c.toBlob(r))],'mapa.png',{type:'image/png'}));
  const px=(n,os,W=480,H=360)=>nodePixels({from:n.uid,os},W,H,nodeDom(n.uid)),at=(b,x,y,W=480)=>[...b.slice((y*W+x)*4,(y*W+x)*4+4)];
  /* las máscaras de los objetos más la del fondo, para ver que entre todas cubran la imagen justo una vez */
  const todas=(W=480,H=360)=>{const n=byId(s.uid),L=idSlots(n).map(i=>px(n,i,W,H)),k=idPal(n.params).length,ids=n.params.ids,bg=n.params.bg;n.params.ids=ids+','+bg;n.params.bg='';L.push(px(n,k,W,H));n.params.ids=ids;n.params.bg=bg;return L;};
  const slot=(n,c)=>idPal(n.params).indexOf(c);
  loadGraph({nodes:[{uid:1,type:'image',x:0,y:0},{uid:2,type:'image',x:0,y:300},{uid:3,type:'idsplit',x:300,y:0},{uid:4,type:'output',x:1100,y:0}],edges:[]});
  const im=G.nodes.find(n=>n.type==='image'),ph=G.nodes.filter(n=>n.type==='image')[1],s=G.nodes.find(n=>n.type==='idsplit'),o=outputNode();
  await put(im,map());await put(ph,foto());await wait(400);
  ok('sin mapa no hay salidas',idSlots(s).length===0);
  ok('sin mapa no deja sacar un cable',connect(s.uid,o.uid,'in')===false&&!edgeInto(o.uid,'in'));

  /* 1. Detección */
  connect(im.uid,s.uid,'in');pushHistory();buildGraphDOM();scheduleRender();await wait(500);
  ok('una salida por color, sin los del borde suavizado',idSlots(s).length===4&&Object.values(COL).every(c=>slot(s,c)>=0),s.params.ids);
  ok('el orden es por superficie y el fondo no es una salida',idPal(s.params)[0]===COL.rojo&&s.params.bg===FONDO,s.params.ids+' | '+s.params.bg);
  ok('la ficha muestra una salida con muestra por color',nodeEl(s.uid).querySelectorAll('.idouts .idsw').length===4);
  {const h=hist.length,p=s.params.ids;ok('las salidas van en el paso de deshacer que conectó el mapa',JSON.parse(hist[hi]).nodes.find(n=>n.uid===s.uid).params.ids===p);
   undo();await wait(400);const u=byId(s.uid);ok('deshacer saca el mapa y las salidas',idSlots(u).length===0&&hist.length===h);redo();await wait(400);ok('rehacer las trae iguales',byId(s.uid).params.ids===p);}
  const S=()=>byId(s.uid),R=slot(S(),COL.rojo),V=slot(S(),COL.verde),A=slot(S(),COL.azul);

  /* 2. Máscaras */
  {const r=px(S(),R),v=px(S(),V);ok('máscara: blanco adentro, negro afuera',at(r,100,100).join()==='255,255,255,255'&&at(r,330,130).join()==='0,0,0,255'&&at(v,330,130)[0]===255&&at(v,100,100)[0]===0);
   const all=todas();let worst=0,soft=0,bad=0;for(let i=0;i<480*360*4;i+=4){const t=all.reduce((a,b)=>a+b[i],0);const e=Math.abs(t-255);if(e>worst)worst=e;if(e>3)bad++;if(r[i]>8&&r[i]<247)soft++;}
   ok('las máscaras suman blanco en todos lados (sin huecos ni solapes)',bad===0,`peor diferencia ${worst}, ${bad} px`);ok('el borde suavizado se conserva',soft>100,soft+' px');
   /* contra el disco dibujado blanco sobre negro */
   const c=document.createElement('canvas');c.width=480;c.height=360;const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,480,360);x.fillStyle='#fff';x.beginPath();x.arc(130,120,80,0,7);x.fill();x.fillStyle='#000';x.fillRect(150,150,120,150);
   const d=x.getImageData(0,0,480,360).data;let mx=0,far=0;for(let i=0;i<d.length;i+=4){const e=Math.abs(d[i]-r[i]);mx=Math.max(mx,e);if(e>40)far++;}ok('la máscara coincide con la forma original',far<=6,`peor ${mx}, ${far} px con más de 40`);}

  /* 3. Recorte */
  connect(ph.uid,s.uid,'img');{const r=px(S(),R),f=nodePixels(ph.uid,480,360);ok('con imagen, sale el elemento recortado',at(r,100,100).join()===at(f,100,100).join()&&at(r,330,130)[3]===0);}
  G.edges=G.edges.filter(e=>e.port!=='img');

  /* 4. Cables atados al color */
  connect(s.uid,o.uid,'in',undefined,A);pushHistory();buildGraphDOM();scheduleRender();await wait(300);
  await put(im,map({sinVerde:1,sinLinea:1}));await wait(500);
  ok('si se va un color sin cable, su salida desaparece',slot(S(),COL.verde)<0&&idSlots(S()).length===2,S().params.ids);
  ok('el cable sigue en su color',edgeInto(o.uid,'in').os===A&&idPal(S().params)[A]===COL.azul);
  {const c=map();const x=c.getContext('2d');x.fillStyle=FONDO;x.fillRect(150,150,120,150);await put(im,c);await wait(500);
   ok('si se va el color de un cable, la salida queda apagada y no se pierde',idPal(S().params)[A]===COL.azul&&nodeEl(s.uid).querySelectorAll('.idgone').length===1);
   ok('y da negro',px(S(),A).every((v,i)=>i%4===3?v===255:v===0));}
  await put(im,map());await wait(500);ok('al volver, la salida es la misma',idPal(S().params)[A]===COL.azul&&!nodeEl(s.uid).querySelector('.idgone')&&idSlots(S()).length===4);
  await put(im,map({rojo:'#e42424'}));await wait(500);ok('un color que cambia apenas sigue en su salida',idPal(S().params)[R]==='#e42424'||slot(S(),'#e42424')===slot(S(),idPal(S().params)[R]),S().params.ids);
  await put(im,map());await wait(400);

  /* 5. Exportar toma la salida del cable, no el mapa */
  {const a=nodePixels(edgeInto(o.uid,'in'),480,360),b=nodePixels(o.uid,480,360);ok('la Salida exporta la máscara elegida',at(a,200,250)[0]===255&&at(a,100,100)[0]===0&&a.every((v,i)=>v===b[i]));}
  {const V3=slot(S(),COL.verde);connect(ph.uid,o.uid,'in');connect(s.uid,o.uid,'alpha',undefined,V3);
   for(const [fmt,nm] of [[0,'PNG'],[2,'WebP']]){o.params.fmt=fmt;const bm=await createImageBitmap(await outSingle(o,480,360)),c=document.createElement('canvas');c.width=480;c.height=360;const x=c.getContext('2d');x.drawImage(bm,0,0);
    ok(`el conector Alfa de la Salida toma la salida elegida (${nm})`,x.getImageData(330,130,1,1).data[3]===255&&x.getImageData(100,100,1,1).data[3]===0);}
   o.params.fmt=0;G.edges=G.edges.filter(e=>e.to!==o.uid);connect(s.uid,o.uid,'in',undefined,A);o.params.col=1;const bm=await createImageBitmap(await outSingle(o,480,360)),c=document.createElement('canvas');c.width=480;c.height=360;const x=c.getContext('2d');x.drawImage(bm,0,0);
   ok('la Salida en grises exporta la máscara elegida',x.getImageData(200,250,1,1).data[0]===255&&x.getImageData(100,100,1,1).data[0]===0);o.params.col=0;}
  {const all=todas(1920,1440);let bad=0,first='';for(let i=0;i<1920*1440*4;i+=4){let t=0;for(const b of all)t+=b[i];if(Math.abs(t-255)>4&&!bad++)first=`(${i/4%1920},${Math.floor(i/4/1920)}) suma ${t}`;}ok('exportar a 4× no deja huecos ni solapes',at(all[idSlots(S()).indexOf(R)],400,400,1920)[0]===255&&bad===0,`${bad} px ${first}`);}

  /* 6. Máximo y tolerancia */
  S().params.max=2;scheduleRender();await wait(400);ok('Máximo limita las salidas y avisa cuántas faltan',idSlots(S()).length===2&&nodeEl(s.uid).querySelector('.idmore').textContent==='+2'&&idPal(S().params)[A]===COL.azul,S().params.ids);
  {const all=idSlots(S()).map(i=>px(S(),i));ok('un color sin salida no se cuela en las otras',slot(S(),COL.verde)<0&&all.every(b=>at(b,330,130)[0]===0));}
  S().params.max=16;scheduleRender();await wait(400);
  {const c=map(),x=c.getContext('2d');x.fillStyle='#e03838';x.fillRect(300,250,100,60);await put(im,c);const n=async v=>{S().params.sep=v;scheduleRender();await wait(400);return idSlots(S()).length;};const r=[await n(0),await n(.5),await n(1)];ok('Tolerancia separa o junta dos objetos de tono parecido',r.join()==='5,4,4',r);S().params.sep=.5;await put(im,map());await wait(400);}
  /* Un mapa como los de verdad: 9 objetos, damero pintado de fondo, bordes suavizados y compresión JPEG */
  {const nueve=['#8900ff','#00ccff','#ff00f0','#3aff00','#0090ff','#ff0000','#c8ff00','#ffc000','#ff0098'];
   const mapa=async(q,fondo,k)=>{const c=document.createElement('canvas');c.width=1024;c.height=768;const x=c.getContext('2d');if(fondo==='damero')for(let i=0;i<103;i++)for(let j=0;j<77;j++){x.fillStyle=(i+j)%2?'#fff':'#ccc';x.fillRect(i*10,j*10,10,10);}else{x.fillStyle=fondo;x.fillRect(0,0,1024,768);}
     const E=(i,cx,cy,a,b,r)=>{x.fillStyle=nueve[i];x.beginPath();x.ellipse(cx,cy,a,b,r,0,7);x.fill();};E(0,600,330,240,170,.3);E(1,230,220,130,50,.1);E(4,250,370,90,45,0);E(2,350,560,110,70,0);E(8,270,660,40,60,.5);E(3,210,650,50,90,.6);E(6,560,650,30,80,-.7);E(5,500,650,45,85,-.4);E(7,900,420,30,22,.4);
     if(k){const t=document.createElement('canvas');t.width=1024/k;t.height=768/k;const y=t.getContext('2d');y.drawImage(c,0,0,t.width,t.height);x.drawImage(t,0,0,1024,768);}
     const bm=await createImageBitmap(await new Promise(r=>c.toBlob(r,'image/jpeg',q)));const z=document.createElement('canvas');z.width=1024;z.height=768;z.getContext('2d').drawImage(bm,0,0);return z;};
   for(const [nm,q,f,k] of [['damero, JPEG 75',.75,'damero'],['blanco, JPEG 30',.3,'#ffffff'],['gris, agrandado 3×, JPEG 60',.6,'#e5e5e5',3],['negro, JPEG 90',.9,'#000000']]){const c=await mapa(q,f,k),d=c.getContext('2d').getImageData(0,0,1024,768).data;
     const cs=[0,.25,.5,.75].map(v=>idColors(d,1024,768,v)),ok9=nueve.every(h=>cs[2].cl.some(c=>Math.hypot(...hex(h).map((v,i)=>v*255-c[i]))<25));ok('9 objetos sin tocar nada: '+nm,cs[2].cl.length===9&&ok9,cs.map(c=>c.cl.length).join()+' con Tolerancia 0, 0,25, 0,5 y 0,75');}
   await put(im,await mapa(.75,'damero'));await wait(700);ok('la ficha muestra 9 salidas y ningún "+N"',idSlots(S()).filter(i=>idInfo.get(s.uid).found.has(i)).length===9&&!nodeEl(s.uid).querySelector('.idmore'),S().params.ids);
   const W=1024,H=768;let fant=0;for(const i of idSlots(S())){const q=nodePixels({from:s.uid,os:i},W,H,{w:W,h:H});for(let y=6;y<H-6;y++)for(let x=6;x<W-6;x++)if(q[(y*W+x)*4]>127){let l=0;for(let v=-6;v<=6;v+=2)for(let u=-6;u<=6;u+=2)if(q[((y+v)*W+x+u)*4]>200)l++;if(l<8)fant++;}}ok('los bordes no dejan rastros en las máscaras de otros objetos',fant<60,fant+' px');
   await put(im,map());await wait(500);}
  {const c=document.createElement('canvas');c.width=480;c.height=360;const x=c.getContext('2d'),d=x.createImageData(480,360);let q=7;for(let i=0;i<d.data.length;i+=4){for(let k=0;k<3;k++){q=(q*16807)%2147483647;d.data[i+k]=q&255;}d.data[i+3]=255;}x.putImageData(d,0,0);const t=performance.now();const cl=idColors(d.data,480,360,.5).cl;ok('una foto con ruido no genera cientos de salidas ni se cuelga',idAssign([],new Set(),cl,16,.5).found.size<=16&&performance.now()-t<3000,`${cl.length} colores, ${(performance.now()-t).toFixed(0)} ms`);}
  await put(im,map({transp:1,sinLinea:1}));await wait(400);ok('lo transparente del mapa no es un color',slot(S(),COL.rojo)>=0&&!idPal(S().params).includes('#000000')&&idInfo.get(s.uid).found.size===3,S().params.ids);await put(im,map());await wait(400);

  /* 7. Para cada: la misma cadena a varios elementos */
  {const R2=slot(S(),COL.rojo),V2=slot(S(),COL.verde),a=addNode('eachin',600,0),inv=addNode('alpha',800,0),b=addNode('eachout',1000,0);const f=addNode('expand',800,200);f.params.mode=0;
   connect(s.uid,a.uid,'e0',undefined,R2);connect(s.uid,a.uid,'e1',undefined,V2);connect(a.uid,f.uid,'in');connect(f.uid,b.uid,'in');f.params.pct=0;f.params.rel=1;
   const A0=nodePixels({from:b.uid,os:0},480,360),B0=nodePixels({from:b.uid,os:1},480,360);ok('Para cada recibe la salida de cada cable',at(A0,100,100)[0]===255&&at(A0,330,130)[0]===0&&at(B0,330,130)[0]===255&&at(B0,100,100)[0]===0);
   [a,inv,b,f].forEach(n=>deleteNode(n.uid,true));}

  /* 8. Guardar y abrir, copiar, grupos, borrar */
  {const g=JSON.parse(JSON.stringify(serialize())),e=g.edges.find(e=>e.os!=null);const v=validateGraph(g);ok('la receta guarda colores y salida de cada cable',e&&v.g.edges.some(x=>x.os===e.os)&&!v.notes.length);
   const bad=JSON.parse(JSON.stringify(g));bad.edges.find(e=>e.os!=null).os=99;ok('una salida que no existe se descarta',validateGraph(bad).rep.edges===1);}
  {const u=makeThumb(JSON.parse(JSON.stringify(serialize())),[images.get(im.uid),images.get(ph.uid)]);ok('la miniatura del proyecto se arma',!!u.url);}
  {selSet=new Set([im.uid,s.uid]);sel=s.uid;groupSel();const gb=world.querySelector('.gnode');ok('agrupado: una salida por color',gb&&gb.querySelectorAll('.idsw').length===4);
   ok('el cable sale de su color en la caja del grupo',!!gb.querySelector(`.dot[data-dir="out"][data-os="${edgeInto(o.uid,'in').os}"]`)&&!!portPos(s.uid,null,'out',null,edgeInto(o.uid,'in').os));ungroupSel();}
  {sel=s.uid;selSet=new Set([s.uid]);const n=addFromLibrary('alpha');const e=edgeInto(n.uid,'in');ok('agregar un nodo después toma una salida libre',e&&e.from===s.uid&&e.os!=null&&e.os!==edgeInto(o.uid,'in').os);deleteNode(n.uid);
   sel=null;selSet.clear();const m=addFromLibrary('alpha'),e1=edgeInto(m.uid,'in'),e2=edgeInto(o.uid,'in');ok('agregar antes de la Salida sigue la salida que llegaba',e1.os===A&&e2.from===m.uid&&e2.os==null);
   deleteNode(m.uid);const e3=edgeInto(o.uid,'in');ok('y al borrarlo vuelve a esa misma salida',e3&&e3.from===s.uid&&e3.os===A);}
  {S().bypass=true;const a=nodePixels(edgeInto(o.uid,'in'),480,360);ok('apagado, pasa el mapa',at(a,100,100)[0]===224);S().bypass=false;}
  await wait(500);ok('ningún nodo con error',errs.size===0,[...errs.values()].join());
  ok('no quedan texturas tomadas',pool.items.filter(i=>i.busy).length===0,pool.items.filter(i=>i.busy).length);
  connect(ph.uid,s.uid,'img');connect(s.uid,o.uid,'in',undefined,slot(S(),COL.rojo));pushHistory();buildGraphDOM();frameAll();scheduleRender();await wait(700);
  return out;}

(async()=>{const srv=await serve();const port=srv.address().port;let failed=0;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1280,height:800}});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});
    await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    const res=await p.evaluate(suite);
    if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,'separar-id.png')});}
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${res.length-failed} de ${res.length} pasaron`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
