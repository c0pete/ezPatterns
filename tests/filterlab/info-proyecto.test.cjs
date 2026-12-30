// Info del proyecto: nodos en uso, sin uso y resolución de salida; y el botón que resalta los que no se usan.
// Uso: node tests/filterlab/info-proyecto.test.cjs   (necesita Playwright con Chromium). SHOT=<archivo.png> guarda una captura.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../netlify'),MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
(async()=>{const s=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const f=path.join(ROOT,path.normalize(u));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
  await new Promise(r=>s.listen(0,'127.0.0.1',r));let b,bad=0;const ok=(n,v,i)=>{if(!v)bad++;console.log(`${v?'ok  ':'FALLA'} ${n}  ${i??''}`);};
  try{b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});const p=await b.newPage({viewport:{width:1500,height:900},deviceScaleFactor:process.env.SHOT?2:1});const er=[];p.on('pageerror',e=>er.push(e.message));
    await p.goto(`http://127.0.0.1:${s.address().port}/filter/`);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0);
    const txt=async()=>{await p.waitForTimeout(400);return p.evaluate(()=>[$('#gsUse').textContent,$('#gsFree').hidden?'':$('#gsFree').textContent,$('#gsOut').textContent].join(' | '));};
    const hl=()=>p.evaluate(()=>[...document.querySelectorAll('.node.mk')].map(e=>e.dataset.gid?'grupo':byId(+e.dataset.uid).type).sort().join());
    /* rayas con el tamaño conectado a un número y el color a un degradado; sueltos: damero -> desenfoque; Enviar/Recibir en uso */
    await p.evaluate(()=>{__taller.loadGraph({nodes:[{uid:1,type:'num',x:0,y:0,params:{v:60}},{uid:2,type:'gradient',x:0,y:260,params:{}},{uid:3,type:'p_stripes',x:300,y:0,params:{}},{uid:4,type:'tpsend',x:560,y:0,params:{name:'A'}},{uid:5,type:'tprecv',x:560,y:120,params:{name:'A'}},{uid:6,type:'canvas',x:800,y:0,params:{w:800,h:600}},{uid:7,type:'output',x:1100,y:0,params:{}},
        {uid:8,type:'p_checker',x:560,y:420,params:{}},{uid:9,type:'gblur',x:830,y:480,params:{}}].filter(n=>NT[n.type]),edges:[{from:1,to:3,port:'p:size',slot:0},{from:2,to:3,port:'x_c1'},{from:3,to:4,port:'in'},{from:5,to:6,port:'in'},{from:6,to:7,port:'in'},{from:8,to:9,port:'in'}]});frameAll();});
    const N=await p.evaluate(()=>G.nodes.length),fr=N-7;let t=await txt();ok('cuenta en uso, sin uso y salida',t===`7 nodos en uso | ${fr} sin uso | Salida 800×600 px`,t);
    await p.click('#gsFree');const h=await hl();ok('el botón resalta solo los sueltos',h.split(',').length===fr&&h.includes('p_checker'),h);if(process.env.SHOT){await p.waitForTimeout(900);await p.screenshot({path:process.env.SHOT});}
    await p.click('#gsFree');ok('apretar de nuevo vuelve a la vista normal',(await hl())===''&&!(await p.evaluate(()=>graphEl.classList.contains('marking'))));
    await p.evaluate(()=>{const c=G.nodes.find(n=>n.type==='p_checker').uid;togglePin(c);});t=await txt();ok('un nodo pineado cuenta como en uso',t.startsWith('8 nodos en uso'),t);
    await p.evaluate(()=>{togglePin(G.nodes.find(n=>n.type==='p_checker').uid);selSet=new Set(G.nodes.filter(n=>n.x>=560&&n.y>=400).map(n=>n.uid));sel=[...selSet][0];groupSel();const g=G.groups[0];if(g&&!closedGrp(members(g)[0].uid)){/* abierto */}});await txt();
    if(await p.evaluate(()=>!!gboxEl(G.groups[0]||{id:-1}))){await p.click('#gsFree');ok('un grupo cerrado con nodos sin uso se resalta',(await hl())==='grupo',await hl());}
    await p.evaluate(()=>{view.x=-9e3;view.y=-9e3;applyView();mark=null;updStats();});await p.click('#gsFree');await p.waitForTimeout(900);
    ok('si están fuera de la vista, encuadra',await p.evaluate(()=>{const e=document.querySelector('.node.mk').getBoundingClientRect(),r=graphEl.getBoundingClientRect();return e.right>r.left&&e.left<r.right&&e.bottom>r.top&&e.top<r.bottom;}));
    await p.evaluate(()=>{[...freeSet].forEach(u=>deleteNode(u));});t=await txt();ok('sin nodos sueltos, el botón se va y la mesa queda normal',t==='7 nodos en uso |  | Salida 800×600 px'&&!(await p.evaluate(()=>graphEl.classList.contains('marking'))),t);
    await p.evaluate(()=>{const c=G.nodes.find(n=>n.type==='canvas');c.params.w=1200;scheduleRender();});t=await txt();ok('la resolución se actualiza sola',t.includes('1200×600'),t);
    /* panel de info */
    await p.evaluate(()=>{const T={scale:.5,sy:.5};__taller.loadGraph({nodes:[{uid:1,type:'p_dots',x:0,y:0,params:{}},{uid:2,type:'transform',x:300,y:0,params:T},{uid:3,type:'transform',x:300,y:500,params:T},{uid:4,type:'transform',x:600,y:500,params:{rot:20}},{uid:5,type:'blend',x:900,y:0,params:{}},{uid:6,type:'transform',x:600,y:1000,params:{scale:.7}},{uid:7,type:'output',x:1200,y:0,params:{}}],
      edges:[{from:1,to:2,port:'in'},{from:1,to:3,port:'in'},{from:3,to:4,port:'in'},{from:2,to:5,port:'a'},{from:4,to:5,port:'b'},{from:1,to:6,port:'in'},{from:5,to:7,port:'in'}]});frameAll();});await p.waitForTimeout(900);
    await p.click('#infoBtn');const row=k=>p.evaluate(k=>{const b=[...document.querySelectorAll('.gi-r')].find(x=>x.dataset.k===k);return b?(b.querySelector(':scope>b')||{}).textContent:null;},k),press=async k=>{await p.click(`.gi-r[data-k="${k}"]`);return p.evaluate(()=>markL.map(u=>byId(u).x+','+byId(u).y).join(' '));};
    ok('cuenta sueltos, repetidos, seguidos y por tipo',(await Promise.all(['free','dup','chain','t:transform'].map(row))).join()==='1,2,2,4',(await Promise.all(['free','dup','chain','t:transform'].map(row))).join());
    let m=await press('dup');ok('repetidos: los dos Transformar iguales',m==='300,0 300,500',m);m=await press('chain');ok('seguidos',m==='300,500 600,500',m);m=await press('t:transform');ok('todos los Transformar',m.split(' ').length===4&&(await hl())==='transform,transform,transform,transform',m);
    if(process.env.SHOT2){await p.waitForTimeout(700);await p.screenshot({path:process.env.SHOT2});}
    await p.click('#giNav button:last-child');await p.click('#giNav button:last-child');ok('las flechas recorren uno por uno',(await p.textContent('#giNav span'))==='2 de 4'&&(await p.evaluate(()=>document.querySelectorAll('.node.mkon').length))===1,await p.textContent('#giNav span'));
    await p.evaluate(()=>{const n=G.nodes.find(n=>n.x===600&&n.y===500);sel=n.uid;selSet=new Set([sel]);markSelection();});await p.waitForTimeout(300);m=await press('path');ok('camino de un nodo: de dónde viene y a dónde va',m==='0,0 300,500 600,500 900,0 1200,0',m);
    await p.evaluate(()=>{byId(G.nodes.find(n=>n.x===300&&n.y===500).uid).params.scale=.6;scheduleRender();});await p.waitForTimeout(400);ok('si cambia un ajuste dejan de ser repetidos',await row('dup')==='0',await row('dup'));
    ok('nada de esto se guarda en el proyecto',!/mark|nouse/.test(await p.evaluate(()=>JSON.stringify(serialize()))));
    await p.click('#giClose');ok('cerrar deja la mesa normal',(await hl())===''&&(await p.evaluate(()=>$('#ginfo').hidden)));
    /* mesa grande: que contar no se note */
    const ms=await p.evaluate(()=>{const ns=[{uid:1,type:'p_dots',x:0,y:0,params:{}}],es=[];for(let i=2;i<=320;i++){ns.push({uid:i,type:'transform',x:i*240,y:0,params:{rot:i}});es.push({from:i-1,to:i,port:'in'});}G.nodes=ns.map(n=>({...n}));G.edges=es;selSet=new Set();sel=null;$('#ginfo').hidden=false;updStats();const t=performance.now();for(let i=0;i<10;i++)updStats();return(performance.now()-t)/10;});ok('320 nodos: menos de 12 ms por cuenta con el panel abierto',ms<12,ms.toFixed(1)+' ms');
    ok('sin errores',!er.length,er.join());
  }finally{if(b)await b.close();s.close();}process.exit(bad?1:0);})().catch(e=>{console.error(e);process.exit(1);});
