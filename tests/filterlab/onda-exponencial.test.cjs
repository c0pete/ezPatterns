// Onda senoidal con Crecimiento: desplazamiento = Amplitud · seno · exp(k·(x−1)), y sin Crecimiento queda igual que siempre.
// Uso: node tests/filterlab/onda-exponencial.test.cjs   (necesita Playwright con Chromium; OUT=carpeta guarda capturas, IMG=foto para usar en ellas)
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const f=path.join(ROOT,path.normalize(u));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
/* Corre dentro de la página */
async function suite(){
  const out=[],ok=(name,pass,info)=>out.push({name,pass:!!pass,info:info==null?'':String(info)}),W=600,H=400,wait=ms=>new Promise(r=>setTimeout(r,ms));
  const uid=t=>G.nodes.find(n=>n.type===t).uid;
  /* Mitad de arriba negra, mitad de abajo blanca: en cada columna, la altura del límite dice cuánto se corrió */
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d');x.fillStyle='#000';x.fillRect(0,0,W,H);x.fillStyle='#fff';x.fillRect(0,H/2,W,H/2);
  loadGraph({nodes:[{uid:1,type:'start',x:0,y:0,params:{custom:1,w:W,h:H}},{uid:2,type:'image',x:260,y:0},{uid:3,type:'wave',x:560,y:0,params:{amp:100,wave:200,angle:90}},{uid:4,type:'output',x:860,y:0}],edges:[{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]});
  await setNodeImage(uid('image'),new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'}));await wait(500);
  const n=G.nodes.find(n=>n.type==='wave');
  /* Desplazamiento hacia arriba en px de cada columna: blancos de más respecto de la mitad */
  const up=(P,w=W,h=H)=>{Object.assign(n.params,{grow:0,one:0,phase:0,angle:90},P);const b=nodePixels(uid('wave'),w,h,{w:W,h:H}),r=[];for(let i=0;i<w;i++){let s=0;for(let j=0;j<h;j++)s+=b[(j*w+i)*4]/255;r.push(s-h/2);}return r;};
  const X=i=>(i+.5)/W,sen=i=>Math.sin(-(i+.5)/200*2*Math.PI),err=(a,f)=>Math.max(...a.map((v,i)=>Math.abs(v-f(i))));
  ok('un proyecto viejo arranca con Crecimiento 0 y para los dos lados',n.params.grow===0&&+n.params.one===0,JSON.stringify(n.params));
  let e=err(up({}),i=>-100*sen(i));ok('sin Crecimiento: la onda de siempre',e<1.5,e.toFixed(2));
  e=err(up({grow:3}),i=>-100*sen(i)*Math.exp(3*(X(i)-1)));ok('Crecimiento 3: seno por exponencial, crece a la derecha',e<1.5,e.toFixed(2));
  e=err(up({grow:-3}),i=>-100*sen(i)*Math.exp(-3*X(i)));ok('Crecimiento -3: crece a la izquierda',e<1.5,e.toFixed(2));
  const u=up({grow:3,one:1});e=err(u,i=>100*(.5+.5*sen(i))*Math.exp(3*(X(i)-1)));ok('Hacia un solo lado: solo sube',e<1.5&&Math.min(...u)>-.6,`${e.toFixed(2)}, mínimo ${Math.min(...u).toFixed(2)}`);
  const m=up({grow:3,one:1},W/4,H/4);e=Math.max(...m.map((v,i)=>Math.abs(v*4-u[i*4+2])));ok('la miniatura da lo mismo',e<5,e.toFixed(2));
  ok('el preset está en Matemáticas',PRESETS.find(c=>c.id==='matematicas').items.some(p=>p.n==='Onda exponencial'));
  ok('sin errores de cálculo',errs.size===0,[...errs.values()].join());return out;}
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));let b,failed=0;const O=process.env.OUT;
  try{b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
    const p=await b.newPage({viewport:{width:1600,height:900},deviceScaleFactor:O?2:1}),pe=[];p.on('pageerror',e=>pe.push(String(e)));
    await p.goto(`http://127.0.0.1:${srv.address().port}/filter/`);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    const res=await p.evaluate(suite);
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}  (${r.info})`);if(!r.pass)failed++;}
    if(pe.length){console.log('Errores de la página:',pe);failed++;}
    if(O){fs.mkdirSync(O,{recursive:true});const img=process.env.IMG?fs.readFileSync(process.env.IMG).toString('base64'):null;
      const shots=await p.evaluate(async img=>{const W=1200,H=800;
        loadGraph(JSON.parse(JSON.stringify(PRESETS.find(c=>c.id==='matematicas').items.find(p=>p.n==='Onda exponencial').g)));
        if(img)await setNodeImage(G.nodes.find(n=>n.type==='image').uid,new File([Uint8Array.from(atob(img),c=>c.charCodeAt(0))],'foto.png',{type:'image/png'}));
        await new Promise(r=>setTimeout(r,1500));const n=G.nodes.find(n=>n.type==='wave'),base={...n.params},d=docSize(),h=Math.round(W*d.h/d.w),r=[];
        for(const P of [{amp:0},{one:0,grow:0,amp:80},{one:0},{}]){Object.assign(n.params,base,P);const b=nodePixels(n.uid,W,h),c=document.createElement('canvas');c.width=W;c.height=h;const x=c.getContext('2d'),I=x.createImageData(W,h);I.data.set(b);x.putImageData(I,0,0);r.push(c.toDataURL());}
        Object.assign(n.params,base);sel=n.uid;selSet=new Set([sel]);buildGraphDOM();frameAll();scheduleRender();return r;},img);
      shots.forEach((s,i)=>fs.writeFileSync(path.join(O,`v${i}.png`),Buffer.from(s.split(',')[1],'base64')));
      await p.waitForTimeout(2500);await p.screenshot({path:path.join(O,'mesa.png')});}
  }finally{if(b)await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
