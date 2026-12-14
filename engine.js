import C from 'clipper-lib'
const key=p=>p.X+','+p.Y
function section(a,z){
 const edges=new Map(), all=[]
 for(let i=0;i<a.length;i+=9){
  let pair=[]
  for(let j=0;j<3;j++){
   let u=i+3*j,v=i+3*((j+1)%3)
   if((a[u+2]>z)===(a[v+2]>z))continue
   if(a[u+2]>a[v+2])[u,v]=[v,u]
   let t=(z-a[u+2])/(a[v+2]-a[u+2]),at=d=>Math.round(1000*(a[u+d]+t*(a[v+d]-a[u+d])))
   pair.push({X:at(0),Y:at(1)})
  }
  if(!pair.length||key(pair[0])===key(pair[1]))continue
  all.push(pair)
  for(let p of pair){let k=key(p);if(!edges.has(k))edges.set(k,[]);edges.get(k).push(pair)}
 }
 for(let list of edges.values())if(list.length!==2)throw Error('Contorno aberto ou ambíguo em Z '+z.toFixed(3))
 let paths=[]
 for(let e of all){
  if(e.used)continue
  let path=[],p=e[0]
  do{
   path.push(p);e.used=true;p=key(e[0])===key(p)?e[1]:e[0]
   e=edges.get(key(p)).find(x=>!x.used)
  }while(e)
  if(key(p)!==key(path[0]))throw Error('Falha no fechamento')
  paths.push(path)
 }
 return C.Clipper.SimplifyPolygons(paths,C.PolyFillType.pftEvenOdd)
}
function offset(paths,d){
 let co=new C.ClipperOffset(2,10),out=[]
 co.AddPaths(paths,C.JoinType.jtMiter,C.EndType.etClosedPolygon);co.Execute(out,d);return out
}
function components(paths){
 let clipper=new C.Clipper(),tree=new C.PolyTree(),parts=[]
 clipper.AddPaths(paths,C.PolyType.ptSubject,true)
 clipper.Execute(C.ClipType.ctUnion,tree,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero)
 for(let node=tree.GetFirst();node;node=node.GetNext()){
  if(!node.IsHole())parts.push([node.Contour(),...node.Childs().map(hole=>hole.Contour())])
 }
 return parts
}
function difference(subject,clip){
 if(!subject.length||!clip.length)return subject
 const c=new C.Clipper(),out=[]
 c.AddPaths(subject,0,true);c.AddPaths(clip,1,true)
 c.Execute(C.ClipType.ctDifference,out,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero)
 return out
}
function diagonal(paths,step,alternate,emit){
 const sine=(alternate?-1:1)*Math.SQRT1_2,cosine=Math.SQRT1_2
 const rotate=(p,s)=>({X:p.X*cosine-p.Y*s,Y:p.X*s+p.Y*cosine})
 const inset=offset(paths,-8)
 zigzag(paths,draw=>hatch((inset.length?inset:paths).map(ring=>ring.map(p=>rotate(p,sine))),step,false,
  (p,q)=>draw(rotate(p,-sine),rotate(q,-sine))),step,emit)
}
import {extrusionArea,filamentArea,flowFactor} from './motion.js'
import {gyroid,lightning,zigzag} from './infill.js' 
function hatch(paths,step,swap,emit){
 let seg=[],lo=Infinity,hi=-Infinity
 for(let path of paths)path.forEach((p,i)=>{
  let q=path[(i+1)%path.length],x=swap?'Y':'X',y=swap?'X':'Y'
  lo=Math.min(lo,p[y]);hi=Math.max(hi,p[y]);seg.push([p[x],p[y],q[x],q[y]])
 })
 let rev=false,pt=(x,y)=>swap?{X:y,Y:x}:{X:x,Y:y}
 for(let y=lo+step/2;y<hi;y+=step){
  let xs=[]
  for(let [x,b,u,v] of seg)if((b>y)!==(v>y))xs.push(x+(u-x)*(y-b)/(v-b))
  xs.sort((a,b)=>a-b);if(rev)xs.reverse()
  for(let j=0;j<xs.length;j+=2)emit(pt(xs[j],y),pt(xs[j+1],y))
  rev=!rev
 }
}
import {travelRoute} from './travel.js'
import {curvedRoof,spans,supports} from './supports.js'
export function slice(a,params,progress=()=>{}){
 let {h,w,speed,flow,density,walls,limit=20,wallWidth=w,topLayers=3,bottomLayers=3,topPattern,infillPattern=0}=params,top=0
 for(let i=2;i<a.length;i+=3)top=Math.max(top,a[i])
 let n=Math.ceil(top/h-1e-5)
 if(n<1||top>260||n*a.length>6e8)throw Error('Altura ou complexidade fora do limite desta versão')
 let layers=[],last=null,time=0,fil=0,risk=0,curvedSegments=0,interfaceSegments=0,overhangs=0,bridges=0,thin=0,omitted=0,area=extrusionArea(h,w),cap=Math.floor(60*flow/area)/60
 if(!(wallWidth>=Math.max(w*.5,h/.75)&&wallWidth<=w*1.5))throw Error('Confira a largura da parede para este bico e altura de camada.')
 const shapes=Array.from({length:n},(_,i)=>{
  const paths=section(a,(i*h+Math.min((i+1)*h,top))/2)
  if(i%10===0)progress(Math.round(20*(i+1)/n))
  return paths
 })
 const regions=shapes.map((paths,i)=>{
  const interior=offset(paths,-walls*wallWidth*1000)
  const upper=topLayers?difference(interior,shapes[i+topLayers]??[]):[]
  const belowTop=difference(interior,upper)
  const lower=bottomLayers?difference(belowTop,shapes[i-bottomLayers]??[]):[]
  const sparse=difference(belowTop,lower)
  return {upper,lower,sparse}
 })
 const lightningPaths=infillPattern===2&&density?lightning(shapes,regions,hatch,params):null
 let plan=[],prev=[],complex=0
 for(let i=0;i<n;i++){
  let paths=shapes[i],l=[]
  if(!paths.length||(i+1)*h>260.00001)throw Error('Camada vazia ou acima da mesa útil')
  l.shape=paths;plan.push(l)
  const signature=P=>P.map(r=>r.map(key).sort().join(';')).sort().join('|')
  let changed=i&&signature(paths)!==signature(prev)
  if(changed){
   let diff=new C.Clipper(),delta=[]
   diff.AddPaths(paths,0,true);diff.AddPaths(prev,1,true)
   diff.Execute(C.ClipType.ctXor,delta)
   if(!offset(delta,-3).length)changed=false
  }
  let base=changed?offset(prev,-w*200):[]
  let edges=base.reduce((s,p)=>s+p.length,0)
  let previousEdges=changed?prev.reduce((s,p)=>s+p.length,0):0
  function split(p,q,width=w){
   if(!changed)return [[p,q,0]]
   if((complex+=edges)>85000000)throw Error('Modelo complexo demais para análise local.')
   return spans(p,q,base,limit,width).flatMap(([u,v,t])=>{
    if(t!==3)return [[u,v,t]]
    if((complex+=previousEdges)>85000000)throw Error('Modelo complexo demais para análise local.')
    return spans(u,v,prev,0,width).map(([a,b,under])=>[a,b,under?3:7])
   })
  }
  let solidStroke=false
  const history=params.curvedDensity&&i>=3?shapes.slice(i-3,i).reverse():[]
  const curvature=new Map(),sample=Math.max(100,w*350)
  function push(p,q,t,width=w){
   const length=Math.hypot(p.X-q.X,p.Y-q.Y)
   if(length<5)return
   let curved=false
   if(history.length&&(t===3||((t===5||t===7)&&length>w*1000))){
    const center={X:(p.X+q.X)/2,Y:(p.Y+q.Y)/2}
    const key=Math.floor(center.X/sample)+','+Math.floor(center.Y/sample)
    if(!curvature.has(key))curvature.set(key,curvedRoof(center,history,h,w))
    curved=curvature.get(key)
    if(curved&&t===5&&params.curvedBridgeSupport&&length>2.5*w*1000)t=3
   }
   if(curved&&t===3)curvedSegments++
   if(t===3)risk++;if(t===5)bridges++;if(t===7)overhangs++
   l.push([p,q,t,width,curved,solidStroke])
  }
  function addWalls(rings,width){
   let before=l.length
   for(let ring of rings){
    const runs=ring.flatMap((p,k)=>split(p,ring[(k+1)%ring.length],width))
    const seam=runs.some(run=>run[2]===7)?runs.findIndex(run=>!run[2]):-1
    const start=Math.max(0,seam)
    for(let k=0;k<runs.length;k++){
     const [u,v,t]=runs[(start+k)%runs.length]
     push(u,v,t,width)
    }
   }
   return l.length>before
  }
  for(let j=walls-1;j>0;j--)addWalls(offset(paths,-(j+.5)*wallWidth*1000),wallWidth)
  for(let part of components(paths)){
   if(addWalls(offset(part,-wallWidth*500),wallWidth))continue
   let minimum=Math.max(w*.5,h/.75),recovered=false
   for(let width=Math.max(minimum,wallWidth*.9);width<wallWidth;width=Math.max(minimum,width-wallWidth*.1)){
    if(addWalls(offset(part,-width*500),width)){thin++;recovered=true;break}
    if(width===minimum)break
   }
   if(!recovered)omitted++
  }
  const {upper,lower,sparse}=regions[i]
  function fill(region,step,type,pattern){
   if(!region.length)return
   function candidate(swap){
    let list=[],score=0
    const emit=(p,q)=>{
     const runs=split(p,q)
     if(runs[0]?.[2]===7&&runs.at(-1)?.[2]===0){
      runs.reverse()
      for(const run of runs)[run[0],run[1]]=[run[1],run[0]]
     }
     for(let [u,v,t] of runs){
      if(t)score+=Math.hypot(u.X-v.X,u.Y-v.Y)*(t===3?10:t===7?0:1)
      list.push([u,v,t||type])
     }
    }
    if(pattern===2){
     for(let rings=offset(region,-step/2);rings.length;rings=offset(rings,-step)){
      for(const ring of rings)ring.forEach((p,k)=>emit(p,ring[(k+1)%ring.length]))
     }
    }else if(pattern===0)diagonal(region,step,swap,emit)
    else hatch(region,step,pattern===1?false:swap,emit)
    return {list,score}
   }
   let best=candidate(i%2)
   if(best.score&&pattern===undefined){let alt=candidate(1-i%2);if(alt.score<best.score)best=alt}
   for(const run of best.list)push(...run)
  }
  solidStroke=true
  fill(upper,w*1000,2,topPattern)
  fill(lower,w*1000,2)
  solidStroke=false
  function emitInternal(p,q){
   for(const [u,v,t] of split(p,q))push(u,v,t||1)
  }
  if(density&&sparse.length){
   if(infillPattern===1)gyroid(sparse,w*1000,density,(i+1)*h*1000,emitInternal)
   else if(lightningPaths)for(const [p,q] of lightningPaths[i])emitInternal(p,q)
   else fill(sparse,w*100000/density,1,infillPattern===3?0:undefined)
  }
  prev=paths
  if(i%5===0)progress(Math.round(20+50*(i+1)/n))
 }
 let {out,contacts,miss,tips,modelTips,budgetLimited}=supports(plan,params,offset,hatch)
 let anchoredLayers=0
 if(params.anchorSolid!==false&&params.anchorSolid!==0){
  for(let i=1;i<n;i++){
   if(!contacts[i].length)continue
   const layer=plan[i],existing=layer.filter(move=>move[5])
   const {upper,lower}=regions[i]
   if(!existing.length||(!upper.length&&!lower.length))continue
   const c=new C.Clipper(),anchors=[]
   c.AddPaths(offset(shapes[i-1],-w*200),0,true)
   c.AddPaths(offset(contacts[i],w*300),0,true)
   c.Execute(C.ClipType.ctUnion,anchors,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero)
   if(!anchors.length)continue
   function measure(paths){
    const moves=[]
    let unanchored=0,largest=0,bridge=0,lengthTotal=0
    for(const [p,q] of paths)for(const [u,v,t] of spans(p,q,anchors,limit,w)){
     const length=Math.hypot(u.X-v.X,u.Y-v.Y)
     if(length<5)continue
     lengthTotal+=length
     if(t===3){unanchored+=length;largest=Math.max(largest,length)}
     if(t===5)bridge+=length
     moves.push([u,v,t||2,w])
    }
    return {moves,unanchored,largest,bridge,lengthTotal}
   }
   const baseline=measure(existing)
   let best=baseline
   for(const direction of [0,1,2,3]){
    const candidate=[]
    const emit=(p,q)=>candidate.push([p,q])
    for(const region of [upper,lower]){
     if(direction<2)hatch(region,w*1000,!!direction,emit)
     else diagonal(region,w*1000,direction===2,emit)
    }
    const trial=measure(candidate)
    if(trial.lengthTotal>=baseline.lengthTotal*.95&&trial.bridge>0&&trial.largest<=baseline.largest+5&&
       (trial.unanchored<best.unanchored-w*150||
        (trial.unanchored<=best.unanchored&&trial.bridge>best.bridge+w*1000)))best=trial
   }
   if(best!==baseline||baseline.bridge>existing.reduce((sum,[p,q,t])=>sum+(t===5?Math.hypot(p.X-q.X,p.Y-q.Y):0),0)+w*1000){
    plan[i]=[...layer.filter(move=>!move[5]),...best.moves]
    anchoredLayers++
   }
  }
 }
 bridges=plan.reduce((count,layer)=>count+layer.filter(move=>move[2]===5).length,0)
 let warning=budgetLimited?'Orçamento de suportes atingido. Exibindo os suportes gerados.':''
 for(let i=0;i<n;i++){
  let moves=[],z=(i+1)*h
  const shape=shapes[i]
  let travelRings
  for(let [p,q,t,width=w] of [...out[i],...plan[i]]){
   let x=p.X/1000,y=p.Y/1000,u=q.X/1000,v=q.Y/1000,d=Math.hypot(u-x,v-y)
   if(!Number.isFinite(d)||Math.min(x,y,u,v)<1||Math.max(x,y,u,v)>244)throw Error('Fora da área útil')
   if(d<.005)continue
   if(last){
    const gap=Math.hypot(last[0]-x,last[1]-y)
    if(gap>.001){
     const direct={points:[{X:x*1000,Y:y*1000}],crosses:false}
     if(params.avoidPerimeters)travelRings??=offset(shape,-w*250)
     const route=params.avoidPerimeters?
      travelRoute({X:last[0]*1000,Y:last[1]*1000},direct.points[0],shape,travelRings):direct
     let [a,b]=last
     for(const point of route.points){
      const c=point.X/1000,d=point.Y/1000,distance=Math.hypot(c-a,d-b)
      if(distance<=.001)continue
      moves.push([a,b,c,d,z,4,80,0,undefined,route.crosses])
      time+=distance/80;a=c;b=d
     }
    }
   }
   let bead=extrusionArea(h,width)*flowFactor(params,t)
   let vel=Math.min(speed,Math.floor(60*flow/bead)/60,i?150:20,t===5?20:t===3||t===7?22:(t===6||t===8)?28:150)
   let e=d*bead/filamentArea
   if(t===8)interfaceSegments++
   moves.push([x,y,u,v,z,t,vel,e,width]);fil+=e;time+=d/vel;last=[u,v]
  }
  layers.push(moves)
 }
 if(thin)warning+=' Largura de extrusão ajustada em '+thin+' regiões finas.'
 if(omitted)warning+=' '+omitted+' regiões abaixo da largura mínima. G-code de impressão bloqueado.'
 return {warning,omitted,layers,time,fil,risk,cap,bridges,overhangs,curvedSegments,interfaceSegments,anchoredLayers,miss,tips,modelTips}
}
