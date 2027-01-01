import {Store,purge} from './store.mjs'
const uuid=()=>crypto.randomUUID()
const blank=()=>({group:uuid(),rev:0,photos:[],selected:null,recommended:null,left:null,right:null,zoom:1,x:.5,y:.5,collapsed:false})
const requireValid=x=>{if(!x)throw Error('invalid')}
export function validate(g){
  const ids=new Set(g.photos.map(p=>p.id))
  requireValid(ids.size===g.photos.length&&ids.size<=12&&Number.isSafeInteger(g.rev)&&g.rev>=0)
  for(const id of [g.left,g.right,g.selected,g.recommended])requireValid(id===null||ids.has(id))
  requireValid(!g.right||g.left&&g.left!==g.right)
  requireValid(g.zoom>=1&&g.zoom<=5&&[g.x,g.y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))
  for(const p of g.photos){
    requireValid(typeof p.id==='string'&&p.id&&typeof p.note==='string'&&p.note.length<=1000)
    let q=p
    for(let i=0;q.reference;i++){
      requireValid(i<ids.size&&ids.has(q.reference))
      q=g.photos.find(x=>x.id===q.reference)
    }
  }
  return g
}
export class Desk {
  g=blank()
  view=uuid()
  history=[]
  local=new Set()
  external({group,rev,action}){
    if(group!==this.g.group||!(rev>this.g.rev))return false
    if(action?.op==='delete'){
      let kept=this.g
      for(const {id} of kept.photos)if(!this.local.has(id))kept=purge(kept,{op:'remove',id})
      this.reset()
      if(kept.photos.length){
        this.g={...kept,group:this.g.group,rev:0,cleanup:0}
        this.local=new Set(kept.photos.map(p=>p.id))
        this.dirty=true
      }
      return true
    }
    if(action){
      const n=this.g.cleanup??0
      if(action.cleanup<=n)return false
      this.frozen=null
      this.g=purge(this.g,action)
      if(action.cleanup===n+1)this.g.cleanup=action.cleanup
      this.history=[]
    }
    this.conflict=true
    this.touch()
    return true
  }
  constructor(session,store=new Store(session)){this.session=session;this.store=store}
  touch(){this.view=uuid();this.cancel?.()}
  reset(g=blank()){this.local.clear();this.g=g;this.conflict=false;this.history=[];this.dirty=false;this.frozen=null;this.touch()}
  wouldDiscard(a){
    return this.dirty&&['new','reopen','close'].includes(a.op)&&a.discard!==true
  }
  facts(){
    const {photos,group,rev,selected,recommended,left,right,zoom,x,y,collapsed}=this.g
    return {ok:true,group,rev,selected,recommended,left,right,zoom,x,y,collapsed,view:this.view,conflict:!!this.conflict,dirty:!!this.dirty,canUndo:!!this.history.length,
      photos:photos.map(({id,reference,note,src})=>({id,reference,hasNote:!!note,available:!!src}))}
  }
  async run(a,manual=false){
    const fail=error=>({ok:false,error})
    if(this.busy)return fail('pending')
    if(this.frozen&&a.op!=='retry')return fail('frozen')
    if(a.op==='read')return this.facts()
    if(a.view!==this.view)return fail('stale')
    const previousLock=this.frozen?.committed
    if(a.op==='retry'&&manual&&this.frozen)a={...this.frozen,view:this.view}
    const {op,id,view}=a,g=this.g
    if(!manual&&this.wouldDiscard(a))return fail('dirty')
    if(this.conflict&&['save','withdraw','remove','delete'].includes(op))return fail('stale')
    const photo=v=>g.photos.find(p=>p.id===v)
    let next={...g},record=true,committedCleanup=previousLock
    this.busy=true
    try{
      switch(op){
        case 'new':this.reset();return this.facts()
        case 'reopen':{
          requireValid(typeof a.group==='string'&&a.group)
          const saved=await this.store.restore(a.group)
          requireValid(saved&&saved.group===a.group)
          if(this.view!==view)return fail('stale')
          validate(saved)
          for(const p of saved.photos){
            if(typeof p.src!=='string'||!p.src.startsWith('data:image/jpeg;base64,/9j/'))p.src=null
          }
          this.reset(saved);return this.facts()
        }
        case 'import':{
          requireValid(manual&&a.photos.length&&g.photos.length+a.photos.length<=12)
          next.photos=[...g.photos,...a.photos]
          next.left=g.left??next.photos[0].id
          next.right=g.right??a.photos.find(p=>p.id!==next.left)?.id??null
          if(a.reference){
            requireValid(photo(a.reference)&&a.photos.length===1)
            next.left=a.reference;next.right=a.photos[0].id
            next.photos[next.photos.length-1]={...a.photos[0],reference:a.reference}
          }
          next.collapsed=false;record=false
          break
        }
        case 'compare':
          requireValid(photo(a.left)&&(!a.right||photo(a.right)&&a.left!==a.right))
          next.left=a.left;next.right=a.right||null;next.collapsed=false;break
        case 'swap':
          requireValid(g.right);next.left=g.right;next.right=g.left;break
        case 'retake':
          requireValid(photo(id)&&photo(a.reference)&&id!==a.reference)
          next.photos=g.photos.map(p=>p.id===id?{...p,reference:a.reference}:p)
          next.left=a.reference;next.right=id;next.collapsed=false;break
        case 'select':case 'recommend':
          requireValid(photo(id)?.src)
          next[op==='select'?'selected':'recommended']=id;break
        case 'zoom':
          requireValid(Number.isFinite(a.zoom)&&g.left&&[a.x,a.y].every(n=>n===undefined||Number.isFinite(n)))
          next.zoom=a.zoom;next.x=a.x??g.x;next.y=a.y??g.y;break
        case 'collapse':case 'expand':next.collapsed=op==='collapse';break
        case 'note':
          requireValid(photo(id)&&typeof a.text==='string'&&a.text.trim()&&a.text.length<=1000)
          next.photos=g.photos.map(p=>p.id===id?{...p,note:a.text}:p);break
        case 'undo':
          requireValid(this.history.length)
          next={...this.history.pop(),rev:g.rev};record=false;break
        case 'saveCopy':{
          requireValid(manual&&this.conflict&&g.photos.length&&g.photos.every(p=>p.src))
          const copy=await this.store.saveCopy(validate(g))
          this.broadcast?.(copy.group,copy.rev)
          if(this.g!==g)return fail('stale')
          this.reset(copy);return this.facts()
        }
        case 'save':
          requireValid(g.photos.length&&g.photos.every(p=>p.src))
          next=await this.store.save(validate(g))
          this.broadcast?.(g.group,next.rev)
          if(this.g!==g)return fail('stale')
          this.local.clear();this.g=next;this.dirty=false;this.touch();return this.facts()
        case 'withdraw':case 'remove':case 'delete':{
          requireValid(op==='delete'||photo(id)||manual&&previousLock?.op===op&&previousLock.id===id)
          this.frozen={op,id,committed:previousLock};this.touch()
          const saved=g.rev?await this.store.clean(g,{op,id},action=>{
            committedCleanup=action
            // This lock is durable even if the second transaction fails.
            if(this.g===g){
              this.frozen={op,id,committed:action}
              this.history=[]
              if(op==='delete'){
                Object.assign(g,{photos:[],left:null,right:null,recommended:null,selected:null})
                this.local.clear()
              }else Object.assign(g,purge(g,action))
              this.onRedact?.(action)
            }
            this.broadcast?.(g.group,g.rev+1,action)
          }):null
          this.history=[]
          if(this.g!==g){this.frozen=null;return fail('stale')}
          if(op==='delete')this.reset()
          else{
            this.g={...purge(g,{op,id}),rev:saved?.rev??0,cleanup:saved?.cleanup??0}
            this.frozen=null;this.touch()
          }
          return this.facts()
        }
        default:return fail('invalid')
      }
      validate(next)
      if(op==='import'){this.history=[];for(const p of a.photos)this.local.add(p.id)}
      if(record){this.history.push(g);if(this.history.length>30)this.history.shift()}
      this.g=next;this.dirty=true;this.touch()
      return this.facts()
    }catch(e){
      if(op==='save'&&e.message==='stale'&&this.g===g){this.conflict=true;this.touch()}
      if(committedCleanup&&e.message==='stale'&&this.g.group===g.group){
        this.external({group:g.group,rev:g.rev+1,action:committedCleanup})
        this.frozen=null
        return fail('stale')
      }
      if(this.frozen&&e.message==='stale'){
        this.frozen=null;this.conflict=true;this.touch()
        return fail('stale')
      }
      return fail(this.frozen?'frozen':['stale','invalid'].includes(e.message)?e.message:'storage')
    }finally{this.busy=false}
  }
}
