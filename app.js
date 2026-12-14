import {acceleration,clockTime,fanPWM,filamentArea,motionTimeline} from './motion.js'
import {bodyDiameter} from './supports.js'
import {demo} from './demo.js'
import {generate} from './klipper.js'
import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js'
const $=id=>document.getElementById(id),view=$('view'),scene=new T.Scene(),camera=new T.PerspectiveCamera(38,1,.1,3000),renderer=new T.WebGLRenderer({alpha:true,antialias:true})
view.prepend(renderer.domElement);renderer.setPixelRatio(Math.min(devicePixelRatio,2))
camera.up.set(0,0,1)
const controls=new OrbitControls(camera,renderer.domElement),draw=()=>renderer.render(scene,camera)
controls.addEventListener('change',draw)
new ResizeObserver(()=>{camera.aspect=view.clientWidth/view.clientHeight;camera.updateProjectionMatrix();renderer.setSize(view.clientWidth,view.clientHeight);draw()}).observe(view)
const grid=new T.GridHelper(245,49,0x7790a9,0x39495c)
grid.rotation.x=Math.PI/2;grid.position.set(122.5,122.5,-.08)
const lamp=new T.DirectionalLight(0xffffff,2.4)
lamp.position.set(3,-4,8)
const mesh=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:0x52cfb5,flatShading:true,side:T.DoubleSide,roughness:.65}))
const lines=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({vertexColors:true}))
const nozzle=new T.Mesh(new T.ConeGeometry(1.1,3,12),new T.MeshBasicMaterial({color:0xffffff}))
nozzle.rotation.x=-Math.PI/2;nozzle.visible=false
lines.visible=false;scene.add(grid,mesh,lines,nozzle,lamp,new T.HemisphereLight(0xe4f4ff,0x8495ba,1.65))
let size,job,result,ends,isolated=false
const colors=['#55e7c4','#79abff','#bed3dd','#ff635c','#8790a3','#ffdb47','#e98eff','#ffa65c','#ff9ad0'],types=['Parede','Interior','Superfície','Precisa de suporte','Viagem','Ponte','Suporte','Balanço com apoio parcial','Interface do suporte']
function mode(preview){
 mesh.visible=!preview;lines.visible=preview
 $('model').classList.toggle('active',!preview);$('paths').classList.toggle('active',preview)
 $('tools').hidden=$('playback').hidden=!preview
 if(!preview)stopPlayback()
 $('range').hidden=$('solo').hidden=!preview
 $('legend').innerHTML=preview?types.map((t,i)=>'<span style="color:'+colors[i]+'">● '+t+'</span>').join(''):''
 if(preview)show();else $('layer').textContent='Arraste para girar • Scroll para ampliar'
 draw()
}
function reset(){
 timeline=null;$('playPosition').value=0;$('moveInfo').textContent=$('playTime').textContent=''
 $('download').disabled=$('export').disabled=true;$('confirm').checked=false;$('report').textContent=''
 job?.terminate();job=null;result=null;$('run').textContent='Fatiar modelo'
 $('paths').disabled=$('save').disabled=true
 $('stats').textContent=$('status').textContent='';mode(false)
}
function fit(top=false){
 controls.target.set(122.5,122.5,size.z/2)
 let d=Math.max(10,size.length())*(top?1.48:1.65)/Math.min(1,camera.aspect)
 camera.position.copy(controls.target).addScaledVector(top?new T.Vector3(0,-.0001,1):new T.Vector3(.54,-.66,.53),d)
 controls.update();draw()
}
function load(g,name){
 if(g.index)g=g.toNonIndexed()
 g.computeBoundingBox();let s=g.boundingBox.getSize(new T.Vector3())
 if(!Number.isFinite(s.length())||Math.min(...s.toArray())<=0||g.attributes.position.count>1500000)throw Error('STL inválido ou acima de 500 mil faces')
 g.center();g.translate(122.5,122.5,s.z/2);g.computeVertexNormals()
 mesh.geometry.dispose();mesh.geometry=g;size=s;reset()
 $('name').textContent=name;$('size').textContent=s.toArray().map(v=>v.toFixed(2)).join(' × ')+' mm'
 fit()
}
function example(name){
 let g
 if(name==='Ponte e aba')g=demo()
 else if(name==='Flange'){
  let shape=new T.Shape();shape.absarc(0,0,32,0,Math.PI*2,false)
  for(let i=-1;i<6;i++){
   let hole=new T.Path(),a=i*Math.PI/3
   hole.absarc(i<0?0:23*Math.cos(a),i<0?0:23*Math.sin(a),i<0?12:3,0,2*Math.PI,true);shape.holes.push(hole)
  }
  g=new T.ExtrudeGeometry(shape,{depth:8,bevelEnabled:false,curveSegments:32})
 }else g=name==='Cubo 20 mm'?new T.BoxGeometry(20,20,20):new T.CylinderGeometry(28,8,14,64).rotateX(Math.PI/2)
 load(g,name)
}
$('examples').onchange=e=>{if(e.target.value)example(e.target.value);e.target.value=''}
$('openfile').onclick=()=>$('file').click()
$('file').onchange=async e=>{
 let f=e.target.files[0];if(!f)return
 e.target.value=''
 try{if(f.size>30000000)throw Error('Máximo de 30 MB')
 load(new STLLoader().parse(await f.arrayBuffer()),f.name)}
 catch(err){$('status').textContent='Importação falhou. Modelo anterior mantido. '+err.message}
}
$('rotate').onclick=()=>load(mesh.geometry.clone().rotateX(Math.PI/2),$('name').textContent)
$('fit').onclick=()=>fit();$('up').onclick=()=>fit(true)
$('model').onclick=()=>mode(false);$('paths').onclick=()=>mode(true)
function show(){
 let i=+$('range').value,start=isolated?ends[i-1]:0
 lines.geometry.setDrawRange(start,ends[i]-start)
 $('layer').textContent='Camada '+i+' / '+result.layers.length+'　 Z '+(i*result.params.h).toFixed(2)+' mm';draw()
}
$('range').oninput=()=>{stopPlayback();$('moveInfo').textContent='';show()}
$('solo').onclick=()=>{isolated=!isolated;$('solo').classList.toggle('active',isolated);show()}
let only=false,travel=false
function preview(keep=false){
 let target=keep?+$('range').value:result.layers.findIndex(l=>l.some(m=>[3,5].includes(m[5])))+1
 if(!keep){only=false;$('only').classList.remove('active')}
 for(let [id,t] of [['jump',5],['need',3],['only',6]])$(id).disabled=!result.layers.some(l=>l.some(m=>m[5]===t))

 const visible=t=>only?(t===6||t===8):travel||t!==4
 let size=0
 for(let layer of result.layers)for(let move of layer)if(visible(move[5]))size+=6
 const pts=new Float32Array(size),rgb=new Float32Array(size)
 const palette=colors.map(c=>new T.Color(c).toArray())
 let cursor=0
 ends=[0]
 for(let layer of result.layers){
  for(let [x,y,u,v,z,t] of layer){
   if(!visible(t))continue
   pts.set([x,y,z,u,v,z],cursor)
   rgb.set(palette[t],cursor);rgb.set(palette[t],cursor+3)
   cursor+=6
  }
  ends.push(cursor/3)
 }
 lines.geometry.dispose();lines.geometry=new T.BufferGeometry()
 for(let [k,a] of [['position',pts],['color',rgb]])lines.geometry.setAttribute(k,new T.BufferAttribute(a,3))
 if(!keep){isolated=false;$('solo').classList.remove('active')}
 $('range').max=result.layers.length;$('range').value=target||result.layers.length
 $('paths').disabled=$('save').disabled=false
 preparePlayback()
 $('playTime').textContent='Estimativa '+clockTime(timeline.time)
 updateEstimate()
 $('status').textContent=result.warning+' '+result.bridges+' trechos de ponte • '+result.overhangs+' trechos em balanço com apoio parcial • '+result.risk+' trechos que pedem suporte ('+result.curvedSegments+' em curvas) • '+result.miss+' alvos sem apoio. '+(result.anchoredLayers?' '+result.anchoredLayers+' camadas com preenchimento ancorado nos suportes.':'')+(result.modelTips?' '+result.modelTips+' pontas apoiadas no modelo.':'')+(result.miss?' Revise os pontos antes de exportar.':'')

 mode(true)
}
const url=URL.createObjectURL(new Blob([WORKER],{type:'text/javascript'}))
$('settings').oninput=reset
$('settings').onsubmit=e=>{
 e.preventDefault();let cancel=!!job;reset();if(cancel)return
 let p=Object.fromEntries([...new FormData(e.target)].map(([k,v])=>[k,+v]))
 if(p.wallWidth<Math.max(p.w*.5,p.h/.75)||p.wallWidth>p.w*1.5){
  $('status').textContent='Confira a largura da parede para o bico e a altura de camada selecionados.';return
 }
 if(p.h>p.w*.75||size.x>243||size.y>243||size.z>260){$('status').textContent='Confira a área útil de 243 × 243 × 260 mm e a altura de camada (até 75% do bico).';return}
 job=new Worker(url);$('run').textContent='Cancelar'
 job.onerror=()=>{reset();$('status').textContent='Falha no processamento'}
 job.onmessage=({data})=>{
  if('pct'in data){$('status').textContent='Fatiando… '+data.pct+'%';return}
  reset();if(data.error){$('status').textContent=data.error;return}
  result={...data,params:p,height:size.z};preview();$("download").disabled=$("export").disabled=false
 }
 job.postMessage([mesh.geometry.attributes.position.array,p])
}
$('save').onclick=()=>{
 let out=['; ESTUDO INCOMPLETO - NAO IMPRIMIR | mm | XYZ absoluto | E relativo','; G90','; M83'],fmt=x=>x.toFixed(3)
 let first=true
 result.layers.forEach((layer,i)=>{
  if(!layer.length)return
  let [x,y,,,z]=layer[0]
  out.push('; Camada '+(i+1),'; G1 Z'+fmt(z)+' F300')
  if(first){out.push('; G1 X'+fmt(x)+' Y'+fmt(y)+' F6000');first=false}
  for(let [,,u,v,,t,s,e] of layer)out.push('; G1 X'+fmt(u)+' Y'+fmt(v)+(t===4?'':' E'+e.toFixed(6))+' F'+Math.floor(s*60)+' ; '+types[t])
 })
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([out.join('\n')]));a.download='estudo.gcode.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
for(let [id,t] of [['jump',5],['need',3]])$(id).onclick=()=>{
 let n=result.layers.length
 for(let j=0;j<n;j++){
  let k=(+$('range').value+j)%n
  if(result.layers[k].some(m=>m[5]===t)){
   $('range').value=k+1;isolated=true;$('solo').classList.add('active')
   only=false;$('only').classList.remove('active');preview(true);fit(true);break
  }
 }
}
$('only').onclick=()=>{only=!only;$('only').classList.toggle('active',only);if(only){isolated=false;$('solo').classList.remove('active');$('range').value=result.layers.length}preview(true)}
$('travel').onclick=()=>{travel=!travel;$('travel').classList.toggle('active',travel);preview(true)}
function info(){
 const f=$('settings').elements
 const style=+f.style.value
 const notes=['Somente análise de apoio.','Palitos verticais com desvio se necessário.',
  'Árvore com ramos que podem se unir em diferentes alturas.',
  'Faixas verticais com contorno e linhas internas.',
  'Troncos retos com ramos unidos perto dos alvos.']
 const diameter=[1,2,4].includes(style)?' Corpo de aproximadamente '+bodyDiameter(+f.w.value,style,+f.trunkScale.value/100).toFixed(2)+' mm.':''
 $('tip').textContent=notes[style]+diameter+' Folga de '+(f.h.value*f.gap.value).toFixed(2)+' mm.'

}
$('settings').addEventListener('input',info);info()
$('settings').elements.w.onchange=()=>{
 const {w,h,wallWidth}=$('settings').elements
 wallWidth.value=w.value
 h.max=Math.min(.4,+w.value*.75).toFixed(2)
 if(+h.value>+h.max)h.value=h.max
 info()
 $('settings').requestSubmit()
}
const formValues=form=>Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,+v]))
let timeline=null,frame=0,elapsed=0,lastFrame=0
function stopPlayback(){
 cancelAnimationFrame(frame)
 frame=0;lastFrame=0;nozzle.visible=false
 $('play').textContent='Reproduzir'
}
function updateEstimate(){
 $('stats').textContent=result.layers.length+' camadas • '+(result.fil/1000).toFixed(2)+' m • '+clockTime(timeline.time)+' de impressão estimada'
}
function preparePlayback(){
 if(timeline)return
 timeline=motionTimeline(result.layers,{...result.params,...formValues($('machine'))})
 elapsed=0
}
function locate(values,time,endAt){
 let lo=0,hi=values.length-1
 while(lo<hi){
  const mid=Math.floor((lo+hi)/2)
  if(endAt(values[mid])<time)lo=mid+1
  else hi=mid
 }
 return lo
}
function playbackAt(time){
 if(!timeline.layers.length)return
 const layer=timeline.layers[locate(timeline.layers,time,l=>l.end)]
 const i=locate(layer.ends,time,t=>t)
 const [x,y,u,v,z,type,speed,e]=layer.moves[i]
 const start=i?layer.ends[i-1]:layer.start+Math.abs(z-layer.lastZ)/4
 const lifting=time<start
 const t=lifting?0:Math.max(0,Math.min(1,(time-start)/(layer.ends[i]-start)))
 const height=lifting?Math.min(z,layer.lastZ+(time-layer.start)*4):z
 nozzle.position.set(x+(u-x)*t,y+(v-y)*t,height+1.5)
 nozzle.visible=true
 const profile={...result.params,...formValues($('machine'))}
 let previousType=type,fanLayer=layer.index
 if(lifting||type===4){
  previousType=0
  let j=i-1,k=timeline.layers.indexOf(layer)
  if(lifting)j=-1
  while(k>=0){
   const prior=timeline.layers[k]
   while(j>=0&&prior.moves[j][5]===4)j--
   if(j>=0){previousType=prior.moves[j][5];fanLayer=prior.index;break}
   k--;j=k>=0?timeline.layers[k].moves.length-1:-1
  }
 }
 const fan=Math.round(fanPWM(profile,previousType,fanLayer)*100/255)
 const flow=lifting||type===4?0:e*filamentArea*speed/Math.hypot(u-x,v-y)
 const kind=lifting?'Subida Z':types[type]
 $('moveInfo').textContent=kind+' · '+(lifting?4:speed).toFixed(1)+' mm/s · '+flow.toFixed(2)+' mm³/s · '+
  acceleration(profile,lifting?4:type,Math.hypot(u-x,v-y))+' mm/s² · bico '+profile.hot+' °C · mesa '+profile.bed+' °C · vento '+fan+'%'
 $('playTime').textContent=clockTime(time)+' / '+clockTime(timeline.time)+' · restam '+clockTime(timeline.time-time)
 $('playPosition').value=Math.round(1000*time/timeline.time)
 $('range').value=layer.index+1
 show()
}
function animatePlayback(now){
 if(lastFrame)elapsed=Math.min(timeline.time,elapsed+(now-lastFrame)/1000*Number($('playSpeed').value))
 lastFrame=now
 playbackAt(elapsed)
 if(elapsed<timeline.time)frame=requestAnimationFrame(animatePlayback)
 else{frame=0;lastFrame=0;$('play').textContent='Reproduzir'}
}
$('play').onclick=()=>{
 if(frame){cancelAnimationFrame(frame);frame=0;lastFrame=0;$('play').textContent='Reproduzir';return}
 preparePlayback()
 if(!timeline.time)return
 if(elapsed>=timeline.time)elapsed=0
 $('play').textContent='Pausar'
 frame=requestAnimationFrame(animatePlayback)
}
$('playPosition').oninput=()=>{
 const position=Number($('playPosition').value)
 preparePlayback()
 elapsed=timeline.time*position/1000
 playbackAt(elapsed)
}
example('Ponte e aba')
$('settings').requestSubmit()
$('machine').oninput=e=>{
 if(e.target.id!=='confirm')$('confirm').checked=false
 $('report').textContent=''
 if(result&&e.target.name==='retract'){
  const fraction=timeline?.time?elapsed/timeline.time:0
  timeline=null;preparePlayback();updateEstimate()
  elapsed=fraction*timeline.time
  if(nozzle.visible)playbackAt(elapsed)
  else $('playTime').textContent='Estimativa '+clockTime(timeline.time)
 }
}
$('machine').onsubmit=e=>{
 e.preventDefault()
 try{
  let profile={...result.params,...formValues(e.target)}
  let g=generate(result,profile)
  let a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([g.text]));a.download='Vyper-PLA-experimental.gcode';a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  $('report').textContent='Pico de '+g.peak.toFixed(2)+' mm³/s • '+g.trips+' retrações. Revise o arquivo em um visualizador antes de usar.'
 }catch(err){$('report').textContent='Exportação bloqueada. '+err.message}
}

$('download').onclick=()=>{$('panel').open=true;$('panel').scrollIntoView({behavior:'smooth',block:'start'})}
