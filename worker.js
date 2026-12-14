import {slice} from './engine'
onmessage=({data:[a,p]})=>{try{postMessage(slice(a,p,pct=>postMessage({pct})))}catch(e){postMessage({error:e.message})}}
