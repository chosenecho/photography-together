const uuid=()=>crypto.randomUUID()
export async function preview(file,size=1920){
  const bitmap=await createImageBitmap(file,{imageOrientation:'from-image'})
  try{
    const canvas=document.createElement('canvas'),scale=Math.min(1,size/Math.max(bitmap.width,bitmap.height))
    canvas.width=Math.max(1,Math.round(bitmap.width*scale))
    canvas.height=Math.max(1,Math.round(bitmap.height*scale))
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
    const src=canvas.toDataURL('image/jpeg',.86)
    if(!src.startsWith('data:image/jpeg;base64,'))throw Error('decode')
    return src
  }finally{bitmap.close()}
}
export function mount(root,d,rpc,current,close){
  let t=d.t,live=true,online=false,message='',groups=[],ticket,result,waiting=false,task='',bad=[],draft,checked=new Set()
  const channel=globalThis.BroadcastChannel?new BroadcastChannel('photo:'+d.session):null
  function refreshGroups(){
    d.store.list().then(ids=>{groups=ids;render()}).catch(()=>{message='storage';render()})
  }
  d.onRedact=({op,id})=>{
    if(op==='delete'||draft?.id===id)draft=null
    task=''
  }
  d.broadcast=(group,rev,action)=>channel?.postMessage({group,rev,action})
  if(channel)channel.onmessage=({data})=>{
    if(d.external(data)){
      const action=data.action
      if(draft&&(action?.id===draft.id||!d.g.photos.some(p=>p.id===draft.id)))draft=null
      if(action?.op==='delete')task=''
      message='stale'
    }
    refreshGroups();render()
  }
  const stop=()=>{
    if(ticket)void rpc({kind:'cancel',token:ticket.token,view:ticket.view}).catch(()=>{})
    ticket=null;result=null;waiting=false;checked.clear()
  }
  d.cancel=stop
  const getLang=()=>t.lang
  const guard=()=>!d.busy&&(!d.dirty&&!draft&&!task||confirm(t.discard))
  async function run(a,manual=false){
    if(!manual&&(ticket||waiting)&&a.op!=='read'&&!['delete','remove','withdraw'].includes(a.op))return {ok:false,error:'pending'}
    if(!manual&&(draft||task)&&a.op!=='read')return {ok:false,error:'pending'}
    if(manual&&['delete','remove','withdraw'].includes(a.op)&&!confirm(t[a.op]+'?'))return
    if(manual&&['new','reopen'].includes(a.op)&&!guard())return
    bad=[]
    const before=draft,action=a.op==='retry'?d.frozen:a
    const cleanup=['delete','remove','withdraw'].includes(a.op)
    const operation=d.run(a,manual)
    if(cleanup&&d.frozen)render()
    const r=await operation
    if(!live)return r
    if(a.op!=='read'){
      if(r.ok&&before===draft){
        if(['new','reopen','delete'].includes(a.op)||a.op==='retry'&&!d.g.photos.length){task='';draft=null}
        if(cleanup||a.op==='retry')task=''
        if(a.op==='note'||(['remove','withdraw'].includes(action?.op)&&action.id===draft?.id))draft=null
      }
      message=r.ok?(['save','saveCopy'].includes(a.op)?'saved':''):r.error
      if(['save','saveCopy','delete','retry','reopen'].includes(a.op))refreshGroups()
      render()
    }
    return r
  }
  function choose(reference){
    const input=document.createElement('input'),view=d.view
    input.type='file';input.accept='image/jpeg,image/png,image/webp';input.multiple=!reference
    input.onchange=async()=>{
      const photos=[],errors=[]
      for(const [i,file] of [...input.files].entries()){
        try{
          if(photos.length+d.g.photos.length>=12)throw Error()
          photos.push({id:uuid(),note:'',reference:null,src:await preview(file)})
        }catch{errors.push(i+1)}
        if(!live||d.view!==view||!current())return
      }
      if(photos.length)await run({op:'import',view,photos,reference},true)
      if(errors.length){message='invalid';bad=errors;render()}
    }
    input.click()
  }
  async function prepare(){
    if(!current()||d.busy)return
    const view=d.view
    waiting=true;message='';render()
    try{
      const r=await rpc({kind:'prepare',view})
      if(!live||view!==d.view||!current()){
        if(r.ok)void rpc({kind:'cancel',token:r.token,view}).catch(()=>{})
        return
      }
      if(!r.ok)throw Error()
      ticket={...r,view}
    }catch{if(view===d.view)message='unavailable'}
    finally{if(view===d.view){waiting=false;render()}}
  }
  async function analyze(){
    const permit=ticket,view=d.view,g=d.g
    if(!permit||waiting||d.busy||!current()||permit.view!==view)return
    const ids=[g.left,g.right].filter(id=>checked.has(id))
    if(!ids.length)return
    waiting=true;message='';render()
    const valid=()=>live&&ticket===permit&&view===d.view&&current()
    try{
      const images=await Promise.all(ids.map(async id=>{
        const src=g.photos.find(p=>p.id===id).src
        const bytes=Uint8Array.from(atob(src.split(',')[1]),c=>c.charCodeAt(0))
        const blob=new Blob([bytes],{type:'image/jpeg'})
        return (await preview(blob,1024)).split(',')[1]
      }))
      if(!valid())return
      const r=await rpc({kind:'analyze',view,token:permit.token,images,prompt:task,lang:getLang()})
      if(!valid())return
      if(!r.ok)throw Error()
      result={reason:r.reason,id:r.pick?ids[r.pick-1]:null}
    }catch{if(valid())message='visionError'}
    finally{if(permit===ticket){ticket=null;task='';checked.clear();waiting=false;render()}}
  }
  const node=(parent,tag,text,css='')=>{
    const el=document.createElement(tag)
    if(text!=null)el.textContent=text
    el.style.cssText=css;parent.append(el);return el
  }
  function render(){
    if(!live)return
    const focus=root.contains(document.activeElement)?document.activeElement:null
    const pos=focus?.selectionStart
    root.replaceChildren()
    const g=d.g
    let view=d.view
    const num=id=>g.photos.findIndex(p=>p.id===id)+1
    const call=(op,args={})=>run({op,view,...args},true)
    const box=node(root,'section',null,'padding:12px;display:grid;gap:12px;min-width:0;grid-template-columns:minmax(0,1fr);font:inherit;overflow-wrap:anywhere')
    const row=(parent=box)=>node(parent,'div',null,'display:flex;align-items:center;flex-wrap:wrap;gap:6px')
    const btn=(p,label,fn,disabled=false,active=false)=>{
      const b=node(p,'button',label,'font:inherit;font-size:13px;padding:5px 9px;white-space:normal;border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:7px;color:inherit;background:'+(active?'color-mix(in srgb,#4388ed 23%,transparent)':'transparent')+';cursor:pointer;opacity:'+(disabled?.5:1))
      b.type='button';b.disabled=disabled;b.onclick=fn;return b
    }
    const input=(parent,key,value,oninput)=>{
      const e=node(parent,'textarea',null,'display:block;width:100%;box-sizing:border-box;resize:vertical;font:inherit;color:inherit;background:transparent;border:1px solid currentColor;padding:6px;border-radius:6px')
      e.placeholder=t[key];e.setAttribute('aria-label',t[key]);e.dataset.field=key;e.maxLength=1000;e.value=value
      e.oninput=()=>oninput(e.value)
      if(focus?.dataset.field===key){e.focus();e.setSelectionRange(pos,pos)}
    }
    if(d.frozen){
      node(box,'p',d.busy?t.pending:t.frozen);if(!d.busy)btn(box,t.retry,()=>call('retry'));return
    }
    const bar=row()
    btn(bar,t.add,()=>choose(),g.photos.length>=12,true)
    btn(bar,t.new,()=>call('new'))
    const save=d.conflict?'saveCopy':'save'
    btn(bar,t[save],()=>call(save),!g.photos.length||!!draft)
    if(d.conflict)node(box,'small',t.conflict)
    btn(bar,g.collapsed?t.expand:t.collapse,()=>call(g.collapsed?'expand':'collapse'))
    btn(bar,t.close,()=>{if(guard()){d.reset();close()}})
    if(message)node(box,'div',t[message]+(message==='invalid'&&bad.length?' · '+bad.join(', '):''),'color:inherit;font-weight:600').role='status'
    if(!online)node(box,'small',t.offline)
    if(g.photos.length)node(box,'small',(d.dirty?'● ':'')+g.group+' · '+g.rev)
    if(!g.collapsed){
      if(!g.photos.length)node(box,'p',t.description)
      else{
        const pair=node(box,'div',null,'display:grid;gap:6px;grid-template-columns:repeat('+(g.right?2:1)+',minmax(0,1fr))')
        for(const id of [g.left,g.right].filter(Boolean)){
          const p=g.photos.find(x=>x.id===id)
          const card=node(pair,'div',null,'display:grid;align-content:start;gap:6px')
          const frame=node(card,'div',null,'overflow:hidden;background:#171819;border-radius:8px;aspect-ratio:1;display:grid;place-items:center')
          if(p.src){
            const img=node(frame,'img',null,'width:100%;height:100%;min-height:0;object-fit:contain;cursor:zoom-in;transform:scale('+g.zoom+');transform-origin:'+g.x*100+'% '+g.y*100+'%')
            img.alt='#'+num(id);img.src=p.src;img.draggable=false
            img.onerror=()=>{
              if(live&&d.g===g&&p.src){p.src=null;d.touch();render()}
            }
            frame.onclick=e=>{
              const rect=frame.getBoundingClientRect()
              const point=(v,o)=>Math.min(1,Math.max(0,o+(v-o)/g.zoom))
              call('zoom',{zoom:Math.max(2,g.zoom),x:point((e.clientX-rect.left)/rect.width,g.x),y:point((e.clientY-rect.top)/rect.height,g.y)})
            }
          }else node(frame,'span',t.missing)
          node(card,'strong','#'+num(id)+(p.reference?' ↩ #'+num(p.reference):'')+(g.recommended===id?' · '+t.recommend:''))
          const line=row(card)
          btn(line,(g.selected===id?'✓ ':'')+t.select,()=>call('select',{id}),!p.src,g.selected===id)
          btn(line,t.retake,()=>choose(id),g.photos.length>=12)
          btn(line,t.note,()=>{draft={id,text:p.note};d.touch();render()})
          btn(line,t.remove,()=>call('remove',{id}),d.conflict)
          if(p.note){node(card,'div',p.note);btn(card,t.withdraw,()=>call('withdraw',{id}),d.conflict)}
        }
        if(draft){
          node(box,'strong',t.note+' #'+num(draft.id))
          input(box,'note',draft.text,v=>{draft={...draft,text:v};d.touch();view=d.view})
          const line=row()
          btn(line,t.apply,()=>call('note',{...draft}))
          btn(line,t.cancel,()=>{draft=null;render()})
        }
        const tools=row()
        btn(tools,t.swap,()=>call('swap'),!g.right)
        btn(tools,'−',()=>call('zoom',{zoom:g.zoom-1}),g.zoom<=1)
        btn(tools,g.zoom+'×',()=>call('zoom',{zoom:1,x:.5,y:.5}))
        btn(tools,'+',()=>call('zoom',{zoom:g.zoom+1}),g.zoom>=5)
        btn(tools,t.undo,()=>call('undo'),!d.history.length)
        for(const p of g.photos){
          const line=row(),id=p.id
          if(p.src)node(line,'img',null,'width:40px;height:40px;object-fit:cover;border-radius:5px').src=p.src
          node(line,'span','#'+num(id)+(p.reference?' ↩ #'+num(p.reference):'')+(g.selected===id?' ✓':'')+(g.recommended===id?' ★':''))
          btn(line,t.left,()=>call('compare',{left:id,right:id===g.right?g.left:g.right}),id===g.left)
          btn(line,t.right,()=>call('compare',{left:id===g.left?g.right:g.left,right:id}),id===g.right||!g.right&&g.left===id)
          btn(line,t.read,()=>call('compare',{left:id}),!g.right&&id===g.left)
          if(id!==g.left)btn(line,t.retake+' #'+num(g.left),()=>call('retake',{reference:g.left,id}))
        }
        if(result){
          node(box,'strong',t.recommend+(result.id?' #'+num(result.id):''))
          node(box,'div',result.reason,'white-space:pre-wrap')
          if(result.id)btn(box,t.apply,()=>call('recommend',{id:result.id}))
          btn(box,t.cancel,()=>{stop();render()})
        }else if(!ticket&&!waiting)btn(box,t.vision,prepare,!online||!!draft)
        if(ticket){
          node(box,'strong',ticket.provider+' / '+ticket.model)
          node(box,'small',t.warning)
          const line=row()
          for(const id of [g.left,g.right].filter(Boolean)){
            const label=node(line,'label','#'+num(id))
            const c=node(label,'input');c.type='checkbox';c.checked=checked.has(id);c.disabled=waiting||!g.photos.find(p=>p.id===id).src
            c.onchange=()=>{c.checked?checked.add(id):checked.delete(id);render()}
          }
          if(!waiting){
            input(box,'task',task,v=>{task=v;if(d.busy){d.touch();render()}})
            btn(box,t.send,analyze,!checked.size,true)
          }
        }
        if(waiting)node(box,'small',t.pending)
        if(ticket||waiting)btn(box,t.cancel,()=>{task='';d.touch();message='';render()})
      }
    }
    if(task&&!ticket&&!waiting)btn(box,t.cancel+' · '+t.task,()=>{task='';d.touch();render()})
    if(g.photos.length||g.rev)btn(box,t.delete,()=>call('delete'),d.conflict)
    if(groups.length){
      node(box,'strong',t.reopen)
      for(const group of groups)btn(box,group,()=>call('reopen',{group}),false,g.group===group)
    }
  }
  refreshGroups();render()
  return {run,pending:()=>!!(draft||task||ticket||waiting||d.frozen),refresh:render,connection(v){if(online!==v){online=v;render()}},
    language(v){t=v;render()},destroy(){live=false;stop();channel?.close();d.cancel=d.broadcast=null;root.replaceChildren()}}
}
