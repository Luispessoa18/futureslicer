import {slice} from './engine.js'
import {BoxGeometry,CylinderGeometry} from 'three'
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
