// Pruebas: pestaña Archivos de filterLab, vistas "Sin uso" (elegir y borrar) y "Por proyecto". Con cuenta y Drive simulados.
// Uso: node tests/filterlab/archivos-sin-uso.test.cjs [captura.png]   (necesita Node 18+ y Playwright con Chromium)
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const ROOT=path.resolve(__dirname,'../../netlify');
const MIME={'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.json':'application/json','.woff2':'font/woff2'};
const srv=http.createServer((q,r)=>{let u=decodeURIComponent(q.url.split('?')[0]);if(u.endsWith('/'))u+='index.html';const f=path.join(ROOT,path.normalize(u));
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404);r.end();return;}
  r.writeHead(200,{'content-type':MIME[path.extname(f)]||'application/octet-stream'});fs.createReadStream(f).pipe(r);});

/* Cuenta simulada: window.__srv son las recetas del servidor; __srvFail hace fallar la lectura */
function fakeAccount(){
  if(window.top!==window)return;const uid='u1';window.__srv=[];window.__srvFail=false;
  localStorage.setItem('sb-irklbkbwjejawsrhkyve-auth-token','x');localStorage.setItem('ezcloud.gtok.'+uid,JSON.stringify({v:'tok',exp:Date.now()+36e5}));
  const user={id:uid,email:'a@b.c',app_metadata:{provider:'google',providers:['google']},identities:[{provider:'google'}],user_metadata:{}};
  const q=t=>{const o={select:()=>o,order:()=>o,limit:()=>o,gt:()=>o,eq:()=>o,in:()=>o,delete:()=>o,upsert:()=>Promise.resolve({error:null}),
    then:(a,b)=>Promise.resolve(window.__srvFail?{data:null,error:new Error('sin conexión')}:{data:t==='recipes'?JSON.parse(JSON.stringify(window.__srv)):[],error:null}).then(a,b)};return o;};
  window.supabase={createClient:()=>({auth:{getSession:async()=>({data:{session:{user}}}),onAuthStateChange(){},signOut:async()=>({})},from:q})};}

async function helpers(){
  window.T={until:async f=>{const t=Date.now();while(Date.now()-t<10000){if(await f())return true;await new Promise(r=>setTimeout(r,30));}return false;},
    png:async(color,name)=>{const c=document.createElement('canvas');c.width=160;c.height=110;const x=c.getContext('2d');x.fillStyle=color;x.fillRect(0,0,160,110);x.fillStyle='#fff8';x.fillRect(20,20,50,50);return new File([await new Promise(r=>c.toBlob(r,'image/png'))],name+'.png',{type:'image/png'});},
    names:()=>[...document.querySelectorAll('#fileGrid .fv-img')].map(c=>c.title.split('  ·  ')[0].split('\n')[0]).sort().join(),
    view:async re=>{document.querySelector('#fvView').click();await T.until(()=>document.querySelector('.ezc-pop'));const b=[...document.querySelectorAll('.ezc-pop .ezc-mi')].find(b=>re.test(b.textContent));if(!b)throw new Error('no está en el menú: '+re);b.click();await new Promise(r=>setTimeout(r,60));
      await T.until(()=>!/Revisando/.test(document.querySelector('#fileGrid').textContent));await new Promise(r=>setTimeout(r,150));},
    row:(id,name,kind,blk,ids,extra)=>({id,name,kind,recipe:Object.assign({format:'ezlab.recipe',[blk]:{inputs:Object.fromEntries(ids.map((h,i)=>['img:'+i,{id:h,name:'x'}]))}},extra),needs_input:false,tags:[],favorite:false,project_id:null,created_at:new Date().toISOString(),updated_at:new Date().toISOString(),deleted_at:null})};}

async function local(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});const F=EzCloud.files,g=s=>document.querySelector(s);
  const ids={};for(const [n,c] of [['a','#c33'],['b','#3c3'],['mat','#33c'],['suelta1','#cc3'],['suelta2','#3cc'],['mesa','#c3c'],['deshacer','#888']])ids[n]=await F.keep(await T.png(c,n));
  const add=r=>EzCloud.add({name:r.name,kind:r.kind,recipe:r.recipe});
  const f1=await F.addFolder('Fotos');await F.setFolder(ids.a,f1.id);
  await add(T.row('p1','Proyecto uno','filter','filterlab',[ids.a,ids.b]));
  // Receta de Materia que trae adentro la imagen de un bloque de filterLab
  await add(T.row('m1','Pared','material','materia',[],{filterlab:{inputs:{'img:0':{id:ids.mat}}}}));
  const uid=G.nodes.find(n=>n.type==='image').uid;
  await setNodeImage(uid,await F.blob(ids.deshacer));await setNodeImage(uid,await F.blob(ids.mesa));
  setFiles(true);await T.until(()=>g('#fileGrid .fv-img'));
  await T.view(/^Sin uso/);ok('sin uso: solo las que no usa nadie (ni Materia, ni la mesa, ni el historial)',T.names()==='suelta1,suelta2',T.names());
  ok('Borrar arranca apagado',g('.fv-bar .danger').disabled);
  g('#fileGrid .fv-img').click();ok('elegir una no la manda a la mesa',filesOpen()&&g('.fv-img.on')&&!g('.fv-bar .danger').disabled);
  g('.fv-bar .btn').click();ok('elegir todas',document.querySelectorAll('.fv-img.on').length===2);
  await T.view(/^Proyecto uno · 2/);ok('por proyecto: sus imágenes de cualquier carpeta',T.names()==='a,b',T.names());
  await T.view(/^Este proyecto/);ok('este proyecto: lo de la mesa aunque no esté guardado',T.names()==='mesa',T.names());
  await T.view(/^Todos/);ok('todos: vuelve a las carpetas',g('.fv-folder')&&!T.names().split(',').includes('a'),T.names());
  /* Se empieza a usar entre que se elige y se borra */
  await T.view(/^Sin uso/);g('.fv-bar .btn').click();g('.fv-bar .danger').click();ok('pide confirmación',g('#fvDelDlg').open,g('#fvDelInfo').textContent);
  g('#fvDelNo').click();ok('cancelar no borra',!!(await F.blob(ids.suelta1)));
  g('.fv-bar .danger').click();await add(T.row('p2','Último','filter','filterlab',[ids.suelta2]));g('#fvDelOk').click();await T.until(()=>!g('#fvDelDlg').open);
  ok('borra la elegida',!(await F.blob(ids.suelta1)));ok('no borra la que se empezó a usar recién',!!(await F.blob(ids.suelta2)));
  ok('no toca ninguna otra',(await Promise.all(['a','b','mat','mesa','deshacer'].map(k=>F.blob(ids[k])))).every(Boolean));
  await T.until(()=>/No hay imágenes/.test(g('#fileGrid').textContent));ok('sin nada para borrar lo dice',/No hay imágenes sin uso/.test(g('#fileGrid').textContent));
  await add({name:'Viejo',kind:'filter',recipe:{format:'ezlab.recipe',filterlab:{graph:{nodes:[{uid:1,type:'image',bypass:true}],edges:[]}}}});await buildFiles();
  ok('avisa del proyecto que no dice qué imagen usa',/“Viejo”/.test(g('#fileGrid').textContent));
  return out;}

async function account(){
  const out=[];const ok=(name,cond,info)=>out.push({name,pass:!!cond,info:info==null?'':String(info)});const F=EzCloud.files,g=s=>document.querySelector(s);
  await T.until(()=>EzCloud.user);ok('sesión y Drive simulados',F.driveOn&&F.driveReady);
  const ids={};for(const [n,c] of [['otraPC','#a33'],['suelta','#3a3'],['usadaLuego','#33a']])ids[n]=await F.keep(await T.png(c,n));
  await T.until(async()=>(await F.list()).every(m=>m.drive));
  // Un proyecto guardado en otra computadora: este navegador todavía no lo bajó
  __srv=[T.row('00000000-0000-4000-8000-000000000001','De otra PC','filter','filterlab',[ids.otraPC])];
  __srvFail=true;setFiles(true);await T.until(()=>g('#fileGrid .fv-img'));
  await T.view(/^Sin uso/);ok('sin conexión con la cuenta no muestra nada para borrar',!g('.fv-img')&&/No pude revisar/.test(g('#fileGrid').textContent));
  __srvFail=false;g('#fileGrid .btn').click();await T.until(()=>g('.fv-bar'));
  ok('trae los proyectos de otras computadoras antes de decidir',T.names()==='suelta,usadaLuego',T.names());
  g('.fv-bar .btn').click();g('.fv-bar .danger').click();const txt=g('#fvDelInfo').textContent;ok('avisa que van a la papelera de Drive',/papelera de Drive/.test(txt)&&!/para siempre/.test(txt),txt);
  __srv.push(T.row('00000000-0000-4000-8000-000000000002','Recién','filter','filterlab',[ids.usadaLuego]));
  g('#fvDelOk').click();await T.until(()=>!g('#fvDelDlg').open);
  ok('la borra de este navegador',!(await F.blob(ids.suelta)));ok('respeta un proyecto guardado recién en otra computadora',!!(await F.blob(ids.usadaLuego)));
  window.__hex=Object.fromEntries(Object.entries(ids).map(([k,v])=>[k,v.replace(/^[a-z0-9]+:/,'')]));return out;}

(async()=>{let failed=0,total=0;await new Promise(r=>srv.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${srv.address().port}/filter/`;
  const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
  const say=res=>res.forEach(r=>{total++;console.log(`${r.pass?'ok  ':'FALLA'} ${r.name}${r.info?`  (${r.info})`:''}`);if(!r.pass)failed++;});
  const open=async(init,drive)=>{const c=await b.newContext({viewport:{width:1440,height:900},deviceScaleFactor:2}),p=await c.newPage();p._errs=[];p.on('pageerror',e=>p._errs.push(String(e)));
    if(init)await p.addInitScript(init);if(drive)await p.route(/googleapis\.com\/(drive|upload)|accounts\.google\.com/,drive);
    await p.goto(url);await p.waitForFunction(()=>window.__taller&&__taller.G.nodes.length>0,null,{timeout:30000});await p.evaluate(helpers);return p;};
  try{
    let p=await open();say(await p.evaluate(local));if(p._errs.length){console.log('Errores de la página:',p._errs);failed++;}
    if(process.argv[2]){await p.evaluate(async()=>{const cs=['#b5523b','#3b7a57','#345b8c','#c79a2e','#7d4f8f','#4aa3a3'];for(let i=0;i<cs.length;i++)await EzCloud.files.keep(await T.png(cs[i],'textura '+(i+1)));await T.view(/^Sin uso/);document.querySelectorAll('.fv-img').forEach((c,i)=>i<3&&c.click());});await p.waitForTimeout(2500);await p.screenshot({path:process.argv[2]});
      await p.click('#fvView');await p.waitForSelector('.ezc-pop');await p.screenshot({path:process.argv[2].replace('.png','-menu.png')});}
    /* Drive simulado: archivos con su huella */
    const files=new Map();let n=0;
    p=await open(fakeAccount,async rt=>{const q=rt.request(),u=new URL(q.url()),J=o=>rt.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify(o)});
      if(u.host==='accounts.google.com')return rt.fulfill({status:200,contentType:'text/javascript',body:''});
      if(q.method()==='OPTIONS')return rt.fulfill({status:204,headers:{'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}});
      const body=(q.postDataBuffer()||Buffer.alloc(0)).toString('latin1');
      if(q.method()==='POST'){const id='d'+(++n),m=/\{"name".*\}/.exec(body);files.set(id,Object.assign({id,trashed:false},JSON.parse(m[0])));return J({id});}
      const id=/files\/([^/?]+)/.exec(u.pathname);
      if(q.method()==='PATCH'){const f=files.get(id[1]);if(!f)return rt.fulfill({status:404,headers:{'access-control-allow-origin':'*'},body:'{}'});Object.assign(f,JSON.parse(body||'{}'));return J({id:f.id});}
      if(id)return J(files.get(id[1])||{});
      const s=u.searchParams.get('q')||'',hx=/value='([^']+)'/.exec(s),nm=/^name='([^']+)'/.exec(s);let l=[...files.values()].filter(f=>!f.trashed);
      if(hx)l=l.filter(f=>f.appProperties&&f.appProperties.ezhash===hx[1]);else if(nm)l=l.filter(f=>f.name===nm[1]);else if(/image\//.test(s))l=l.filter(f=>/^image/.test(f.mimeType));else l=l.filter(f=>/folder/.test(f.mimeType));
      return J({files:l});});
    say(await p.evaluate(account));const hex=await p.evaluate(()=>__hex),tr=k=>[...files.values()].filter(f=>f.appProperties&&f.appProperties.ezhash===hex[k]).map(f=>f.trashed).join();
    say([{name:'en Drive va a la papelera solo la que se borró',pass:tr('suelta')==='true'&&tr('otraPC')==='false'&&tr('usadaLuego')==='false',info:[tr('suelta'),tr('otraPC'),tr('usadaLuego')].join(' ')}]);
    /* Al salir de la cuenta los proyectos se van de este navegador: sus imágenes no pasan a "sin uso" */
    say(await p.evaluate(async()=>{const F=EzCloud.files;__srv=[];document.querySelector('.ezc-ubtn').click();const b=[...document.querySelectorAll('.ezc-mi')].find(x=>/^(Salir|Cerrar sesión)/.test(x.textContent.trim()));if(!b)return [{name:'botón Salir',pass:false,info:''}];b.click();
      await T.until(async()=>(await EzCloud.list()).length===0);await T.until(async()=>(await F.list()).some(m=>m.acct));
      const l=await F.list();return [{name:'al salir de la cuenta, las imágenes de sus proyectos quedan anotadas',pass:l.length===2&&l.every(m=>m.acct==='u1'),info:l.map(m=>m.name+':'+m.acct).join()}];}));
    if(p._errs.length){console.log('Errores de la página:',p._errs);failed++;}
    console.log(`\n${failed?'Hubo '+failed+' fallas':'Todo pasó'} (${total} pruebas)`);}
  finally{await b.close();srv.close();}
  process.exit(failed?1:0);})().catch(e=>{console.error(e);process.exit(1);});
