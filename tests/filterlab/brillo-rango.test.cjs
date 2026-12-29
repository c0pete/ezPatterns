// Brillo y contraste: el Brillo va de -1 (todo negro) a +1 (todo blanco) y los valores de antes se ven igual.
// Uso: node tests/filterlab/brillo-rango.test.cjs   (necesita Playwright con Chromium)
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const f=path.join(ROOT,path.normalize(u));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
(async()=>{await new Promise(r=>srv.listen(0,'127.0.0.1',r));let b,failed=0;
  try{b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
    const p=await b.newPage();await p.goto(`http://127.0.0.1:${srv.address().port}/filter/`);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});
    const res=await p.evaluate(()=>{const T=window.__taller,out=[];const ok=(name,pass,info)=>out.push({name,pass:!!pass,info});
      /* degradado de negro a blanco: tiene los dos extremos */
      const run=bri=>{T.loadGraph({nodes:[{uid:1,type:'t_clouds',x:0,y:0,params:{c1:'#000000',c2:'#ffffff'}},{uid:2,type:'adjust',x:250,y:0,params:{bri}},{uid:3,type:'output',x:500,y:0,params:{}}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]});
        const o=G.nodes.find(n=>n.type==='output');const {w:W,h:H}=docSize();/* tamaño real de la mesa: sin márgenes ni remuestreo */const {res,memo}=evaluate(o.uid,W,H,false);const px=new Uint8Array(W*H*4);readPx(res,0,0,W,H,px);releaseAll(memo);
        const c=px.filter((_,i)=>i%4<3);return{px:c,min:c.reduce((a,v)=>Math.min(a,v),255),max:c.reduce((a,v)=>Math.max(a,v),0)};};
      const z=run(0),n=run(-1),w=run(1),h=run(-.5);
      ok('la imagen de prueba tiene oscuros y claros',z.min<100&&z.max>155,`${z.min}-${z.max}`);
      ok('Brillo -1: todo negro',n.max===0,`${n.min}-${n.max}`);
      ok('Brillo +1: todo blanco',w.min===255,`${w.min}-${w.max}`);
      ok('Brillo -0,5: resta 0,5 como siempre',h.px.every((v,i)=>Math.abs(v-Math.max(0,z.px[i]-127.5))<=1.5),`${h.min}-${h.max}`);
      return out;});
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}  (${r.info})`);if(!r.pass)failed++;}
    /* la barra que se ve en la interfaz */
    await p.evaluate(()=>{const n=G.nodes.find(n=>n.type==='adjust');window.selectNode?selectNode(n.uid):0;});
    const bars=await p.evaluate(()=>[...document.querySelectorAll('input[type=range]')].map(i=>[i.min,i.max,i.step].join(' ')));
    const hit=bars.includes('-1 1 0.01');console.log(`${hit?'ok  ':'FALLA'} la barra va de -1 a 1  (${bars.join(' | ')})`);if(!hit)failed++;
  }finally{if(b)await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
