import {createRequire} from 'node:module'
import {writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const {buildSync}=createRequire(import.meta.url)(process.argv[2]||'esbuild')
mkdirSync('.scratch',{recursive:true})
const folder=resolve(mkdtempSync('.scratch/web-'))
const code=buildSync({entryPoints:['tests/web.mjs'],format:'iife',bundle:true,write:false}).outputFiles[0].text
writeFileSync(folder+'/index.html','<!doctype html><meta charset=utf-8><body><main style="width:300px"></main><script>'+code+'</script>')
const chrome=spawn(process.argv[3],['--headless','--disable-gpu','--disable-background-networking','--no-first-run','--no-default-browser-check','--user-data-dir='+folder+'/profile','--remote-debugging-pipe'],{windowsHide:true,stdio:['ignore','ignore','ignore','pipe','pipe']})
let seq=0,buffer=''
const pending=new Map()
chrome.stdio[4].setEncoding('utf8').on('data',s=>{
  buffer+=s
  while(buffer.includes('\0')){
    const pos=buffer.indexOf('\0'),msg=JSON.parse(buffer.slice(0,pos))
    buffer=buffer.slice(pos+1)
    pending.get(msg.id)?.(msg.result);pending.delete(msg.id)
  }
})
function send(method,params,sessionId){
  const id=++seq
  return new Promise(resolve=>{
    pending.set(id,resolve)
    chrome.stdio[3].write(JSON.stringify({id,method,params,sessionId})+'\0')
  })
}
const timeout=setTimeout(()=>chrome.kill(),20000)
try{
  const {targetId}=await send('Target.createTarget',{url:pathToFileURL(folder+'/index.html').href})
  const {sessionId}=await send('Target.attachToTarget',{targetId,flatten:true})
  let value
  for(let i=0;i<100;i++){
    await new Promise(r=>setTimeout(r,100))
    value=(await send('Runtime.evaluate',{expression:'document.body?.innerText'},sessionId))?.result?.value
    if(value==='PASS'||value?.startsWith('Error'))break
  }
  if(value!=='PASS')throw Error(value)
  console.log('PASS synthetic browser')
}finally{clearTimeout(timeout);void send('Browser.close',{})}
