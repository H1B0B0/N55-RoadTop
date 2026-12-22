// An isolated fixture for testing UI transitions, without WebView, hardware or network.
const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
class Element {
 constructor(tag='div'){this.tagName=tag.toUpperCase(); this.attributes={}; this.dataset={}; this.children=[]; this.style={setProperty(k,v){this[k]=v}}; this.nodes={}; this.classList={toggle(){},add(){}};this.textContent='';this.clientWidth=720;this.clientHeight=152;}
 querySelector(q){return this.nodes[q]??=new Element()}
 setAttribute(k,v){this.attributes[k]=String(v)}
 addEventListener(name,fn){this['on'+name]=fn}
 replaceChildren(){this.children=[]}
 append(...c){this.children.push(...c)}
 showModal(){this.open=true}
 close(){this.open=false}
 click(){if(!this.disabled)return this.onclick?.({target:this})}
 focus(){}
 getContext(){return new Proxy({},{get:(target,key)=>key==='createLinearGradient'?()=>({addColorStop(){}}):()=>{}})}
}
function fixture({native=false}={}){
 const html=fs.readFileSync(path.join(__dirname,'../N55.html'),'utf8');
 const nodes={};let now=0;
 for(const [,tag,id] of html.split('<script>')[0].matchAll(/<(\w+)\b[^<>]*?\bid="([^"]+)"/g))nodes[id]=new Element(tag);
 const get=id=>{if(id==='host')return nodes.choices.children.find(c=>c.id==='host');if(!nodes[id])throw Error('Missing element '+id);return nodes[id]};
 const tabIds = [...html.matchAll(/<button data-tab="([^"]+)"/g)].map(match=>match[1]);
 const tabs=tabIds.map(tab=>Object.assign(new Element('button'),{dataset:{tab}}));
 const ctx={location:{hostname:'',protocol:'file:'},navigator:{},performance:{now:()=>now},document:{
  getElementById:get,createElement:n=>new Element(n),addEventListener(key,fn){this[key]=fn},
  querySelectorAll:q=>q==='[data-tab]'?tabs:[nodes.plotA,nodes.plotB]
 },AbortController,TextEncoder,TextDecoder,console,URL,Blob,matchMedia:()=>({matches:false}),devicePixelRatio:1,
 requestAnimationFrame:cb=>ctx.frame=cb,addEventListener(){},setTimeout(){},clearTimeout(){}};
 if(native)ctx.N55Android={requests:0,start(){this.requests++},stop(){this.requests=Math.max(0,this.requests-1)},handoff:[],readCodes(){this.requests++},openBimmerLink(){this.handoff.push(['BimmerLink',this.requests])},openMHD(){this.handoff.push(['MHD',this.requests])}};
 ctx.window=ctx;
 vm.createContext(ctx);
 for(const [,js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))vm.runInContext(js,ctx);
 return {get,ctx,tabs,advance(ms){now+=ms;ctx.frame(now)},choice(re){const b=nodes.choices.children.find(c=>c.tagName==='BUTTON'&&re.test(c.children[0].textContent));if(!b)throw Error('Missing choice '+re);b.click()}};
}
module.exports=fixture;
