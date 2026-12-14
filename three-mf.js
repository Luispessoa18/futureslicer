import {unzipSync} from 'three/examples/jsm/libs/fflate.module.js'
import {BufferAttribute,BufferGeometry,Matrix4,Vector3} from 'three'

const decoder=new TextDecoder()
const children=(element,name)=>Array.from(element?.children??[]).filter(child=>child.localName===name)
const child=(element,name)=>children(element,name)[0]
const millimeters={micron:.001,millimeter:1,centimeter:10,inch:25.4,foot:304.8,meter:1000}
const maxFaces=500000

function transform(element,scale,childScale){
 const raw=element.getAttribute('transform')
 const values=raw===null?[1,0,0,0,1,0,0,0,1,0,0,0]:
  raw.trim().split(/\s+/).map(Number)
 if(values.length!==12||!values.every(Number.isFinite))throw Error('Transformação inválida no 3MF')
 const a=values.slice(0,9).map(value=>value*scale/childScale)
 const [x,y,z]=values.slice(9).map(value=>value*scale)
 return new Matrix4().set(a[0],a[3],a[6],x,a[1],a[4],a[7],y,a[2],a[5],a[8],z,0,0,0,1)
}

export function read3MF(buffer){
 let unpacked=0
 const archive=unzipSync(new Uint8Array(buffer),{filter:({name,originalSize})=>{
  if(!/(\.model$|^_rels\/.rels$|^Metadata\/(project_settings|model_settings)\.config$)/i.test(name))return false
  unpacked+=originalSize
  if(unpacked>64000000)throw Error('O conteúdo do 3MF excede 64 MB')
  return true
 }})
 const files=new Map(Object.entries(archive).map(([name,data])=>[name.toLowerCase(),data]))
 const xml=name=>{
  const data=files.get(name)
  if(!data)throw Error('Parte ausente no 3MF: '+name)
  const doc=new DOMParser().parseFromString(decoder.decode(data),'application/xml')
  if(doc.getElementsByTagName('parsererror').length)throw Error('XML inválido no 3MF')
  return doc.documentElement
 }
 const resolve=(path,from='')=>{
  const url=new URL(path,'https://3mf.invalid/'+from)
  if(url.origin!=='https://3mf.invalid'||url.search||url.hash)throw Error('Referência externa ou inválida no 3MF')
  return decodeURIComponent(url.pathname.slice(1)).toLowerCase()
 }
 const rels=files.has('_rels/.rels')?children(xml('_rels/.rels'),'Relationship'):[]
 const target=rels.find(rel=>rel.getAttribute('Type')?.endsWith('/3dmodel'))?.getAttribute('Target')
 const rootPath=target?resolve(target):'3d/3dmodel.model'
 const models=new Map()
 function model(path){
  if(models.has(path))return models.get(path)
  const root=xml(path),scale=millimeters[root.getAttribute('unit')??'millimeter']
  if(root.localName!=='model'||!Number.isFinite(scale))throw Error('Modelo ou unidade inválida no 3MF')
  const objects=new Map(children(child(root,'resources'),'object').map(object=>[object.getAttribute('id'),object]))
  const result={root,scale,objects,meshes:new Map()}
  models.set(path,result)
  return result
 }
 const root=model(rootPath)
 const items=children(child(root.root,'build'),'item')
 const printable=items.filter(item=>item.getAttribute('printable')!=='0'&&item.getAttribute('printable')!=='false')
 const placements=[]
 const specialParts=new Set()
 if(files.has('metadata/model_settings.config')){
  const config=xml('metadata/model_settings.config')
  for(const object of children(config,'object')){
   if(children(object,'part').some(part=>part.hasAttribute('subtype')&&part.getAttribute('subtype')!=='normal_part')){
    specialParts.add(object.getAttribute('id'))
   }
  }
  const byId=new Map()
  for(const item of items){
   const id=item.getAttribute('objectid')
   if(!byId.has(id))byId.set(id,[])
   byId.get(id).push(item)
  }
  for(const [index,plate] of children(config,'plate').entries()){
   const metadata=element=>new Map(children(element,'metadata').map(entry=>[entry.getAttribute('key'),entry.getAttribute('value')]))
   const instances=children(plate,'model_instance').map(instance=>{
    const values=metadata(instance)
    return byId.get(values.get('object_id'))?.[Number(values.get('instance_id')??0)]
   })
   if(instances.length&&instances.every(Boolean))placements.push({
    name:'Placa '+(metadata(plate).get('plater_id')??index+1),
    items:instances.filter(item=>printable.includes(item))
   })
  }
 }
 const assigned=new Set(placements.flatMap(plate=>plate.items))
 const plates=printable.length&&printable.every(item=>assigned.has(item))?
  placements.filter(plate=>plate.items.length):[{name:'Modelo 3MF',items:printable}]
 if(!printable.length)throw Error('O 3MF não tem objetos de impressão')

 function geometry(index){
  const points=[],active=new Set(),vertex=new Vector3()
  let visits=0
  function append(ref,path,parent,depth){
   if(depth>64||++visits>maxFaces)throw Error('Componentes demais no 3MF')
   const owner=model(path)
   const external=Array.from(ref.attributes).find(attr=>attr.localName==='path')?.value
   const source=external?resolve(external,path):path
   const part=model(source),id=ref.getAttribute('objectid'),key=source+'#'+id
   const object=part.objects.get(id)
   if(!object||active.has(key))throw Error('Objeto ausente ou cíclico no 3MF')
   const matrix=parent.clone().multiply(transform(ref,owner.scale,part.scale))
   const determinant=matrix.determinant()
   if(!Number.isFinite(determinant)||determinant===0)throw Error('Transformação degenerada no 3MF')
   const mesh=child(object,'mesh')
   if(mesh){
    if(!part.meshes.has(id)){
     const vertices=children(child(mesh,'vertices'),'vertex').map(node=>['x','y','z'].map(axis=>
      Number(node.getAttribute(axis)??NaN)*part.scale))
     const triangles=children(child(mesh,'triangles'),'triangle').map(node=>['v1','v2','v3'].map(name=>
      Number(node.getAttribute(name)??NaN)))
     part.meshes.set(id,{vertices,triangles})
    }
    const {vertices,triangles}=part.meshes.get(id)
    if(points.length/9+triangles.length>maxFaces)throw Error('O 3MF excede 500 mil faces na placa')
    for(const [a,b,c] of triangles)for(const i of determinant<0?[a,c,b]:[a,b,c]){
     if(!Number.isInteger(i)||!vertices[i]?.every(Number.isFinite))throw Error('Vértice inválido no 3MF')
     vertex.fromArray(vertices[i]).applyMatrix4(matrix)
     points.push(vertex.x,vertex.y,vertex.z)
    }
   }else{
    active.add(key)
    for(const component of children(child(object,'components'),'component'))append(component,source,matrix,depth+1)
    active.delete(key)
   }
  }
  for(const item of plates[index].items){
   if(specialParts.has(item.getAttribute('objectid')))throw Error('Esta placa contém volumes negativos ou modificadores. Exporte a geometria final no fatiador de origem.')
   append(item,rootPath,new Matrix4(),0)
  }
  if(!points.length)throw Error('O 3MF não tem uma malha de triângulos nesta placa')
  return new BufferGeometry().setAttribute('position',new BufferAttribute(new Float32Array(points),3))
 }
 let profile=null
 const data=files.get('metadata/project_settings.config')
 if(data){
  try{profile=JSON.parse(decoder.decode(data))}
  catch{profile=null}
 }
 return {geometry,plates:plates.map(plate=>plate.name),profile}
}

export function compatible3MFSettings(profile,nozzle){
 const scalar=value=>{
  if(Array.isArray(value)){
   if(!value.length||!value.every(entry=>String(entry)===String(value[0])))return NaN
   value=value[0]
  }
  if(typeof value!=='string'&&typeof value!=='number')return NaN
  const raw=String(value).trim()
  return /^(?:\d*\.\d+|\d+\.?\d*)%?$/.test(raw)?Number(raw.replace('%','')):NaN
 }
 const ratio=(value)=>{
  const first=Array.isArray(value)?value[0]:value
  const multiplier=String(first).trim().endsWith('%')?1:100
  return Math.round(scalar(value)*multiplier*100)/100
 }
 const p=profile??{}
 const height=scalar(p.layer_height)
 const flow=ratio(p.filament_flow_ratio)
 const bridge=ratio(p.bridge_flow)
 const patterns={rectilinear:0,line:0,gyroid:1,lightning:2}
 return [
  ['h','Altura de camada',height,.06,Math.min(.4,nozzle*.75)],
  ['flowPercent','Fluxo normal (%)',flow,80,120],
  ['detailFlow','Fluxo de ponte e balanço (%)',bridge,80,120],
  ['flow','Vazão máxima (mm³/s)',scalar(p.filament_max_volumetric_speed),1,10],
  ['walls','Paredes',scalar(p.wall_loops),1,6,true],
  ['topLayers','Camadas de topo',scalar(p.top_shell_layers),0,20,true],
  ['bottomLayers','Camadas de base',scalar(p.bottom_shell_layers),0,20,true],
  ['density','Preenchimento (%)',scalar(p.sparse_infill_density),0,100],
  ['infillPattern','Padrão interno',Object.hasOwn(patterns,p.sparse_infill_pattern)?patterns[p.sparse_infill_pattern]:undefined,0,2,true]
 ].filter(([, ,value,min,max,integer])=>value>=min-1e-9&&value<=max+1e-9&&(!integer||Number.isInteger(value)))
}
