import {remote} from '../wire.mjs'
import {Desk} from './desk.mjs'
import {words} from './locale.mjs'
import {mount} from './panel.mjs'

const key='dsh-photography-together',kind='photography-together'
const delay=ms=>new Promise(r=>setTimeout(r,ms))
export function start(require){
  const {createElement:h,useRef,useEffect,useState}=require('react')
  return {inject:['connection','slots','sidebarRightTabs','sidebarRight','remote','locale'],apply(ctx){
    const sidebar=ctx.sidebarRight,sessions=new Map()
    const t=()=>words(ctx.locale.getSnapshot().active)
    const active=()=>sidebar.mounted.getSnapshot()
    let api,disposed=false,epoch=0,unmount,connected=false
    function Panel({sessionId}){
      const ref=useRef(null)
      useEffect(()=>{
        if(!sessionId||!ref.current)return
        const s=sessions.get(sessionId)??{editor:new Desk(sessionId)}
        sessions.set(sessionId,s)
        if(s.ui)return
        s.editor.touch()
        s.editor.t=t()
        s.tabId=sidebar.tabsIn(sessionId).find(v=>v.kind===kind)?.id
        const request=async data=>{
          const res=await api.photographyTogether.exchange(JSON.stringify({...data,session:sessionId}))
          if(!res.ok)throw Error('offline')
          return JSON.parse(res.value)
        }
        s.ui=mount(ref.current,s.editor,request,()=>active()===sessionId&&!document.hidden&&sidebar.isShowingIn(sessionId,s.tabId),
          ()=>sidebar.closeIn(sessionId,s.tabId))
        s.ui.connection(connected)
        const unsubscribe=ctx.locale.subscribe(()=>s.ui?.language(t()))
        return ()=>{unsubscribe();s.ui?.destroy();delete s.ui;s.editor.touch()
          if(!sidebar.tabsIn(sessionId).some(v=>v.id===s.tabId)){s.editor.reset();sessions.delete(sessionId)}}
      },[sessionId])
      return h('div',{ref,style:{height:'100%',minWidth:0,overflow:'auto'}})
    }
    const icon=()=>h('svg',{width:20,height:20,viewBox:'0 0 24 24',stroke:'currentColor',fill:'none',strokeWidth:1.6},
      h('path',{d:'M2 7h5l2-3h6l2 3h5v13H2z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0'}))
    ctx.effect(()=>ctx.sidebarRightTabs.register({id:key,kind,title:()=>t().title,keepMounted:true,
      guide:[{id:kind,order:35,title:()=>t().title,description:()=>t().description,icon}]}))
    function ToolRow({phase,block,inspect}){
      const [copy,setCopy]=useState(t)
      useEffect(()=>ctx.locale.subscribe(()=>setCopy(t())),[])
      let result
      try{result=JSON.parse(block.content?.find(x=>x.type==='text')?.text)}catch{}
      const op=block.args?.op
      const action=copy[op]
      const summary=phase!=='result'?'…':result?.ok?'✓':copy[result?.error]||copy.invalid
      return h('div',{style:{paddingBlock:5,overflowWrap:'anywhere'}},
        h('span',null,[copy.title,typeof action==='string'?action:'',summary].filter(Boolean).join(' · ')),
        inspect&&h('button',{type:'button',onClick:inspect,'aria-label':copy.description},' ↗'))
    }
    ctx.effect(()=>ctx.slots.inject('tool.call.toolview',()=>ctx.slots.register({name:'tool.call.toolview',key:'photo_desk'},ToolRow)))

    const slot='sidebar.right.pane.tab'
    ctx.effect(()=>ctx.slots.inject(slot,()=>ctx.slots.register({name:slot,key},Panel)))
    function online(value){
      connected=value
      for(const s of sessions.values())s.ui?.connection(value)
    }
    function act(session,a){
      const tab=()=>sidebar.tabsIn(session).find(v=>v.kind===kind)
      const shown=()=>!!tab()&&sidebar.isShowingIn(session,tab().id)
      const s=sessions.get(session)
      if(a.op==='open'){
        if(!shown())sidebar.openTabIn(session,kind)
        return {ok:shown(),visible:shown()}
      }
      if(a.op==='close'){
        if(s?.editor.busy||s?.ui?.pending())return {ok:false,error:'pending',message:t().pending}
        const target=tab()
        if(!target)return {ok:true,visible:false}
        if(!s?.ui||target.id==null||target.id!==s.tabId||!sidebar.isShowingIn(session,target.id)||a.view!==s.editor.view)
          return {ok:false,error:'stale',message:t().stale}
        if(s.editor.wouldDiscard(a))return {ok:false,error:'dirty',message:t().dirty}
        sidebar.closeIn(session,target.id)
        s.editor.reset()
        return {ok:!tab(),visible:shown()}
      }
      if(!shown()||!s?.ui)return {ok:false,error:'closed',message:t().open+' · '+t().title}
      const id=tab().id
      if(s.tabId!==id){
        s.editor.touch()
        s.tabId=id
      }
      return s.ui.run(a)
    }
    let release
    async function listen(api,session,n){
      const owner=crypto.randomUUID()
      const current=()=>!document.hidden&&!disposed&&n===epoch&&active()===session&&ctx.connection.state.getSnapshot()==='connected'
      async function send(kind,data){
        const res=await api.photographyTogether.exchange(JSON.stringify({session,owner,kind,...data}))
        if(!res.ok)throw Error('offline')
        return JSON.parse(res.value)
      }
      release=()=>{void send('release').catch(()=>{})}
      while(current()){
        try{
          const msg=await send('poll')
          if(!current()){
            if(msg.id)await send('release')
            return
          }
          if(msg.idle){online(true);continue}
          if(!msg.id){await delay(300);continue}
          const {id}=msg
          const cmd=await send('claim',{id})
          if(!cmd.input)continue
          let result={ok:false,error:'stale',message:t().stale}
          if(current()&&Date.now()<cmd.expires){
            online(true)
            try{result=await act(session,cmd.input)}catch{result={ok:false,error:'unconfirmed',message:t().stale}}
          }
          await send('answer',{id,result})
        }catch{if(current())online(false);await delay(700)}
      }
    }
    ctx.effect(()=>async()=>{disposed=true;epoch++;release?.();sessions.clear();await unmount?.()})
    void (async()=>{
      unmount=await ctx.remote.$mount(remote)
      if(disposed){await unmount();return}
      ctx.inject(['remote:photographyTogether'],child=>{
        api=child.remote
        const watch=()=>{
          epoch++
          release?.();release=undefined
          for(const s of sessions.values()){s.editor.touch();s.ui?.refresh()}
          const session=active()
          online(!document.hidden&&!!session&&ctx.connection.state.getSnapshot()==='connected')
          if(connected)void listen(child.remote,session,epoch)
        }
        child.effect(()=>sidebar.mounted.subscribe(watch))
        child.effect(()=>ctx.connection.state.subscribe(watch))
        child.effect(()=>{
          document.addEventListener('visibilitychange',watch)
          return ()=>{
            document.removeEventListener('visibilitychange',watch)
            epoch++;release?.();release=undefined;online(false)
          }
        })
        watch()
      })
    })().catch(()=>online(false))
  }}
}
