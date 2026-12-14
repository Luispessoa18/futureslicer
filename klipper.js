const check=(ok,msg)=>{if(!ok)throw Error(msg)}
import {filamentArea as area,extrusionArea,flowFactor,acceleration,clockTime,fanPWM,motionTimeline} from './motion.js'
export function prism(a){
 let top=0
 for(let i=2;i<a.length;i+=3)top=Math.max(top,a[i])
 for(let i=0;i<a.length;i+=9){
  let [x,y,z,u,v,w,r,s,t]=a.subarray(i,i+9)
  let nz=(u-x)*(s-y)-(v-y)*(r-x)
  if(Math.abs(nz)>1e-6&&(Math.max(z,w,t)-Math.min(z,w,t)>.0001))return false
 }
 return true
}
export function generate(r,p){
 const {hot,bed,retract,fan,overhangFan=0,h,w,flow,speed}=p
 check(!r.omitted,'Há detalhes abaixo da largura mínima de extrusão.')
 check(!r.miss,'Restam '+r.miss+' alvos sem suporte. Ajuste os suportes ou a orientação da peça.')
 check(!r.risk||(r.tips&&r.layers.some(l=>l.some(m=>m[5]===6))),'Há regiões que exigem suporte. Adicione pontos manuais ou ative o suporte automático.')
 
 check(h>=.06&&h<=.75*w+1e-9&&[.2,.4,.6].includes(w)&&flow>=1&&flow<=10&&speed>=5&&speed<=100,'Perfil de ensaio limitado a 10 mm³/s e 100 mm/s. Confira bico e camada.')
 check(Number.isInteger(hot)&&hot>=185&&hot<=225&&Number.isInteger(bed)&&bed>=40&&bed<=70&&retract>=0&&retract<=4&&fan>=0&&fan<=100&&Number.isInteger(overhangFan)&&overhangFan>=0&&overhangFan<=100,'Parâmetros PLA inválidos.')
 check([p.flowPercent??100,p.detailFlow??100].every(n=>Number.isFinite(n)&&n>=80&&n<=120),'Ajuste de fluxo fora do intervalo de 80 a 120%.')
 check([acceleration(p,0),acceleration(p,1),acceleration(p,4),acceleration(p,7)].every(n=>Number.isInteger(n)&&n>=100&&n<=20000),'Aceleração fora do intervalo de 100 a 20000 mm/s².')
 const tops=p.adaptiveHeight?r.layerTops:r.layers.map((_,i)=>(i+1)*h)
 check(tops?.length===r.layers.length&&tops.length>0,'Plano de alturas ausente ou incompleto.')
 const end=tops.at(-1)
 check(end<=250&&r.height>0&&Math.abs(end-r.height)<(p.adaptiveHeight ? .001 : h+.001)&&end>=r.height-.001,'Altura fatiada incompatível com o modelo ou acima de 250 mm.')
 const layerDescription=p.adaptiveHeight?p.minLayer+'–'+p.maxLayer:h
 let out=['; Adaptive Slicer 0.3 | PLA | mm | nozzle '+w+' | layer '+layerDescription+' | model Z '+r.height.toFixed(3)+' | final layer Z '+end.toFixed(3),'M107','M104 S0','M190 S'+bed,'G28','G90','M83','M220 S100','M221 S100','M204 S'+acceleration(p,4),'G1 Z5 F240']
 const f=x=>Number(x.toFixed(4))
 let X,Y,Z,total=0,peak=0,trips=0,pwmNow=0,accelNow=acceleration(p,4),segments=0
 check(r.layers.every(layer=>layer.length>0),'Camada vazia')
 const estimate=motionTimeline(r.layers,p)
 out.splice(1,0,';TIME:'+Math.ceil(estimate.time))
 let lastProgress=-Infinity
 function progress(time,finished=false){
  if(!finished&&time-lastProgress<15)return
  lastProgress=time
  const remaining=Math.max(0,estimate.time-time)
  const percent=finished?100:Math.min(99,Math.floor(100*time/estimate.time))
  out.push('M73 P'+percent+' R'+Math.ceil(remaining/60))
  if(p.countdown)out.push('M117 '+(finished?'Impressao concluida':'Restam '+clockTime(remaining)))
 }
 for(let [i,layer] of r.layers.entries()){
  Z=f(tops[i])
  const height=p.adaptiveHeight?tops[i]-(tops[i-1]??0):h
  check(height>=.06-1e-9&&height<=w*.75+1e-9&&(!p.adaptiveHeight||
   (height>=p.minLayer-1e-9&&height<=p.maxLayer+1e-9)),'Altura individual da camada fora dos limites.')
  check(layer.length>0,'Camada vazia')
  out.push(';LAYER:'+i)
  if(!i){
   X=f(layer[0][0]);Y=f(layer[0][1])
   out.push('G1 X'+X+' Y'+Y+' F4800','M109 S'+hot)
   progress(0)
  }
  out.push('G1 Z'+Z+' F240')
  let kind=-1
  for(let [j,[x,y,u,v,z,t,s,e,width=w,crosses=false]] of layer.entries()){
   u=f(u);v=f(v)
   check(Math.min(X,Y,u,v)>=5&&Math.max(X,Y,u,v)<=240&&Math.abs(z-Z)<.0001&&Math.hypot(x-X,y-Y)<.0012,'Trajetória descontínua ou fora da margem de 5 mm.')
   let d=Math.hypot(u-X,v-Y),line='G1 X'+u+' Y'+v
   const accel=acceleration(p,t,d)
   if(accel!==accelNow){out.push('M204 S'+accel);accelNow=accel}
   if(t===4){
    check(e===0,'Viagem com extrusão')
    let pull=(crosses||(!p.avoidPerimeters&&d>=3))&&retract>0
    if(pull){out.push('G1 E-'+retract+' F1200');trips++}
    out.push(line+' F4800')
    if(pull)out.push('G1 E'+retract+' F1200')
   }else{
    const pwm=fanPWM(p,t,i)
    if(pwm!==pwmNow){
     out.push(pwm?'M106 S'+pwm:'M107')
     pwmNow=pwm
    }
    if(t!==kind){kind=t;out.push(";TYPE:"+["WALL","FILL","SKIN","OVERHANG","","BRIDGE","SUPPORT","PARTIAL_OVERHANG","SUPPORT_INTERFACE"][t])}
    const maxWidth=p.autoWallWidth||p.wallGenerator===1||p.adaptiveWalls?w*1.5:Math.max(w,p.wallWidth??w)
    check([0,1,2,3,5,6,7,8].includes(t)&&d>0&&e>0&&s>0&&s<=speed&&width>=Math.max(w*.5,height/.75)-1e-9&&width<=maxWidth+1e-9&&Math.abs(e*area/d-extrusionArea(height,width)*flowFactor(p,t))<.006,'Extrusão inconsistente')
    let E=+e.toFixed(7),F=Math.floor(60*Math.min(s,flow*d/(E*area)))
    check(E>0&&F>=1&&F<=6000,'Velocidade inválida')
    peak=Math.max(peak,E*area*F/(60*d));total+=E;segments++
    out.push(line+' E'+E.toFixed(7)+' F'+F)
   }
   X=u;Y=v
   if(j+1<layer.length||i+1<r.layers.length)progress(estimate.layers[i].ends[j])
  }
 }
 check(Number.isFinite(total)&&total>0&&Math.abs(total-r.fil)<.03+segments*.00000005&&peak<=flow+1e-6,'Volume ou vazão divergente')
 out.push('G1 Z'+f(end+5)+' F240','M400')
 progress(estimate.time,true)
 out.push('M104 S0','M140 S0','M107',';END')
 return {text:out.join('\n')+'\n',peak,trips,seconds:estimate.time}
}
