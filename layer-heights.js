export function layerSchedule(mesh,top,params){
 const {h,w,wallWidth=w,adaptiveHeight,minLayer,maxLayer}=params
 if(!adaptiveHeight)return Array.from({length:Math.ceil(top/h-1e-5)},(_,i)=>(i+1)*h)
 const min=Math.ceil(minLayer*1000-1e-8),max=Math.floor(maxLayer*1000+1e-8),height=Math.round(top*1000)
 if(!(min>=60&&max>=min&&max<=Math.min(400,w*750+1e-6,wallWidth*750+1e-6))||height<min)
  throw Error('Confira as alturas adaptativas para o bico, a parede e a altura do modelo.')
 if(height>260000||mesh.length>4500000)
  throw Error('Altura ou complexidade fora do limite da análise adaptativa.')
 if(Math.ceil(height/max)>Math.floor(height/min))
  throw Error('A altura do modelo não cabe no intervalo de camadas escolhido.')

 const bins=Math.ceil(height/min)
 const sectors=Array.from({length:bins},()=>new Map())
 const horizontal=new Map()
 const sectorWidth=6*w
 let samples=0
 for(let i=0;i<mesh.length;i+=9){
  const vertices=[0,3,6].map(offset=>[mesh[i+offset],mesh[i+offset+1],mesh[i+offset+2]])
   .sort((a,b)=>a[2]-b[2])
  const [a,b,c]=vertices
  const z0=a[2]*1000,z1=c[2]*1000
  const ax=mesh[i+3]-mesh[i],ay=mesh[i+4]-mesh[i+1],az=mesh[i+5]-mesh[i+2]
  const bx=mesh[i+6]-mesh[i],by=mesh[i+7]-mesh[i+1],bz=mesh[i+8]-mesh[i+2]
  const normalZ=ax*by-ay*bx
  const normalXY=Math.hypot(ay*bz-az*by,az*bx-ax*bz)
  if(z1-z0<.5){
   const plane=Math.round(z0)
   horizontal.set(plane,(horizontal.get(plane)??0)+Math.abs(normalZ)*.5)
   continue
  }
  if(normalXY<1e-10)continue
  const slope=Math.abs(normalZ)/Math.hypot(normalXY,normalZ)
  const overhang=Math.max(0,-normalZ/normalXY)
  const sampleAt=(p,q,z)=>{
   const t=(z-p[2])/(q[2]-p[2])
   return [p[0]+t*(q[0]-p[0]),p[1]+t*(q[1]-p[1])]
  }
  for(let band=Math.max(0,Math.floor(z0/min));band<Math.min(bins,Math.ceil(z1/min));band++){
   const low=Math.max(z0,band*min),high=Math.min(z1,(band+1)*min)
   const z=(low+high)/2000
   const [x,y]=sampleAt(a,c,z)
   const [u,v]=z<b[2]?sampleAt(a,b,z):sampleAt(b,c,z)
   const dx=u-x,dy=v-y,length=Math.hypot(dx,dy)
   if(length<1e-8)continue
   const direction=Math.round(Math.atan2(dy,dx)/Math.PI*12+12)%12
   const pieces=Math.ceil(length/(sectorWidth*.5)),weight=length/pieces*(high-low)/min
   samples+=pieces
   if(samples>8000000)throw Error('Modelo complexo demais para a análise local de altura.')
   for(let piece=0;piece<pieces;piece++){
    const t=(piece+.5)/pieces
    const key=Math.floor((x+t*dx)/sectorWidth)+','+Math.floor((y+t*dy)/sectorWidth)
    let sector=sectors[band].get(key)
    if(!sector){
     sector={directions:new Float64Array(12),length:0,slope:0,overhang:0,critical:0}
     sectors[band].set(key,sector)
    }
    sector.directions[direction]+=weight
    sector.length+=weight
    sector.slope+=weight*slope
    sector.overhang+=weight*Math.min(3,overhang)
    if(overhang*max>w*430)sector.critical+=weight
   }
  }
 }
 const limits=sectors.map(band=>{
  let demand=0
  for(const {directions,length,slope,overhang,critical} of band.values()){
   if(length<w*.5)continue
   const coverage=Math.min(1,length/(w*2))
   // Group neighboring orientations so tessellated smooth walls and simple
   // corners do not count as clusters of tightly packed direction changes.
   let regular=0
   for(let pass=0;pass<2;pass++){
    let best=0,center=0
    for(let i=0;i<12;i++){
     const total=directions[(i+11)%12]+directions[i]+directions[(i+1)%12]
     if(total>best){best=total;center=i}
    }
    regular+=best
    directions[(center+11)%12]=directions[center]=directions[(center+1)%12]=0
   }
   const variation=Math.max(0,1-regular/length)
   const dominant=Math.max(...directions)
   const crowding=Math.max(0,(length/sectorWidth-2.2)/2)
   const detail=coverage*Math.min(1,3.2*variation+crowding*(.2+.8*Math.min(1,4*variation+dominant/length))+.5*slope/length)
   const gravity=critical>=w*.75?
    Math.max(0,(max-430*w*length/overhang)/(max-min||1))*Math.min(1,critical/(w*1.5)):0
   demand=Math.max(demand,detail,gravity)
  }
  return Math.max(min,Math.round(max-(max-min)*Math.min(1,demand)))
 })
 const events=[...horizontal].filter(([z,area])=>z>0&&z<height&&area>=w*w*4).map(([z])=>z).sort((a,b)=>a-b)
 const fits=remaining=>Math.ceil(remaining/max)<=Math.floor(remaining/min)
 const tops=[]
 let z=0,event=0
 while(z<height){
  let step=Math.min(max,height-z)
  for(let i=Math.floor(z/min);i*min<z+step;i++)step=Math.min(step,limits[i])
  while(events[event]<z+min)event++
  if(events[event]<=z+step&&fits(height-events[event]))step=events[event]-z
  // Reserve enough height for the last layers to stay within both bounds.
  while(step>min&&!fits(height-z-step))step--
  if(!fits(height-z-step)){
   while(!fits(height-z-step))step++
  }
  z+=step
  tops.push(z/1000)
 }
 return tops
}
