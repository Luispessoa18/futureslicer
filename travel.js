import C from 'clipper-lib'
import {spans} from './supports.js'
const length=(a,b)=>Math.hypot(a.X-b.X,a.Y-b.Y)
const inside=(p,paths)=>paths.reduce((inShape,r)=>inShape^!!C.Clipper.PointInPolygon(p,r),0)
function clear(a,b,paths){
 return length(a,b)<1||spans(a,b,paths,0,0).every(run=>!run[2])
}
function closestVisible(p,ring,shape){
 const near=ring.map((q,i)=>({i,d:length(p,q)})).sort((a,b)=>a.d-b.d)
 return near.slice(0,8).find(({i})=>clear(p,ring[i],shape))
}
export function travelRoute(from,to,shape,rings){
 const direct={points:[to],crosses:false}
 const a=inside(from,shape),b=inside(to,shape)
 if(!a||!b)return {...direct,crosses:!!(a||b)||length(from,to)>=3000||!spans(from,to,shape,0,0).every(run=>run[2])}
 if(clear(from,to,shape))return direct
 let best={...direct,crosses:true},bestLength=length(from,to)*3+3000
 if(shape.reduce((n,path)=>n+path.length,0)>800)return best
 for(const ring of rings){
  if(ring.length>500)continue
  const start=closestVisible(from,ring,shape),end=closestVisible(to,ring,shape)
  if(!start||!end)continue
  for(const direction of [-1,1]){
   const points=[ring[start.i]]
   let distance=start.d+end.d
   for(let i=start.i;i!==end.i;){
    const j=(i+direction+ring.length)%ring.length
    distance+=length(ring[i],ring[j])
    if(distance>=bestLength)break
    points.push(ring[j])
    i=j
   }
   if(distance<bestLength){
    bestLength=distance
    best={points:[...points,to],crosses:false}
   }
  }
 }
 return best
}
