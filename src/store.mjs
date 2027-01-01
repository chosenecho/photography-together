// IndexedDB serializes transactions spanning both stores, including across windows.
export function transact(db,key,fn){
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['items','locks'],'readwrite')
    const items=tx.objectStore('items'),locks=tx.objectStore('locks')
    const row=items.get(key),lock=locks.get(key)
    let result,error
    lock.onsuccess=()=>{
      try{
        result=fn(row.result,lock.result)
        if(result.put)items.put(result.put,key)
        if(result.copy)items.add(result.copy,[key[0],result.copy.group])
        if(result.erase)items.delete(key)
        if(result.freeze)locks.put(result.freeze,key)
        if(result.clear)locks.delete(key)
      }catch(e){error=e;tx.abort()}
    }
    tx.oncomplete=()=>resolve(result.value)
    tx.onabort=()=>reject(error||Error('storage'))
  })
}
function ensure(x){if(!x)throw Error('stale')}
// A failed first transaction must still block reopening in this page.
const pending=new Map()
export class Store{
  key(group){return JSON.stringify([this.session,group])}
  constructor(session){this.session=session}
  async open(){
    if(!this.db)this.db=await new Promise((resolve,reject)=>{
      const r=indexedDB.open('dsh-photography-together-v1',1)
      r.onupgradeneeded=()=>{r.result.createObjectStore('items');r.result.createObjectStore('locks')}
      r.onerror=()=>reject(Error('storage'))
      r.onsuccess=()=>resolve(r.result)
    })
    return this.db
  }
  async list(){
    const db=await this.open()
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(['items','locks'])
      const range=IDBKeyRange.bound([this.session,''],[this.session,'\uffff'])
      const keys=tx.objectStore('items').getAllKeys(range)
      tx.oncomplete=()=>resolve(keys.result.map(k=>k[1]))
      tx.onabort=()=>reject(Error('storage'))
    })
  }
  async run(group,fn){return transact(await this.open(),[this.session,group],fn)}
  save(g){
    return this.run(g.group,(old,lock)=>{
      ensure(!pending.has(this.key(g.group))&&!lock&&(old?.rev??0)===g.rev&&(old?.cleanup??0)===(g.cleanup??0))
      const put={...g,rev:g.rev+1}
      return {put,value:put}
    })
  }
  saveCopy(g){
    return this.run(g.group,(old,lock)=>{
      ensure(old&&g.rev>0&&old.rev>=g.rev&&!lock&&!pending.has(this.key(g.group)))
      ensure((old.cleanup??0)===(g.cleanup??0))
      const copy={...g,group:crypto.randomUUID(),rev:1,cleanup:0}
      return {copy,value:copy}
    })
  }
  async clean(g,action,onFrozen){
    const {op,id}=action
    const freeze={op,id,rev:g.rev}
    const key=this.key(g.group)
    pending.set(key,freeze)
    const cleanup=await this.run(g.group,(old,lock)=>{
      ensure(old?.rev===g.rev&&(!lock||lock.rev===g.rev&&lock.op===op&&lock.id===id))
      return {freeze,value:(old.cleanup??0)+1}
    }).catch(error=>{
      if(error.message==='stale'&&pending.get(key)===freeze)pending.delete(key)
      throw error
    })
    pending.delete(key)
    onFrozen?.({op,id,cleanup})
    // A second window may have completed our lock and committed another change.
    // Never stamp a local draft with that later revision.
    const saved=await this.restore(g.group)
    ensure(op==='delete'?saved===null:saved?.rev===g.rev+1&&saved.cleanup===cleanup)
    return saved
  }
  async restore(group){
    const queued=pending.get(this.key(group))
    if(queued)return this.clean({group,rev:queued.rev},queued)
    return this.run(group,(old,lock)=>{
      if(lock?.deleted)return {value:null}
      ensure(old&&old.group===group)
      if(!lock)return {value:old}
      ensure(lock.rev===old.rev&&['withdraw','remove','delete'].includes(lock.op))
      if(lock.op==='delete')return {erase:true,freeze:{deleted:true},value:null}
      const put={...purge(old,lock),rev:old.rev+1,cleanup:(old.cleanup??0)+1}
      return {put,clear:true,value:put}
    })
  }
}
export function purge(g,{op,id}){
  if(op==='remove'){
    const photos=g.photos.filter(p=>p.id!==id).map(p=>p.reference===id?{...p,reference:null}:p)
    const pair=[...new Set([g.left,g.right,...photos.map(p=>p.id)].filter(v=>v&&v!==id))]
    return {...g,photos,left:pair[0]??null,right:pair[1]??null,
      selected:g.selected===id?null:g.selected,recommended:g.recommended===id?null:g.recommended}
  }
  return {...g,photos:g.photos.map(p=>p.id===id?{...p,note:''}:p)}
}
