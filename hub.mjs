import {randomUUID} from 'node:crypto'
const valid=x=>typeof x==='string'&&x.trim()&&x.length<200
const fail=error=>({ok:false,error})
// Only the foreground client polls. Do not release a command until it confirms ownership.
export class Hub {
  entries=new Map()
  constructor(timeout=6000){this.timeout=timeout}
  deliver(box){
    if(box.wait&&box.task&&!box.task.owner){
      box.task.owner=box.owner
      box.wait({id:box.task.id})
    }
  }
  exchange({session,owner,kind,id,result}){
    if(!valid(session)||!valid(owner))return fail('session')
    let box=this.entries.get(session)
    if(kind==='release'){
      if(box?.owner!==owner||box.task?.issued)return fail('expired')
      box.wait?.({idle:true})
      if(box.task?.owner===owner)delete box.task.owner
      return {ok:true}
    }
    if(kind==='poll'){
      if(!box)this.entries.set(session,box={})
      if(box.wait||box.task?.owner)return fail('busy')
      box.owner=owner
      return new Promise(resolve=>{
        const timer=setTimeout(()=>box.wait?.({idle:true}),3500)
        box.wait=value=>{
          clearTimeout(timer)
          delete box.wait
          if(!box.task)this.entries.delete(session)
          resolve(value)
        }
        this.deliver(box)
      })
    }
    const p=box?.task
    if(!p||id!==p.id||p.owner!==owner||Date.now()>=p.end)return fail('expired')
    if(kind==='decline'&&!p.issued){
      p.finish(fail('stale'))
      return {ok:true}
    }
    if(kind==='claim'&&!p.issued){
      p.issued=true
      return {input:p.input,expires:Math.min(Date.now()+1200,p.end)}
    }
    if(kind==='answer'&&p.issued&&typeof result?.ok==='boolean'){
      p.finish(result)
      return {ok:true}
    }
    return fail('expired')
  }
  execute(session,input,signal){
    if(!valid(session)||!input?.op||signal?.aborted)return fail('session')
    const box=this.entries.get(session)??{}
    if(box.task)return fail('busy')
    this.entries.set(session,box)
    return new Promise(resolve=>{
      const id=randomUUID()
      const finish=value=>{
        if(box.task?.id!==id)return
        delete box.task
        if(!box.wait)this.entries.delete(session)
        clearTimeout(timer)
        signal?.removeEventListener('abort',abort)
        resolve(value)
      }
      const abort=()=>finish(fail(box.task?.issued?'unconfirmed':'offline'))
      const timer=setTimeout(abort,this.timeout)
      box.task={input,id,end:Date.now()+this.timeout,finish}
      signal?.addEventListener('abort',abort,{once:true})
      this.deliver(box)
    })
  }
  dispose(){
    for(const box of this.entries.values()){
      box.wait?.({idle:true})
      box.task?.finish(fail('unconfirmed'))
    }
    this.entries.clear()
  }
}
