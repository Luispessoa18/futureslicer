import {slice} from './engine.js'
import {BoxGeometry,CylinderGeometry,ExtrudeGeometry,LatheGeometry,Shape,Vector2} from 'three'
import assert from 'node:assert/strict'
const params={h:.2,w:.6,speed:120,flow:7,density:20,walls:2}
const cube=new BoxGeometry(20,20,20).translate(122.5,122.5,10).toNonIndexed().attributes.position.array
let r=slice(cube,params)
assert.equal(r.layers.length,100)
assert.equal(r.risk,0)
for(let l of r.layers)for(let [x,y,u,v,z,t,s,e] of l){
 assert(x>=112.5&&x<=132.5&&y>=112.5&&y<=132.5)
 if(t!==4)assert(e*Math.PI*.875**2*s/Math.hypot(x-u,y-v)<=7.00001)
}
assert.throws(()=>slice(cube.slice(9),params))
let cone=new CylinderGeometry(28,8,14,64).rotateX(Math.PI/2).translate(122.5,122.5,7).toNonIndexed()
assert(slice(cone.attributes.position.array,params).overhangs>0)
console.log('OK')
import {generate,prism} from './klipper.js'
const profile={...params,speed:100,hot:200,bed:55,retract:1,fan:100}
const job={...slice(cube,profile),vertical:prism(cube),height:20}
assert(!prism(cone.attributes.position.array))
for(const invalid of [{hot:250},{bed:90},{flow:11},{w:.8},{speed:120}])assert.throws(()=>generate(job,{...profile,...invalid}))
assert.throws(()=>generate({...job,height:20.05},profile))
const g=generate(job,profile)
assert(g.peak<=7.00001)
let sum=0,x,y,z
for(let line of g.text.split('\n')){
 if(!line.startsWith('G1 '))continue
 let {X,Y,Z,E,F}=Object.fromEntries(line.split(' ').slice(1).map(s=>[s[0],Number(s.slice(1))]))
 if(Z!==undefined){assert(Z>=.2&&Z<=25);z=Z}
 if(E!==undefined)sum+=E
 if(X!==undefined){
  if(E!==undefined)assert(E*Math.PI*.875**2*F/60/Math.hypot(X-x,Y-y)<=7.00001)
  x=X;y=Y
 }
}
assert.equal(z,25)
assert(Math.abs(sum-job.fil)<.01)
job.layers[0][0][2]=-10
assert.throws(()=>generate(job,profile))
console.log('Klipper OK')
import {demo} from './demo.js'
let a=demo().center().translate(122.5,122.5,8).attributes.position.array
for(let style of [0,1,2,3]){
 let p={...profile,style,pitch:4,angle:30,gap:1,limit:20}
 let r=slice(a,p)
 console.log(style,r.risk,r.bridges,r.tips,r.miss,r.layers[0].length)
 assert(r.risk>0&&r.bridges>0&&r.layers[60].some(m=>m[5]===5))
 const part={...r,vertical:prism(a),height:16}
 if(!style){assert.throws(()=>generate(part,p));continue}
 assert.equal(r.miss,0)
 assert(r.layers.slice(0,59).every(l=>l.some(m=>m[5]===6)))
 assert(!r.layers.slice(59).some(l=>l.some(m=>m[5]===6)))
 let text=generate(part,p).text
 assert(text.includes(';TYPE:SUPPORT')&&text.includes(';TYPE:BRIDGE'))
 assert.equal((text.match(/G1 E-1 F1200/g)||[]).length,(text.match(/G1 E1 F1200/g)||[]).length)

}

assert.equal(slice(a,{...profile,limit:10,style:0}).bridges,0)
console.log('Pontes e suportes OK')

const arch=new Shape()
arch.moveTo(0,0)
for(const [x,z] of [[4,0],[4,3],[14,3],[14,0],[18,0],[18,4],[0,4]])arch.lineTo(x,z)
const roof=new ExtrudeGeometry(arch,{depth:7,bevelEnabled:false})
 .rotateX(Math.PI/2).translate(110,126,0).attributes.position.array
const roofResult=slice(roof,{...profile,style:0,limit:20})
assert.equal(roofResult.risk,0)
const bridgeLines=roofResult.layers[15].filter(([x,,u,,,type])=>type===5&&Math.abs(u-x)>11)
assert(bridgeLines.length>=8)
assert(bridgeLines.every(([x,y,u,v])=>Math.min(x,u)<113.8&&Math.max(x,u)>124.2&&y===v))
assert.equal(slice(roof,{...profile,style:0,limit:8}).bridges,0)

const narrow=new BoxGeometry(.95,8,1).translate(122.5,122.5,.5).toNonIndexed().attributes.position.array
const adaptive=slice(narrow,{...profile,wallGenerator:1})
const narrowWalls=adaptive.layers[0].filter(move=>move[5]===0)
assert.equal(narrowWalls.length,4)
assert(narrowWalls.every(move=>move[8]>=.3&&move[8]<.6))

for(const w of [.2,.4,.6]){
 const p={...profile,h:w===.2?.1:.2,w,autoWallWidth:1,flowPercent:98.75}
 const small=new BoxGeometry(12,12,2).translate(122.5,122.5,1).toNonIndexed().attributes.position.array
 const job={...slice(small,p),height:2}
 const widths=new Set(job.layers[0].filter(move=>move[5]===0).map(move=>move[8]))
 assert(widths.has(w*.95)&&widths.has(w*1.08))
 assert(generate(job,p).peak<=p.flow+.001)
 const slope=new CylinderGeometry(8+.38*w*2/p.h,8,2,48).rotateX(Math.PI/2)
  .translate(122.5,122.5,1).toNonIndexed().attributes.position.array
 const overhang=slice(slope,{...p,style:0,bottomLayers:0,topLayers:0,density:0})
 assert(overhang.layers.some(layer=>layer.some(move=>move[5]===7&&move[8]>w)))
}

import {compatible3MFSettings} from './three-mf.js'
const bambu={layer_height:'0.16',filament_flow_ratio:['0.9875'],bridge_flow:'0.95',
 filament_max_volumetric_speed:['21'],wall_loops:'3',sparse_infill_pattern:'gyroid',sparse_infill_density:'15%'}
const imported=Object.fromEntries(compatible3MFSettings(bambu,.4).map(([name,,value])=>[name,value]))
assert.deepEqual(imported,{h:.16,flowPercent:98.75,detailFlow:95,walls:3,density:15,infillPattern:1})
assert(!compatible3MFSettings({...bambu,filament_flow_ratio:['.98','1.02']},.2).some(([name])=>['h','flowPercent'].includes(name)))

const cornerA=new BoxGeometry(2,2,1).translate(120,120,.5).toNonIndexed().attributes.position.array
const cornerB=new BoxGeometry(2,2,1).translate(122.0002,122.0002,.5).toNonIndexed().attributes.position.array
const adjacent=new Float32Array(cornerA.length+cornerB.length)
adjacent.set(cornerA)
adjacent.set(cornerB,cornerA.length)
assert.equal(slice(adjacent,profile).layers.length,5)

const slender=new BoxGeometry(5,12,20).translate(143,122.5,10).toNonIndexed().attributes.position.array
const twoWidths=new Float32Array(cube.length+slender.length)
twoWidths.set(cube)
twoWidths.set(slender,cube.length)
const wallProfile={...profile,adaptiveWalls:1,thinWalls:3}
const wallLayer=slice(twoWidths,wallProfile).layers[10]
const countWalls=predicate=>wallLayer.filter(([x,,,,,type])=>type===0&&predicate(x)).length/4
assert.equal(countWalls(x=>x<135),2)
assert.equal(countWalls(x=>x>135),3)

const heightProfile={...profile,adaptiveHeight:1,minLayer:.12,maxLayer:.32}
const variable=slice(cube,heightProfile)
assert(variable.layers.length<r.layers.length)
assert.equal(variable.layerTops.at(-1),20)
const detail=slice(cone.attributes.position.array,heightProfile)
assert(detail.layers.length>slice(cone.attributes.position.array,{...profile,h:.32}).layers.length)
const mixedProfile=[[0,0],[5,0],[5,3],[3,6],[0,6]].map(([radius,z])=>new Vector2(radius,z))
const mixedMesh=new LatheGeometry(mixedProfile,48).rotateX(Math.PI/2).translate(122.5,122.5,0)
const mixed=slice(mixedMesh.toNonIndexed().attributes.position.array,heightProfile)
assert.equal(mixed.layerTops[0],.32)
assert(mixed.layerTops.some((z,i)=>z>3.5&&z-mixed.layerTops[i-1]<.24))
for(const result of [variable,detail]){
 assert(result.layerTops.every((z,i)=>{
  const dz=z-(result.layerTops[i-1]??0)
  return dz>=.12-1e-9&&dz<=.32+1e-9&&result.layers[i].every(move=>move[4]===z)
 }))
}
assert(generate({...variable,height:20},heightProfile).peak<=heightProfile.flow+1e-6)

import {layerSchedule} from './layer-heights.js'
function gridOfWalls(spacing){
 return new Float32Array(Array.from({length:9},(_,i)=>
  [...new BoxGeometry(.8,.8,4).translate(119.4+(i%3)*spacing,119.4+Math.floor(i/3)*spacing,2)
   .toNonIndexed().attributes.position.array]).flat())
}
const clustered=layerSchedule(gridOfWalls(1),4,heightProfile)
const dispersed=layerSchedule(gridOfWalls(6),4,heightProfile)
assert(clustered.length>dispersed.length,'Concentrated contours should resolve more layers than dispersed contours')

const ledge=new Shape()
ledge.moveTo(8,0)
for(const [x,z] of [[10,0],[10,10],[-2,10],[-2,8],[8,8]])ledge.lineTo(x,z)
const ledgeMesh=new ExtrudeGeometry(ledge,{depth:8,bevelEnabled:false}).rotateX(Math.PI/2)
 .translate(120,126,0).attributes.position.array
const obstruction=new BoxGeometry(2,8,2).translate(121,122,1).toNonIndexed().attributes.position.array
const supportMesh=new Float32Array(ledgeMesh.length+obstruction.length)
supportMesh.set(ledgeMesh)
supportMesh.set(obstruction,ledgeMesh.length)
const manualProfile={...profile,style:0,gap:1,manualSupports:[{x:121,y:122,z:8}]}
const vertical=slice(supportMesh,{...manualProfile,manualAngle:90})
assert.deepEqual(vertical.manualResults,[false])
assert(!vertical.layers.some(layer=>layer.some(move=>move[5]===6)))
const inclined=slice(supportMesh,{...manualProfile,manualAngle:65,interfaceLayers:1})
assert.deepEqual(inclined.manualResults,[true])
assert(inclined.layers[0].some(move=>move[5]===6))
assert(inclined.layers.some(layer=>layer.some(move=>move[5]===8)))

for(const w of [.4,.6]){
 const filamentTrace=new BoxGeometry(.23,6,1).translate(122.5,122.5,.5).toNonIndexed().attributes.position.array
 const p={...profile,w,walls:3,wallGenerator:1}
 const thickening=slice(filamentTrace,p)
 assert.equal(thickening.omitted,0)
 assert.equal(thickening.recoveredThin,5)
 assert.equal(thickening.reducedWalls,5)
 assert(thickening.layers[0].every(([,y,,v,,type,,,width])=>type!==0||(y!==v&&width>=p.h/.75&&width<=w)))
 assert(generate({...thickening,height:1},p).peak<=p.flow+1e-6)
}
const unprintable=new BoxGeometry(.09,6,1).translate(122.5,122.5,.5).toNonIndexed().attributes.position.array
const blocked=slice(unprintable,profile)
assert.equal(blocked.omitted,5)
assert.equal(blocked.unresolvedDetails[0].layer,1)
