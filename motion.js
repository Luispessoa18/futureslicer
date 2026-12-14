export const filamentArea=Math.PI*.875**2
export const extrusionArea=(h,width)=>h*(width-h*(1-Math.PI/4))
const detail=type=>[3,5,7].includes(type)
export const flowFactor=(p,type)=>(detail(type)?p.detailFlow??100:p.flowPercent??100)/100
export function acceleration(p,type,distance=Infinity){
 if(type===0||detail(type))return p.detailAccel??p.accel??600
 if(distance>=8&&(type===1||(type===2&&p.topPattern===0)))return p.infillAccel??p.accel??600
 return p.accel??600
}
export const clockTime=seconds=>{
 const s=Math.max(0,Math.ceil(seconds))
 const hours=Math.floor(s/3600)
 const tail=[Math.floor(s/60)%60,s%60].map(n=>String(n).padStart(2,'0')).join(':')
 return hours?hours+':'+tail:tail
}
function duration(distance,entry,exit,speed,accel){
 const peak=Math.min(speed,Math.sqrt(accel*distance+(entry**2+exit**2)/2))
 const ramps=(2*peak**2-entry**2-exit**2)/(2*accel)
 return (2*peak-entry-exit)/accel+Math.max(0,distance-ramps)/peak
}
export function motionTimeline(layers,p){
 const output=[]
 let time=0,lastZ=0
 for(const [index,moves] of layers.entries()){
  if(!moves.length)continue
  const z=moves[0][4],start=time
  time+=Math.abs(z-lastZ)/4
  const ends=new Float64Array(moves.length)
  const entry=new Float64Array(moves.length+1)
  const lengths=new Float64Array(moves.length)
  for(let i=0;i<moves.length;i++){
   const [x,y,u,v]=moves[i]
   lengths[i]=Math.hypot(u-x,v-y)
   if(!i)continue
   const previous=moves[i-1]
   const dot=((u-x)*(previous[2]-previous[0])+(v-y)*(previous[3]-previous[1]))/(lengths[i]*lengths[i-1])
   const cosine=Math.sqrt(Math.max(0,Math.min(1,(1+dot)/2)))
   const a=Math.min(acceleration(p,moves[i][5],lengths[i]),acceleration(p,previous[5],lengths[i-1]))
   // Approximate a Klipper-style junction using a 5 mm/s square corner.
   const junction=cosine>.999999?Infinity:Math.sqrt(25*(Math.SQRT2-1)*cosine/(1-cosine))
   entry[i]=Math.min(moves[i][6],previous[6],junction,Math.sqrt(entry[i-1]**2+2*a*lengths[i-1]))
  }
  for(let i=moves.length-1;i>=0;i--){
   const a=acceleration(p,moves[i][5],lengths[i])
   entry[i]=Math.min(entry[i],Math.sqrt(entry[i+1]**2+2*a*lengths[i]))
  }
  for(let i=0;i<moves.length;i++){
   const [, , , , ,type,speed]=moves[i],a=acceleration(p,type,lengths[i])
   time+=duration(lengths[i],entry[i],entry[i+1],speed,a)
   if(type===4&&(moves[i][9]||(!p.avoidPerimeters&&lengths[i]>=3)))time+=2*(p.retract??0)/20
   ends[i]=time
  }
  output.push({index,moves,ends,start,end:time,z,lastZ})
  lastZ=z
 }
 return {layers:output,time}
}

export const fanPWM=(p,type,layer)=>layer<3?0:
 Math.round(Math.min(100,p.fan+(type===7?p.overhangFan??0:0))*255/100)
