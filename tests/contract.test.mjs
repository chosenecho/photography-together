import assert from 'node:assert/strict'
import fs from 'node:fs'
import {execFileSync} from 'node:child_process'
import {Hub} from '../hub.mjs'
import {Desk} from '../src/desk.mjs'
import {words} from '../src/locale.mjs'
import {sourceHash} from '../src/source-hash.mjs'
import {compare} from './regression/compare.mjs'
const read=f=>fs.readFileSync(f,'utf8')
const pkg=JSON.parse(read('package.json'))
export default {
 async 'L2 visible page takes over waiting and offered work'(){

   const hub=new Hub(1000),cleanup=[]
   function page(hidden){
     const document=new EventTarget(),ops=[],tabs=[]
     const effect=f=>{const fn=f();if(typeof fn==='function')cleanup.push(fn)}
     const state=v=>({getSnapshot:()=>v,subscribe:()=>()=>{}})
     document.hidden=hidden
     const ctx={effect,connection:{state:state('connected')},sidebarRightTabs:{register(){}},
       sidebarRight:{mounted:state('s'),tabsIn:()=>tabs,isShowingIn:()=>true,openTabIn:()=>tabs.push({kind:'photography-together'})},
       slots:{inject(){}},locale:state({active:'zh'}),remote:{$mount:async()=>()=>{}},
       inject:(_,init)=>init({effect,remote:{photographyTogether:{async exchange(data){
         const msg=JSON.parse(data)
         ops.push(msg.kind)
         return {ok:true,value:JSON.stringify(await hub.exchange(msg))}
       }}}})}
     Function('window','document',read('bundle.js'))({__ModuleLoader__:{load:({factory})=>factory(()=>({})).apply(ctx)}},document)
     return {ops,tabs,hide(v){document.hidden=v;document.dispatchEvent(new Event('visibilitychange'))}}
   }
   try{
     const a=page(false),b=page(true)
     await new Promise(resolve=>setImmediate(resolve))
     assert.deepEqual(a.ops,['poll']);assert.deepEqual(b.ops,[])
     a.hide(true)
     assert.equal(hub.entries.size,0)
     b.hide(false)
     const receipt=hub.execute('s',{op:'open'})
     b.hide(true);a.hide(false)
     assert.equal((await receipt).visible,true)
     assert.equal(b.ops.includes('claim'),false)
     assert.equal(a.tabs.length,1);assert.equal(b.tabs.length,0)
     assert.equal(a.ops.filter(k=>k==='claim').length,1)
   }finally{
     for(const fn of cleanup.reverse())await fn()
     hub.dispose()
   }
 },
 'L0 bundle licenses'(){

   const text=read('THIRD_PARTY_NOTICES.md')
   assert.ok(read('bundle.js').includes('THIRD_PARTY_NOTICES.md'))
   for(const s of ['@deepseek-ai/dsh-typert-protocol '+pkg.engines.dsh,'zod 4.6.6','2026 DeepSeek','2025 Colin McDonnell'])assert.ok(text.includes(s))
   for(const s of ['Permission is hereby granted','THE SOFTWARE IS PROVIDED'])assert.equal(text.split(s).length,3)
 },
 'L0 identity and entry points'(){
   assert.ok(read('bundle.js').startsWith('// sources '+sourceHash()))
   assert.equal(pkg.name,'dsh-photography-together')
   assert.equal(pkg.engines.dsh,'0.4.0-rc.2')
   assert.equal(pkg.icon,'./icons/icon.png')
   assert.equal(pkg.repository,'https://github.com/ChosenEcho/photography-together')
   for(const f of [pkg.icon,pkg.dsh.bundle.patch,...Object.values(pkg.exports).filter(p=>!p.includes('*'))])assert.ok(fs.statSync(f).size)
   assert.match(read(pkg.dsh.bundle.patch),/name: dsh-photography-together/)
   assert.match(read('README.md'),/https:\/\/github.com\/ChosenEcho\/try-together\/blob\/main\/document\/install-ai.md/)
   assert.match(read('.github/workflows/test.yml'),/name: L0-L2 regression and baseline comparison\s+run: npm run regression/)
   for(const f of ['index.mjs','wire.mjs','bundle.js'])execFileSync(process.execPath,['--check',f])
 },
 'L0 eight languages'(){
   for(const l of ['zh','en','ja','es','fr','de','ru','pt']){
     const data=JSON.parse(read('locale/'+l+'.json'))
     assert.deepEqual(Object.keys(words(l)),Object.keys(words('en')))
     assert.equal(data.meta.title,words(l).title)
     assert.equal(data.tools.photo_desk.title+{"zh": "（测试中）", "en": " (In testing)", "ja": "（テスト中）", "es": " (En pruebas)", "fr": " (En test)", "de": " (Im Test)", "ru": " (Тестируется)", "pt": " (Em teste)"}[l],data.meta.title)
     for(const v of Object.values(words(l)))assert.ok(v.trim())
   }
 },
 'L0 baseline detects omissions and failures'(){
   const baseline={package:'p',cases:{file:['a']}}
   assert.equal(compare(baseline,[],'p').missing,1)
   assert.equal(compare(baseline,[{file:'file',name:'a',status:'SKIP'}],'p').failed,1)
   assert.equal(compare(baseline,[{file:'wrong',name:'a',status:'PASS'}],'p').added,1)
 },
 'L2 package contains runtime resources'(){
   const [pack]=JSON.parse(execFileSync(process.execPath,[process.env.npm_execpath,'pack','--ignore-scripts','--offline','--json','--dry-run','--cache',process.env.npm_config_cache||'.scratch/npm'],{encoding:'utf8'}))
   const names=pack.files.map(f=>f.path)
   for(const f of ['LICENSE','THIRD_PARTY_NOTICES.md','bundle.js','wire.mjs','index.mjs','hub.mjs','src/vision.mjs','icons/icon.png','cordis.patch.yml',...fs.readdirSync('locale').map(l=>'locale/'+l)])assert.ok(names.includes(f),f)
   assert.ok(names.every(f=>!/^(.scratch|tests|src(?!\/vision)|node_modules)\//.test(f)))
 },
 'L2 bundle registers tab and tool view'(){
   const slots=[],tabs=[],effects=[]
   const win={__ModuleLoader__:{load({id,factory}){
     assert.equal(id,pkg.name)
     factory(()=>({})).apply({effect:f=>effects.push(f()),sidebarRightTabs:{register:t=>tabs.push(t)},
       slots:{inject:(k,f)=>f(),register:d=>slots.push(d)},locale:{getSnapshot:()=>({active:'zh'})},
       remote:{$mount:()=>new Promise(()=>{})}})
   }}}
   Function('window',read('bundle.js'))(win)
   assert.equal(tabs[0].title(),'一起摄影（测试中）')
   assert.equal(slots.find(x=>x.name==='sidebar.right.pane.tab').key,pkg.name)
   assert.ok(slots.some(x=>x.key==='photo_desk'))
 },
 async 'L2 session isolation and duplicate receipts'(){
   const hub=new Hub(500),e=new Desk(words('de')),other=new Desk(words('de'))
   const args={op:'collapse',view:e.view}
   const receipt=hub.execute('A',args)
   const base={session:'A',owner:'panel'}
   const {id}=await hub.exchange({...base,kind:'poll'})
   const claim={...base,kind:'claim',id}
   assert.equal(hub.exchange({...claim,session:'B'}).ok,false)
   assert.equal(hub.exchange({...claim,owner:'old'}).ok,false)
   const {input}=hub.exchange(claim)
   assert.equal((await other.run(input)).error,'stale')
   assert.equal(hub.exchange(claim).ok,false)
   const answer={...base,kind:'answer',id,result:await e.run(input)}
   assert.ok(hub.exchange(answer).ok);assert.equal(hub.exchange(answer).ok,false)
   assert.equal((await receipt).collapsed,true)
   assert.equal((await e.run(input)).error,'stale')
   hub.dispose()
 },
 async 'L2 abort before dispatch and timeout'(){
   const hub=new Hub(30),controller=new AbortController()
   const p=hub.execute('s',{op:'undo'},controller.signal)
   const base={session:'s',owner:'panel'}
   const {id}=await hub.exchange({...base,kind:'poll'})
   controller.abort()
   assert.equal((await p).ok,false)
   assert.equal(hub.exchange({...base,kind:'claim',id}).ok,false)
   assert.equal((await hub.execute('s',{op:'read'})).error,'offline')
   hub.dispose()
 }
}
