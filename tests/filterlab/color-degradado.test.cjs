// Degradado enchufado en el color de cualquier nodo: entra, cambia el dibujo y, si es de un color parejo, da lo mismo que elegir ese color.
// Uso: node tests/filterlab/color-degradado.test.cjs   (necesita Playwright con Chromium)
// Con BASE=<carpeta netlify de una versión anterior> compara además cada nodo, sin nada enchufado, contra esa versión.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');const {chromium}=require('playwright');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const serve=async ROOT=>{const s=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const f=path.join(ROOT,path.normalize(u));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});await new Promise(r=>s.listen(0,'127.0.0.1',r));return s;};
const lib=()=>{const S=160;
  /* variantes de ajustes para que cada color se vea */
  window.VAR={flood:[{fill:1,n:5}],expand:[{rel:1,pct:6},{rel:1,pct:6,join:1}],errdiff:[{color:2}],dither:[{color:2}],text:[{text:'AB',size:70,sw:4,grad:1},{text:'AB',size:70,sw:4}],gradmap:[{n:5},{n:3}],tile:[{gap:20}],canvas:[{w:S,h:S,anchor:5}],
    border:[{place:4,w:14,line:5,type:1},{place:6,w:14,join:1,line:5},{place:2,w:14,line:5,type:1},{place:0,w:14,line:5,type:1}],duotone:[{},{tri:1,mode:1}],halftone:[{}],dropshadow:[{dist:20,blur:4}],outerglow:[{size:20}],vignette:[{amt:1,int:1}],tunnel:[{fog:1}],embroidery:[{skip:1,levels:2}],screenprint:[{inkmode:1}],instant:[{frame:1}],outline:[{fill:1}],chromakey:[{tol:.5,range:.5}]};
  /* entrada con transparencia: nubes de color achicadas */
  window.graph=(t,params,wire)=>{const T=NT[t],ns=[{uid:1,type:'t_clouds',x:0,y:0,params:{c1:'#103060',c2:'#ffd0a0',scale:60}},{uid:2,type:'transform',x:0,y:0,params:t==='instant'?{}:{scale:.8,sy:.8,lock:1}},{uid:3,type:t,x:300,y:0,params},{uid:4,type:'output',x:600,y:0,params:{}},{uid:5,type:'canvas',x:450,y:0,params:{w:S,h:S}}],
      es=[{from:1,to:2,port:'in'},{from:3,to:5,port:'in'},{from:5,to:4,port:'in'}];if(T.inputs.some(i=>i.k==='in'))es.push({from:2,to:3,port:'in'});
    if(wire){ns.push({uid:6,type:'gradient',x:0,y:400,params:Object.assign({x1:0,y1:.5,x2:1,y2:.5},wire.g)});es.push({from:6,to:3,port:wire.port});}return{nodes:ns,edges:es};};
  window.run=(...a)=>{errs.clear();if(__taller.loadGraph(graph(...a))===false)throw new Error('no abrió');const u=G.nodes.find(n=>n.x===300&&n.y===0).uid,{res,memo}=evaluate(u,S,S,false),px=new Uint8Array(S*S*4);readPx(res,0,0,S,S,px);releaseAll(memo);
    if(errs.size)throw new Error([...errs.values()].join().slice(0,300));return px;};
  /* diferencia por píxel, con el color pesado por su alfa */
  window.diff=(a,b)=>{let m=0,n=0;for(let i=0;i<a.length;i+=4){const A=a[i+3]/255,B=b[i+3]/255;let d=Math.abs(a[i+3]-b[i+3]);for(let c=0;c<3;c++)d=Math.max(d,Math.abs(a[i+c]*A-b[i+c]*B));if(d>m)m=d;if(d>4)n++;}return[m,n];};
  window.colorNodes=()=>Object.keys(NT).filter(t=>!NT[t].noLib&&NT[t].params.some(p=>p.t==='c'));};
(async()=>{const srvs=[];let b,failed=0;const say=(name,pass,info='')=>{if(!pass)failed++;if(!pass||!process.env.CALLADO)console.log(`${pass?'ok  ':'FALLA'} ${name}  ${info}`);};
  try{b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
    const open=async root=>{const s=await serve(path.resolve(root));srvs.push(s);const p=await b.newPage();await p.goto(`http://127.0.0.1:${s.address().port}/filter/`);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});await p.evaluate(lib);
      /* las letras cambian cuando termina de cargar la tipografía */await p.evaluate(async()=>{run('text',VAR.text[0]);await new Promise(r=>setTimeout(r,1500));await document.fonts.ready;});return p;};
    const p=await open(path.resolve(__dirname,'../../netlify'));
    const R=await p.evaluate(()=>{const out=[],none=[];for(const t of colorNodes()){const T=NT[t];if(!T.colIns){none.push(t);continue;}
        for(const c of T.colIns){const r={t,c:c.col,eq:0,ch:0,err:''};try{for(const v of VAR[t]||[{}]){const X='#30c070',only=t==='border'&&c.col==='c1'?{type:0}:t==='text'&&c.col==='color'?{grad:0}:{};
            const flat=run(t,Object.assign({},v,only,{[c.col]:X})),w=run(t,v,{port:c.k,g:{c1:X,c2:X}}),g=run(t,v,{port:c.k,g:{c1:'#ff0000',c2:'#0000ff'}});
            r.eq=Math.max(r.eq,diff(flat,w)[0]);r.ch=Math.max(r.ch,diff(w,g)[1]);}}catch(e){r.err=e.message;}out.push(r);}}return{out,none};});
    R.out.forEach(r=>say(`${r.t}.${r.c}`,!r.err&&r.eq<=(r.t==='text'?20:4)&&/* el navegador suaviza las letras según su color */r.ch>0,r.err||`parejo: ${r.eq.toFixed(1)} · píxeles que cambian: ${r.ch}`));
    say('sin entrada de imagen en el color',R.none.sort().join()==='cmix,eyedrop,gradient,palette',R.none.join());
    (await p.evaluate(()=>{const o=[],ok=(n,v,i)=>o.push([n,!!v,String(i??'')]);const S=160,at=(q,x,y)=>[...q.slice((y*S+x)*4,(y*S+x)*4+4)];
      const s=run('p_stripes',{size:400,c1:'#ffffff',c2:'#000000'},{port:'x_c2',g:{a1:0,a2:0}}),al=new Set();for(let i=3;i<s.length;i+=4)al.add(s[i]);ok('patrón con degradado transparente: deja ver el fondo',al.has(0)&&al.has(255),[...al]);
      const sh=run('dropshadow',{dist:20,blur:2,op:1},{port:'x_c',g:{a1:0,a2:0}}),n0=run('dropshadow',{dist:20,blur:2,op:0});ok('sombra con degradado transparente: no se ve',diff(sh,n0)[0]<=1,diff(sh,n0));
      /* apagar un patrón con el color enchufado no deja pasar el degradado */
      __taller.loadGraph(graph('p_dots',{},{port:'x_c1',g:{}}));const n=G.nodes.find(n=>n.type==='p_dots');ok('sin conector de más en la ficha',!document.querySelector(`.node[data-uid="${n.uid}"] .pin`));
      ok('la fila dice de dónde viene',document.querySelector(`.node[data-uid="${n.uid}"] .cimg`)?.textContent==='Degradado');n.bypass=true;const e=evaluate(n.uid,S,S,false),q=new Uint8Array(S*S*4);readPx(e.res,0,0,S,S,q);releaseAll(e.memo);ok('apagado no muestra el degradado',!(q[0]||q[1]||q[2]),at(q,5,5));
      n.bypass=false;deleteNode(G.nodes.find(m=>m.type==='gradient').uid);ok('borrar el Degradado no rompe nada',!G.edges.some(e=>e.port==='x_c1'));
      /* agrupado, duplicado y guardado conservan el cable */
      __taller.loadGraph(graph('p_dots',{},{port:'x_c1',g:{}}));const d=G.nodes.find(n=>n.type==='p_dots').uid,gr=G.nodes.find(n=>n.type==='gradient').uid;const m=insertSub(extractSub([d,gr]),50,50,images);ok('duplicar conserva el cable',G.edges.some(e=>e.to===m.get(d)&&e.from===m.get(gr)&&e.port==='x_c1'));
      selSet=new Set([d]);sel=d;groupSel();ok('agrupar deja la entrada a la vista',grpPorts(G.groups[0]).ins.some(i=>i.port==='x_c1'));__taller.loadGraph(JSON.parse(JSON.stringify(serialize())));ok('guardar y abrir lo conserva',G.edges.filter(e=>e.port==='x_c1').length===2);
      /* el mismo degradado en dos colores, y un tamaño distinto */
      const g2=graph('p_checker',{},{port:'x_c1',g:{}});g2.edges.push({from:6,to:3,port:'x_c2'});__taller.loadGraph(g2);const c=evaluate(G.nodes.find(n=>n.type==='p_checker').uid,S,S,false),h=new Uint8Array(S*S*4);readPx(c.res,0,0,S,S,h);releaseAll(c.memo);
      ok('un Degradado en los dos colores del Damero: se ve entero',Array.from({length:S},(_,x)=>x).every(x=>Math.abs(at(h,x,20)[0]-at(h,x,120)[0])<=1),at(h,3,20));
      return o;})).forEach(r=>say(...r));
    if(process.env.BASE){const old=await open(process.env.BASE);const f=()=>{const r={};for(const t of colorNodes()){if(NT[t].noOut)continue;(VAR[t]||[{}]).concat([{}]).forEach((v,i)=>{let h=0;try{for(const x of run(t,v))h=(Math.imul(h,31)+x)|0;}catch(e){h='error '+e.message;}r[t+i]=h;});}return r;};
      const[A,N]=await Promise.all([old.evaluate(f),p.evaluate(f)]),bad=Object.keys(A).filter(k=>A[k]!==N[k]||/error/.test(A[k]));say(`${Object.keys(A).length} casos sin nada enchufado, idénticos a la versión anterior`,!bad.length,bad.join(' '));}
  }finally{if(b)await b.close();srvs.forEach(s=>s.close());}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
