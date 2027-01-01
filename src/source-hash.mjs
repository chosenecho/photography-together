import {createHash} from 'node:crypto'
import {readdirSync,readFileSync} from 'node:fs'
export function sourceHash(){
  const hash=createHash('sha256')
  for(const file of ['build.mjs','wire.mjs',...['src','locale'].flatMap(d=>readdirSync(d).sort().map(f=>d+'/'+f))]){
    hash.update(file+'\n'+readFileSync(file,'utf8').replaceAll('\r\n','\n'))
  }
  return hash.digest('hex')
}
