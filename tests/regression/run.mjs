import {mkdirSync,readFileSync,writeFileSync,readdirSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {compare} from './compare.mjs'
const json=f=>JSON.parse(readFileSync(f))
const pkg=json('package.json'),baseline=json('tests/regression/baseline.json')
const cases=[],steps={}
for(const file of readdirSync('tests').filter(f=>f.endsWith('.test.mjs')).sort()){
  steps[file]=0
  try{
    const tests=(await import('../'+file)).default
    for(const [name,fn] of Object.entries(tests)){
      const row={file,name,status:'FAIL'}
      cases.push(row)
      try{await fn();row.status='PASS'}catch(err){console.error(file,name,err);steps[file]=1}
      console.log(row.status,file,name)
    }
  }catch(err){console.error(err);steps[file]=1}
}
const delta=compare(baseline,cases,pkg.name)
const status=cases.length&&!Object.values(delta).some(Boolean)&&!Object.values(steps).some(Boolean)?'PASS':'FAIL'
const report={status,package:pkg.name,version:pkg.version,platform:process.platform,node:process.version,
  bundle:createHash('sha256').update(readFileSync('bundle.js')).digest('hex'),cases,steps,delta}
mkdirSync('.regression',{recursive:true})
writeFileSync('.regression/report.json',JSON.stringify(report,null,2)+'\n')
console.log(status,cases.length,delta)
if(status!=='PASS')process.exitCode=1
