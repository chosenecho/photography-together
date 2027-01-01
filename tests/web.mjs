import {Desk} from '../src/desk.mjs'
import {mount,preview} from '../src/panel.mjs'
import {words} from '../src/locale.mjs'
import {Store} from '../src/store.mjs'
const check=(x,m)=>{if(!x)throw Error(m)}
async function main(){
  const root=document.querySelector('main'),d=new Desk('session')
  d.t=words('zh')
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),photos=[]
  for(const color of ['red','blue','green']){
    ctx.fillStyle=color;ctx.fillRect(0,0,300,150)
    const jpeg=await new Promise(r=>canvas.toBlob(r,'image/jpeg'))
    const marker=new TextEncoder().encode('GPS:synthetic')
    const file=new File([jpeg.slice(0,2),new Uint8Array([255,225,0,marker.length+2]),marker,jpeg.slice(2)],'same.jpg',{type:'image/jpeg'})
    const src=await preview(file)
    check(!atob(src.split(',')[1]).includes('GPS:'),'marker')
    photos.push({src,id:crypto.randomUUID(),note:'',reference:null})
  }
  const run=(op,o={})=>d.run({op,view:d.view,...o},true)
  check((await run('import',{photos})).ok,'import')
  const id=d.g.left,other=d.g.right
  await run('select',{id});await run('note',{id,text:'private reason'})
  await run('save')
  const old=d.g
  await run('withdraw',{id})
  const store=new Store('session')
  check(!(await store.restore(old.group)).photos[0].note,'withdraw')
  check(await store.save(old).then(()=>false,()=>true),'late write')
  check(!(await new Store('other').list()).length,'scope')
  let defer,started
  const calls=[]
  const ui=mount(root,d,async a=>{
    calls.push(a)
    if(a.kind==='analyze'&&started){started();return new Promise(resolve=>{defer=resolve})}
    return a.kind==='prepare'?{ok:true,token:'one',provider:'A',model:'M'}:{ok:true,pick:2,reason:'test result'}
  },()=>true,()=>{})
  ui.connection(true)
  for(const l of ['en','es','ru','de','pt','ja','fr','zh']){
    ui.language(words(l))
    check(root.scrollWidth<=301,'overflow '+l+' '+root.scrollWidth)
  }
  const click=async text=>{
    const b=[...root.querySelectorAll('button')].find(x=>x.textContent===text)
    check(b&&!b.disabled,text);await b.onclick()
  }
  check(!calls.length,'sent on open')
  const restore=d.store.restore.bind(d.store)
  let finish
  d.store.restore=()=>new Promise(resolve=>{finish=resolve})
  const delayed=ui.run({op:'reopen',view:d.view,group:d.g.group})
  await click('我的理由')
  const type=text=>{
    const field=root.querySelector('textarea')
    field.value=text;field.oninput()
  }
  type('just typed')
  finish(d.g)
  check((await delayed).error==='stale'&&root.querySelector('textarea').value==='just typed','draft lost')
  d.store.restore=restore
  await click('采纳')
  check(d.g.photos[0].note==='just typed','apply draft')
  const peer=new Desk('session')
  peer.t=d.t;peer.reset(await restore(d.g.group))
  const second=mount(document.createElement('div'),peer,async()=>{},()=>true,()=>{})
  const temporary={...photos[0],id:crypto.randomUUID()}
  await run('import',{photos:[temporary]})
  ui.refresh()
  await click('我的理由')
  type('unfinished')
  await second.run({op:'save',view:peer.view})
  for(let i=0;i<50&&!d.conflict;i++)await new Promise(r=>setTimeout(r,10))
  check(d.conflict&&root.querySelector('textarea')?.value==='unfinished','ordinary save conflict')
  const extra={...photos[1],id:crypto.randomUUID()}
  await peer.run({op:'import',photos:[extra],view:peer.view},true)
  check((await second.run({op:'remove',id:extra.id,view:peer.view})).ok,'peer remove')
  for(let i=0;i<50&&d.g.cleanup!==peer.g.cleanup;i++)await new Promise(r=>setTimeout(r,10))
  check(d.g.cleanup===peer.g.cleanup&&d.g.photos.at(-1)?.id===temporary.id&&root.querySelector('textarea')?.value==='unfinished','unrelated cleanup')
  await click('取消')
  await second.run({op:'save',view:peer.view})
  for(let i=0;i<50&&!d.conflict;i++)await new Promise(r=>setTimeout(r,10))
  check(d.conflict&&d.g.photos[0].note==='just typed','save conflict')
  check((await ui.run({op:'save',view:d.view})).error==='stale','old write')
  await click('另存为新组')
  check(d.g.group!==old.group&&(await restore(d.g.group)).photos[0].note==='just typed','copy')
  check(!(await restore(old.group)).photos[0].note,'original')
  check((await restore(d.g.group)).photos.at(-1).id===temporary.id,'copy lost import')
  await run('remove',{id:temporary.id})
  await second.run({op:'delete',view:peer.view})
  second.destroy()
  await click('核对看图模型')
  type('private visual draft')
  check((await ui.run({op:'remove',id,view:d.view})).error==='pending'&&root.querySelector('textarea').value==='private visual draft','protect prompt')
  await click('取消')
  calls.length=0
  await click('核对看图模型')
  root.querySelectorAll('input')[1].click()
  root.querySelectorAll('input')[0].click()
  await click('仅发送这一次')
  check(calls[1].images.length===2&&!JSON.stringify(calls).includes('private reason'),'scope')
  for(const [index,data] of calls[1].images.entries()){
    const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/jpeg'}))
    ctx.drawImage(bitmap,0,0)
    check(ctx.getImageData(1,1,1,1).data[index*2]>245,'wrong order')
    bitmap.close()
  }
  check(!d.g.recommended&&root.textContent.includes('test result'),'premature')
  await click('采纳')
  check(d.g.recommended===other&&d.g.selected===id,'adopt')
  await click('换位');check(d.g.left===other,'swap')
  await click('核对看图模型')
  root.querySelectorAll('input')[0].click()
  const inFlight=new Promise(resolve=>{started=resolve})
  const pending=click('仅发送这一次')
  await inFlight
  check(calls.at(-1).images.length===1,'single')
  await click('换位')
  check(calls.at(-1).kind==='cancel','cancel')
  defer({ok:true,pick:1,reason:'late result'})
  await pending
  check(!root.textContent.includes('late result'),'stale response')
  await run('remove',{id});check((await store.restore(d.g.group)).photos.length===2,'remove')
  await run('delete');check((await store.list()).length===0,'delete')
  ui.destroy()
}
main().then(()=>document.body.textContent='PASS',e=>document.body.textContent=e.stack)
