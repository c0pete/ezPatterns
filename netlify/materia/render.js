/* Materia · Render: escenas armadas para presentar el material con luz de día, sombras suaves,
   oclusión en pantalla (SSAO), reflejos en charcos, bloom, niebla y tono fílmico (ACES).
   Usa three.js r147 + /lib/three-0.147.0-render.min.js (EffectComposer, SSAOPass, UnrealBloomPass, Reflector).
   Dibuja solo cuando algo cambia (cámara, mapas, hora), así la página sigue liviana. */
(function(){
"use strict";
const TILE=1.2;
const ENVI=1.5; // cielo como luz de relleno: más alto = sombras menos cerradas // metros que ocupa una repetición de la textura con Escala 1×

const SKY_VS=`varying vec3 vW;
void main(){vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const SKY_FS=`uniform vec3 sunDir,zen,hor,sunCol,gnd;uniform float cloud;varying vec3 vW;
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<6;i++){s+=a*vn(p);p=p*2.07+vec2(1.7,9.2);a*=.5;}return s;}
void main(){
  vec3 d=normalize(vW-cameraPosition);float mu=max(dot(d,sunDir),0.),y=d.y;
  vec3 col=mix(hor,zen,pow(clamp(y,0.,1.),.5));
  col+=sunCol*(pow(mu,5.)*.25+pow(mu,48.)*.5);
  if(y>0.){
    vec2 p=d.xz/(y+.1)*.9+vec2(7.3,2.1);
    float n=fbm(p),c=smoothstep(.98-cloud,1.25-cloud,n)*smoothstep(0.,.1,y);
    float n2=fbm(p+sunDir.xz*.18),lit=clamp(.6+(n-n2)*3.,0.,1.);
    vec3 cc=mix(hor*.62+zen*.12,sunCol*.95+hor*.45,lit)*(1.+.9*pow(mu,6.));
    col=mix(col,cc,c*.95);
    col+=sunCol*smoothstep(.99965,.99985,mu)*60.*(1.-c);
  }else col=mix(hor,gnd,smoothstep(0.,-.08,y));
  gl_FragColor=vec4(col,1.);
}`;
// Charco: reflejo plano (Reflector) que aparece solo en las partes bajas del mapa de altura, adentro de manchas
const WATER_VS=`uniform mat4 textureMatrix;varying vec4 vR;varying vec2 vUv;varying vec3 vW;
void main(){vUv=uv;vec4 w=modelMatrix*vec4(position,1.);vW=w.xyz;vR=textureMatrix*vec4(position,1.);gl_Position=projectionMatrix*viewMatrix*w;}`;
const WATER_FS=`uniform sampler2D tDiffuse,tHeight,tBlob;uniform vec3 color;uniform vec2 rep;uniform float level;
varying vec4 vR;varying vec2 vUv;varying vec3 vW;
void main(){
  float h=texture2D(tHeight,vUv*rep).r,b=texture2D(tBlob,vUv).r,lv=level*b;
  float m=smoothstep(0.,.035,lv-h),wet=smoothstep(-.06,.02,lv+.08-h)*step(.02,b);
  vec2 o=vec2(sin(vW.x*13.+vW.z*3.)+sin(vW.z*17.1),cos(vW.z*12.3-vW.x*2.)+sin(vW.x*15.7))*.0012;
  vec3 r=texture2DProj(tDiffuse,vR+vec4(o*vR.w,0.,0.)).rgb;
  vec3 V=normalize(cameraPosition-vW);float F=.02+.98*pow(1.-max(V.y,0.),5.);F=min(1.,F*2.2+.08);
  gl_FragColor=vec4(r*F*m*color,max(m*.72,wet*.3));
}`;
// Final: exposición + ACES (igual que three) + sRGB + viñeta + un grano mínimo contra el banding del cielo
const GRADE={uniforms:{tDiffuse:{value:null},exposure:{value:.6},vign:{value:.35},sat:{value:1.06}},
  vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
  fragmentShader:`uniform sampler2D tDiffuse;uniform float exposure,vign,sat;varying vec2 vUv;
vec3 fit(vec3 v){vec3 a=v*(v+.0245786)-.000090537;vec3 b=v*(.983729*v+.4329510)+.238081;return a/b;}
vec3 aces(vec3 c){const mat3 I=mat3(vec3(.59719,.07600,.02840),vec3(.35458,.90834,.13383),vec3(.04823,.01566,.83777));
  const mat3 O=mat3(vec3(1.60475,-.10208,-.00327),vec3(-.53108,1.10813,-.07276),vec3(-.07367,-.00605,1.07602));
  return clamp(O*fit(I*(c*exposure/.6)),0.,1.);}
vec3 srgb(vec3 c){return mix(pow(c,vec3(.41666))*1.055-.055,c*12.92,vec3(lessThanEqual(c,vec3(.0031308))));}
float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
void main(){vec3 c=texture2D(tDiffuse,vUv).rgb;float l=dot(c,vec3(.2126,.7152,.0722));c=max(mix(vec3(l),c,sat),0.);
  c=aces(c);vec2 q=vUv-.5;c*=mix(1.,smoothstep(.95,.2,length(q*vec2(1.15,1.))),vign);
  c=srgb(c)+(h(gl_FragCoord.xy)-.5)/255.;gl_FragColor=vec4(c,1.);}`};

const SCENES={
  muro:{label:"Muro",target:[0,1.3,0],dist:7.6,yaw:-.55,pitch:.12,lim:[.02,1.2,2.2,16],shadow:7,fog:.028,ao:.3},
  piso:{label:"Piso mojado",target:[0,.4,-2.5],dist:7,yaw:-.12,pitch:.2,lim:[.04,1.35,1.6,16],shadow:12,fog:.028,ao:.3},
  mesa:{label:"Mesa",target:[0,.93,0],dist:2.5,yaw:-.45,pitch:.3,lim:[-.1,1.3,1,7],shadow:3.2,fog:.03,ao:.12},
};

function seeded(s){return()=>{s=(s*16807)%2147483647;return(s-1)/2147483646;};}
function noiseCanvas(n,seed,base,amp){
  const c=document.createElement("canvas");c.width=c.height=n;const g=c.getContext("2d"),r=seeded(seed),im=g.createImageData(n,n);
  // ruido suave por octavas (valor), tileable
  const oct=[[4,.5],[8,.25],[16,.15],[64,.1]].map(([f,a])=>{const v=[];for(let i=0;i<f*f;i++)v.push(r());return{f,a,v};});
  const sm=t=>t*t*(3-2*t);
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){let s=0;
    for(const o of oct){const fx=x/n*o.f,fy=y/n*o.f,ix=Math.floor(fx),iy=Math.floor(fy),tx=sm(fx-ix),ty=sm(fy-iy),
      at=(i,j)=>o.v[((j%o.f+o.f)%o.f)*o.f+((i%o.f+o.f)%o.f)];
      s+=o.a*((at(ix,iy)*(1-tx)+at(ix+1,iy)*tx)*(1-ty)+(at(ix,iy+1)*(1-tx)+at(ix+1,iy+1)*tx)*ty);}
    const k=(y*n+x)*4,v=Math.round(255*Math.min(1,Math.max(0,base+(s-.5)*amp)));im.data[k]=im.data[k+1]=im.data[k+2]=v;im.data[k+3]=255;}
  g.putImageData(im,0,0);return c;
}
// Patio de losas (4×4 por repetición) con junta y un poco de variación por losa
function slabCanvas(){
  const n=1024,c=document.createElement("canvas");c.width=c.height=n;const g=c.getContext("2d"),r=seeded(21),k=n/4;
  g.drawImage(noiseCanvas(n,8,.7,.5),0,0);
  for(let j=0;j<4;j++)for(let i=0;i<4;i++){g.fillStyle=`rgba(${r()<.5?"0,0,0":"255,255,255"},${(r()*.12).toFixed(3)})`;g.fillRect(i*k,j*k,k,k);}
  g.fillStyle="rgba(60,55,48,.55)";for(let i=0;i<=4;i++){g.fillRect(i*k-2,0,4,n);g.fillRect(0,i*k-2,n,4);}
  return c;
}
function blobCanvas(){
  const n=1024,c=document.createElement("canvas");c.width=c.height=n;const g=c.getContext("2d"),r=seeded(11);
  g.fillStyle="#000";g.fillRect(0,0,n,n);g.filter="blur(18px)";
  // manchas de agua: una grande cerca del centro (siempre en cuadro) y otras alrededor
  const spots=[[.5,.53,.09,.05],[.42,.47,.05,.035],[.6,.44,.06,.03]];for(let i=0;i<34;i++){const a=r()*6.283,d=.08+r()*.32;spots.push([.5+Math.cos(a)*d,.5+Math.sin(a)*d,.015+r()*.05,.01+r()*.03]);}
  for(const [x,y,rx,ry] of spots){const gr=g.createRadialGradient(0,0,0,0,0,1);gr.addColorStop(0,"#fff");gr.addColorStop(.6,"rgba(255,255,255,.85)");gr.addColorStop(1,"rgba(255,255,255,0)");
    g.save();g.translate(x*n,y*n);g.rotate(r()*3);g.scale(rx*n,ry*n);g.fillStyle=gr;g.beginPath();g.arc(0,0,1,0,7);g.fill();g.restore();}
  return c;
}

window.MateriaRender=function(o){
  const T=window.THREE;if(!T||!T.EffectComposer||!T.SSAOPass||!T.Reflector)return null;
  const {renderer,pm,mat,cam}=o,canvas=renderer.domElement;
  const scene=new T.Scene();
  // Material sin desplazamiento (piso, cuerpo del muro): mismas texturas, se resincroniza en sync()
  const flat=mat.clone();flat.displacementMap=null;flat.displacementScale=0;
  const matMeshes=[];
  const use=(m,material)=>{m.userData.base=material;matMeshes.push(m);return m;};
  // UV por caja: cada cara usa sus coordenadas en metros, así la textura tiene el mismo tamaño en todas
  function boxUV(g){const p=g.attributes.position,n=g.attributes.normal,uv=g.attributes.uv;
    for(let i=0;i<p.count;i++){const nx=n.getX(i),ny=n.getY(i),nz=n.getZ(i);let u,v;
      if(Math.abs(nx)>.5){u=-p.getZ(i)*Math.sign(nx);v=p.getY(i);}else if(Math.abs(ny)>.5){u=p.getX(i);v=-p.getZ(i)*Math.sign(ny);}else{u=p.getX(i)*Math.sign(nz);v=p.getY(i);}
      uv.setXY(i,u/TILE,v/TILE);}
    g.setAttribute("uv2",uv);return g;}
  function scaleUV(g,su,sv){const uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*su,uv.getY(i)*sv);g.setAttribute("uv2",uv);return g;}
  const shade=(m)=>{m.castShadow=m.receiveShadow=true;return m;};
  function neutral(color,rough,rep,seed,amp){const t=new T.CanvasTexture(noiseCanvas(256,seed,.78,amp));t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(rep,rep);t.encoding=T.sRGBEncoding;
    t.anisotropy=renderer.capabilities.getMaxAnisotropy();return new T.MeshStandardMaterial({color:new T.Color(color).convertSRGBToLinear(),roughness:rough,metalness:0,map:t});}

  /* ---------- cielo, sol y entorno ---------- */
  const skyU={sunDir:{value:new T.Vector3(0,1,0)},zen:{value:new T.Color()},hor:{value:new T.Color()},sunCol:{value:new T.Color()},gnd:{value:new T.Color()},cloud:{value:.42}};
  const skyMat=new T.ShaderMaterial({uniforms:skyU,vertexShader:SKY_VS,fragmentShader:SKY_FS,side:T.BackSide,depthWrite:false});
  const sky=new T.Mesh(new T.SphereGeometry(150,48,24),skyMat);sky.frustumCulled=false;sky.renderOrder=-1;sky.userData.noAO=true;scene.add(sky);
  const envScene=new T.Scene();envScene.add(new T.Mesh(new T.SphereGeometry(40,48,24),skyMat));
  const sun=new T.DirectionalLight(0xffffff,3);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.0004;sun.shadow.normalBias=.02;
  scene.add(sun);scene.add(sun.target);
  let env=null,envTimer=0,hour=.25;
  const lerpC=(a,b,t)=>new T.Color().setRGB(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t);
  function setHour(h){hour=h;
    const az=1.9-h*3.8,el=(4+46*Math.sin(Math.PI*h))*Math.PI/180,d=new T.Vector3(Math.cos(el)*Math.sin(az),Math.sin(el),Math.cos(el)*Math.cos(az));
    const t=T.MathUtils.smoothstep(Math.sin(el),.06,.62);
    skyU.sunDir.value.copy(d);
    skyU.sunCol.value.copy(lerpC([1,.38,.12],[1,.9,.76],t));
    skyU.zen.value.copy(lerpC([.1,.14,.3],[.2,.34,.66],t));
    skyU.hor.value.copy(lerpC([.95,.58,.38],[.66,.75,.86],t));
    skyU.gnd.value.copy(lerpC([.08,.07,.06],[.2,.18,.15],t));
    sun.color.copy(lerpC([1,.52,.26],[1,.95,.86],t));sun.intensity=1.7+1.6*t;
    if(scene.fog)scene.fog.color.copy(skyU.hor.value);
    clearTimeout(envTimer);envTimer=setTimeout(makeEnv,env?60:0);placeSun();R.dirty=true;}
  function makeEnv(){const old=env;env=pm.fromScene(envScene,0,.1,100);scene.environment=env.texture;if(old)old.dispose();R.dirty=true;}
  function placeSun(){const S=SCENES[R.id]||SCENES.muro,t=new T.Vector3(...S.target);
    sun.target.position.copy(t);sun.position.copy(t).addScaledVector(skyU.sunDir.value,40);
    Object.assign(sun.shadow.camera,{left:-S.shadow,right:S.shadow,top:S.shadow,bottom:-S.shadow,near:1,far:90});sun.shadow.camera.updateProjectionMatrix();}

  /* ---------- escenas ---------- */
  const groups={};
  // Suelo: pasto (verde apagado con ruido) y un patio de losas debajo de la escena
  const ground=new T.Group();
  {const lawn=new T.Mesh(new T.CircleGeometry(140,64).rotateX(-Math.PI/2),neutral(0x55643a,.97,220,3,.6));lawn.receiveShadow=true;lawn.position.y=-.004;ground.add(lawn);
    const st=new T.CanvasTexture(slabCanvas());st.wrapS=st.wrapT=T.RepeatWrapping;st.repeat.set(5,5);st.encoding=T.sRGBEncoding;st.anisotropy=renderer.capabilities.getMaxAnisotropy();
    const patio=new T.Mesh(new T.PlaneGeometry(14,14).rotateX(-Math.PI/2),new T.MeshStandardMaterial({color:new T.Color(0xa8a194).convertSRGBToLinear(),roughness:.9,map:st}));
    patio.receiveShadow=true;ground.add(patio);}
  const concrete=()=>neutral(0xb9b4aa,.88,2,5,.5);
  // Muro: frente con relieve real (desplazamiento) sobre un cuerpo de muro, con remate y zócalo neutros
  {const g=groups.muro=new T.Group();const W=4.4,H=2.7,D=.34;
    const body=use(shade(new T.Mesh(boxUV(new T.BoxGeometry(W,H,D-.006)),flat)),flat);body.position.y=H/2;g.add(body);
    const front=use(shade(new T.Mesh(scaleUV(new T.PlaneGeometry(W,H,440,270),W/TILE,H/TILE),mat)),mat);front.position.set(0,H/2,D/2);front.userData.lift=true;g.add(front);
    const cap=shade(new T.Mesh(new T.BoxGeometry(W+.12,.08,D+.14),concrete()));cap.position.y=H+.04;g.add(cap);
    const foot=shade(new T.Mesh(new T.BoxGeometry(W+.3,.06,D+.7),concrete()));foot.position.y=.03;g.add(foot);
    g.add(ground);}
  // Piso mojado: el material como piso grande con charcos que reflejan una pérgola de hormigón y el cielo
  let water=null;
  {const g=groups.piso=new T.Group();const S=60;
    const fl=use(shade(new T.Mesh(scaleUV(new T.PlaneGeometry(S,S).rotateX(-Math.PI/2),S/TILE,S/TILE),flat)),flat);fl.castShadow=false;g.add(fl);
    const cm=concrete();
    for(const z of [-6,-10.2])for(const x of [-3.4,0,3.4]){const c=shade(new T.Mesh(new T.CylinderGeometry(.19,.21,3.3,40),cm));c.position.set(x,1.65,z);g.add(c);}
    for(const z of [-6,-10.2]){const b=shade(new T.Mesh(new T.BoxGeometry(7.4,.36,.42),cm));b.position.set(0,3.48,z);g.add(b);}
    for(let i=0;i<9;i++){const b=shade(new T.Mesh(new T.BoxGeometry(.16,.2,4.7),cm));b.position.set(-3.4+i*.85,3.76,-8.1);g.add(b);}
    const bench=shade(new T.Mesh(new T.BoxGeometry(1.8,.45,.5),cm));bench.position.set(-2.2,.225,-2.6);bench.rotation.y=.35;g.add(bench);
    const blob=new T.CanvasTexture(blobCanvas());const WS=24;
    water=new T.Reflector(new T.PlaneGeometry(WS,WS),{textureWidth:1024,textureHeight:1024,clipBias:.002,
      shader:{uniforms:{color:{value:null},tDiffuse:{value:null},textureMatrix:{value:null},tHeight:{value:null},tBlob:{value:blob},rep:{value:new T.Vector2(WS/TILE,WS/TILE)},level:{value:.72}},vertexShader:WATER_VS,fragmentShader:WATER_FS}});
    water.material.uniforms.color.value=new T.Color(.92,.95,1);
    Object.assign(water.material,{transparent:true,depthWrite:false,blending:T.CustomBlending,blendSrc:T.OneFactor,blendDst:T.OneMinusSrcAlphaFactor,blendSrcAlpha:T.OneFactor,blendDstAlpha:T.OneMinusSrcAlphaFactor});
    water.rotation.x=-Math.PI/2;water.position.y=.012;water.userData.noAO=true;water.renderOrder=2;g.add(water);}
  // Mesa: un jarrón y una esfera con el material sobre una mesa de madera, al aire libre
  {const g=groups.mesa=new T.Group();const top=.75;
    const wood=neutral(0x6b4e3a,.58,1,9,.8);wood.map.repeat.set(4,.6);
    const tt=shade(new T.Mesh(new T.BoxGeometry(1.8,.06,1,1,1,1),wood));tt.position.y=top-.03;g.add(tt);
    for(const [x,z] of [[-.82,-.42],[.82,-.42],[-.82,.42],[.82,.42]]){const l=shade(new T.Mesh(new T.BoxGeometry(.07,top-.06,.07),wood));l.position.set(x,(top-.06)/2,z);g.add(l);}
    const prof=[[0,0],[.1,0],[.13,.012],[.16,.06],[.19,.16],[.2,.25],[.185,.34],[.14,.43],[.095,.5],[.085,.54],[.1,.58],[.104,.6],[.09,.6],[0,.6]].map(([x,y])=>new T.Vector2(x,y));
    const lathe=new T.LatheGeometry(prof,180);let len=0;for(let i=1;i<prof.length;i++)len+=prof[i].distanceTo(prof[i-1]);
    const vase=use(shade(new T.Mesh(scaleUV(lathe,Math.max(1,Math.round(2*Math.PI*.18/TILE*2)),len/TILE*1.4),mat)),mat);vase.position.set(-.22,top,-.05);g.add(vase);
    const sp=use(shade(new T.Mesh(scaleUV(new T.SphereGeometry(.15,160,80),2,1),mat)),mat);sp.position.set(.36,top+.15,.16);g.add(sp);
    const plate=shade(new T.Mesh(new T.CylinderGeometry(.2,.17,.025,64),neutral(0xe9e4da,.35,1,4,.25)));plate.position.set(.36,top+.0125,.16);sp.position.y=top+.025+.15;g.add(plate);
    g.userData.ground=true;}
  Object.values(groups).forEach(g=>{g.visible=false;scene.add(g);});

  /* ---------- post-proceso ---------- */
  const HF=T.HalfFloatType,isGL2=renderer.capabilities.isWebGL2;
  T.SSAOShader.fragmentShader=T.SSAOShader.fragmentShader.replace("vec3( 1.0 - occlusion )","vec3( 1.0 - occlusion * 0.8 )");
  const rt=new T.WebGLRenderTarget(4,4,{type:HF,samples:isGL2?4:0});
  const composer=new T.EffectComposer(renderer,rt);
  const pass=new T.RenderPass(scene,cam);
  const ssao=new T.SSAOPass(scene,cam,4,4);
  ssao.beautyRenderTarget.dispose();ssao.beautyRenderTarget=new T.WebGLRenderTarget(4,4,{type:HF,samples:isGL2?4:0});
  ssao.ssaoMaterial.uniforms.tDiffuse.value=ssao.beautyRenderTarget.texture;
  ssao.overrideVisibility=function(){const c=this._visibilityCache;this.scene.traverse(x=>{c.set(x,x.visible);if(x.isPoints||x.isLine||x.userData.noAO)x.visible=false;});};
  ssao.minDistance=.00001;ssao.maxDistance=.004;
  const bloom=new T.UnrealBloomPass(new T.Vector2(4,4),.22,.55,1.6);
  const grade=new T.ShaderPass(GRADE);
  composer.addPass(pass);composer.addPass(ssao);composer.addPass(bloom);composer.addPass(grade);
  let aoOn=true;
  function setAO(v){aoOn=v;ssao.enabled=v;pass.enabled=!v;}
  setAO(true);

  const R={id:null,on:false,dirty:true,
    scenes:SCENES,
    set(id){R.id=id;R.on=true;Object.entries(groups).forEach(([k,g])=>g.visible=k===id);
      scene.traverse(x=>{if(x.material&&x.material.isMeshStandardMaterial)x.material.envMapIntensity=ENVI;});flat.envMapIntensity=mat.envMapIntensity=ENVI;
      const S=SCENES[id];if(ground.parent!==groups[id]&&(id==="mesa"||id==="muro"))groups[id].add(ground);
      scene.fog=new T.FogExp2(skyU.hor.value.clone(),S.fog);ssao.kernelRadius=S.ao;
      if(!env)setHour(hour);else placeSun();R.dirty=true;return S;},
    setHour,get hour(){return hour;},
    // Copia los mapas actuales al material sin desplazamiento y al agua (la altura define dónde se junta el agua)
    sync(tex,k){for(const s of ["map","normalMap","roughnessMap","metalnessMap","aoMap"])flat[s]=mat[s];flat.normalScale.copy(mat.normalScale);flat.envMapIntensity=mat.envMapIntensity;flat.aoMapIntensity=mat.aoMapIntensity;flat.needsUpdate=true;
      if(water){water.material.uniforms.tHeight.value=tex.height;water.material.uniforms.rep.value.set(24/TILE*k,24/TILE*k);}R.dirty=true;},
    setDisp(d){for(const m of matMeshes)if(m.userData.lift)m.position.z=.17+d/2;R.dirty=true;},
    setSolo(sm){for(const m of matMeshes)m.material=sm||m.userData.base;R.dirty=true;},
    size(W,H,pr){composer.setPixelRatio(pr);composer.setSize(W,H);ssao.setSize(Math.round(W*pr),Math.round(H*pr));R.dirty=true;},
    render(){sky.position.copy(cam.position);
      ssao.ssaoMaterial.uniforms.cameraProjectionMatrix.value.copy(cam.projectionMatrix);
      ssao.ssaoMaterial.uniforms.cameraInverseProjectionMatrix.value.copy(cam.projectionMatrixInverse);
      composer.render();R.dirty=false;},
    // Captura a 3840×2160 (16:9) centrada en el objeto, con sombras más finas; después vuelve todo a la vista
    async capture(W,H,restore){
      const prev=new T.Vector2();renderer.getSize(prev);const pr=renderer.getPixelRatio();
      sun.shadow.mapSize.set(4096,4096);if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}
      renderer.setPixelRatio(1);renderer.setSize(W,H,false);cam.clearViewOffset();cam.aspect=W/H;cam.updateProjectionMatrix();
      composer.setPixelRatio(1);composer.setSize(W,H);ssao.setSize(W,H);
      R.render();R.render(); // dos pasadas: la primera arma reflejos y sombras con el tamaño nuevo
      const blob=await new Promise(res=>canvas.toBlob(res,"image/png"));
      sun.shadow.mapSize.set(2048,2048);if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}
      renderer.setPixelRatio(pr);restore();R.dirty=true;return blob;},
    setAO,
  };
  return R;
};
})();
