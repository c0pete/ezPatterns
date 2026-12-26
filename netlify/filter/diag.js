/* filterLab — Panel de diagnóstico de rendimiento (opt-in).
 *
 * Desactivado por defecto: al cargar solo agrega un botón y un atajo. Mientras está apagado no envuelve
 * ninguna función ni método de WebGL, así que el costo es cero. Al encenderlo envuelve, desde afuera y sin
 * cambiar su código, funciones globales del editor (evaluate, runNode, renderPreview, renderThumbs, drawWires…)
 * y algunos métodos del contexto WebGL2 (drawArrays, readPixels, texImage2D…). Al apagarlo restaura los originales.
 *
 * Nunca llama a gl.finish() ni a gl.getError(): los tiempos de GPU salen de EXT_disjoint_timer_query_webgl2
 * (consultas asíncronas que se leen frames después), solo si el navegador la ofrece.
 *
 * Activar: botón del medidor en la barra de la vista previa, Ctrl+Shift+D, o abrir /filter/?diag.
 */
(function(){
"use strict";
if(/[?&]engine\b/.test(location.search))return;          /* el motor oculto de otras apps no lleva panel */
if(typeof gl==='undefined'||!gl)return;

const VERSION=1;
const now=()=>performance.now();
const W=window;

/* ---------- Agregados ---------- */
const RING=240;
function agg(){return{n:0,sum:0,max:0,last:0,ring:new Float64Array(RING),ri:0};}
function add(a,v){a.n++;a.sum+=v;a.last=v;if(v>a.max)a.max=v;a.ring[a.ri]=v;a.ri=(a.ri+1)%RING;}
function pct(a,p){const k=Math.min(a.n,RING);if(!k)return 0;const s=Array.from(a.ring.subarray(0,k)).sort((x,y)=>x-y);return s[Math.min(k-1,Math.floor(p*(k-1)+.5))];}
function aggOut(a){return{n:a.n,total:+a.sum.toFixed(3),avg:a.n?+(a.sum/a.n).toFixed(3):0,last:+a.last.toFixed(3),max:+a.max.toFixed(3),p50:+pct(a,.5).toFixed(3),p95:+pct(a,.95).toFixed(3)};}

let S=null;
function freshStats(){return{
  since:Date.now(),t0:now(),
  graph:{cpu:agg(),byPhase:{preview:agg(),thumbs:agg(),export:agg(),otro:agg()},nodesRun:agg(),lastRun:0,lastNeed:0},
  preview:{cpu:agg(),latency:agg(),gpuPresent:agg(),gpuNodes:agg()},
  thumbs:{cpu:agg(),gpu:agg(),updated:agg()},
  nodes:new Map(),
  gl:{draws:0,drawsBy:{preview:0,thumbs:0,export:0,otro:0},reads:0,readBytes:0,readCpu:agg(),readsBy:{preview:0,thumbs:0,export:0,otro:0},
      texCreated:0,texDeleted:0,texUploadBytes:0,texLiveTracked:0,texPeakTracked:0},
  pool:{acquire:0,reused:0,created:0,trims:0,trimFreed:0},
  ui:{buildGraphDOM:agg(),drawWires:agg(),drawMinimap:agg(),layoutGroupFrames:agg(),hlWires:agg()},
  frames:{dt:agg(),over33:0,over50:0},
  longTasks:{n:0,total:0,max:0},
  gpuQueries:{issued:0,done:0,disjoint:0,dropped:0},
  panel:agg()
};}

/* ---------- Contexto actual: fase (vista previa, fichas, exportar) y nodo ---------- */
let phase='otro',curNode=null;

/* ---------- Consultas de tiempo de GPU (asíncronas, sin sincronizar) ---------- */
const tq=gl.getExtension('EXT_disjoint_timer_query_webgl2');
const qFree=[],qPend=[];let qActive=null;
const Q_MAX_PENDING=512;
function qBegin(sink){if(!tq||qActive||qPend.length>=Q_MAX_PENDING){if(tq&&!qActive&&qPend.length>=Q_MAX_PENDING)S.gpuQueries.dropped++;return null;}
  const q=qFree.pop()||gl.createQuery();gl.beginQuery(tq.TIME_ELAPSED_EXT,q);qActive={q,sink};S.gpuQueries.issued++;return qActive;}
function qEnd(h){if(!h||qActive!==h)return;gl.endQuery(tq.TIME_ELAPSED_EXT);qPend.push(h);qActive=null;}
function qPoll(){if(!tq||!qPend.length)return;
  const disjoint=gl.getParameter(tq.GPU_DISJOINT_EXT);
  let i=0;for(;i<qPend.length;i++){const h=qPend[i];
    if(!gl.getQueryParameter(h.q,gl.QUERY_RESULT_AVAILABLE))break;   /* en orden: si una no está, las siguientes tampoco */
    if(disjoint)S.gpuQueries.disjoint++;else{const ms=gl.getQueryParameter(h.q,gl.QUERY_RESULT)/1e6;S.gpuQueries.done++;try{h.sink(ms);}catch(_){}}
    qFree.push(h.q);}
  if(i)qPend.splice(0,i);}

/* ---------- Envolturas ---------- */
const saved=[];   /* [obj, nombre, original, propia] */
function wrapGlobal(name,mk){const o=W[name];if(typeof o!=='function')return;saved.push([W,name,o,true]);W[name]=mk(o);}
function wrapGL(name,mk){const o=gl[name];if(typeof o!=='function')return;saved.push([gl,name,o,Object.prototype.hasOwnProperty.call(gl,name)]);gl[name]=mk(o.bind(gl));}
function unwrapAll(){for(let i=saved.length-1;i>=0;i--){const [obj,name,o,own]=saved[i];if(obj===gl&&!own)delete gl[name];else obj[name]=o;}saved.length=0;}

function nodeRec(n){let r=S.nodes.get(n.uid);if(!r){const T=(typeof NT!=='undefined'&&NT[n.type])||{};r={uid:n.uid,type:n.type,name:T.name||n.type,runs:0,cpu:agg(),gpu:agg(),draws:0,reads:0,readBytes:0,phase:{preview:0,thumbs:0,export:0,otro:0}};S.nodes.set(n.uid,r);}return r;}

/* Para medir tamaños: bytes por texel de los formatos que usa la app */
const BPP=new Map();
function bppOf(ifmt){if(!BPP.size){[[gl.RGBA8,4],[gl.RGBA,4],[gl.RGB8,3],[gl.RGB,3],[gl.R8,1],[gl.RG8,2],[gl.LUMINANCE,1],[gl.ALPHA,1],[gl.LUMINANCE_ALPHA,2],
  [gl.RGBA16F,8],[gl.RGBA32F,16],[gl.R16F,2],[gl.R32F,4],[gl.RG16F,4],[gl.RG32F,8],[gl.SRGB8_ALPHA8,4]].forEach(([k,v])=>{if(k!=null)BPP.set(k,v);});}
  return BPP.get(ifmt)||4;}
const texBytes=new WeakMap();let boundUnit=0;const bound=[];

let evalDepth=0,runCount=0,lastSched=0;

function install(){
  /* --- WebGL: draw calls, lecturas GPU→CPU, texturas --- */
  wrapGL('drawArrays',f=>function(){S.gl.draws++;S.gl.drawsBy[phase]++;if(curNode)curNode.draws++;return f.apply(null,arguments);});
  wrapGL('drawElements',f=>function(){S.gl.draws++;S.gl.drawsBy[phase]++;if(curNode)curNode.draws++;return f.apply(null,arguments);});
  wrapGL('readPixels',f=>function(x,y,w,h,fmt,type){
    const b=w*h*4*(type===gl.FLOAT||type===gl.UNSIGNED_INT||type===gl.INT?4:type===gl.HALF_FLOAT?2:1);
    const t=now();const r=f.apply(null,arguments);const dt=now()-t;   /* readPixels ya es un punto de sincronización: solo se mide lo que tarda */
    S.gl.reads++;S.gl.readBytes+=b;S.gl.readsBy[phase]++;add(S.gl.readCpu,dt);if(curNode){curNode.reads++;curNode.readBytes+=b;}return r;});
  wrapGL('activeTexture',f=>function(u){boundUnit=u-gl.TEXTURE0;return f(u);});
  wrapGL('bindTexture',f=>function(tg,t){if(tg===gl.TEXTURE_2D)bound[boundUnit]=t;return f(tg,t);});
  wrapGL('createTexture',f=>function(){S.gl.texCreated++;return f();});
  wrapGL('deleteTexture',f=>function(t){if(t){S.gl.texDeleted++;const b=texBytes.get(t);if(b){S.gl.texLiveTracked-=b;texBytes.delete(t);}}return f(t);});
  const setBytes=(t,b)=>{if(!t)return;const o=texBytes.get(t)||0;texBytes.set(t,b);S.gl.texLiveTracked+=b-o;if(S.gl.texLiveTracked>S.gl.texPeakTracked)S.gl.texPeakTracked=S.gl.texLiveTracked;};
  wrapGL('texImage2D',f=>function(tg,lvl,ifmt){let w=0,h=0;
    if(arguments.length>=9){w=arguments[3];h=arguments[4];}else{const s=arguments[5];if(s){w=s.naturalWidth||s.videoWidth||s.width||0;h=s.naturalHeight||s.videoHeight||s.height||0;}}
    const r=f.apply(null,arguments);
    if(tg===gl.TEXTURE_2D&&lvl===0){const b=w*h*bppOf(ifmt);S.gl.texUploadBytes+=b;setBytes(bound[boundUnit],b);}
    return r;});
  wrapGL('texStorage2D',f=>function(tg,levels,ifmt,w,h){const r=f.apply(null,arguments);if(tg===gl.TEXTURE_2D)setBytes(bound[boundUnit],Math.round(w*h*bppOf(ifmt)*(levels>1?4/3:1)));return r;});
  wrapGL('generateMipmap',f=>function(tg){const r=f(tg);const t=bound[boundUnit];const b=t&&texBytes.get(t);if(b)setBytes(t,Math.round(b*4/3));return r;});

  /* --- Pool de texturas: reutilizadas vs creadas --- */
  wrapGlobal('acquire',f=>function(){const n0=pool.items.length;const it=f.apply(this,arguments);S.pool.acquire++;if(pool.items.length>n0)S.pool.created++;else S.pool.reused++;return it;});
  wrapGlobal('trimPool',f=>function(){const n0=pool.items.length;const r=f.apply(this,arguments);S.pool.trims++;S.pool.trimFreed+=n0-pool.items.length;return r;});

  /* --- Motor: tiempo total del grafo y por nodo (CPU = JS + envío de comandos) --- */
  wrapGlobal('evaluate',f=>function(){
    const outer=runCount;runCount=0;evalDepth++;
    const t=now();let r;try{r=f.apply(this,arguments);}finally{evalDepth--;}
    const dt=now()-t,ran=runCount;runCount=outer+ran;
    add(S.graph.cpu,dt);add(S.graph.byPhase[phase],dt);add(S.graph.nodesRun,ran);
    S.graph.lastRun=ran;S.graph.lastNeed=r&&r.memo?r.memo.size:0;
    return r;});
  wrapGlobal('runNode',f=>function(n){
    const rec=n&&n.uid>0?nodeRec(n):null;const prev=curNode;curNode=rec;runCount++;const ph=phase;
    const q=rec&&ph!=='thumbs'?qBegin(ms=>{add(rec.gpu,ms);if(ph==='preview')add(S.preview.gpuNodes,ms);}):null;
    const t=now();try{return f.apply(this,arguments);}finally{const dt=now()-t;qEnd(q);if(rec){rec.runs++;rec.phase[phase]++;add(rec.cpu,dt);}curNode=prev;}});
  wrapGlobal('present',f=>function(){const q=qBegin(ms=>add(S.preview.gpuPresent,ms));try{return f.apply(this,arguments);}finally{qEnd(q);}});

  /* --- Vista previa: pedido → resultado --- */
  wrapGlobal('scheduleRender',f=>function(){if(!lastSched)lastSched=now();return f.apply(this,arguments);});
  wrapGlobal('renderPreview',f=>function(){const pp=phase;phase='preview';const t=now();
    try{return f.apply(this,arguments);}finally{const e=now();add(S.preview.cpu,e-t);if(lastSched){add(S.preview.latency,e-lastSched);lastSched=0;}phase=pp;}});

  /* --- Miniaturas (una sola consulta de GPU para toda la tanda) --- */
  wrapGlobal('renderThumbs',f=>function(){const pp=phase;phase='thumbs';const r0=S.gl.readsBy.thumbs;const q=qBegin(ms=>add(S.thumbs.gpu,ms));const t=now();
    try{return f.apply(this,arguments);}finally{qEnd(q);add(S.thumbs.cpu,now()-t);add(S.thumbs.updated,S.gl.readsBy.thumbs-r0);phase=pp;}});

  /* --- Exportaciones (asíncronas: se marca la fase mientras corren) --- */
  ['renderFull','renderExport'].forEach(nm=>wrapGlobal(nm,f=>function(){const pp=phase;phase='export';let r;
    try{r=f.apply(this,arguments);}catch(e){phase=pp;throw e;}
    if(r&&typeof r.then==='function')return r.finally(()=>{phase=pp;});phase=pp;return r;}));

  /* --- Interfaz: mesa, cables, minimapa --- */
  Object.keys(S.ui).forEach(nm=>wrapGlobal(nm,f=>function(){const t=now();try{return f.apply(this,arguments);}finally{add(S.ui[nm],now()-t);}}));
}

/* ---------- Frames y tareas largas ---------- */
let rafId=0,lastFrame=0,lto=null;
function frameLoop(t){if(!on)return;if(lastFrame){const dt=t-lastFrame;add(S.frames.dt,dt);if(dt>33.4)S.frames.over33++;if(dt>50)S.frames.over50++;}lastFrame=t;qPoll();rafId=requestAnimationFrame(frameLoop);}
function startObservers(){try{if(W.PerformanceObserver&&PerformanceObserver.supportedEntryTypes&&PerformanceObserver.supportedEntryTypes.includes('longtask')){
  lto=new PerformanceObserver(l=>{for(const e of l.getEntries()){S.longTasks.n++;S.longTasks.total+=e.duration;if(e.duration>S.longTasks.max)S.longTasks.max=e.duration;}});lto.observe({type:'longtask',buffered:false});}}catch(_){lto=null;}}

/* ---------- Memoria estimada (a partir de las estructuras de la app; no es la del driver) ---------- */
function memSnapshot(){const out={pool:{items:0,busy:0,free:0,bytes:0,busyBytes:0,freeBytes:0,f16:0},images:{n:0,bytes:0,entries:0,orphan:0},text:{n:0,bytes:0},canvas:{bytes:0},thumbs2d:{n:0,bytes:0},miter:{n:0,bytes:0},flood:{n:0,bytes:0},alphaHash:{bytes:0}};
  try{const fb=(typeof canF32!=='undefined'&&canF32)?16:8;pool.items.forEach(i=>{const b=i.w*i.h*(i.f?fb:4);out.pool.items++;out.pool.bytes+=b;if(i.f)out.pool.f16++;if(i.busy){out.pool.busy++;out.pool.busyBytes+=b;}else{out.pool.free++;out.pool.freeBytes+=b;}});}catch(_){}
  /* Una textura puede estar en varias entradas (varios uids): se cuenta una vez. orphan = entradas de nodos que no están en la mesa (las retiene el historial) */
  try{const seen=new Set(),live=new Set(G.nodes.map(n=>n.uid));images.forEach((r,u)=>{out.images.entries++;if(!live.has(u))out.images.orphan++;if(r&&r.w&&!seen.has(r)){seen.add(r);out.images.n++;out.images.bytes+=Math.round(r.w*r.h*4*4/3);}});}catch(_){}
  try{out.limits={maxTexture:texLimit(),evalClamps,lastClamp,assetGC:Object.assign({},assetGC)};}catch(_){}
  try{textRecs.forEach(a=>a.forEach(r=>{out.text.n++;out.text.bytes+=(r.W||r.w||0)*(r.H||r.h||0)*4;}));}catch(_){}
  try{out.canvas.bytes=cv.width*cv.height*4*2;}catch(_){}   /* preserveDrawingBuffer: buffer visible + el que se dibuja */
  try{thumbCache.forEach(e=>{if(e&&e.cv){out.thumbs2d.n++;out.thumbs2d.bytes+=e.cv.width*e.cv.height*4;}});}catch(_){}
  try{out.miter.n=miterCache.size;out.miter.bytes=miterCacheBytes;}catch(_){}   /* trazos guardados de Expandir en punta */
  try{out.flood.n=floodCache.size;out.flood.bytes=floodBytes;}catch(_){}        /* elementos encontrados por Rellenar elementos */
  try{out.alphaHash.bytes=alphaHashBytes();}catch(_){}                         /* texturas de la huella del alfa */
  out.gpuTotal=out.pool.bytes+out.images.bytes+out.text.bytes+out.canvas.bytes+out.miter.bytes+out.flood.bytes+out.alphaHash.bytes;
  if(performance.memory)out.jsHeap={used:performance.memory.usedJSHeapSize,total:performance.memory.totalJSHeapSize,limit:performance.memory.jsHeapSizeLimit};
  return out;}

/* ---------- Encender / apagar ---------- */
let on=false;
function enable(){if(on)return;S=freshStats();install();on=true;lastFrame=0;rafId=requestAnimationFrame(frameLoop);startObservers();showPanel(true);btnState();
  try{if(typeof scheduleRender==='function')scheduleRender();}catch(_){}}
function disable(){if(!on)return;on=false;unwrapAll();cancelAnimationFrame(rafId);if(lto){lto.disconnect();lto=null;}
  if(qActive){try{gl.endQuery(tq.TIME_ELAPSED_EXT);}catch(_){}qActive=null;}
  qPend.forEach(h=>qFree.push(h.q));qPend.length=0;qFree.forEach(q=>gl.deleteQuery(q));qFree.length=0;
  phase='otro';curNode=null;evalDepth=0;runCount=0;lastSched=0;showPanel(false);btnState();}
function reset(){if(!on)return;S=freshStats();lastFrame=0;render();}
function toggle(){on?disable():enable();}

/* ---------- Exportar JSON (sin imágenes, nombres de archivo ni parámetros) ---------- */
function snapshot(){
  const glInfo={};try{glInfo.version=gl.getParameter(gl.VERSION);glInfo.maxTexture=gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const di=gl.getExtension('WEBGL_debug_renderer_info');if(di){glInfo.vendor=gl.getParameter(di.UNMASKED_VENDOR_WEBGL);glInfo.renderer=gl.getParameter(di.UNMASKED_RENDERER_WEBGL);}
    glInfo.timerQuery=!!tq;glInfo.float32=(typeof canF32!=='undefined')?!!canF32:null;}catch(_){}
  const types={};try{G.nodes.forEach(n=>{types[n.type]=(types[n.type]||0)+1;});}catch(_){}
  const ph={};Object.keys(S.graph.byPhase).forEach(k=>ph[k]=aggOut(S.graph.byPhase[k]));
  const ui={};Object.keys(S.ui).forEach(k=>ui[k]=aggOut(S.ui[k]));
  return{
    tool:'filterLab-diag',version:VERSION,exportedAt:new Date().toISOString(),since:new Date(S.since).toISOString(),seconds:+((now()-S.t0)/1000).toFixed(1),
    env:{userAgent:navigator.userAgent,dpr:W.devicePixelRatio||1,hardwareConcurrency:navigator.hardwareConcurrency||null,deviceMemoryGB:navigator.deviceMemory||null,webgl:glInfo,
         timerResolutionNote:'performance.now() puede estar redondeado por el navegador (5–100 µs)'},
    graph:{nodes:(G.nodes||[]).length,edges:(G.edges||[]).length,types,lastNodesRun:S.graph.lastRun,lastNodesNeeded:S.graph.lastNeed,
           cpuMs:aggOut(S.graph.cpu),cpuMsByPhase:ph,nodesRunPerEvaluate:aggOut(S.graph.nodesRun)},
    preview:{cpuMs:aggOut(S.preview.cpu),requestToResultMs:aggOut(S.preview.latency),gpuMsNodesSum:aggOut(S.preview.gpuNodes),gpuMsPresent:aggOut(S.preview.gpuPresent)},
    thumbs:{cpuMs:aggOut(S.thumbs.cpu),gpuMs:aggOut(S.thumbs.gpu),updatedPerBatch:aggOut(S.thumbs.updated)},
    nodes:[...S.nodes.values()].map(r=>({uid:r.uid,type:r.type,name:r.name,runs:r.runs,runsByPhase:r.phase,cpuMs:aggOut(r.cpu),gpuMs:aggOut(r.gpu),draws:r.draws,readbacks:r.reads,readbackBytes:r.readBytes}))
           .sort((a,b)=>b.cpuMs.total-a.cpuMs.total),
    webgl:{drawCalls:S.gl.draws,drawCallsByPhase:S.gl.drawsBy,readbacks:S.gl.reads,readbackBytes:S.gl.readBytes,readbacksByPhase:S.gl.readsBy,readbackCpuMs:aggOut(S.gl.readCpu),
           texturesCreated:S.gl.texCreated,texturesDeleted:S.gl.texDeleted,textureUploadBytes:S.gl.texUploadBytes,
           trackedLiveBytesSinceEnable:S.gl.texLiveTracked,trackedPeakBytesSinceEnable:S.gl.texPeakTracked,gpuQueries:S.gpuQueries},
    texturePool:Object.assign({},S.pool,{reuseRate:S.pool.acquire?+(S.pool.reused/S.pool.acquire).toFixed(4):null}),
    memoryEstimate:memSnapshot(),
    ui,frames:{intervalMs:aggOut(S.frames.dt),over33ms:S.frames.over33,over50ms:S.frames.over50},longTasks:S.longTasks,
    panelOverheadMs:aggOut(S.panel)
  };}
function exportJSON(){if(!on)return;const j=JSON.stringify(snapshot(),null,2);const b=new Blob([j],{type:'application/json'});const a=document.createElement('a');
  const d=new Date(),p=x=>String(x).padStart(2,'0');a.download=`filterlab-diag-${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.json`;
  a.href=URL.createObjectURL(b);document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),4000);}

/* ---------- Interfaz ---------- */
const css=`
#flDiag{position:fixed;right:14px;bottom:14px;z-index:9000;width:min(520px,calc(100vw - 28px));max-height:min(78vh,720px);display:flex;flex-direction:column;background:var(--panel,#1c1b19);color:var(--fg,#ece8de);
  border:1px solid var(--line,#34322c);border-radius:10px;box-shadow:0 10px 30px rgba(0,0,0,.5);font:400 11.5px var(--f-mono,ui-monospace,monospace);font-variant-numeric:tabular-nums}
#flDiag[hidden]{display:none}
#flDiag .dh{display:flex;align-items:center;gap:6px;padding:7px 8px 7px 11px;border-bottom:1px solid var(--line,#34322c);cursor:move;user-select:none}
#flDiag .dh b{font:600 12px var(--f-body,system-ui);color:var(--accent,#bdda1b);flex:1}
#flDiag .dh button,#flDiag .dt button{font:500 11px var(--f-body,system-ui);background:transparent;border:1px solid var(--line,#34322c);color:var(--fg,#ece8de);border-radius:5px;padding:3px 8px;cursor:pointer}
#flDiag .dh button:hover,#flDiag .dt button:hover{border-color:var(--accent,#bdda1b)}
#flDiag .dt{display:flex;gap:4px;padding:6px 8px;border-bottom:1px solid var(--line,#34322c)}
#flDiag .dt button[aria-pressed=true]{background:var(--accent,#bdda1b);color:var(--accent-ink,#1a2306);border-color:var(--accent,#bdda1b)}
#flDiag .db{overflow:auto;padding:8px 11px 10px}
#flDiag h5{margin:8px 0 3px;font:600 10px var(--f-body,system-ui);letter-spacing:.08em;text-transform:uppercase;color:var(--muted,#9b968a)}
#flDiag h5:first-child{margin-top:0}
#flDiag .kv{display:grid;grid-template-columns:1fr auto;gap:1px 10px}
#flDiag .kv span:nth-child(odd){color:var(--muted,#9b968a)}
#flDiag .kv span:nth-child(even){text-align:right}
#flDiag table{width:100%;border-collapse:collapse}
#flDiag th{font-weight:500;color:var(--muted,#9b968a);text-align:right;padding:2px 3px;cursor:pointer;white-space:nowrap}
#flDiag th:first-child,#flDiag td:first-child{text-align:left}
#flDiag th[aria-sort]{color:var(--accent,#bdda1b)}
#flDiag td{text-align:right;padding:2px 3px;border-top:1px solid rgba(255,255,255,.04);white-space:nowrap}
#flDiag td:first-child{max-width:160px;overflow:hidden;text-overflow:ellipsis}
#flDiag .note{color:var(--muted,#9b968a);font:400 10.5px var(--f-body,system-ui);margin-top:6px;line-height:1.35}
#flDiag .warn{color:var(--yel,#e9cf3a)}
#flDiagBtn[aria-pressed=true]{color:var(--accent,#bdda1b);border-color:var(--line,#34322c)}
`;
let panel=null,body=null,tab='resumen',sortKey='cpu',timer=0,btn=null;
const fmtMs=v=>v>=100?v.toFixed(0):v>=10?v.toFixed(1):v.toFixed(2);
const fmtB=b=>b>=1073741824?(b/1073741824).toFixed(2)+' GiB':b>=1048576?(b/1048576).toFixed(1)+' MiB':b>=1024?(b/1024).toFixed(0)+' KiB':b+' B';
const ms=a=>a.n?`${fmtMs(a.last)} · p50 ${fmtMs(pct(a,.5))} · p95 ${fmtMs(pct(a,.95))}`:'—';
function el(t,c,txt){const e=document.createElement(t);if(c)e.className=c;if(txt!=null)e.textContent=txt;return e;}
function kv(rows){const d=el('div','kv');rows.forEach(([k,v,cls])=>{d.append(el('span',null,k));const s=el('span',cls||null,v);d.append(s);});return d;}

function buildPanel(){const st=el('style');st.textContent=css;document.head.appendChild(st);
  panel=el('div');panel.id='flDiag';panel.hidden=true;panel.setAttribute('role','region');panel.setAttribute('aria-label','Diagnóstico de rendimiento');
  const h=el('div','dh');h.append(el('b',null,'Diagnóstico de rendimiento'));
  const bR=el('button',null,'Reiniciar');bR.title='Poner las estadísticas en cero';bR.onclick=reset;
  const bJ=el('button',null,'JSON');bJ.title='Descargar las estadísticas en un archivo .json';bJ.onclick=exportJSON;
  const bX=el('button',null,'✕');bX.title='Apagar el diagnóstico (Ctrl+Shift+D)';bX.setAttribute('aria-label','Apagar el diagnóstico');bX.onclick=disable;
  h.append(bR,bJ,bX);
  const tabs=el('div','dt');[['resumen','Resumen'],['nodos','Nodos'],['gpu','GPU y memoria'],['ui','Interfaz']].forEach(([k,l])=>{const b=el('button',null,l);b.dataset.k=k;b.onclick=()=>{tab=k;render();};tabs.append(b);});
  body=el('div','db');panel.append(h,tabs,body);document.body.appendChild(panel);
  /* mover el panel arrastrando la barra */
  let dr=null;h.addEventListener('pointerdown',e=>{if(e.target.closest('button'))return;const r=panel.getBoundingClientRect();dr={x:e.clientX,y:e.clientY,l:r.left,t:r.top};h.setPointerCapture(e.pointerId);});
  h.addEventListener('pointermove',e=>{if(!dr)return;const l=Math.max(0,Math.min(innerWidth-60,dr.l+e.clientX-dr.x)),t=Math.max(0,Math.min(innerHeight-40,dr.t+e.clientY-dr.y));
    Object.assign(panel.style,{left:l+'px',top:t+'px',right:'auto',bottom:'auto'});});
  h.addEventListener('pointerup',()=>{dr=null;});
  /* que las teclas y la rueda dentro del panel no lleguen a la mesa */
  panel.addEventListener('wheel',e=>e.stopPropagation(),{passive:true});
}
function showPanel(v){if(!panel)buildPanel();panel.hidden=!v;clearInterval(timer);if(v){render();timer=setInterval(render,250);}}

function render(){if(!on||!panel||panel.hidden)return;const t0=now();
  panel.querySelectorAll('.dt button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.k===tab)));
  const f=document.createDocumentFragment();
  if(tab==='resumen')renderSummary(f);else if(tab==='nodos')renderNodes(f);else if(tab==='gpu')renderGPU(f);else renderUI(f);
  body.replaceChildren(f);add(S.panel,now()-t0);}

function renderSummary(f){const fr=S.frames.dt,fps=fr.n?1000/Math.max(1e-3,pct(fr,.5)):0;
  f.append(el('h5',null,'Grafo (ms: último · p50 · p95)'),kv([
    ['Vista previa, CPU',ms(S.preview.cpu)],
    ['Vista previa, GPU (nodos)',tq?ms(S.preview.gpuNodes):'no disponible',tq?null:'warn'],
    ['Pedido → resultado',ms(S.preview.latency)],
    ['Evaluaciones del grafo',String(S.graph.cpu.n)],
    ['Nodos recalculados (último)',`${S.graph.lastRun} de ${G.nodes.length}`],
    ['Nodos por evaluación (p50/máx)',S.graph.nodesRun.n?`${pct(S.graph.nodesRun,.5)} / ${S.graph.nodesRun.max}`:'—'],
  ]));
  f.append(el('h5',null,'Miniaturas'),kv([['Tandas · CPU',`${S.thumbs.cpu.n} · ${ms(S.thumbs.cpu)}`],['GPU por tanda',tq?ms(S.thumbs.gpu):'no disponible',tq?null:'warn'],['Fichas leídas (última)',String(S.thumbs.updated.last)]]));
  f.append(el('h5',null,'WebGL'),kv([['Draw calls',`${S.gl.draws} (vista ${S.gl.drawsBy.preview} · fichas ${S.gl.drawsBy.thumbs})`],
    ['Lecturas GPU→CPU',`${S.gl.reads} · ${fmtB(S.gl.readBytes)}`],['Tiempo en readPixels',ms(S.gl.readCpu)],
    ['Pool: reutilizadas / creadas',`${S.pool.reused} / ${S.pool.created}`]]));
  const m=memSnapshot();
  f.append(el('h5',null,'Memoria estimada de texturas'),kv([['Total estimado',fmtB(m.gpuTotal)],['Pool activas / libres',`${m.pool.busy} / ${m.pool.free}`]]));
  f.append(el('h5',null,'Frames'),kv([['Intervalo',ms(fr)],['≈ FPS (p50)',fr.n?fps.toFixed(0):'—'],['Frames > 33 ms / > 50 ms',`${S.frames.over33} / ${S.frames.over50}`],
    ['Tareas largas',lto?`${S.longTasks.n} · ${fmtMs(S.longTasks.total)} ms`:'no disponible']]));
  f.append(el('div','note',`Midiendo hace ${((now()-S.t0)/1000).toFixed(0)} s. El panel cuesta ${S.panel.n?fmtMs(S.panel.sum/S.panel.n):'0'} ms por refresco (4 por segundo).`));}

function renderNodes(f){
  const rows=[...S.nodes.values()];const key={cpu:r=>r.cpu.sum,gpu:r=>r.gpu.sum,runs:r=>r.runs,last:r=>r.cpu.last,draws:r=>r.draws,reads:r=>r.reads}[sortKey]||(r=>r.cpu.sum);
  rows.sort((a,b)=>key(b)-key(a));
  const tb=el('table'),hd=el('tr');[['Nodo',null],['Veces','runs'],['CPU últ.','last'],['CPU total','cpu'],['GPU prom.','gpu'],['Draws','draws'],['Lect.','reads']].forEach(([l,k])=>{
    const th=el('th',null,l);if(k){th.onclick=()=>{sortKey=k;render();};if(k===sortKey)th.setAttribute('aria-sort','descending');}hd.append(th);});
  const thead=el('thead');thead.append(hd);tb.append(thead);const bd=el('tbody');
  rows.slice(0,60).forEach(r=>{const tr=el('tr');const alive=typeof byId==='function'&&byId(r.uid);
    const nm=el('td',null,r.name+' #'+r.uid);nm.title=r.type+(alive?'':' (ya no está en la mesa)');if(!alive)nm.style.opacity=.5;
    tr.append(nm,el('td',null,String(r.runs)),el('td',null,fmtMs(r.cpu.last)),el('td',null,fmtMs(r.cpu.sum)),el('td',null,r.gpu.n?fmtMs(r.gpu.sum/r.gpu.n):'—'),el('td',null,String(r.draws)),el('td',null,String(r.reads)));bd.append(tr);});
  tb.append(bd);f.append(tb);
  if(!rows.length)f.append(el('div','note','Todavía no se calculó ningún nodo. Mové un control o cambiá un parámetro.'));
  f.append(el('div','note','CPU = JavaScript + envío de comandos a la GPU de ese nodo. GPU = tiempo real de la placa, medido en la vista previa y la exportación (en las miniaturas se mide la tanda entera). Clic en una columna para ordenar.'));}

function renderGPU(f){const m=memSnapshot();
  f.append(el('h5',null,'Tiempos de GPU'),kv([
    ['Consultas de tiempo',tq?`${S.gpuQueries.done} listas · ${qPend.length} pendientes`:'el navegador no las ofrece',tq?null:'warn'],
    ['Descartadas (disjoint / cola llena)',`${S.gpuQueries.disjoint} / ${S.gpuQueries.dropped}`],
    ['Presentar en pantalla',tq?ms(S.preview.gpuPresent):'—']]));
  f.append(el('h5',null,'Memoria estimada (no es la del driver)'),kv([
    ['Pool de intermedios',`${m.pool.items} · ${fmtB(m.pool.bytes)}`],['  activas',`${m.pool.busy} · ${fmtB(m.pool.busyBytes)}`],['  libres (reutilizables)',`${m.pool.free} · ${fmtB(m.pool.freeBytes)}`],
    ['  de 16/32 bits',String(m.pool.f16)],['Imágenes fuente (con mipmaps)',`${m.images.n} · ${fmtB(m.images.bytes)}`],['  entradas / fuera de la mesa',`${m.images.entries} / ${m.images.orphan}`],['Texto',`${m.text.n} · ${fmtB(m.text.bytes)}`],['Expandir en punta (trazos)',`${m.miter.n} · ${fmtB(m.miter.bytes)}`],['Rellenar elementos',`${m.flood.n} · ${fmtB(m.flood.bytes)}`],['Huella del alfa',fmtB(m.alphaHash.bytes)],
    ['Lienzo de la vista previa',fmtB(m.canvas.bytes)],['Total GPU estimado',fmtB(m.gpuTotal)],['Miniaturas (canvas 2D)',`${m.thumbs2d.n} · ${fmtB(m.thumbs2d.bytes)}`],
    ...(m.jsHeap?[['Heap de JavaScript',`${fmtB(m.jsHeap.used)} de ${fmtB(m.jsHeap.limit)}`]]:[])]));
  if(m.limits)f.append(el('h5',null,'Límites y limpieza'),kv([['Lado máximo de textura',m.limits.maxTexture+' px'],
    ['Cálculos bajados por el límite',String(m.limits.evalClamps)+(m.limits.lastClamp?` (último: pedía ${m.limits.lastClamp.peak} px, ×${m.limits.lastClamp.k.toFixed(2)})`:''),m.limits.evalClamps?'warn':null],
    ['Limpiezas de imágenes viejas',`${m.limits.assetGC.runs} · ${m.limits.assetGC.images} entradas · ${m.limits.assetGC.textures} texturas · ${m.limits.assetGC.texts} textos`]]));
  f.append(el('h5',null,'Desde que se encendió'),kv([['Texturas creadas / borradas',`${S.gl.texCreated} / ${S.gl.texDeleted}`],['Bytes subidos a texturas',fmtB(S.gl.texUploadBytes)],
    ['Vivas registradas / pico',`${fmtB(S.gl.texLiveTracked)} / ${fmtB(S.gl.texPeakTracked)}`],
    ['Pool: pedidos',String(S.pool.acquire)],['Pool: tasa de reutilización',S.pool.acquire?(100*S.pool.reused/S.pool.acquire).toFixed(1)+' %':'—'],
    ['Pool: liberadas por limpieza',String(S.pool.trimFreed)],['Lecturas por fase',`vista ${S.gl.readsBy.preview} · fichas ${S.gl.readsBy.thumbs} · export ${S.gl.readsBy.export} · otro ${S.gl.readsBy.otro}`]]));}

function renderUI(f){const rows=[['Reconstruir la mesa','buildGraphDOM'],['Redibujar cables','drawWires'],['Minimapa','drawMinimap'],['Marcos de grupos','layoutGroupFrames'],['Resaltar cables','hlWires']];
  f.append(el('h5',null,'Interfaz (ms: último · p50 · p95)'),kv(rows.map(([l,k])=>[`${l} (${S.ui[k].n})`,ms(S.ui[k])])));
  f.append(el('h5',null,'Frames'),kv([['Intervalo entre frames',ms(S.frames.dt)],['Peor frame',S.frames.dt.n?fmtMs(S.frames.dt.max)+' ms':'—'],
    ['Tareas largas (> 50 ms)',lto?`${S.longTasks.n} · total ${fmtMs(S.longTasks.total)} · peor ${fmtMs(S.longTasks.max)} ms`:'no disponible en este navegador']]));
  f.append(el('div','note','“Redibujar cables” incluye minimapa, marcos y resaltado, que se llaman desde adentro. Arrastrá un nodo o mové la mesa para ver estos tiempos.'));}

/* ---------- Botón y atajo ---------- */
function btnState(){if(btn){btn.setAttribute('aria-pressed',String(on));btn.title=on?'Apagar el diagnóstico de rendimiento (Ctrl+Shift+D)':'Diagnóstico de rendimiento (Ctrl+Shift+D)';}}
function addButton(){const ref=document.getElementById('orient');if(!ref||!ref.parentNode)return;
  btn=document.createElement('button');btn.className='ib';btn.id='flDiagBtn';btn.setAttribute('aria-label','Diagnóstico de rendimiento');
  btn.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2.5 11.5a5.5 5.5 0 1 1 11 0"/><path d="M8 11.5 10.8 7"/><circle cx="8" cy="11.5" r=".9" fill="currentColor"/></svg>';
  btn.onclick=toggle;ref.parentNode.insertBefore(btn,ref);btnState();}
window.addEventListener('keydown',e=>{if(e.ctrlKey&&e.shiftKey&&!e.altKey&&(e.key==='D'||e.key==='d')){e.preventDefault();e.stopPropagation();toggle();}},true);

addButton();
window.flDiag={enable,disable,toggle,reset,snapshot:()=>on?snapshot():null,get on(){return on;}};
if(/[?&]diag\b/.test(location.search))(document.readyState==='complete'?setTimeout:f=>addEventListener('load',()=>setTimeout(f,0)))(enable,0);
})();
