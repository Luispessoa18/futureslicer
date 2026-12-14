import {spans} from './supports.js'
const clipLine=(paths,p,q,emit)=>{
 for(const [a,b,type] of spans(p,q,paths,0,0))if(!type)emit(a,b)
}
export function zigzag(paths,hatch,step,emit){
 let end=null
 hatch((p,q)=>{
  if(end&&Math.hypot(end.X-p.X,end.Y-p.Y)<=step*1.5){
   const parts=spans(end,p,paths,0,0)
   if(parts.length===1&&!parts[0][2])emit(end,p)
  }
  emit(p,q)
  end=q
 })
}
const pairings=[[],[[3,0]],[[0,1]],[[3,1]],[[1,2]],null,[[0,2]],[[3,2]],
 [[2,3]],[[2,0]],null,[[2,1]],[[1,3]],[[1,0]],[[0,3]],[]]
export function gyroid(paths,width,density,z,emit){
 const period=width*2.7/Math.max(.02,density/100)
 const k=2*Math.PI/period,step=period/16
 const bounds={minX:Infinity,minY:Infinity,maxX:-Infinity,maxY:-Infinity}
 for(const ring of paths)for(const p of ring){
  bounds.minX=Math.min(bounds.minX,p.X);bounds.minY=Math.min(bounds.minY,p.Y)
  bounds.maxX=Math.max(bounds.maxX,p.X);bounds.maxY=Math.max(bounds.maxY,p.Y)
 }
 const x0=Math.floor(bounds.minX/step),y0=Math.floor(bounds.minY/step)
 const nx=Math.ceil(bounds.maxX/step)-x0,ny=Math.ceil(bounds.maxY/step)-y0
 const f=(x,y)=>Math.sin(k*x)*Math.cos(k*y)+Math.sin(k*y)*Math.cos(k*z)+Math.sin(k*z)*Math.cos(k*x)
 const links=new Map(),segments=[]
 function join(a,b){
  const segment={a,b,used:false}
  segments.push(segment)
  for(const node of [a,b]){
   if(!links.has(node.id))links.set(node.id,[])
   links.get(node.id).push(segment)
  }
 }
 let row=Array.from({length:nx+1},(_,i)=>f((x0+i)*step,y0*step))
 for(let j=0;j<ny;j++){
  const next=Array.from({length:nx+1},(_,i)=>f((x0+i)*step,(y0+j+1)*step))
  for(let i=0;i<nx;i++){
   const values=[row[i],row[i+1],next[i+1],next[i]]
   let mask=0
   for(let corner=0;corner<4;corner++)if(values[corner]>0)mask|=1<<corner
   if(!mask||mask===15)continue
   const x=(x0+i)*step,y=(y0+j)*step
   const points=[[x,y],[x+step,y],[x+step,y+step],[x,y+step]]
   const ids=[i+','+j+'h',(i+1)+','+j+'v',i+','+(j+1)+'h',i+','+j+'v']
   const pairs=pairings[mask]??((f(x+step/2,y+step/2)>0)===(mask===5)?[[0,1],[2,3]]:[[3,0],[1,2]])
   function point(edge){
    const n=(edge+1)%4,t=values[edge]/(values[edge]-values[n])
    return {id:ids[edge],X:points[edge][0]+(points[n][0]-points[edge][0])*t,
     Y:points[edge][1]+(points[n][1]-points[edge][1])*t}
   }
   for(const [a,b] of pairs)join(point(a),point(b))
  }
  row=next
 }
 function trace(node,segment){
  while(segment&&!segment.used){
   segment.used=true
   const next=segment.a.id===node.id?segment.b:segment.a
   clipLine(paths,node,next,emit)
   node=next
   segment=links.get(node.id).find(s=>!s.used)
  }
 }
 for(const segment of segments)for(const node of [segment.a,segment.b]){
  if(!segment.used&&links.get(node.id).length===1)trace(node,segment)
 }
 for(const segment of segments)if(!segment.used)trace(segment.a,segment)
}
export function lightning(shapes,regions,hatch,{h,w,density},heights){
 const period=w*1000*Math.max(6,250/density)
 const reach=period*1.5,active=[],branches=shapes.map(()=>[])
 for(let i=shapes.length-1;i>=0;i--){
  const {upper,sparse}=regions[i]
  const unique=new Map()
  for(const tip of active){
   const key=Math.round(tip.x/(w*500))+','+Math.round(tip.y/(w*500))
   if(unique.has(key))continue
   let supported=false
   const radius=w*550
   clipLine(sparse,{X:tip.x-radius,Y:tip.y},{X:tip.x+radius,Y:tip.y},(p,q)=>{
    if(p.X<=tip.x&&q.X>=tip.x){branches[i].push([p,q]);supported=true}
   })
   if(supported){
    const dx=tip.tx-tip.x,dy=tip.ty-tip.y,distance=Math.hypot(dx,dy)
    const step=distance?Math.min(1,(heights?.[i]??h)*750/distance):0
    unique.set(key,{...tip,x:tip.x+dx*step,y:tip.y+dy*step})
   }
  }
  active.length=0
  active.push(...unique.values())
  hatch(upper,period,false,(p,q)=>{
   const a=Math.min(p.X,q.X),b=Math.max(p.X,q.X),n=Math.max(1,Math.ceil((b-a)/period))
   for(let j=0;j<n;j++){
    const x=a+(b-a)*(j+.5)/n,y=p.Y
    const tx=Math.round(x/reach)*reach,ty=Math.round(y/reach)*reach
    active.push({x,y,tx,ty})
   }
  })
 }
 return branches
}
