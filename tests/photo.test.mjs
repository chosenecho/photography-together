import assert from 'node:assert/strict'
import {Desk} from '../src/desk.mjs'
import {Store} from '../src/store.mjs'
import {Vision} from '../src/vision.mjs'
const photos=['a','b','c'].map(id=>({id,src:'private:'+id,note:'',reference:null}))
async function desk(store){
  const d=new Desk('S',store)
  assert.ok((await d.run({op:'import',photos,view:d.view},true)).ok)
  return [d,(op,args={})=>d.run({op,view:d.view,...args})]
}
class Memory extends Store {
  async run(key,fn){
    const r=fn(this.row,this.lock)
    if(this.fail==='all'||this.fail==='write'&&r.put)throw Error('disk')
    if(r.put)this.row=structuredClone(r.put)
    if(r.freeze)this.lock=r.freeze
    if(r.clear)this.lock=null
    if(r.erase)this.row=null
    return structuredClone(r.value)
  }
}
const image=n=>Buffer.from([255,216,255,224,n,255,217]).toString('base64')
async function fixture(){
  const f={route:{provider:'A',model:'V'},calls:[],stored:[],answer:'{"pick":2,"reason":"blue"}',vision:true}
  const agent={model:{current:()=>f.route},history:'PRIVATE'}
  const v=new Vision({agents:{get:()=>agent},attachments:{async saveImages(items){
    f.stored.push(...items)
    await f.before?.()
    return items.map((_,i)=>({attachmentId:'temp'+i}))
  }},llm:{prepareCall:async config=>({config,inputModalities:f.vision?['image']:['text'],async *stream(opts){
    f.calls.push(opts)
    yield {type:'text-delta',text:f.answer}
    yield {type:'finish',reason:{kind:f.error?'error':'stop'}}
  }})}})
  f.run=(kind,more={})=>v.run({session:'S',view:'V',token:f.token,kind,...more})
  f.token=(await f.run('prepare')).token
  f.send=(extra={})=>f.run('analyze',{images:[image(1),image(2)],prompt:'rain',lang:'zh',...extra})
  return f
}
export default {
 async 'L2 PH05 stale and targeted cleanup preserve drafts'(){
   const store=new Memory(),[a,run]=await desk(store)
   await run('note',{id:'a',text:'withdraw me'})
   await run('save')
   const b=new Desk('S',store)
   b.reset(structuredClone(a.g))
   const other=(op,args={})=>b.run({op,view:b.view,...args},true)
   await other('note',{id:'b',text:'keep me'})
   await run('save')
   let sent=0
   b.broadcast=()=>sent++
   assert.equal((await other('remove',{id:'c'})).error,'stale')
   assert.equal(sent,0)
   assert.ok(b.conflict&&b.dirty&&!b.frozen)
   a.broadcast=(group,rev,action)=>b.external({group,rev,action})
   assert.ok((await run('withdraw',{id:'a'})).ok)
   assert.equal(b.g.photos[0].note,'')
   assert.equal(b.g.photos[1].note,'keep me')
   assert.equal(b.history.length,0)
   await run('remove',{id:'c'})
   assert.deepEqual(b.g.photos.map(p=>p.id),['a','b'])
   const third=new Desk('S',store)
   third.reset(structuredClone(a.g))
   await third.run({op:'import',photos:[{...photos[2],id:'new'}],reference:'a',view:third.view},true)
   assert.ok((await other('saveCopy')).ok)
   a.broadcast=(group,rev,action)=>third.external({group,rev,action})
   await run('delete')
   assert.deepEqual(third.g.photos.map(p=>[p.id,p.reference]),[['new',null]])
   assert.ok(third.dirty&&!third.g.rev&&third.g.group!==a.g.group)
   assert.equal(b.g.photos[0].note,'')
 },
 async 'L1 PH04 single B plus C and failed import history'(){
   const d=new Desk('S')
   const add=photos=>d.run({op:'import',photos,view:d.view},true)
   await add(photos.slice(0,2))
   await d.run({op:'compare',left:'b',view:d.view})
   assert.equal((await add([photos[1]])).error,'invalid')
   assert.equal(d.history.length,1)
   assert.ok((await add([photos[2]])).ok)
   assert.deepEqual([d.g.left,d.g.right],['b','c'])
   assert.equal(d.history.length,0)
 },
 async 'L1 PH05 dirty tool discard requires explicit boolean'(){
   const [d,run]=await desk(new Memory())
   const original=d.g
   for(const op of ['new','reopen','close']){
     assert.ok(d.wouldDiscard({op}))
     assert.ok(!d.wouldDiscard({op,discard:true}))
     assert.equal((await run(op,{discard:'true'})).error,'dirty')
     assert.equal(d.g,original)
   }
   assert.ok((await run('new',{discard:true})).ok)
 },
 async 'L2 PH05 copy blocked after cleanup even without notification'(){
   const db=new Memory(),[a,run]=await desk(db)
   await run('note',{id:'a',text:'old'})
   await run('save')
   const group=a.g.group
   const restore=db.restore.bind(db)
   db.restore=async key=>{
     db.restore=restore
     const b=new Desk('S',db)
     b.reset(await restore(key))
     assert.ok((await b.run({op:'withdraw',view:b.view,id:'a'},true)).ok)
     return restore(key)
   }
   assert.equal((await run('remove',{id:'b'})).error,'stale')
   assert.ok(a.conflict)
   assert.equal((await run('save')).error,'stale')
   assert.equal((await a.run({op:'saveCopy',view:a.view},true)).error,'stale')
   assert.equal((await restore(group)).photos[0].note,'')
   assert.ok(a.external({group,rev:3,action:{op:'withdraw',id:'a',cleanup:2}}))
   assert.equal(a.g.photos[0].note,'')
   for(const op of ['withdraw','remove','delete']){
     const store=new Memory(),[d,run]=await desk(store)
     await run('note',{id:'a',text:'private'})
     await run('save')
     const source=d.g
     await run(op,{id:'a'})
     await assert.rejects(store.saveCopy(source),/stale/)
   }
 },
 async 'L1 PH01 private selected previews and notes never returned'(){
   const [d,run]=await desk()
   await run('note',{id:'a',text:'private note'})
   assert.ok(!JSON.stringify(d.facts()).includes('private'))
   assert.ok(!(await run('import',{photos})).ok)
   assert.ok(!(await run('analyze')).ok)
 },
 async 'L1 PH02 PH04 independent recommendation and takeover'(){
   const [d,run]=await desk()
   const stale=d.view
   await run('swap')
   await run('select',{id:d.g.left})
   await run('recommend',{id:'a'})
   assert.equal(d.g.selected,'b')
   assert.equal(d.g.recommended,'a')
   assert.equal((await run('select',{view:stale,id:'a'})).error,'stale')
   await run('undo')
   assert.equal(d.g.recommended,null)
   assert.equal(d.g.selected,'b')
 },
 async 'L1 PH03 reference cycle and zoom'(){
   const [d,run]=await desk()
   await run('retake',{id:'c',reference:'a'})
   assert.equal(d.g.right,'c')
   assert.equal(d.g.photos.length,3)
   assert.ok(!(await run('retake',{id:'a',reference:'c'})).ok)
   await run('zoom',{zoom:3,x:0,y:1})
   assert.equal(d.g.zoom,3)
   assert.ok(!(await run('zoom',{zoom:6})).ok)
   await run('remove',{id:'a'})
   assert.equal(d.g.photos[1].reference,null)
   assert.ok(!(await run('undo')).ok)
 },
 async 'L2 PH05 PH06 saved group restores only on request and blocks stale edits'(){
   const store=new Memory(),[d,run]=await desk(store)
   await run('select',{id:'a'});await run('save')
   const {group,view}=d.facts()
   await run('new')
   assert.equal(d.g.photos.length,0)
   assert.ok((await run('reopen',{group})).ok)
   assert.equal(d.g.selected,'a')
   assert.ok(!(await run('delete',{view})).ok)
   await run('delete')
   assert.ok(!(await run('reopen',{group})).ok)
 },
 async 'L2 PH05 cleanup interrupted after durable lock survives restart'(){
   for(const op of ['withdraw','remove','delete'])for(const other of [true,false]){
     const db=new Memory(),[a,act]=await desk(db)
     await act('note',{id:'a',text:'not-again'})
     await act('save')
     const key=a.g.group
     db.fail='write'
     const commit=db.run.bind(db)
     db.run=async(k,fn)=>commit(k,(old,lock)=>{
       const r=fn(old,lock)
       if(db.fail&&r.erase)throw Error('disk')
       return r
     })
     assert.equal((await act(op,{id:'a'})).error,'frozen')
     assert.ok(!JSON.stringify(a.g).includes('not-again'))
     db.fail=null
     if(other)await db.restore(key)
     const reply=await a.run({op:'retry',view:a.view},true)
     if(other)assert.equal(reply.error,'stale')
     else assert.ok(reply.ok)
     assert.ok(!a.frozen)
     assert.ok(!JSON.stringify(a.g).includes('not-again'))
     if(op!=='withdraw')assert.ok(!a.g.photos.some(x=>x.id==='a'))
   }
   const store=new Memory(),[d,run]=await desk(store)
   await run('note',{id:'a',text:'secret'});await run('save')
   const old=d.g
   store.fail='write'
   assert.equal((await run('withdraw',{id:'a'})).error,'frozen')
   assert.ok(!(await run('read')).ok)
   assert.ok(!JSON.stringify(store.lock).includes('secret'))
   await assert.rejects(store.restore(old.group))
   store.fail=null
   assert.ok(!JSON.stringify(await store.restore(old.group)).includes('secret'))
   await assert.rejects(store.save(old))
   assert.equal((await d.run({op:'retry',view:d.view},true)).error,'stale')
   assert.ok(!d.frozen&&d.conflict)
   assert.equal(d.g.photos[0].note,'')
   assert.equal(d.history.length,0)
   assert.equal((await run('save')).error,'stale')
 },
 async 'L2 PH05 failed save and pre-lock freeze retry'(){
   const store=new Memory(),[d,run]=await desk(store)
   await run('save');store.fail='all'
   await run('select',{id:'a'})
   assert.ok(!(await run('save')).ok)
   assert.equal(store.row.selected,null)
   assert.equal(d.g.selected,'a')
   assert.equal((await run('delete')).error,'frozen')
   assert.ok(!store.lock)
   await assert.rejects(store.restore(d.g.group))
   store.fail=null
   assert.ok((await d.run({op:'retry',view:d.view},true)).ok)
   assert.equal(store.row,null)
 },
 async 'L2 PH01 isolated single call with ordered images and no tools'(){
   const f=await fixture()
   const r=await f.send({history:'PRIVATE',images:[image(2),image(1)],tools:['bad']})
   assert.equal(r.pick,2)
   assert.ok(!(await f.send()).ok)
   assert.equal(f.calls.length,1)
   const [a]=f.calls
   assert.deepEqual(a.tools,[])
   assert.equal(a.messages.length,1)
   assert.equal(a.messages[0].content.length,3)
   assert.ok(!a.sessionId&&!JSON.stringify(a).includes('PRIVATE'))
   assert.deepEqual(f.stored.map(x=>x.data.toString('base64')),[image(2),image(1)])
 },
 async 'L2 PH01 switch during attachment staging, revoke and stale session'(){
   for(const mode of ['switch','cancel']){
     const f=await fixture()
     assert.ok(!(await f.send({session:'B'})).ok)
     assert.ok(!(await f.send({view:'other'})).ok)
     assert.equal(f.stored.length,0)
     f.before=async()=>{if(mode==='switch')f.route.model='B';else await f.run('cancel')}
     assert.ok(!(await f.send()).ok)
     assert.equal(f.calls.length,0)
   }
 },
 async 'L2 PH01 refuse unknown and text-only routes, never resend failed request'(){
   const f=await fixture()
   f.vision=false
   assert.ok(!(await f.run('prepare')).ok)
   f.vision=true;f.route.provider=''
   assert.ok(!(await f.run('prepare')).ok)
   f.route.provider='A';f.error=true
   assert.ok(!(await f.send()).ok)
   assert.ok(!(await f.send()).ok)
   assert.equal(f.calls.length,1)
 },
 async 'L2 PH02 reject invalid model selection and duplicate dispatch'(){
   const f=await fixture()
   const answers=await Promise.all([f.send({images:[image(1)]}),f.send()])
   assert.ok(answers.every(r=>!r.ok))
   assert.equal(f.calls.length,1)
 }
}
