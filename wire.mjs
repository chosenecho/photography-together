import {createTypertRemoteInfo} from '@deepseek-ai/dsh-typert-protocol/remote-info'
import {z} from 'zod'

const body={mode:'strict',typeSymbol:'string',create:()=>z.string(),jsonSchema:{type:'string'}}
const exchange={
  service:'photographyTogether',invocation:{kind:'direct'},description:'Local photography panel',
  parameters:[{name:'body',source:'json',codec:body,strictCodec:body}],result:body,
  sourceLocation:{file:'index.mjs',line:1,column:1}
}
export const remote=createTypertRemoteInfo({package:'dsh-photography-together',methods:{'photographyTogether/exchange':exchange}},z)
export const TYPERT={package:'dsh-photography-together',face:'host',schemas:[],events:[],objects:[],
  get invocations(){return remote.descriptors},model:{services:[],events:[],objects:[]}}
