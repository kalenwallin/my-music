import { useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react"
import {ChevronDown, X, Pencil, Circle, CircleDot, Timer, Share2, FileOutput} from "lucide-react"
import {controls,phoneTabs} from "./PlayerIcons"
type Song=Record<string,string>
type Queue={ids:string[],index:number,pos:number}
type Props={
 name:string; names:string[]; queues:Record<string,Queue>; active:string; playing:boolean
 map:Map<string,Song>; counts:Record<string,number>; query:string; search:(q:string)=>void
 modal:string; show:(m:string)=>void; select:(n:string)=>void; song:(id:string)=>void
 art:(id:string)=>ReactNode; send:(op:string,args?:any)=>Promise<void>; update:(ids:string[])=>void
 save:()=>void; exportList:()=>void; prompt:(title:string,initial?:string)=>Promise<string|undefined>
 notice:(text:string)=>void; browse:()=>void
}
const rowHeight=69, inset=5
function duration(ms:number,long=false){
 const seconds=Math.floor(ms/1000)||0
 const padded=(n:number)=>String(n).padStart(2,"0")
 return (long||seconds>=3600?Math.floor(seconds/3600)+":"+padded(Math.floor(seconds/60)%60):Math.floor(seconds/60))+":"+padded(seconds%60)
}
const symbols={
 grip:'M4 9H20V11H4ZM4 13H20V15H4Z',
 sort:'M3 6H21V8H3ZM3 11H15V13H3ZM3 16H9V18H3Z',
 save:'M5 3H17L21 7V19Q21 21 19 21H5Q3 21 3 19V5Q3 3 5 3ZM6 5V9H16V5ZM12 13A3 3 0 1 0 12 19A3 3 0 1 0 12 13Z',
 more:'M4 10A2 2 0 1 0 4 14A2 2 0 1 0 4 10ZM12 10A2 2 0 1 0 12 14A2 2 0 1 0 12 10ZM20 10A2 2 0 1 0 20 14A2 2 0 1 0 20 10Z'
}
function Icon({name}:{name:keyof typeof symbols}){
 return <svg className="glyph" aria-hidden viewBox="0 0 24 24"><path fillRule="evenodd" d={symbols[name]}/></svg>
}
const sortFields:Record<string,string>={Title:'title','File name':'filename','File address':'path','Folder name':'foldername','Folder address':'folder',Album:'album',Artist:'artist','Album artist':'album_artist',Composer:'composer',Genre:'genre',Year:'year','Track number':'track',Duration:'duration','Date added':'date_added','Play count':'plays'}
const collator=new Intl.Collator(undefined,{numeric:true,sensitivity:"base"})
export function PhoneQueue(p:Props){
 const {name,names,queues,map,modal,show,query,search,send}=p
 const q=queues[name],ids=q?.ids??[],current=ids[q?.index],active=name===p.active
 const list=useRef<HTMLDivElement>(null)
 const [top,setTop]=useState(0)
 const [height,setHeight]=useState(800)
 const [moving,move]=useState<{from:number,to:number,kind:string}|null>(null)
 const drag=useRef<{from:number,at:number,scroll:number,kind:string,container:HTMLElement}|null>(null)
 const clear=()=>{move(null);drag.current=null}
 const visible=useMemo(()=>{
  const term=query.trim().toLowerCase()
  return !term?ids:ids.filter(id=>[map.get(id)?.title,map.get(id)?.artist,map.get(id)?.album,map.get(id)?.path].some(v=>v?.toLowerCase().includes(term)))
 },[ids,map,query])
 const total=useMemo(()=>ids.reduce((n,i)=>n+Number(map.get(i)?.duration||0),0),[ids,map])
 const target=visible.indexOf(current)
 function reveal(){
  const el=list.current
  if(!el)return
  el.scrollTop=Math.max(0,inset+target*rowHeight-(el.clientHeight-rowHeight)/2)
  setTop(el.scrollTop)
 }
 useLayoutEffect(()=>{
   const el=list.current!
   const observer=new ResizeObserver(()=>setHeight(el.clientHeight))
   observer.observe(el)
   return ()=>observer.disconnect()
 },[])
 useLayoutEffect(()=>{if(query){list.current!.scrollTop=0;setTop(0)}else reveal()},[name,current,query])
 useLayoutEffect(()=>{if(modal==="Queues")document.querySelector(".queue-picker .chosen")?.scrollIntoView({block:"center"})},[modal])
 const first=Math.max(0,Math.floor(top/rowHeight)-6),end=Math.ceil((top+height)/rowHeight)+6
 function choose(n:string){p.select(n);search("");show("")}
 async function remove(n:string){
   if(!confirm('Remove queue “'+n+'”?'))return
   await send("delete",{name:n})
   if(n===name)choose(names.find(k=>k!==n)||"")
 }
 async function rename(n:string){
   const value=(await p.prompt("Rename queue",n))?.trim()
   if(!value||value===n)return
   if(value in queues)return p.notice("Queue name already in use")
   await send("renameQueue",{name:n,value})
   if(name===n)p.select(value)
 }
 function start(e:PointerEvent<HTMLButtonElement>,from:number,kind:string){
  if(kind==="songs"&&query)return
  const container=kind==="songs"?list.current!:e.currentTarget.closest(".queue-picker") as HTMLElement
  container.setPointerCapture(e.pointerId)
  drag.current={from,at:e.clientY,scroll:container.scrollTop,kind,container}
  move({from,to:from,kind})
 }
 function shift(e:PointerEvent){
   const d=drag.current
   if(!d)return
   const bounds=d.container.getBoundingClientRect()
   if(e.clientY<bounds.top+30)d.container.scrollTop-=10
   if(e.clientY>bounds.bottom-30)d.container.scrollTop+=10
   const delta=e.clientY-d.at+d.container.scrollTop-d.scroll
   const to=Math.max(0,Math.min((d.kind==="songs"?ids:names).length-1,d.from+Math.round(delta/(d.kind==="songs"?rowHeight:52))))
   move({from:d.from,to,kind:d.kind})
 }
 function drop(){
   clear()
   if(!moving||moving.from===moving.to)return
   const a=[...(moving.kind==="songs"?ids:names)]
   a.splice(moving.to,0,...a.splice(moving.from,1))
   if(moving.kind==="songs")p.update(a)
   else send("orderQueues",{names:a})
 }
 const handlers={onPointerMove:shift,onPointerUp:drop,onPointerCancel:clear}
 function dragClass(kind:string,index:number){
   if(!moving||kind!==moving.kind)return ""
   return index===moving.to?" insert":index===moving.from?" moving":""
 }
 function sort(key:string,dir=1){
   const a=ids.slice()
   function value(id:string){
     const t=map.get(id)
     if(key==="filename")return t?.path.split("/").pop()||""
     if(key==="foldername")return t?.folder.split("/").pop()||""
     if(key==="plays")return String(p.counts[id]||0)
     return t?.[key]||""
   }
   if(key==="reverse")a.reverse()
   else if(key==="random"){for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}}
   else a.sort((l,r)=>dir*collator.compare(value(l),value(r)))
   p.update(a);search("");show("")
 }
 const playing=active&&p.playing
 const QueueIcon=phoneTabs[0],SearchIcon=phoneTabs[7]
 return <div className="phone-queue">
   <div className="queue-top">
    <button className="queue-name" onClick={()=>show("Queues")}><span>{q?(names.indexOf(name)+1)+". "+name:"Queues"}</span><ChevronDown/></button>
    <button aria-label="Remove queue" disabled={!q} onClick={()=>remove(name)}><X/></button>
   </div>
   <div className="queue-tools">
     <button aria-label={playing?"Pause":"Play queue"} disabled={!ids.length} onClick={()=>active?send("play"):send("queue",{name})}>{playing?<controls.Pause/>:<controls.Play/>}</button>
     <button aria-label="Sort queue" disabled={!ids.length} onClick={()=>show("Sort queue")}><Icon name="sort"/></button>
     <button className="queue-stats" aria-label="Show current song" onClick={()=>{search("");reveal()}}>
       <span><strong>{ids.length?q.index+1:0}</strong> / {ids.length}</span>
       <span><Timer/>{duration(total,true)}</span>
     </button>
     <button aria-label="Save as playlist" disabled={!ids.length} onClick={p.save}><Icon name="save"/></button>
     <button aria-label="Queue options" disabled={!ids.length} onClick={()=>show("Queue options")}><Icon name="more"/></button>
   </div>
   <div className="queue-scroll" ref={list} onScroll={e=>setTop(e.currentTarget.scrollTop)} {...handlers}>
     {!ids.length?<button className="queue-empty" onClick={p.browse}>Choose songs to start a queue</button>:!visible.length?<p>No songs found</p>:null}
     <div style={{height:visible.length*rowHeight+inset,position:"relative"}}>
       {visible.slice(first,end).map((id,i)=>{
          const t=map.get(id),index=first+i
          return <div key={id} style={{top:inset+index*rowHeight}} className={"queue-song"+(id===current?" selected":"")+dragClass("songs",index)}>
           <button className="queue-grip" aria-label="Reorder song" disabled={!!query} onPointerDown={e=>start(e,index,"songs")}><Icon name="grip"/></button>
           <button className="queue-track" onClick={()=>active&&id===current?send("play"):send("queue",{name,ids,index:ids.indexOf(id)})}>
             {p.art(id)}
             <span className="queue-text"><span>{t?.title||"Unavailable song"}</span><span>{t?.artist}</span><span>{t?.album}</span></span>
             <span className="queue-duration">{duration(Number(t?.duration))}</span>
           </button>
           <button aria-label={"Options for "+t?.title} onClick={()=>p.song(id)}><controls.Options/></button>
          </div>
       })}
     </div>
   </div>
   <div className="queue-search"><SearchIcon/><input aria-label="Search in this queue" placeholder="Search in this queue..." value={query} onChange={e=>search(e.target.value)}/>{query&&<button aria-label="Clear" onClick={()=>search("")}><X/></button>}</div>
   {["Queues","Sort queue","Queue options"].includes(modal)&&<div className="shade" onClick={()=>show("")}>
    {modal==="Queues"?<section className="queue-dialog">
      <h3><QueueIcon/>Queues</h3>
      <div className="queue-picker" {...handlers}>
      {names.map((n,i)=><div className={(name===n?"chosen":"")+dragClass("queues",i)} key={n}>
       <button aria-label="Reorder queue" className="queue-grip" onPointerDown={e=>start(e,i,"queues")}><Icon name="grip"/></button>
       <button onClick={()=>choose(n)}>{name===n?<CircleDot/>:<Circle/>}<small>{i+1}</small>{n===p.active?<controls.Play/>:<i/>}<span>{n}</span></button>
       <button aria-label="Rename queue" onClick={()=>rename(n)}><Pencil/></button>
       <button aria-label="Remove queue" onClick={()=>remove(n)}><X/></button>
      </div>)}</div>
      {q&&names.length>1&&<button className="queue-remove" onClick={()=>{if(confirm("Remove all queues except "+name+"?")){send("keepQueue",{name});show("")}}}>REMOVE ALL OTHER QUEUES</button>}
    </section>:modal==="Sort queue"?<section className="queue-dialog">
      <h3><Icon name="sort"/>Sort songs in selected queue</h3>
      <div className="queue-sort">
       <button onClick={()=>sort("random")}>Randomize</button><button onClick={()=>sort("reverse")}>Reverse</button>
       {Object.entries(sortFields).map(([label,k])=><div key={k}><button onClick={()=>sort(k)}>{label} - ascending</button><button onClick={()=>sort(k,-1)}>{label} - descending</button></div>)}
      </div>
    </section>:<section className="queue-popup">
     <button onClick={()=>{send("shareQueue",{name});show("")}}><Share2/>Share songs</button>
     <button onClick={()=>{p.exportList();show("")}}><FileOutput/>Export as .M3U file</button>
    </section>}
   </div>}
 </div>
}
