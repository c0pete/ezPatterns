// Borde: Dentro / Centro / Fuera, esquinas, Degradado enchufado en el color, y los proyectos de antes dan los mismos píxeles.
// Uso: node tests/filterlab/borde-simple.test.cjs   (necesita Playwright con Chromium)
// Con BASE=<carpeta netlify de una versión anterior> compara además píxel a píxel los modos viejos contra esa versión.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');const {chromium}=require('playwright');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const serve=async ROOT=>{const s=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const f=path.join(ROOT,path.normalize(u));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});await new Promise(r=>s.listen(0,'127.0.0.1',r));return s;};
/* Un cuadrado de 200×200 en el medio de un lienzo de 400×400 (transparente alrededor), o el lienzo entero opaco */
const lib=()=>{window.graph=(params,o={})=>({nodes:[{uid:1,type:'color',x:0,y:0,params:{color:'#0000ff'}},{uid:2,type:'canvas',x:260,y:0,params:{w:400,h:400}},{uid:3,type:'transform',x:520,y:0,params:{scale:o.full?1:.5,sy:o.full?1:.5,lock:1}},
    {uid:4,type:'border',x:780,y:0,params},{uid:5,type:'output',x:1040,y:0,params:{}},{uid:6,type:'gradient',x:260,y:460,params:Object.assign({c1:'#ff0000',c2:'#00ff00',x1:0,y1:.5,x2:1,y2:.5},o.grad||{})}],
    edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'},{from:4,to:5,port:'in'}].concat(o.fill?[{from:6,to:4,port:'fill'}]:[])});
  window.shot=()=>{const o=G.nodes.find(n=>n.type==='output'),{w:W,h:H}=docSize(),{res,memo}=evaluate(o.uid,W,H,false),px=new Uint8Array(W*H*4);readPx(res,0,0,W,H,px);releaseAll(memo);
    if(errs.size)throw new Error([...errs.values()].join());return{W,H,px,at:(x,y)=>[...px.slice((y*W+x)*4,(y*W+x)*4+4)]};};
  window.run=(p,o)=>{if(__taller.loadGraph(graph(p,o))===false)throw new Error('no abrió');return shot();};};
(async()=>{const srvs=[];let b,failed=0;const say=r=>{console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}  (${r.info})`);if(!r.pass)failed++;};
  try{b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
    const open=async root=>{const s=await serve(path.resolve(root));srvs.push(s);const p=await b.newPage({viewport:{width:1500,height:950}});await p.goto(`http://127.0.0.1:${s.address().port}/filter/`);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});await p.evaluate(lib);return p;};
    const p=await open(path.resolve(__dirname,'../../netlify'));
    (await p.evaluate(()=>{const out=[],ok=(name,pass,info)=>out.push({name,pass:!!pass,info:String(info)});
      const R=[255,0,0,255],near=(a,b)=>a.every((v,i)=>Math.abs(v-b[i])<=3),blue=[0,0,255,255],is=(s,l)=>l.every(([x,y,c])=>c===0?s.at(x,y)[3]===0:near(s.at(x,y),c)),show=(s,l)=>l.map(([x,y])=>`${x},${y}:${s.at(x,y)}`).join(' ');
      const t=(name,pp,o,l)=>{const s=run(Object.assign({w:20,c1:'#ff0000'},pp),o);ok(name,is(s,l),show(s,l));return s;};
      /* el cuadrado va de 100 a 300 */
      for(const join of [0,1]){const J=join?' redondeadas':' puntiagudas';
        t('Dentro'+J,{place:4,join},{},[[95,200,0],[105,200,R],[117,200,R],[123,200,blue],[200,200,blue],[122,122,join?R:blue]]);
        t('Centro'+J,{place:5,join},{},[[87,200,0],[93,200,R],[107,200,R],[113,200,blue],[join?90:92,join?90:92,join?0:R],[111,111,join?R:blue]]);
        t('Fuera'+J,{place:6,join},{},[[77,200,0],[83,200,R],[97,200,R],[103,200,blue],[82,82,join?0:R]]);
        t('Foto entera, Dentro'+J,{place:4,join},{full:1},[[2,200,R],[17,200,R],[23,200,blue],[1,1,R],[21,21,join?R:blue]]);
        const K=[0,255,0,255];
        t('Filete, Dentro'+J,{place:4,join,line:6,lc:'#00ff00'},{},[[110,200,R],[123,200,K],[130,200,blue]]);
        t('Filete, Fuera'+J,{place:6,join,line:6,lc:'#00ff00'},{},[[85,200,R],[97,200,K],[105,200,blue]]);}
      const th=t('Redondeadas en una forma angosta: no la tapa',{place:4,join:1,w:80},{},[[200,200,blue],[150,200,R]]);
      const z=run({place:4,w:0},{});ok('Grosor 0: no dibuja nada',near(z.at(101,200),blue)&&z.at(98,200)[3]===0,z.at(101,200));
      /* degradado enchufado: el color sigue la posición en la mesa */
      const g=run({place:6,w:20},{fill:1});ok('Degradado conectado: rojo a la izquierda, verde a la derecha',g.at(90,200)[0]>g.at(90,200)[1]&&g.at(310,200)[1]>g.at(310,200)[0]&&near(g.at(200,200),blue),[g.at(90,200),g.at(310,200)].join(' | '));
      const ga=run({place:6,w:20},{fill:1,grad:{a1:0,a2:0}});ok('Degradado con opacidad 0: borde transparente',ga.at(90,200)[3]===0,ga.at(90,200));
      const gl0=run({place:2,w:20},{fill:1});ok('También en un Borde de antes',gl0.at(90,200)[0]>gl0.at(90,200)[1]&&gl0.at(310,200)[1]>gl0.at(310,200)[0],gl0.at(90,200));
      /* conectar y desconectar */
      __taller.loadGraph(graph({place:4,c1:'#123456'}));const u=ty=>G.nodes.find(n=>n.type===ty).uid,B=byId(u('border')),es=()=>G.edges.filter(e=>e.to===B.uid&&e.port!=='in').map(e=>e.port).join();
      ok('conectar Degradado al punto de color',connect(u('gradient'),B.uid,'p:c1')&&es()==='fill',es());
      const ey=addNode('eyedrop',0,500,{c0:'#abcdef'});ok('un Cuentagotas lo reemplaza',connect(ey.uid,B.uid,'fill',0)&&es()==='p:c1'&&B.params.c1==='#abcdef',es()+' '+B.params.c1);
      ok('y el Degradado reemplaza al Cuentagotas y devuelve el color',connect(u('gradient'),B.uid,'p:c1')&&es()==='fill'&&B.params.c1==='#123456',es()+' '+B.params.c1);
      const f=addNode('cmix',0,700);const col=NT.cmix.params.find(q=>q.t==='c');ok('en Mezclar colores (necesita colores sueltos) el Degradado no entra',!connect(u('gradient'),f.uid,'p:'+col.k),col.k);
      const sv=JSON.parse(JSON.stringify(serialize()));__taller.loadGraph(sv);ok('guardar y abrir conserva el cable',G.edges.some(e=>e.port==='fill'),G.edges.map(e=>e.port).join());
      /* lista de Posición */
      const opts=()=>[...document.querySelector(`.node[data-uid="${u('border')}"]`).querySelectorAll('select')][0];
      ok('la lista muestra solo Dentro, Centro y Fuera',[...opts().options].map(o=>o.text).join()==='Dentro,Centro,Fuera',[...opts().options].map(o=>o.text).join());
      __taller.loadGraph(graph({place:1,type:2,radius:30}));let s=opts();ok('un Borde de antes muestra su modo',s.selectedOptions[0].text.startsWith('Anterior')&&s.options.length===4,[...s.options].map(o=>o.text).join());
      s.value='6';s.onchange();const q=byId(u('border')).params;ok('al elegir uno nuevo se limpia lo viejo',q.place===6&&q.type===1&&q.join===1&&opts().options.length===3,JSON.stringify(q));
      __taller.loadGraph(graph({w:10}));ok('receta vieja sin Ubicación: sigue en Automático',byId(u('border')).params.place===3,byId(u('border')).params.place);
      return out;})).forEach(say);
    /* arrastre real: de la salida del Degradado a la fila de color */
    await p.evaluate(()=>{__taller.loadGraph(graph({place:6}));view.x=20;view.y=60;view.z=.8;applyView();drawWires();});await p.waitForTimeout(900);
    const box=s=>p.evaluate(s=>{const u=G.nodes.find(n=>n.type===s[0]).uid,r=document.querySelector(`.node[data-uid="${u}"] ${s[1]}`).getBoundingClientRect();return[r.left+r.width/2,r.top+r.height/2];},s);
    const a=await box(['gradient','.pout .dot']),c=await box(['border','.colimg label']);await p.mouse.move(...a);await p.mouse.down();await p.mouse.move((a[0]+c[0])/2,(a[1]+c[1])/2,{steps:4});await p.mouse.move(...c,{steps:4});await p.mouse.up();
    const w=await p.evaluate(()=>({e:G.edges.map(e=>e.port).join(),wires:document.querySelectorAll('.wire').length,t:document.querySelector('.cimg')?.textContent}));say({name:'arrastrar el Degradado sobre la fila de color lo conecta',pass:/fill/.test(w.e)&&w.wires===5&&w.t==='Degradado',info:JSON.stringify(w)});
    if(process.env.SHOT){await p.waitForTimeout(1500);await p.screenshot({path:process.env.SHOT});}
    if(process.env.BASE){const old=await open(process.env.BASE);const f=()=>{const r={};const h=px=>{let v=0;for(const x of px)v=(Math.imul(v,31)+x)|0;return v;};
        for(const place of [0,1,2,3])for(const type of [0,1,2])for(const full of [0,1])for(const [radius,line] of [[0,0],[40,6]])r[[place,type,full,radius]]=h(run({place,type,radius,line,w:24,angle:30,c1:'#f18700',c2:'#2040c0'},{full}).px);r.sin=h(run({w:12}).px);return r;};
      const A=await old.evaluate(f),N=await p.evaluate(f),bad=Object.keys(A).filter(k=>A[k]!==N[k]);say({name:`${Object.keys(A).length} Bordes de antes, idénticos a la versión anterior`,pass:!bad.length,info:bad.join(' ')||'todos'});}
  }finally{if(b)await b.close();srvs.forEach(s=>s.close());}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
