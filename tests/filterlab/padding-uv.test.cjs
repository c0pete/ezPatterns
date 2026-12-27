// Pruebas de 3D › Padding UV.
// Uso: node tests/filterlab/padding-uv.test.cjs   (necesita Node 18+ y Playwright con Chromium; OUT=carpeta guarda una captura)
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
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),S=512,uid=t=>G.nodes.find(n=>n.type===t).uid;
  /* Islas de colores sobre transparente, con bordes suavizados */
  const isles=()=>{const c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d');
    const isle=(col,pts)=>{x.fillStyle=col;x.beginPath();pts.forEach(p=>x.lineTo(...p));x.closePath();x.fill();};
    isle('#e0591c',[[40,60],[200,40],[230,190],[90,230]]);isle('#2a9d8f',[[300,50],[470,90],[440,240],[320,200]]);
    isle('#ffd166',[[70,300],[210,290],[240,450],[60,470]]);x.fillStyle='#7048e8';x.beginPath();x.arc(370,370,85,0,7);x.fill();return c;};
  const mount=async(c,P)=>{loadGraph({nodes:[{uid:1,type:'start',x:0,y:0,params:{custom:1,w:S,h:S}},{uid:2,type:'image',x:260,y:0},{uid:3,type:'uvpad',x:560,y:0,params:P||{}},{uid:4,type:'output',x:860,y:0}],edges:[{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
    if(c){await setNodeImage(uid('image'),new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'}));await wait(500);}};
  const px=(t,s=S)=>nodePixels(uid(t),s,s,{w:S,h:S}),at=(b,x,y,s=S)=>[...b.slice((y*s+x)*4,(y*s+x)*4+4)];
  const COL=[[224,89,28],[42,157,143],[255,209,102],[112,72,232]],near=(p,c)=>Math.max(...c.map((v,i)=>Math.abs(p[i]-v)))<=3;

  await mount(isles());const src=px('image'),b=px('uvpad');
  {let op=0,odd=0,ch=0,half=0;for(let i=0;i<b.length;i+=4){op+=b[i+3]===255;if(!COL.some(c=>near(b.slice(i,i+3),c)))odd++;if(src[i+3]===255&&[0,1,2].some(k=>Math.abs(src[i+k]-b[i+k])>1))ch++;half+=src[i+3]>0&&src[i+3]<255;}
    ok('la prueba tiene bordes suavizados',half>200,half);ok('no queda nada transparente',op===S*S);ok('ningún color sucio: solo los de las islas',odd===0,odd);ok('lo pintado no cambia',ch===0,ch);}
  /* Contra la búsqueda exacta, píxel por píxel */
  {const seeds=[];for(let y=0;y<S;y++)for(let x=0;x<S;x++){if(src[(y*S+x)*4+3]<255)continue;if([[1,0],[-1,0],[0,1],[0,-1]].some(([p,q])=>src[((y+q)*S+x+p)*4+3]<255))seeds.push([x,y,COL.findIndex(c=>near(at(src,x,y),c))]);}
    let bad=0,n=0;for(let y=3;y<S;y+=7)for(let x=3;x<S;x+=7){if(src[(y*S+x)*4+3])continue;const d=COL.map(()=>1e9);for(const [a,c,k] of seeds){const e=Math.hypot(a-x,c-y);if(e<d[k])d[k]=e;}const m=[...d].sort((a,b)=>a-b);if(m[1]-m[0]<1)continue;n++;if(!near(at(b,x,y),COL[d.indexOf(m[0])]))bad++;}
    ok('cada píxel toma la isla más cercana',n>1500&&bad===0,`${bad} de ${n}`);}
  {const m=px('uvpad',128);let bad=0;for(let y=2;y<128;y+=5)for(let x=2;x<128;x+=5)if(!near(at(m,x,y,128),at(b,x*4+2,y*4+2).slice(0,3)))bad++;ok('la miniatura da lo mismo',bad<=8,bad);}

  /* Margen */
  {const n=G.nodes.find(n=>n.type==='uvpad');n.params.full=0;n.params.pct=4;const c=px('uvpad');/* 20,5 px arriba del círculo (y=285) */
    ok('con Margen llega hasta ahí y no más',at(c,370,268)[3]===255&&near(at(c,370,268),COL[3])&&at(c,370,260)[3]===0,[at(c,370,268),at(c,370,260)].join(' / '));
    n.params.pct=0;const z=px('uvpad');ok('Margen 0 deja la imagen igual',z.every((v,i)=>src[i|3]===0||v===src[i]));}

  /* Sin píxeles opacos: línea fina semitransparente */
  {const c=document.createElement('canvas');c.width=c.height=S;const x=c.getContext('2d');x.fillStyle='rgba(255,0,0,.5)';x.fillRect(100,0,1,S);x.fillStyle='#00f';x.fillRect(400,0,60,S);await mount(c);const r=px('uvpad');
    ok('una línea semitransparente también se extiende',near(at(r,20,200),[255,0,0])&&near(at(r,480,200),[0,0,255])&&at(r,20,200)[3]===255,at(r,20,200));}
  {const c=document.createElement('canvas');c.width=c.height=S;await mount(c);ok('imagen toda transparente: sigue transparente',px('uvpad').every((v,i)=>i%4!==3||v===0));}
  {await mount(null);G.edges=G.edges.filter(e=>e.to!==uid('uvpad'));ok('sin entrada: transparente',px('uvpad').every((v,i)=>i%4!==3||v===0));}
  /* 16 bits: un mapa de altura no pierde precisión */
  {loadGraph({nodes:[{uid:1,type:'t_clouds',x:0,y:0},{uid:2,type:'bevel',x:260,y:0},{uid:3,type:'uvpad',x:520,y:0},{uid:4,type:'output',x:780,y:0}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
    const {res,memo}=evaluate(uid('uvpad'),64,64,false,1);ok('conserva los 16 bits de la entrada',res.f===f16ok());releaseAll(memo);}
  ok('sin errores de cálculo',errs.size===0,[...errs.values()].join());await wait(200);ok('no quedan texturas tomadas',pool.items.filter(i=>i.busy).length===0);
  if(window.__OUT){await mount(isles());curCat='tresd';buildTabs();buildGraphDOM();frameAll();scheduleRender();await wait(2500);}
  return out;}

(async()=>{const srv=await serve();const port=srv.address().port;let failed=0;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  try{const p=await b.newPage({viewport:{width:1600,height:900},deviceScaleFactor:process.env.OUT?2:1});const errs=[];p.on('pageerror',e=>errs.push(String(e)));
    await p.goto(`http://127.0.0.1:${port}/filter/`,{waitUntil:'load'});
    await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    await p.evaluate(v=>{window.__OUT=v;},!!process.env.OUT);
    const res=await p.evaluate(suite);
    if(process.env.OUT){fs.mkdirSync(process.env.OUT,{recursive:true});await p.screenshot({path:path.join(process.env.OUT,'padding-uv-mesa.png')});}
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;}
    if(errs.length){console.log('Errores de la página:',errs);failed++;}
    console.log(`\n${res.length-failed} de ${res.length} pasaron`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
