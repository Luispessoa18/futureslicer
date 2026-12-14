const fs=require('fs'),es=require('esbuild')
const bundle=(file,define={})=>es.buildSync({entryPoints:[file+'.js'],bundle:true,minify:true,write:false,define}).outputFiles[0].text
fs.writeFileSync('Adaptive-Slicer.html',fs.readFileSync('index.html','utf8').replace('/*APP*/',()=>bundle('app',{WORKER:JSON.stringify(bundle('worker'))}).replace(/<\/script/gi,'<\\/script')))
fs.appendFileSync('Adaptive-Slicer.html','\n<!--\n'+fs.readFileSync('LICENSES.txt','utf8').replaceAll('--','  ')+'\n-->')
