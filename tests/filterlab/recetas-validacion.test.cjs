// Pruebas de regresión de G02/G03 de la auditoría de filterLab: validar las recetas antes de tocar la mesa.
// Uso: node tests/filterlab/recetas-validacion.test.cjs   (necesita Node 18+, git y Playwright con Chromium)
// Sirve netlify/ en un puerto local y abre /filter/ con WebGL2 por software (SwiftShader). También abre una copia con el
// filter/index.html de origin/main para comprobar que las recetas buenas (grafos de ejemplo y presets) se abren igual que antes:
// misma mesa (serialize) y mismos píxeles.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{execSync}=require('node:child_process');
const {chromium}=require('playwright');
const REPO=path.resolve(__dirname,'../..'),ROOT=path.join(REPO,'netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
function serve(root,indexFile){return new Promise(res=>{const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';
  let f=path.join(root,path.normalize(u));if(indexFile&&path.normalize(u)===path.normalize('/filter/index.html'))f=indexFile;
  if(!f.startsWith(root)&&f!==indexFile||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});
  srv.listen(0,'127.0.0.1',()=>res(srv));});}

/* ---------- En las dos versiones: las recetas buenas se abren igual ---------- */
function goodSet(){const T=window.__taller,out=[];
  const hash=b=>{let h=2166136261>>>0;for(let i=0;i<b.length;i++){h^=b[i];h=Math.imul(h,16777619)>>>0;}return h.toString(16);};
  const all=[...BUILTIN_G.map(p=>['ejemplo: '+p.n,p.g]),...PRESETS.flatMap(s=>s.items.map(p=>['preset: '+p.n,p.g]))];
  for(const [name,g] of all){const before=JSON.stringify(g);T.loadGraph(g);const gs=T.serialize();gs.nodes.forEach(n=>{if(n.type==='output'&&n.params&&n.params.col===0)delete n.params.col;if(n.type==='t_clouds'&&n.params&&n.params.mode===0)delete n.params.mode;});/* Color de la Salida en RGB y Forma Suave de Nubes (valores por defecto): versiones anteriores no los tienen */
    {const u0=Math.min(...gs.nodes.map(n=>n.uid));gs.nodes.forEach(n=>{n.uid-=u0;});gs.edges.forEach(e=>{e.from-=u0;e.to-=u0;});}/* los uid siguen de largo entre una receta y otra: se comparan desde 0 */
    const ser=JSON.stringify(gs);
    const o=G.nodes.find(n=>n.type==='output');let px='';
    if(o){const d=docSize(),W=160,H=Math.max(1,Math.round(d.h*W/d.w));const {res,memo}=evaluate(o.uid,W,H,false);const b=new Uint8Array(W*H*4);readPx(res,0,0,W,H,b);releaseAll(memo);px=hash(b);}
    out.push({name,ser,px,mutated:JSON.stringify(g)!==before});}
  return out;}

/* ---------- Pruebas de la rama ---------- */
async function suite(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});const T=window.__taller;
  const toasts=[];const ot=window.toast;window.toast=m=>{toasts.push(String(m));};
  const lastToast=()=>toasts[toasts.length-1]||'';
  const mesa=()=>JSON.stringify({s:T.serialize(),hl:hist.length,hi});
  const render=()=>{const o=G.nodes.find(n=>n.type==='output');const {res,memo}=evaluate(o.uid,64,64,false);const b=new Uint8Array(64*64*4);readPx(res,0,0,64,64,b);releaseAll(memo);return b;};
  const flush=()=>new Promise(r=>setTimeout(r,20));
  const base={nodes:[{uid:1,type:'image',x:0,y:0,params:{}},{uid:2,type:'gblur',x:250,y:0,params:{}},{uid:3,type:'output',x:500,y:0,params:{}}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]};
  const G0=JSON.parse(JSON.stringify(base));
  const fresh=()=>{T.loadGraph(G0);pushHistory();};
  const count=(t)=>G.nodes.filter(n=>n.type===t).length;
  try{
  /* ===== Fallas: la mesa queda intacta ===== */
  const fatal=[['no es un objeto',null],['texto','hola'],['sin nodos',{edges:[]}],['nodos no es lista',{nodes:{a:1}}],['cables no es lista',{nodes:[{uid:1,type:'gblur'}],edges:'x'}],
    ['uid repetido',{nodes:[{uid:1,type:'gblur'},{uid:1,type:'gray'}],edges:[]}],['uid no numérico',{nodes:[{uid:'a',type:'gblur'}],edges:[]}],
    ['ningún tipo conocido',{nodes:[{uid:1,type:'noexiste'},{uid:2,type:'__proto__'},{uid:3,type:'toString'},{uid:4,type:'_cmp'}],edges:[]}],
    ['demasiados nodos',{nodes:Array.from({length:GRAPH_MAX.nodes+1},(_,i)=>({uid:i+1,type:'gray'})),edges:[]}]];
  for(const [nm,g] of fatal){fresh();const m0=mesa();const r=T.loadGraph(g);await flush();
    ok(`falla (${nm}): loadGraph da false y la mesa (y el historial) quedan igual`,r===false&&mesa()===m0,lastToast());}
  ok('el aviso dice que la mesa quedó como estaba',/quedó como estaba/.test(lastToast()),lastToast());
  /* Un error inesperado después de validar también deja la mesa como estaba */
  {fresh();const m0=mesa();const oa=window.addNode;let k=0;window.addNode=function(){if(++k===2)throw new Error('falla simulada');return oa.apply(this,arguments);};
    let r;try{r=T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'gray'},{uid:3,type:'output'}],edges:[]});}finally{window.addNode=oa;}
    ok('error a mitad de la carga: vuelve a la mesa anterior',r===false&&mesa()===m0);}
  /* Importar un archivo malo no suelta el proyecto abierto */
  {fresh();const m0=mesa();let det=0;const C=window.EzCloud;const od=C&&C.detach;if(C)C.detach=()=>{det++;};
    try{await importFiles([new File([JSON.stringify({nodes:[{uid:1,type:'gblur'},{uid:1,type:'gray'}]})],'malo.json',{type:'application/json'})]);}finally{if(C)C.detach=od;}
    ok('importar un .json inválido: no suelta el proyecto abierto y la mesa queda igual',det===0&&mesa()===m0,lastToast());
    const good=JSON.stringify({nodes:[{uid:1,type:'image'},{uid:2,type:'gray'},{uid:3,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]});
    let loadedAtDetach=null;if(C)C.detach=()=>{det++;loadedAtDetach=count('gray')===1;};try{await importFiles([new File([good],'bueno.json',{type:'application/json'})]);}finally{if(C)C.detach=od;}
    ok('importar uno bueno sí lo abre',count('gray')===1&&(!C||det===1));
    ok('…y suelta el proyecto abierto recién después de que loadGraph terminó bien',!C||loadedAtDetach===true);
    /* loadGraph que falla aunque la receta pase la lectura del archivo: tampoco suelta el proyecto */
    fresh();const m1=mesa();det=0;const ol=window.loadGraph;window.loadGraph=()=>false;if(C)C.detach=()=>{det++;};
    try{await importFiles([new File([good],'bueno.json',{type:'application/json'})]);}finally{if(C)C.detach=od;window.loadGraph=ol;}
    ok('si loadGraph falla, no se llama a EzCloud.detach',det===0&&mesa()===m1);}
  /* Lo que llega de otra herramienta o de Mis proyectos */
  {fresh();const m0=mesa();const r=await receiveRecipe({recipe:{filterlab:{graph:{nodes:'x'}}}});
    ok('receta de otra herramienta inválida: receiveRecipe da false y la mesa queda igual',r===false&&mesa()===m0);}
  /* ===== Mis proyectos: abrir un proyecto de filterLab exige un grafo válido ===== */
  if(window.EzCloud&&EzCloud.add&&EzCloud.openRow){
    const rec=g=>EzLab.recipe({filterlab:{graph:g}});
    const good={nodes:[{uid:1,type:'image'},{uid:2,type:'gray'},{uid:3,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]};
    const A=await EzCloud.add({name:'A',kind:'filter',recipe:rec(good)});await EzCloud.openRow(A.id);await flush();
    ok('Mis proyectos: abrir uno bueno funciona',(await EzCloud.currentRow()||{}).id===A.id&&count('gray')===1);
    const cases=[['sin grafo (null)',{format:'ezlab.recipe',v:1,filterlab:{graph:null}}],['sin filterlab',{format:'ezlab.recipe',v:1}],['grafo que no es objeto',{format:'ezlab.recipe',v:1,filterlab:{graph:'x'}}],
      ['grafo inválido (uid repetido)',rec({nodes:[{uid:1,type:'gray'},{uid:1,type:'gray'}],edges:[]})],['ningún nodo conocido',rec({nodes:[{uid:1,type:'noexiste'}],edges:[]})]];
    /* Mis proyectos avisa con el toast de la página (no con el reemplazo de esta prueba): se lee del cartel */
    const shown=()=>document.querySelector('#toast').textContent;
    for(const [nm,r] of cases){const row=await EzCloud.add({name:'B '+nm,kind:'filter',recipe:r});const m0=JSON.stringify(T.serialize());let err=null;
      document.querySelector('#toast').textContent='';try{await EzCloud.openRow(row.id);}catch(e){err=e;}await flush();
      ok(`Mis proyectos, ${nm}: avisa, sigue abierto el proyecto anterior y la mesa igual`,/B .*(no tiene un grafo|no se pudo abrir)/.test(shown())&&(await EzCloud.currentRow()||{}).id===A.id&&JSON.stringify(T.serialize())===m0,err||shown());}
    /* Falla después de cargar el grafo (p. ej. el diseño de ezPatterns no se puede generar): la mesa vuelve atrás */
    {const row=await EzCloud.add({name:'C con ezPatterns',kind:'filter',recipe:Object.assign(rec({nodes:[{uid:1,type:'image'},{uid:2,type:'invert'},{uid:3,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]}),{ezpatterns:{x:1}})});
      const m0=JSON.stringify(T.serialize()),h0=hist.length;const oe=EzLab.ezpatterns;EzLab.ezpatterns=async()=>{throw new Error('falla simulada');};
      try{await EzCloud.openRow(row.id);}finally{EzLab.ezpatterns=oe;}await flush();
      ok('Mis proyectos, falla a mitad de abrir: la mesa y el historial vuelven a como estaban y sigue abierto el anterior',(await EzCloud.currentRow()||{}).id===A.id&&JSON.stringify(T.serialize())===m0&&hist.length===h0&&/no se pudo abrir/.test(document.querySelector('#toast').textContent),document.querySelector('#toast').textContent);}
    /* Apertura que falla después de 2 s (más que la espera de la limpieza de memoria, 1,5 s): las imágenes originales siguen andando */
    {const sm=document.createElement('canvas');sm.width=sm.height=64;const x=sm.getContext('2d');const gr=x.createLinearGradient(0,0,64,64);gr.addColorStop(0,'#e04020');gr.addColorStop(1,'#2040e0');x.fillStyle=gr;x.fillRect(0,0,64,64);
      const im=G.nodes.find(n=>n.type==='image');const orig=makeSourceTex(sm);orig.name='original';const old=images.get(im.uid);images.set(im.uid,orig);freeImageIfUnused(old);
      const px0=render();const m0=JSON.stringify(T.serialize()),runs0=assetGC.runs;
      /* sin nodo Imagen: así la imagen original no pasa al grafo nuevo y solo la retiene la mesa guardada */
      const row=await EzCloud.add({name:'D lenta',kind:'filter',recipe:Object.assign(rec({nodes:[{uid:1,type:'canvas',params:{w:64,h:64}},{uid:2,type:'output'}],edges:[{from:1,to:2,port:'in'}]}),{ezpatterns:{x:1}})});
      let during=null;const oe=EzLab.ezpatterns;EzLab.ezpatterns=async()=>{await new Promise(r=>setTimeout(r,2600));during={held:assetHolds.length,runs:assetGC.runs,tex:gl.isTexture(orig.tex)};throw new Error('falla simulada lenta');};
      try{await EzCloud.openRow(row.id);}finally{EzLab.ezpatterns=oe;}
      ok('apertura lenta que falla: mientras dura, la limpieza no corre y la textura original sigue viva',during&&during.held===1&&during.runs===runs0&&during.tex,JSON.stringify(during));
      const px1=render();let same=px0.length===px1.length;for(let i=0;same&&i<px0.length;i++)if(px0[i]!==px1[i])same=false;
      ok('…al fallar, la mesa vuelve y la imagen original se dibuja igual que antes',JSON.stringify(T.serialize())===m0&&images.get(im.uid)===orig&&gl.isTexture(orig.tex)&&same);
      ok('…y no queda nada retenido',assetHolds.length===0);
      await new Promise(r=>setTimeout(r,2000));const live=new Set(G.nodes.map(n=>n.uid)),inH=new Set();hist.forEach(h=>histUids(h).forEach(u=>inH.add(u)));
      ok('…la limpieza vuelve a correr y saca lo que dejó la apertura fallida',assetGC.runs>runs0&&[...images.keys()].every(u=>live.has(u)||inH.has(u))&&gl.isTexture(orig.tex),`corridas ${runs0}→${assetGC.runs}`);
      /* Apertura lenta que sale bien: al terminar, se libera lo del proyecto anterior que ya nadie usa */
      const ok2=await EzCloud.add({name:'E lenta buena',kind:'filter',recipe:rec({nodes:[{uid:1,type:'image'},{uid:2,type:'invert'},{uid:3,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'}]})});
      const or=window.receiveRecipe;window.receiveRecipe=async inc=>{const r=await or(inc);await new Promise(q=>setTimeout(q,2600));return r;};
      let mid=null;setTimeout(()=>{mid={held:assetHolds.length,tex:gl.isTexture(orig.tex)};},2000);
      try{await EzCloud.openRow(ok2.id);}finally{window.receiveRecipe=or;}
      ok('apertura lenta que sale bien: retenido durante la operación y suelto al terminar',mid&&mid.held===1&&mid.tex&&assetHolds.length===0&&(await EzCloud.currentRow()||{}).id===ok2.id,JSON.stringify(mid));
      await new Promise(r=>setTimeout(r,2000));
      ok('…después se limpian las entradas del proyecto anterior',[...images.keys()].every(u=>G.nodes.some(n=>n.uid===u)||hist.some(h=>histUids(h).has(u))));}
    EzCloud.detach();}
  else ok('Mis proyectos disponible en la página de prueba',false);
  /* ===== Ciclos ===== */
  {const g={nodes:[{uid:1,type:'image'},{uid:2,type:'gblur'},{uid:3,type:'gray'},{uid:4,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:2,port:'in'},{from:3,to:4,port:'in'}]};
    ok('ciclo entre dos filtros: se abre',T.loadGraph(g)===true);await flush();
    ok('…se quita el cable que lo cierra (y el que pisa una entrada ocupada)',G.edges.length===3&&!tpHasCycle()&&!G.edges.some(e=>reaches(e.to,e.from)),JSON.stringify(G.edges));
    ok('…y avisa',/ciclo|inválido/.test(lastToast()),lastToast());
    let err=null;try{render();renderPreview();}catch(e){err=e;}ok('…y se dibuja sin errores',!err,err);}
  {const g={nodes:[{uid:1,type:'start',params:{}},{uid:2,type:'gblur'},{uid:3,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:1,port:'in'},{from:2,to:3,port:'in'}]};
    let err=null;try{ok('ciclo con Inicio (antes daba RangeError): se abre',T.loadGraph(g)===true);render();renderPreview();docSize();}catch(e){err=e;}
    ok('…sin RangeError y sin el cable del ciclo',!err&&!G.edges.some(e=>byId(e.to).type==='start'),err);
    await flush();ok('…y avisa que quitó un cable que cerraba un ciclo',/ciclo/.test(lastToast()),lastToast());}
  {const g={nodes:[{uid:1,type:'image'},{uid:2,type:'tpsend',params:{name:'X'}},{uid:3,type:'tprecv',params:{name:'X'}},{uid:4,type:'gray'},{uid:5,type:'output'}],
      edges:[{from:3,to:4,port:'in'},{from:4,to:2,port:'in'},{from:4,to:5,port:'in'}]};
    T.loadGraph(g);ok('ciclo por Enviar / Recibir (cable invisible): se corta',!tpHasCycle(),JSON.stringify(G.edges));}
  {const g={nodes:[{uid:1,type:'num',params:{v:2}},{uid:2,type:'calc',params:{}},{uid:3,type:'calc',params:{}},{uid:4,type:'output'}],
      edges:[{from:2,to:3,port:'p:a',slot:0},{from:3,to:2,port:'p:a',slot:0}]};
    const hasCalc=!!NT.calc;if(hasCalc){T.loadGraph(g);ok('ciclo de valores (Operación ↔ Operación): se corta',G.edges.length===1);}}
  /* ===== Conexiones inválidas ===== */
  {const g={nodes:[{uid:1,type:'image'},{uid:2,type:'gblur'},{uid:3,type:'output'},{uid:4,type:'eyedrop'},{uid:5,type:'num',params:{v:3}}],
      edges:[{from:1,to:2,port:'in'},{from:1,to:2,port:'in'},{from:2,to:3,port:'nada'},{from:2,to:2,port:'in'},{from:9,to:3,port:'in'},{from:2,to:3,port:'in'},{from:1,to:3,port:'in'},
        {from:4,to:2,port:'in'},{from:5,to:3,port:'in'},{from:4,to:2,port:'p:rad',slot:0},{from:5,to:2,port:'p:noexiste',slot:0},{from:1,to:2,port:'p:rad',slot:0},'x',null,{from:2,to:3}]};
    T.loadGraph(g);const E=G.edges.map(e=>byId(e.from).type+'→'+byId(e.to).type+':'+e.port).sort();
    ok('cables inválidos: queda uno por entrada, sin repetidos, sin puertos ni nodos que no existen, sin colores/valores a entradas de imagen',
      JSON.stringify(E)===JSON.stringify(['gblur→output:in','image→gblur:in']),E.join(', '));
    const g2={nodes:[{uid:1,type:'image'},{uid:2,type:'adjust'},{uid:3,type:'output'},{uid:4,type:'cmix'},{uid:5,type:'num',params:{v:1.2}},{uid:6,type:'duotone'}],
      edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:4,to:2,port:'p:con',slot:0},{from:5,to:6,port:'p:c1',slot:0},{from:5,to:2,port:'p:con',slot:0},{from:4,to:6,port:'p:c1',slot:0}]};
    if(NT.cmix&&NT.adjust&&NT.duotone){T.loadGraph(g2);const P=G.edges.filter(e=>String(e.port).startsWith('p:')).map(e=>byId(e.from).type+'→'+byId(e.to).type+':'+e.port).sort();
      ok('cables de valor: número solo a parámetros numéricos y color solo a colores',JSON.stringify(P)===JSON.stringify(['cmix→duotone:p:c1','num→adjust:p:con']),P.join(', '));}
    T.loadGraph({nodes:[{uid:1,type:'image'},{uid:2,type:'eachin'},{uid:3,type:'eachout'},{uid:4,type:'output'},{uid:5,type:'gray'}],
      edges:[{from:1,to:2,port:'e0'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in',os:0},{from:1,to:5,port:'in',os:3}]});
    ok('os solo en salidas de Para cada —Fin',G.edges.some(e=>e.os===0)&&!G.edges.some(e=>byId(e.from).type==='image'&&e.os!=null));}
  /* ===== Tipos desconocidos ===== */
  {const g={nodes:[{uid:1,type:'image'},{uid:2,type:'noexiste'},{uid:3,type:'constructor'},{uid:4,type:'hasOwnProperty'},{uid:5,type:'_pinl'},{uid:6,type:'gray'},{uid:7,type:'output'}],
      edges:[{from:1,to:2,port:'in'},{from:2,to:6,port:'in'},{from:1,to:6,port:'in'},{from:6,to:7,port:'in'}]};
    let err=null,r;try{r=T.loadGraph(g);await flush();}catch(e){err=e;}
    ok('tipos desconocidos o heredados (constructor, hasOwnProperty, _pinl): se saltean sin excepción',r===true&&!err&&G.nodes.length===3&&count('gray')===1,err||G.nodes.map(n=>n.type).join(','));
    ok('…sus cables se quitan y el resto queda conectado',G.edges.length===2,JSON.stringify(G.edges));
    ok('…y avisa cuáles',/noexiste/.test(lastToast())&&/constructor/.test(lastToast()),lastToast());}
  /* ===== Parámetros fuera de rango ===== */
  {const long='a'.repeat(GRAPH_MAX.text+500);
    const g=JSON.parse(`{"nodes":[{"uid":1,"type":"canvas","params":{"w":100000,"h":-5,"bg":"red","fit":9999,"__proto__":{"polluted":1}}},
      {"uid":2,"type":"text","params":{"text":${JSON.stringify(long)},"size":"abc","italic":"yes","color":"#12345","x":null,"align":-3}},
      {"uid":3,"type":"gblur","x":"NaN","y":1e300,"params":{"rad":"12"}},{"uid":4,"type":"output"}],"edges":[{"from":1,"to":4,"port":"in"}]}`);
    T.loadGraph(g);await flush();const c=G.nodes.find(n=>n.type==='canvas'),t=G.nodes.find(n=>n.type==='text'),b=G.nodes.find(n=>n.type==='gblur');
    const pW=NT.canvas.params.find(p=>p.k==='w');
    ok('Recortar 100000² importado queda en el máximo de la interfaz',c.params.w===pW.max&&c.params.h===NT.canvas.params.find(p=>p.k==='h').min,`${c.params.w}×${c.params.h}`);
    ok('color inválido → el de siempre del ajuste',c.params.bg===NT.canvas.params.find(p=>p.k==='bg').d&&t.params.color===NT.text.params.find(p=>p.k==='color').d);
    ok('opción fuera de la lista → la última / la primera',c.params.fit===NT.canvas.params.find(p=>p.k==='fit').opts.length-1&&t.params.align===0);
    {const pf=NT.canvas.params.find(p=>p.k==='fit'),pa=NT.canvas.params.find(p=>p.k==='anchor'),pn=NT.gradmap.params.find(p=>p.k==='n');
      T.loadGraph({nodes:[{uid:1,type:'canvas',params:{fit:pf.opts.length,anchor:pa.opts.length+3}},{uid:2,type:'gradmap',params:{n:5}},{uid:3,type:'gradmap',params:{n:6}},{uid:4,type:'output'}],edges:[]});
      const cv=G.nodes.find(n=>n.type==='canvas'),gm=G.nodes.filter(n=>n.type==='gradmap');
      ok('listas: un índice apenas pasado de la lista va a la última opción real',cv.params.fit===pf.opts.length-1&&cv.params.anchor===pa.opts.length-1,`${cv.params.fit} / ${cv.params.anchor}`);
      ok('excepción de presets viejos: Mapa de degradado › Colores acepta hasta 5 (Plasma, Curvas de nivel) y no más',pn.opts.length===4&&gm[0].params.n===5&&gm[1].params.n===5,`${gm[0].params.n} / ${gm[1].params.n}`);}
    ok('número que no es número → el valor por defecto',t.params.size===NT.text.params.find(p=>p.k==='size').d&&t.params.x===NT.text.params.find(p=>p.k==='x').d);
    ok('casilla con otro valor → 0 / 1',t.params.italic===1);
    ok('texto larguísimo → recortado',t.params.text.length===GRAPH_MAX.text);
    ok('número escrito como texto y dentro del rango: se respeta (recetas viejas)',b.params.rad==='12');
    T.loadGraph({nodes:[{uid:1,type:'gblur',params:{rad:1e300,_mix:-9e9}},{uid:2,type:'loopin',params:{n:1e9}},{uid:3,type:'output'}],edges:[]});
    const gb=G.nodes.find(n=>n.type==='gblur'),pr=NT.gblur.params.find(p=>p.k==='rad'),li=G.nodes.find(n=>n.type==='loopin');
    ok('deslizador absurdo (1e300): queda en la franja de 4 recorridos sobre el tope',gb.params.rad===pr.max+4*(pr.max-pr.min)&&isFinite(gb.params._mix),`${gb.params.rad} / ${gb.params._mix}`);
    ok('vueltas de un bucle (entero): al tope exacto de la interfaz',li.params.n===REP_MAX,li.params.n);
    ok('posición rara del nodo → finita',isFinite(b.x)&&isFinite(b.y)&&Math.abs(b.y)<=1e6);
    ok('"__proto__" en los ajustes no cambia el prototipo de nada',!({}).polluted&&!c.params.polluted&&Object.getPrototypeOf(c.params)===Object.prototype);
    ok('avisa cuántos ajustes acotó',/acot.*fuera de rango/.test(lastToast()),lastToast());
    const d=docSize();ok('el tamaño de la mesa queda dentro de lo que permite la interfaz',d.w<=pW.max&&d.h<=pW.max,`${d.w}×${d.h}`);}
  /* ===== Compatibilidad con recetas viejas ===== */
  {const old={nodes:[{uid:1,type:'image',params:{}},{uid:2,type:'expand',params:{mode:0,amt:12}},{uid:3,type:'paint',params:{mode:0}},{uid:4,type:'output'}],
      edges:[{from:1,to:2,port:'in'},{from:2,to:3,port:'in'},{from:3,to:4,port:'in'}]};const before=JSON.stringify(old);
    ok('receta vieja (Expandir en px, Pintura): se abre',T.loadGraph(old)===true);await flush();
    const ex=G.nodes.find(n=>n.type==='expand');ok('…Expandir sigue en px (rel = 0) y la Pintura se quita dejando pasar el fondo',ex&&ex.params.rel===0&&count('paint')===0&&G.edges.some(e=>e.from===ex.uid&&byId(e.to).type==='output'));
    ok('…y la receta original no se modificó',JSON.stringify(old)===before);
    T.loadGraph({nodes:[{type:'image'},{type:'output'}],edges:[]});ok('nodos sin uid (recetas a mano): reciben uno',G.nodes.length===2);}
  /* ===== Miniaturas de recetas rotas ===== */
  {let err=null,r;try{r=makeThumb({nodes:[{uid:1,type:'gblur'},{uid:2,type:'gray'},{uid:3,type:'output'}],edges:[{from:1,to:2,port:'in'},{from:2,to:1,port:'in'},{from:2,to:3,port:'in'}]},[]);}catch(e){err=e;}
    ok('miniatura de una receta con ciclo: no rompe',!err&&r&&'url' in r,err);}
  /* ===== Costo ===== */
  {const big=chainGraph(Array.from({length:300},(_,i)=>[['gray','gblur','adjust'][i%3]]));const s=performance.now();for(let i=0;i<10;i++)validateGraph(big);const t=(performance.now()-s)/10;
    ok('validar una receta de 300 nodos es rápido',t<30,`${t.toFixed(2)} ms`);}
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
    if(srvOld){const O=await open(srvOld.address().port);const a=await O.p.evaluate(goodSet),c=await N.p.evaluate(goodSet);let ds=0,dp=0,mu=0;
      const byN=new Map(c.map(x=>[x.name,x]));/* por nombre: los presets nuevos no corren a los demás */
      a.forEach(r=>{const x=byN.get(r.name);if(!x||x.ser!==r.ser){ds++;console.log(`FALLA misma mesa que main: ${r.name}`);}if(!x||x.px!==r.px){dp++;console.log(`FALLA mismos píxeles que main: ${r.name}`);}if(x&&x.mutated)mu++;});
      console.log(`${ds?'FALLA':'ok  '} recetas buenas (${a.length} grafos de ejemplo y presets): misma mesa que main${ds?` (${ds} distintas)`:''}`);
      console.log(`${dp?'FALLA':'ok  '} recetas buenas: mismos píxeles que main${dp?` (${dp} distintos)`:''}`);
      console.log(`${mu?'FALLA':'ok  '} abrir una receta no la modifica${mu?` (${mu} modificadas)`:''}`);
      failed+=(ds?1:0)+(dp?1:0)+(mu?1:0);}
    const nb=await N.p.evaluate(()=>{const all=[...BUILTIN_G.map(p=>p.g),...PRESETS.flatMap(s=>s.items.map(p=>p.g))];return all.filter(g=>validateGraph(g).notes.length).length;});
    console.log(`${nb?'FALLA':'ok  '} ninguna receta buena necesita arreglos${nb?` (${nb})`:''}`);if(nb)failed++;
    const res=await N.p.evaluate(suite);
    for(const r of res){console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info.slice(0,240)})`:''}`);if(!r.pass)failed++;}
    if(N.errs.length){console.log('Errores de la página:',N.errs);failed++;}
    console.log(`\n${failed?'Hubo '+failed+' fallas':'Todo pasó'} (${res.length+(srvOld?4:1)} pruebas)`);}
  finally{await b.close();srvNew.close();if(srvOld)srvOld.close();fs.rmSync(tmp,{recursive:true,force:true});}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
