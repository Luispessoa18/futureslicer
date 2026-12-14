import C from 'clipper-lib'
const inside=(paths,p)=>paths.reduce((b,path)=>b^!!C.Clipper.PointInPolygon(p,path),0)
const point=(x,y)=>({X:Math.round(x),Y:Math.round(y)})
function union(paths){
 if(paths.length<2)return paths
 let c=new C.Clipper(),out=[]
 c.AddPaths(paths,C.PolyType.ptSubject,true)
 c.Execute(C.ClipType.ctUnion,out,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero)
 return out
}
// Split each actual extrusion at intersections with the previous section.
export function spans(p,q,paths,limit,w){
 const dx=q.X-p.X,dy=q.Y-p.Y,length=Math.hypot(dx,dy)
 const at=t=>({X:p.X+dx*t,Y:p.Y+dy*t})
 let cuts=[0,1],runs=[]
 for(let path of paths)for(let j=0;j<path.length;j++){
  let a=path[j],b=path[(j+1)%path.length],u=b.X-a.X,v=b.Y-a.Y,D=dx*v-dy*u
  if(!D)continue
  let x=a.X-p.X,y=a.Y-p.Y,t=(x*v-y*u)/D,s=(x*dy-y*dx)/D
  if(t>0&&t<1&&s>=0&&s<=1)cuts.push(t)
 }
 cuts.sort((a,b)=>a-b)
 for(let j=1;j<cuts.length;j++){
  let a=cuts[j-1],b=cuts[j];if(b-a<1e-10)continue
  let ok=inside(paths,at((a+b)/2))
  if(runs.at(-1)?.ok===ok)runs.at(-1).b=b
  else runs.push({a,b,ok})
 }
 return runs.map(({a,b,ok},j)=>{
  let len=(b-a)*length,anchor=k=>runs[k]?.ok&&(runs[k].b-runs[k].a)*length>=w*1000
  return [at(a),at(b),ok?0:len<=limit*1000&&anchor(j-1)&&anchor(j+1)?5:3]
 })
}
function distanceToSection(p,paths,max){
 let d2=max*max
 for(const ring of paths)for(let i=0;i<ring.length;i++){
  const a=ring[i],b=ring[(i+1)%ring.length]
  const dx=b.X-a.X,dy=b.Y-a.Y,length=dx*dx+dy*dy
  const t=length?Math.max(0,Math.min(1,((p.X-a.X)*dx+(p.Y-a.Y)*dy)/length)):0
  d2=Math.min(d2,(p.X-a.X-t*dx)**2+(p.Y-a.Y-t*dy)**2)
 }
 return Math.sqrt(d2)*(inside(paths,p)?-1:1)
}
export function curvedRoof(p,previous,h,w){
 if(previous.length<3)return false
 const range=Math.max(4*w,8*h)*1000
 const d=previous.map(shape=>distanceToSection(p,shape,range))
 const recent=d[1]-d[0],earlier=d[2]-d[1]
 return d[0]>-w*100&&d[0]<range&&recent>h*400&&earlier>h*120&&recent-earlier>h*70
}
const disk=(x,y,r)=>Array.from({length:12},(_,k)=>point(x+r*Math.cos(k*Math.PI/6),y+r*Math.sin(k*Math.PI/6)))
export const bodyDiameter=(w,style,scale)=>w*(1.46+(style===2?1.16:1.70)*scale)
export function supports(layers,{w,h,style=0,pitch=4,angle=30,gap=1,branchAngle=60,interfaceLayers=0,trunkScale=75,curvedDensity=true,modelSupport=false},offset,hatch){
 let groups=layers.map(()=>new Map()),out=layers.map(()=>[]),contacts=layers.map(()=>[]),miss=0,tips=0
 let step=pitch*1000,origin=122500-step/2
 const adaptive=curvedDensity&&style!==3
 const denseStep=step/2,trunkFactor=trunkScale/100
 let modelTips=0
 for(let [i,l] of layers.entries())for(let [p,q,t,,curved] of l)if(t===3){
  let n=Math.max(1,Math.ceil(Math.hypot(q.X-p.X,q.Y-p.Y)/(w*800)))
  for(let k=0;k<n;k++){
   let f=(k+.5)/n,x=p.X+(q.X-p.X)*f,y=p.Y+(q.Y-p.Y)*f
   const dense=adaptive&&curved
   const sampleStep=dense?denseStep:step
   let a=Math.floor((x-origin)/sampleStep),b=Math.floor((y-origin)/sampleStep),key=(dense?'c:':'')+a+','+b
   let d=Math.hypot(x-origin-(a+.5)*sampleStep,y-origin-(b+.5)*sampleStep)
   if(!groups[i].has(key)||groups[i].get(key).d>d)groups[i].set(key,{x,y,d,a,b,dense,key})
  }
 }
 for(const group of groups)for(const target of group.values()){
  if(target.dense){
   const key=Math.floor(target.a/2)+','+Math.floor(target.b/2)
   group.delete(key)
  }
 }
 let clear=layers.map(l=>offset(l.shape,w*500+300)),tubes=layers.map(()=>[]),budget=0,budgetLimited=false
 const caps=layers.map(()=>[]),stems=layers.map(()=>new Map())
 const stemKey=(x,y)=>Math.floor(x/step)+','+Math.floor(y/step)
 function collision(ring,x,y,j){
  return inside(clear[j],point(x,y))||ring.some(v=>inside(clear[j],v)||v.X<1000||v.Y<1000||v.X>244000||v.Y>244000)
 }
 function modelLanding(paths,j){
  for(let landing=j;landing>=Math.max(0,j-gap-3);landing--){
   const base=paths.findLast(path=>path.j===landing+gap+1)
   if(!base)continue
   const contact=disk(base.x,base.y,w*280)
   if(!contact.every(p=>inside(layers[landing].shape,p)))continue
   paths.length=paths.indexOf(base)+1
   return true
  }
  return false
 }
 function findJoin(p,end){
  const low=Math.max(1,end-Math.ceil(12/h))
  for(let j=end-1;j>=low;j--){
   const reach=Math.min(step*1.5,(end-j)*h*1000*branchSlope)
   let best=null,distance=reach
   const a=Math.floor(p.x/step),b=Math.floor(p.y/step)
   for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){
    for(const stem of stems[j].get((a+dx)+','+(b+dy))??[]){
     const d=Math.hypot(p.x-stem.x,p.y-stem.y)
     if(d<distance){best=stem;distance=d}
    }
   }
   if(best)return {...best,j}
  }
 }
 const exclusions=[]
 if(style===3){
  let blocked=[]
  for(let i=0;i<clear.length;i++){
   if(groups[i].size)exclusions[i]=blocked
   blocked=union([...blocked,...clear[i]])
  }
 }
 let slope=Math.tan(Math.min(60,angle)*Math.PI/180)
 const branchSlope=Math.tan(branchAngle*Math.PI/360)
 for(let i=layers.length-1;i>0;i--){
  let end=i-gap-1,targets=[...groups[i].values()]
  if(!targets.length)continue
  if(!style||end<0){miss+=targets.length;continue}
  if(style===3){
   budget+=targets.length*(end+1)
   if(budget>180000){budgetLimited=true;miss+=targets.length;continue}
   // A planar curtain under each unsupported band, cut back around the model.
   let cells=targets.map(({a,b})=>{
    let x=origin+a*step,y=origin+b*step
    return [point(x,y),point(x+step,y),point(x+step,y+step),point(x,y+step)]
   })
   let c=new C.Clipper(),region=[]
   c.AddPaths(union(cells),0,true);c.AddPaths(layers[i].shape,1,true)
   c.Execute(C.ClipType.ctIntersection,region)
   let exclusion=exclusions[i]
   let clip=new C.Clipper(),safe=[]
   clip.AddPaths(offset(region,-w*500),0,true);clip.AddPaths(exclusion,1,true)
   clip.Execute(C.ClipType.ctDifference,safe,C.PolyFillType.pftNonZero,C.PolyFillType.pftNonZero)
   for(let p of targets)if(!safe.some(path=>C.Clipper.PointInPolygon(point(p.x,p.y),path))&&!inside(offset(safe,w*900),point(p.x,p.y)))miss++
   contacts[i].push(...safe)
   for(let j=0;j<=end;j++)tubes[j].push(...safe)
   tips+=safe.length;continue
  }
  let used=new Set()
  for(let p of targets){
   if(used.has(p))continue
   const branching=style===2||style===4
   const branches=[p]
   if(branching){
    const reach=Math.min(end*h*1000*.65*branchSlope,step*1.5)
    for(const neighbor of targets){
     if(neighbor!==p&&!used.has(neighbor)&&branches.length<(style===2?6:4)&&
        Math.hypot(neighbor.x-p.x,neighbor.y-p.y)<=reach)branches.push(neighbor)
    }
   }
   const join=style===2?findJoin(p,end):null
   let placed=false
   const shifted=p.dense?[.45,.85,1.1].flatMap(scale=>Array.from({length:8},(_,direction)=>({direction,scale}))):[]
   for(let attempt of [...(join?['join']:[]),...(branches.length>1?['branch']:[]),'straight',...shifted,...(slope>0?[0,1,2,3,4,5,6,7,8,9,10,11]:[])]){
    const set=attempt==='branch'?branches:[p]
    let paths=[],valid=true,onModel=false
    const sharedX=set.reduce((sum,tip)=>sum+tip.x,0)/set.length
    const sharedY=set.reduce((sum,tip)=>sum+tip.y,0)/set.length
    if(budget>=180000){budgetLimited=true;break}
    for(let tip of set){
     const shifted=typeof attempt==='object'
     const direction=shifted?attempt.direction*Math.PI/4:0
     const shift=shifted?w*(attempt.scale??.75)*1000:0
     const tx=tip.x+shift*Math.cos(direction),ty=tip.y+shift*Math.sin(direction)
     let bx=tx,by=ty
     if(set.length>1){bx=sharedX;by=sharedY}
     if(attempt==='join'){bx=join.x;by=join.y}
     if(typeof attempt==='number'){
      const tier=Math.floor(attempt/4)
      const delta=Math.min(end*h*1000*slope,step*[.42,1,2][tier])
      if(tier&&delta<=step*[.42,1][tier-1]){valid=false;break}
      const direction=(attempt%4)*Math.PI/2
      bx+=delta*Math.cos(direction);by+=delta*Math.sin(direction)
     }
     const branchHeight=attempt==='branch'?Math.hypot(bx-tip.x,by-tip.y)/(1000*branchSlope):
      attempt==='join'?(end-join.j)*h:end*h
     for(let j=end;j>=(attempt==='join'?join.j:0);j--){
      let down=(end-j)*h,f=Math.min(1,down/Math.max(.0001,branchHeight))
      if(attempt==='branch'&&tip!==p&&f===1)break
      budget++
      let x=tx+(bx-tx)*f,y=ty+(by-ty)*f
      const body=style===2?.58:.85
      const r=w*1000*(.23+body*trunkFactor*Math.min(1,down/1.8)+.85*Math.max(0,1-j*h/1.5))
      let ring=disk(x,y,r),cap=null
      if(collision(ring,x,y,j)){
       onModel=modelSupport&&tip.dense&&set.length===1&&attempt!=='join'&&modelLanding(paths,j)
       valid=onModel
       break
      }
      if(end-j<interfaceLayers){
       const expanded=disk(x,y,Math.max(r,w*1000*(.40+.22*(interfaceLayers-1-(end-j)))))
       if(!collision(expanded,x,y,j))ring=expanded
       cap=ring
      }
      if(shifted&&j===end&&!inside(offset([ring],w*500),point(tip.x,tip.y))){valid=false;break}
      paths.push({j,ring,cap,x,y})
     }
     if(!valid)break
    }
    if(valid){
     if(onModel&&interfaceLayers){
      for(const path of paths.slice(-interfaceLayers))path.cap=path.ring
     }
     for(const {j,ring,cap,x,y} of paths){
      tubes[j].push(ring)
      if(j===end)contacts[i].push(ring)
      if(cap)caps[j].push(cap)
      if(style===2){
       const key=stemKey(x,y)
       if(!stems[j].has(key))stems[j].set(key,[])
       stems[j].get(key).push({x,y})
      }
     }
     set.forEach(q=>used.add(q));tips+=set.length;if(onModel)modelTips++;placed=true;break
    }
   }
   if(!placed)miss++
  }
 }
 for(let [i,list] of tubes.entries()){
  if(!list.length)continue
  let rings=union(list)
  for(let ring of rings)ring.forEach((p,j)=>out[i].push([p,ring[(j+1)%ring.length],6]))
  if(caps[i].length){
   const cap=union(caps[i])
   const fill=offset(cap,-w*100)
   hatch(fill.length?fill:cap,w*600,!!(i%2),(p,q)=>out[i].push([p,q,8]))
  }
  if(style===3)hatch(offset(rings,-w*800),w*2500,false,(p,q)=>out[i].push([p,q,6]))
  else if(i<3)hatch(offset(rings,-w*700),w*1000,false,(p,q)=>out[i].push([p,q,6]))
 }
 return {out,contacts:contacts.map(union),miss,tips,modelTips,budgetLimited}
}
