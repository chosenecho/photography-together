import {sourceHash} from './src/source-hash.mjs'
import {createRequire} from 'node:module'
import {readFileSync,writeFileSync} from 'node:fs'
const require=createRequire(import.meta.url)
const {build}=require(process.argv[2]||'esbuild')
const {outputFiles,metafile}=await build({metafile:true,entryPoints:['src/client.mjs'],nodePaths:process.argv[3]?[process.argv[3]]:[],
  format:'iife',globalName:'PhotographyTogether',charset:'utf8',target:'es2022',platform:'browser',
  bundle:true,write:false,minify:true,legalComments:'inline'})
const notices=new Map()
for(const [file,{bytesInOutput}] of Object.entries(Object.values(metafile.outputs)[0].inputs)){
  if(!bytesInOutput||file==='wire.mjs'||/^(src|locale)\//.test(file))continue
  const root=file.match(/^((?:.*\/)?node_modules\/((?:@[^/]+\/)?[^/]+))\//)
  if(!root)throw Error('Unrecognized bundle input '+file)
  if(notices.has(root[2]))continue
  const {name,version,license}=JSON.parse(readFileSync(root[1]+'/package.json','utf8'))
  if(name!==root[2]||license!=='MIT')throw Error('Review license for '+name)
  const text=readFileSync(root[1]+'/LICENSE','utf8').replaceAll('\r\n','\n').trim()
  notices.set(name,'## '+name+' '+version+'\n\n```text\n'+text+'\n```\n')
}
writeFileSync('THIRD_PARTY_NOTICES.md','# Third-party licenses for bundle.js\n\n'+[...notices.values()].sort().join('\n'))
writeFileSync('bundle.js',"// sources "+sourceHash()+"\n/*! Third-party licenses: THIRD_PARTY_NOTICES.md */\nwindow.__ModuleLoader__.load({id:'dsh-photography-together',factory(require){\n"+
  outputFiles[0].text+"\nreturn PhotographyTogether.start(require)\n}})\n")
