import C from 'clipper-lib'
const key=p=>p.X+','+p.Y
function section(a,z,triangles,scale=100000){
 const edges=new Map(), all=[]
 for(const i of triangles){
  let pair=[]
  for(let j=0;j<3;j++){
   let u=i+3*j,v=i+3*((j+1)%3)
   if((a[u+2]>z)===(a[v+2]>z))continue
   if(a[u+2]>a[v+2])[u,v]=[v,u]
   let t=(z-a[u+2])/(a[v+2]-a[u+2]),at=d=>Math.round(scale*(a[u+d]+t*(a[v+d]-a[u+d])))
   pair.push({X:at(0),Y:at(1)})
  }
  if(!pair.length||key(pair[0])===key(pair[1]))continue
  all.push(pair)
  for(let p of pair){let k=key(p);if(!edges.has(k))edges.set(k,[]);edges.get(k).push(pair)}
 }
 for(let list of edges.values())if(list.length!==2){
  if(scale!==1000)return section(a,z,triangles,1000)
  throw Error('Contorno aberto ou ambíguo em Z '+z.toFixed(3))
 }
 let paths=[]
 for(let e of all){
  if(e.used)continue
  let path=[],p=e[0]
  do{
   path.push(p);e.used=true;p=key(e[0])===key(p)?e[1]:e[0]
   e=edges.get(key(p)).find(x=>!x.used)
  }while(e)
  if(key(p)!==key(path[0]))throw Error('Falha no fechamento')
  // Stitch mesh intersections before rounding to the polygon engine's grid.
  const rounded=path.map(({X,Y})=>({X:Math.round(X*1000/scale),Y:Math.round(Y*1000/scale)}))
  const ring=rounded.filter((point,i)=>key(point)!==key(rounded[(i+1)%rounded.length]))
  if(ring.length>=3)paths.push(ring)
 }
 const polygons=C.Clipper.SimplifyPolygons(paths,C.PolyFillType.pftEvenOdd)
 // Remove vertices closer than 5 µm to a neighboring edge before path analysis.
 return C.Clipper.CleanPolygons(polygons,5).filter(ring=>ring.length>=3)
}
function sectionTriangles(mesh,samples){
 const triangles=samples.map(()=>[])
 const lowerBound=z=>{
  let lo=0,hi=samples.length
  while(lo<hi){
   const mid=(lo+hi)>>1
   if(samples[mid]<z)lo=mid+1
   else hi=mid
  }
  return lo
 }
 let visits=0
 for(let i=0;i<mesh.length;i+=9){
  const a=mesh[i+2],b=mesh[i+5],c=mesh[i+8]
  const first=lowerBound(Math.min(a,b,c)),end=lowerBound(Math.max(a,b,c))
  visits+=end-first
  if(visits>8000000)throw Error('Modelo complexo demais para calcular as seções.')
  for(let j=first;j<end;j++)triangles[j].push(i)
 }
 return triangles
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
function continuousBridge(p,q,runs){
 return runs.some(run=>run[2]===5)&&runs.every(run=>run[2]===0||run[2]===5)
  ?[[p,q,5]]:runs
}
function thinCenterline(part,minimum,nozzle){
 if(part.length!==1)return []
 const ring=part[0],origin=ring[0]
 let xx=0,yy=0,xy=0
 const center=ring.reduce((sum,p)=>({X:sum.X+p.X/ring.length,Y:sum.Y+p.Y/ring.length}),{X:0,Y:0})
 for(const p of ring){
  const x=p.X-center.X,y=p.Y-center.Y
  xx+=x*x;yy+=y*y;xy+=x*y
 }
 const angle=Math.atan2(2*xy,xx-yy)/2,cos=Math.cos(angle),sin=Math.sin(angle)
 const local=ring.map(p=>({X:(p.X-origin.X)*cos+(p.Y-origin.Y)*sin,Y:(p.Y-origin.Y)*cos-(p.X-origin.X)*sin}))
 const global=(x,y)=>({X:origin.X+x*cos-y*sin,Y:origin.Y+x*sin+y*cos})
 let lo=Infinity,hi=-Infinity
 for(const p of local){lo=Math.min(lo,p.X);hi=Math.max(hi,p.X)}
 const min=minimum*1000,tolerance=nozzle*240
 if(hi-lo<min*1.5)return []
 const start=lo+min*.5,end=hi-min*.5
 const stations=Math.max(2,Math.ceil((end-start)/(nozzle*250))+1)
 if(stations*local.length>1500000)return []
 const runs=[]
 let previous
 for(let i=0;i<stations;i++){
  const x=start+(end-start)*i/(stations-1),crossings=[]
  for(const [j,p] of local.entries()){
   const q=local[(j+1)%local.length]
   if((p.X>x)!==(q.X>x))crossings.push(p.Y+(q.Y-p.Y)*(x-p.X)/(q.X-p.X))
  }
  if(crossings.length!==2)return []
  const width=Math.abs(crossings[1]-crossings[0])
  if(width<min-tolerance||width>min*2)return []
  const point=global(x,(crossings[0]+crossings[1])/2)
  if(previous){
   const midpoint={X:Math.round((previous.point.X+point.X)/2),Y:Math.round((previous.point.Y+point.Y)/2)}
   if(!C.Clipper.PointInPolygon(midpoint,ring))return []
   runs.push([previous.point,point,Math.max(min,Math.min(nozzle*1000,previous.width,width))/1000])
  }
  previous={point,width}
 }
 return runs
}
function adaptiveShell(part,count,nominal,minimum,maximum,wallLayout,fitMinimum){
 const fits=(width,walls)=>offset(part,-wallLayout(width,walls).depth).length>0
 if(fits(nominal,count))return {part,count,width:nominal}
 while(count>1&&!fits(fitMinimum,count))count--
 if(maximum===nominal&&fits(nominal,count))return {part,count,width:nominal}
 let lo=minimum,hi=maximum
 if(!fits(lo,count))return {part,count:1,width:minimum}
 for(let i=0;i<10;i++){
  const mid=(lo+hi)/2
  if(fits(mid,count))lo=mid
  else hi=mid
 }
 return {part,count,width:lo}
}
import {travelRoute} from './travel.js'
import {curvedRoof,spans,supports} from './supports.js'
import {layerSchedule} from './layer-heights.js'
export function slice(a,params,progress=()=>{}){
 let {h,w,speed,flow,density,walls,limit=20,wallWidth=w,topLayers=3,bottomLayers=3,topPattern,infillPattern=0}=params,top=0
 const thinWalls=params.thinWalls??3
 if(params.adaptiveWalls&&(!Number.isInteger(thinWalls)||thinWalls<3||thinWalls>6))
  throw Error('A meta de paredes nas regiões finas deve ser de 3 a 6.')
 for(let i=2;i<a.length;i+=3)top=Math.max(top,a[i])
 if(!(h>0&&h<=w*.75+1e-9&&top>0&&top<=260))throw Error('Confira a altura de camada e a altura do modelo.')
 const layerTops=layerSchedule(a,top,params)
 const heights=layerTops.map((z,i)=>params.adaptiveHeight?z-(layerTops[i-1]??0):h)
 let n=layerTops.length
 if(n<1||n>4400||a.length>4500000)throw Error('Altura ou complexidade fora do limite desta versão')
 let layers=[],last=null,time=0,fil=0,risk=0,curvedSegments=0,interfaceSegments=0,overhangs=0,bridges=0,thin=0,omitted=0,area=extrusionArea(h,w),cap=Math.floor(60*flow/area)/60
 let recoveredThin=0,microDetails=0,reducedWalls=0
 const unresolvedDetails=[]
 if(!(wallWidth>=Math.max(w*.5,(params.adaptiveHeight?params.maxLayer:h)/.75)-1e-9&&wallWidth<=w*1.5+1e-9))throw Error('Confira a largura da parede para este bico e altura de camada.')
 const samples=layerTops.map((z,i)=>((layerTops[i-1]??0)+Math.min(z,top))/2)
 const triangles=sectionTriangles(a,samples)
 const shapes=samples.map((z,i)=>{
  const paths=section(a,z,triangles[i])
  triangles[i]=null
  if(i%10===0)progress(Math.round(20*(i+1)/n))
  return paths
 })
 let minimum=Math.max(w*.5,h/.75)
 const clampWidth=width=>Math.max(minimum,Math.min(w*1.5,width))
 function wallLayout(width,count){
  const outside=params.autoWallWidth?clampWidth(width*.95):width
  const inside=params.autoWallWidth?clampWidth(width*1.08):width
  return {outside,inside,depth:(outside+(count-1)*inside)*1000}
 }
 const shells=shapes.map((paths,i)=>{
  minimum=Math.max(w*.5,heights[i]/.75)
  return components(paths).map(part=>{
   const narrow=params.adaptiveWalls&&!offset(part,-(walls+3)*wallWidth*1000).length
   const count=narrow?Math.max(walls,thinWalls):walls
   const adaptive=params.wallGenerator===1||params.adaptiveWalls
   const fitMinimum=narrow?minimum:adaptive?Math.max(minimum,wallWidth*.8):wallWidth
   const shell=adaptiveShell(part,count,wallWidth,minimum,adaptive?Math.min(w*1.5,wallWidth*1.5):wallWidth,wallLayout,fitMinimum)
   if(shell.count<count)reducedWalls++
   return shell
  })
 })
 const regions=shapes.map((paths,i)=>{
  minimum=Math.max(w*.5,heights[i]/.75)
  const interior=shells[i].flatMap(({part,count,width})=>offset(part,-wallLayout(width,count).depth))
  const upper=topLayers?difference(interior,shapes[i+topLayers]??[]):[]
  const belowTop=difference(interior,upper)
  let lower=bottomLayers?difference(belowTop,shapes[i-bottomLayers]??[]):[]
  if(i&&limit>0&&lower.length){
   const unsupported=difference(lower,shapes[i-1])
   if(unsupported.length){
    // Let bridge strokes reach the solid outline on either side of the void.
    lower=difference(belowTop,difference(belowTop,offset(lower,w*1250)))
   }
  }
  const sparse=difference(belowTop,lower)
  return {upper,lower,sparse}
 })
 const lightningPaths=infillPattern===2&&density?lightning(shapes,regions,hatch,params,heights):null
 let plan=[],prev=[],complex=0
 for(let i=0;i<n;i++){
  const h=heights[i]
  minimum=Math.max(w*.5,h/.75)
  let paths=shapes[i],l=[]
  if(!paths.length||layerTops[i]>260.00001)throw Error('Camada vazia ou acima da mesa útil')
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
     push(u,v,t,t===7&&params.autoWallWidth?clampWidth(width*1.1):width)
    }
   }
   return l.length>before
  }
  function addCenterline(part){
   const runs=thinCenterline(part,minimum,w)
   if(!runs.length)return false
   const before=l.length
   for(const [p,q,width] of runs)for(const [u,v,t] of split(p,q,width))push(u,v,t,width)
   if(l.length===before)return false
   recoveredThin++
   return true
  }
  function recoverThin(part){
   if(addCenterline(part))return
   const bounds=C.Clipper.GetBounds(part)
   const span=Math.max(bounds.right-bounds.left,bounds.bottom-bounds.top)/1000
   const area=Math.abs(part.reduce((sum,ring)=>sum+C.Clipper.Area(ring),0))/1e6
   const center={X:Math.round((bounds.left+bounds.right)/2),Y:Math.round((bounds.top+bounds.bottom)/2)}
   const nearbySolid=span<=w*1.5&&area<=w*w*.5&&[shapes[i-1],shapes[i+1]].some(section=>
    section&&offset(section,w*500).reduce((inside,ring)=>inside^!!C.Clipper.PointInPolygon(center,ring),0))
   if(nearbySolid||(span<=w*.5&&area<=w*w*.1)){microDetails++;return}
   omitted++
   if(unresolvedDetails.length<10)unresolvedDetails.push({layer:i+1,z:layerTops[i],x:center.X/1000,y:center.Y/1000,span,area})
  }
  for(const {part,count,width} of shells[i]){
   if(count===1&&width<wallWidth&&!offset(part,-minimum*1000).length&&addCenterline(part))continue
   const {outside,inside}=wallLayout(width,count)
   for(let j=count-1;j>0;j--)addWalls(offset(part,-(outside+(j-.5)*inside)*1000),inside)
   if(!addWalls(offset(part,-outside*500),outside))recoverThin(part)
   else if(Math.abs(width-wallWidth)>.001)thin++
  }
  const {upper,lower,sparse}=regions[i]
  function fill(region,step,type,pattern,bridgeSearch=false){
   if(!region.length)return
   function candidate(swap,pattern){
    let list=[],score=0,bridged=0,unanchored=0
    const emit=(p,q)=>{
     let runs=split(p,q)
     for(const [u,v,t] of runs){
      const length=Math.hypot(u.X-v.X,u.Y-v.Y)
      if(t===3||t===7)unanchored+=length
      if(t===5)bridged+=length
     }
     if(solidStroke&&!params.curvedBridgeSupport)runs=continuousBridge(p,q,runs)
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
    }else if(pattern===0&&bridgeSearch){
     const rotate=(p,sign)=>({X:(p.X-sign*p.Y)*Math.SQRT1_2,Y:(sign*p.X+p.Y)*Math.SQRT1_2})
     const sign=swap?1:-1
     hatch(region.map(ring=>ring.map(p=>rotate(p,sign))),step,false,
      (p,q)=>emit(rotate(p,-sign),rotate(q,-sign)))
    }else if(pattern===0)diagonal(region,step,swap,emit)
    else hatch(region,step,pattern===1?false:swap,emit)
    return {list,score,bridged,unanchored}
   }
   let best=candidate(i%2,pattern)
   if(bridgeSearch&&best.unanchored){
    for(const [swap,direction] of [[1-i%2,undefined],[0,0],[1,0]]){
     const alt=candidate(swap,direction)
     if(alt.bridged&&alt.unanchored<best.unanchored-5)best=alt
    }
   }else if(!bridgeSearch&&best.score&&pattern===undefined){
    const alt=candidate(1-i%2,pattern)
    if(alt.score<best.score)best=alt
   }
   for(const run of best.list)push(...run)
  }
  solidStroke=true
  fill(upper,w*1000,2,topPattern)
  for(const part of changed?components(lower):[lower])fill(part,w*1000,2,undefined,!!changed)
  solidStroke=false
  function emitInternal(p,q){
   for(const [u,v,t] of split(p,q))push(u,v,t||1)
  }
  if(density&&sparse.length){
   if(infillPattern===1)gyroid(sparse,w*1000,density,layerTops[i]*1000,emitInternal)
   else if(lightningPaths)for(const [p,q] of lightningPaths[i])emitInternal(p,q)
   else fill(sparse,w*100000/density,1,infillPattern===3?0:undefined)
  }
  prev=paths
  if(i%5===0)progress(Math.round(20+50*(i+1)/n))
 }
 let {out,contacts,miss,tips,modelTips,budgetLimited,manualResults}=supports(plan,params,offset,hatch,params.adaptiveHeight?layerTops:null)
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
    for(const [p,q] of paths){
     const runs=spans(p,q,anchors,limit,w)
     for(const [u,v,t] of runs){
      const length=Math.hypot(u.X-v.X,u.Y-v.Y)
      if(length<5)continue
      lengthTotal+=length
      if(t===3){unanchored+=length;largest=Math.max(largest,length)}
      if(t===5)bridge+=length
     }
     for(const [u,v,t] of params.curvedBridgeSupport?runs:continuousBridge(p,q,runs))moves.push([u,v,t||2,w])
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
  let moves=[],z=layerTops[i],h=heights[i]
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
 if(recoveredThin)warning+=' '+recoveredThin+' detalhes finos recuperados com linha central.'
 if(reducedWalls)warning+=' Quantidade de paredes reduzida em '+reducedWalls+' seções estreitas.'
 if(microDetails)warning+=' '+microDetails+' resíduos submilimétricos omitidos pelo limite do bico.'
 if(omitted)warning+=' '+omitted+' regiões abaixo da largura mínima. Primeira na camada '+unresolvedDetails[0].layer+
  ' (Z '+unresolvedDetails[0].z.toFixed(3)+' mm). G-code de impressão bloqueado.'
 return {warning,omitted,unresolvedDetails,recoveredThin,reducedWalls,microDetails,layers,layerTops,time,fil,risk,cap,bridges,overhangs,curvedSegments,interfaceSegments,anchoredLayers,miss,tips,modelTips,manualResults}
}
