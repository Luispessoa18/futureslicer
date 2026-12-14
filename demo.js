import * as T from 'three'
export function demo(){
 let shape=new T.Shape()
 shape.moveTo(0,0)
 for(let [x,y] of [[8,0],[8,12],[24,12],[24,0],[32,0],[32,12],[44,12],[44,16],[0,16]])shape.lineTo(x,y)
 shape.closePath()
 return new T.ExtrudeGeometry(shape,{depth:12,bevelEnabled:false}).rotateX(Math.PI/2)
}
