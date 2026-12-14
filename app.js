import {acceleration,clockTime,fanPWM,filamentArea,motionTimeline} from './motion.js'
import {bodyDiameter} from './supports.js'
import {demo} from './demo.js'
import {generate} from './klipper.js'
import {compatible3MFSettings,read3MF} from './three-mf.js'
import * as T from 'three'
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js'
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js'
const $=id=>document.getElementById(id),view=$('view'),scene=new T.Scene(),camera=new T.PerspectiveCamera(38,1,.1,3000),renderer=new T.WebGLRenderer({alpha:true,antialias:true})
view.prepend(renderer.domElement);renderer.setPixelRatio(Math.min(devicePixelRatio,2))
camera.up.set(0,0,1)
const controls=new OrbitControls(camera,renderer.domElement),draw=()=>renderer.render(scene,camera)
controls.addEventListener('change',draw)
new ResizeObserver(()=>{camera.aspect=view.clientWidth/view.clientHeight;camera.updateProjectionMatrix();renderer.setSize(view.clientWidth,view.clientHeight);draw()}).observe(view)
const grid=new T.GridHelper(245,49,0x8fa2b3,0xcdd7df)
grid.rotation.x=Math.PI/2;grid.position.set(122.5,122.5,-.08)
const lamp=new T.DirectionalLight(0xffffff,2.4)
lamp.position.set(3,-4,8)
const mesh=new T.Mesh(new T.BufferGeometry(),new T.MeshStandardMaterial({color:0x52cfb5,flatShading:true,side:T.DoubleSide,roughness:.65}))
const lines=new T.LineSegments(new T.BufferGeometry(),new T.LineBasicMaterial({vertexColors:true}))
const partialGeometry=new T.BufferGeometry()
const partialPosition=new T.BufferAttribute(new Float32Array(6),3).setUsage(T.DynamicDrawUsage)
partialGeometry.setAttribute('position',partialPosition)
const partialLine=new T.LineSegments(partialGeometry,new T.LineBasicMaterial())
partialLine.frustumCulled=false;partialLine.visible=false
lines.add(partialLine)
const nozzle=new T.Mesh(new T.ConeGeometry(1.1,3,12),new T.MeshBasicMaterial({color:0x26384d}))
nozzle.rotation.x=-Math.PI/2;nozzle.visible=false
lines.visible=false;scene.add(grid,mesh,lines,nozzle,lamp,new T.HemisphereLight(0xe4f4ff,0x8495ba,1.65))
let size,job,result,ends,moveEnds,isolated=false
let project3MF=null,manualMode=false
const manualPoints=[]
const supportMarkers=new T.Group()
const markerGeometry=new T.SphereGeometry(.72,12,8)
const markerMaterials=['#1664b5','#1b8053','#c33645'].map(color=>new T.MeshBasicMaterial({color}))
scene.add(supportMarkers)
const colors=['#07816b','#245ab3','#4c7282','#c72647','#7c8795','#a46e00','#802aaa','#bd5d12','#af427c'],types=['Parede','Interior','Superfície','Precisa de suporte','Viagem','Ponte','Suporte','Balanço com apoio parcial','Interface do suporte']
const severityColors=['#627583','#627583','#627583','#c72647','#7c8795','#a46e00','#802aaa','#bd5d12','#802aaa']
const severityLegend=[[0,'Trajetória comum'],[5,'Ponte ancorada'],[7,'Apoio parcial'],[3,'Precisa de suporte'],[6,'Estrutura de suporte'],[4,'Viagem']]
const heightRamp=['#1c6ec0','#008578','#838818','#ca6b17','#bd3655']
let layerPalette=[],legendEntries=[]
function prepareColors(){
 const mode=$('colorMode').value
 if(mode==='type'||mode==='severity'){
  const palette=mode==='type'?colors:severityColors
  legendEntries=(mode==='type'?types.map((label,i)=>[i,label]):severityLegend).map(([i,label])=>[palette[i],label])
  const converted=palette.map(value=>new T.Color(value).toArray())
  layerPalette=result.layers.map(()=>converted)
  return
 }
 const thickness=mode==='height'
 const values=result.layerTops.map((z,i)=>Math.round(1000*(thickness?z-(result.layerTops[i-1]??0):z)))
 const min=Math.min(...values),max=Math.max(...values)
 const label=value=>(value/1000).toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:3})+' mm'
 const prefix=thickness?'Espessura':'Z'
 legendEntries=min===max?[[heightRamp[0],prefix+' '+label(min)]]:
  heightRamp.map((color,i)=>[color,prefix+' '+label(min+(max-min)*i/(heightRamp.length-1))])
 const converted=heightRamp.map(value=>new T.Color(value).toArray())
 const travelColor=new T.Color(colors[4]).toArray()
 layerPalette=values.map(value=>{
  const index=min===max?0:Math.round((value-min)/(max-min)*(heightRamp.length-1))
  return colors.map((_,type)=>type===4?travelColor:converted[index])
 })
}
function mode(preview){
 mesh.visible=!preview;lines.visible=preview
 supportMarkers.visible=!preview
 if(preview)setManualMode(false)
 $('model').classList.toggle('active',!preview);$('paths').classList.toggle('active',preview)
 $('tools').hidden=$('playback').hidden=!preview
 if(!preview)stopPlayback()
 $('range').hidden=$('solo').hidden=!preview
 $('legend').innerHTML=preview?legendEntries.map(([color,label])=>'<span style="color:'+color+'">● '+label+'</span>').join(''):''
 if(preview){
  if(nozzle.visible)playbackAt(elapsed)
  else show()
 }else $('layer').textContent=manualMode?'Clique na peça para adicionar um ponto de suporte':'Arraste para girar • Scroll para ampliar'
 draw()
}
function reset(){
 timeline=null;$('playPosition').value=0;$('moveInfo').textContent=$('playTime').textContent=''
 $('download').disabled=$('export').disabled=true;$('confirm').checked=false;$('report').textContent=''
 job?.terminate();job=null;result=null;$('run').textContent='Fatiar modelo'
 $('paths').disabled=$('save').disabled=true
 $('stats').textContent=$('status').textContent='';mode(false);showManualPoints()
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
 mesh.geometry.dispose();mesh.geometry=g;size=s
 manualPoints.length=0;setManualMode(false);reset()
 $('name').textContent=name;$('size').textContent=s.toArray().map(v=>v.toFixed(2)).join(' × ')+' mm'
 fit()
}
function setManualMode(active){
 manualMode=active
 $('manualSupport').classList.toggle('active',active)
 $('manualSupport').setAttribute('aria-pressed',String(active))
 renderer.domElement.style.cursor=active?'crosshair':''
}
function showManualPoints(){
 supportMarkers.clear()
 manualPoints.forEach((p,i)=>{
  const success=result?.manualResults?.[i]
  const marker=new T.Mesh(markerGeometry,markerMaterials[success===undefined?0:success?1:2])
  marker.position.set(p.x,p.y,p.z)
  supportMarkers.add(marker)
 })
 const failed=result?.manualResults?.filter(placed=>!placed).length??0
 $('manualCount').textContent=manualPoints.length+' pontos'+(failed?' · '+failed+' sem caminho até a mesa':'')
 $('undoSupport').disabled=$('clearSupports').disabled=!manualPoints.length
 draw()
}
$('manualSupport').onclick=()=>{
 setManualMode(!manualMode)
 mode(false)
}
$('undoSupport').onclick=()=>{manualPoints.pop();reset()}
$('clearSupports').onclick=()=>{manualPoints.length=0;reset()}
const raycaster=new T.Raycaster()
let supportPointer=null
renderer.domElement.addEventListener('pointerdown',event=>{
 supportPointer=manualMode&&event.button===0?{id:event.pointerId,x:event.clientX,y:event.clientY}:null
})
renderer.domElement.addEventListener('pointerup',event=>{
 const start=supportPointer
 supportPointer=null
 if(!manualMode||!start||event.pointerId!==start.id||Math.hypot(event.clientX-start.x,event.clientY-start.y)>5)return
 if(manualPoints.length>=48){$('manualCount').textContent='Limite de 48 pontos';return}
 const rect=renderer.domElement.getBoundingClientRect()
 raycaster.setFromCamera(new T.Vector2(2*(event.clientX-rect.left)/rect.width-1,1-2*(event.clientY-rect.top)/rect.height),camera)
 const hit=raycaster.intersectObject(mesh,false)[0]
 if(!hit||hit.point.z<=0)return
 const {x,y,z}=hit.point
 if(manualPoints.some(p=>Math.hypot(p.x-x,p.y-y,p.z-z)<.5))return
 manualPoints.push({x,y,z})
 reset()
})
function example(name){
 if(name==='Benchy (3MF)'){
  open3MF(Uint8Array.from(atob(BENCHY),letter=>letter.charCodeAt(0)).buffer,'benchy.3mf')
  $('settings').requestSubmit()
  return
 }
 clear3MF()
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
function clear3MF(){
 project3MF=null
 $('importProfile').hidden=true
}
function show3MFSettings(){
 const settings=$('settings').elements
 const options=compatible3MFSettings(project3MF.data.profile,+settings.w.value)
 $('profileOptions').replaceChildren(...options.map(([name,label,value])=>{
  const row=document.createElement('label'),box=document.createElement('input')
  box.type='checkbox';box.value=name;box.style.width='auto'
  row.append(label+' · '+(name==='infillPattern'?
   Array.from(settings[name].options).find(option=>+option.value===value).text:String(value)),box)
  return row
 }))
 $('applyProfile').hidden=!options.length
 $('profileNote').textContent=project3MF.data.profile?
  'Perfil Vyper ativo. Marque os valores do 3MF que deseja aproveitar. Valores fora dos limites do perfil atual ficam fora da lista.':
  'Geometria importada. O perfil Vyper está ativo.'
}
$('applyProfile').onclick=()=>{
 const settings=$('settings').elements
 const selected=Array.from($('profileOptions').querySelectorAll('input:checked'),box=>box.value)
 if(!selected.length)return
 for(const [name,,value] of compatible3MFSettings(project3MF.data.profile,+settings.w.value)){
  if(selected.includes(name))settings[name].value=value
 }
 info()
 $('settings').requestSubmit()
}
$('plate3MF').onchange=()=>{
 try{
  load(project3MF.data.geometry(+$('plate3MF').value),project3MF.name)
  $('settings').requestSubmit()
 }catch(err){$('status').textContent='Falha ao abrir a placa. '+err.message}
}
function open3MF(buffer,name){
 const data=read3MF(buffer)
 load(data.geometry(0),name)
 project3MF={name,data}
 $('plate3MF').replaceChildren(...data.plates.map((plate,i)=>new Option(plate,i)))
 $('plateControl').hidden=data.plates.length<2
 $('importProfile').hidden=false
 show3MFSettings()
}
$('file').onchange=async e=>{
 let f=e.target.files[0];if(!f)return
 e.target.value=''
 try{
  if(f.size>30000000)throw Error('Máximo de 30 MB')
  const buffer=await f.arrayBuffer()
  if(/\.3mf$/i.test(f.name)){
   open3MF(buffer,f.name)
  }else{
   load(new STLLoader().parse(buffer),f.name)
   clear3MF()
  }
 }
 catch(err){$('status').textContent='Importação falhou. Modelo anterior mantido. '+err.message}
}
$('rotate').onclick=()=>load(mesh.geometry.clone().rotateX(Math.PI/2),$('name').textContent)
$('fit').onclick=()=>fit();$('up').onclick=()=>fit(true)
$('model').onclick=()=>mode(false);$('paths').onclick=()=>mode(true)
$('colorMode').onchange=()=>{if(result)preview(true)}
$('thinDetail').onclick=()=>{
 const {layer,x,y,z}=result.unresolvedDetails[0]
 stopPlayback()
 only=false;$('only').classList.remove('active')
 isolated=true;$('solo').classList.add('active')
 $('range').value=layer
 preview(true)
 controls.target.set(x,y,z)
 camera.position.set(x,y-.002,z+Math.max(12,size.length()/4))
 controls.update();draw()
 $('moveInfo').textContent='Detalhe abaixo da largura mínima · X '+x.toFixed(2)+' · Y '+y.toFixed(2)+' mm'
}
function show(playhead){
 let i=+$('range').value,start=isolated?ends[i-1]:0
 lines.geometry.setDrawRange(start,(playhead??ends[i])-start)
 if(playhead===undefined)partialLine.visible=false
 const z=result.layerTops[i-1],height=z-(result.layerTops[i-2]??0)
 $('layer').textContent='Camada '+i+' / '+result.layers.length+'　 Z '+z.toFixed(3)+' mm'+
  (result.params.adaptiveHeight?' · altura '+height.toFixed(3)+' mm':'');draw()
}
$('range').oninput=()=>{stopPlayback();$('moveInfo').textContent='';show()}
$('solo').onclick=()=>{
 isolated=!isolated;$('solo').classList.toggle('active',isolated)
 if(nozzle.visible)playbackAt(elapsed)
 else show()
}
let only=false,travel=false
const visible=t=>only?(t===6||t===8):travel||t!==4
function preview(keep=false){
 let target=keep?+$('range').value:project3MF?result.layers.length:
  result.layers.findIndex(l=>l.some(m=>[3,5].includes(m[5])))+1
 if(!keep){only=false;$('only').classList.remove('active')}
 for(let [id,t] of [['jump',5],['need',3],['only',6]])$(id).disabled=!result.layers.some(l=>l.some(m=>m[5]===t))
 $('thinDetail').disabled=!result.unresolvedDetails.length

 let size=0
 for(let layer of result.layers)for(let move of layer)if(visible(move[5]))size+=6
 const pts=new Float32Array(size),rgb=new Float32Array(size)
 prepareColors()
 let cursor=0
 ends=[0]
 moveEnds=[]
 for(const [index,layer] of result.layers.entries()){
  const palette=layerPalette[index]
  const prefix=new Uint32Array(layer.length+1)
  prefix[0]=cursor/3
  for(let i=0;i<layer.length;i++){
   const [x,y,u,v,z,t]=layer[i]
   if(visible(t)){
    pts.set([x,y,z,u,v,z],cursor)
    rgb.set(palette[t],cursor);rgb.set(palette[t],cursor+3)
    cursor+=6
   }
   prefix[i+1]=cursor/3
  }
  moveEnds.push(prefix)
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
 p.manualSupports=manualPoints.slice()
 const highest=p.adaptiveHeight?p.maxLayer:p.h
 if(p.adaptiveHeight&&p.minLayer>p.maxLayer){
  $('status').textContent='A altura adaptativa mínima deve ser menor ou igual à máxima.';return
 }
 if(p.wallWidth<Math.max(p.w*.5,highest/.75)-1e-9||p.wallWidth>p.w*1.5+1e-9){
  $('status').textContent='Confira a largura da parede para o bico e a altura de camada selecionados.';return
 }
 if(highest>p.w*.75+1e-9||size.x>243||size.y>243||size.z>260){$('status').textContent='Confira a área útil de 243 × 243 × 260 mm e a altura de camada (até 75% do bico).';return}
 job=new Worker(url);$('run').textContent='Cancelar'
 job.onerror=()=>{reset();$('status').textContent='Falha no processamento'}
 job.onmessage=({data})=>{
  if('pct'in data){$('status').textContent='Fatiando… '+data.pct+'%';return}
  reset();if(data.error){$('status').textContent=data.error;return}
  result={...data,params:p,height:size.z};showManualPoints();preview();$("download").disabled=$("export").disabled=false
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
   stopPlayback()
   $('range').value=k+1;isolated=true;$('solo').classList.add('active')
   only=false;$('only').classList.remove('active');preview(true);fit(true);break
  }
 }
}
$('only').onclick=()=>{stopPlayback();only=!only;$('only').classList.toggle('active',only);if(only){isolated=false;$('solo').classList.remove('active');$('range').value=result.layers.length}preview(true)}
$('travel').onclick=()=>{travel=!travel;$('travel').classList.toggle('active',travel);preview(true)}
function info(){
 const f=$('settings').elements
 $('adaptiveHeightOptions').hidden=f.minLayer.disabled=f.maxLayer.disabled=!f.adaptiveHeight.checked
 $('adaptiveWallOptions').hidden=f.thinWalls.disabled=!f.adaptiveWalls.checked
 const style=+f.style.value
 const notes=['Suporte automático desativado.','Palitos verticais com desvio se necessário.',
  'Árvore com ramos que podem se unir em diferentes alturas.',
  'Faixas verticais com contorno e linhas internas.',
  'Troncos retos com ramos unidos perto dos alvos.']
 const diameter=[1,2,4].includes(style)?' Corpo de aproximadamente '+bodyDiameter(+f.w.value,style,+f.trunkScale.value/100).toFixed(2)+' mm.':''
 const gap=f.adaptiveHeight.checked?f.gap.value+' camadas de altura variável':(f.h.value*f.gap.value).toFixed(2)+' mm'
 $('tip').textContent=notes[style]+diameter+' Folga de '+gap+'.'

}
$('settings').addEventListener('input',info);info()
$('settings').elements.w.onchange=()=>{
 const {w,h,wallWidth,minLayer,maxLayer}=$('settings').elements
 wallWidth.value=w.value
 wallWidth.min=(+w.value*.5).toFixed(2)
 wallWidth.max=(+w.value*1.5).toFixed(2)
 h.max=Math.min(.4,+w.value*.75).toFixed(2)
 if(+h.value>+h.max)h.value=h.max
 minLayer.max=maxLayer.max=h.max
 if(+maxLayer.value>+maxLayer.max)maxLayer.value=maxLayer.max
 if(+minLayer.value>+maxLayer.value)minLayer.value=Math.max(.06,+maxLayer.value*.8).toFixed(3)
 info()
 if(project3MF)show3MFSettings()
 $('settings').requestSubmit()
}
const formValues=form=>Object.fromEntries([...new FormData(form)].map(([k,v])=>[k,+v]))
let timeline=null,frame=0,elapsed=0,lastFrame=0
function stopPlayback(){
 cancelAnimationFrame(frame)
 frame=0;lastFrame=0;nozzle.visible=false;partialLine.visible=false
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
 const t=lifting?0:Math.max(0,Math.min(1,(time-start)/(layer.ends[i]-start||1)))
 const height=lifting?Math.min(z,layer.lastZ+(time-layer.start)*4):z
 const nextX=x+(u-x)*t,nextY=y+(v-y)*t
 nozzle.position.set(nextX,nextY,height+1.5)
 partialLine.visible=t>0&&t<1&&visible(type)
 if(partialLine.visible){
  partialPosition.array.set([x,y,z,nextX,nextY,z])
  partialPosition.needsUpdate=true
  partialLine.material.color.fromArray(layerPalette[layer.index][type])
 }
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
 show(moveEnds[layer.index][i+(t===1?1:0)])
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
try{example('Benchy (3MF)')}
catch(err){
 example('Ponte e aba')
 $('status').textContent='Falha ao abrir o Benchy. '+err.message
}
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
