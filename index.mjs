import {Vision} from './src/vision.mjs'
import {Service} from '@deepseek-ai/cordis'
import {TypertRemoteService,Remote,principalOf} from '@deepseek-ai/dsh-typert-protocol'
import {defineTool} from '@deepseek-ai/dsh-tools'
import {Hub} from './hub.mjs'
const str={type:'string'},num={type:'number'}
export default class PhotographyTogether extends TypertRemoteService {
  static inject=['tools','agents','llm','attachments']
  constructor(ctx){
    super(ctx,'photographyTogether')
    this.hub=new Hub()
    this.vision=new Vision(ctx)
    Remote('exchange')(this.exchange,{kind:'method',name:'exchange',addInitializer:f=>f.call(this)})
  }
  async [Service.init](){
    this.ctx.effect(()=>()=>{this.hub.dispose();this.vision.dispose()})
    this.ctx.effect(()=>this.ctx.tools.register(defineTool({
      name:'photo_desk',host:'independent',
      description:'Photography Together / 一起摄影. open then read active desk. Every mutation requires latest view. This tool has no image access. For visual analysis users can authorize specific previews once in the sidebar. Never request uploads or claim sight. Use only explicit instructions. compare(left,right), swap, zoom(zoom=1..5,x,y normalized center), retake(id,reference), select(id), recommend(id) only when delegated based on conversation, note(id,text) only exact user reason, withdraw(id), undo, collapse, expand, save, remove(id), delete, close, reopen(group from user), new. These three require discard=true for dirty groups only when user explicitly authorizes losing edits. Pending sidebar input requires manual handling. Never retry destructive actions after stale. Respect manual changes. No file paths.',
      parameters:{
        op:{...str,required:true,enum:['open','read','compare','swap','zoom','retake','select','recommend','note','withdraw','undo','collapse','expand','save','remove','delete','close','reopen','new']},
        discard:{type:'boolean'},id:str,view:str,left:str,right:str,reference:str,group:str,zoom:num,x:num,y:num,text:str
      },
      output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
      execute:async(args,exec)=>JSON.stringify(await this.hub.execute(exec.agent?.session?.id,args,exec.signal))
    })))
  }
  async exchange(body){
    if(principalOf(this.ctx.invocation)||typeof body!=='string'||body.length>5100000)throw Error('access')
    const a=JSON.parse(body)
    if(['prepare','cancel','analyze'].includes(a.kind))return JSON.stringify(await this.vision.run(a))
    return JSON.stringify(await this.hub.exchange(a))
  }
}
