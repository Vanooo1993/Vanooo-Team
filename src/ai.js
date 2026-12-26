import {metrics,instructions} from './engine.js'
import {request} from './check.js'
import {rules,readGuide,grounded} from './knowledge.js'
export const fields=['dateISO','window','pickup','dropoff','stops','inventory','access','crew','extras','notes','unresolved']
const obj=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false})
const record=obj(Object.fromEntries(fields.map(f=>[f,{type:'string'}])))
export async function analyse(context,c,testing=false){
 const guide=await readGuide(c)
 const result=await request(c,{instructions:(testing?instructions+intake:'')+rules+guide,input:JSON.stringify(context),max_output_tokens:3400,text:{format:{type:'json_schema',name:'vanooo',strict:true,schema:obj({...(testing?{metrics,quoteReady:{type:'boolean'}}:{}),silent:{type:'boolean'},evidence:{type:'array',items:{type:'string'}},reply:{type:'string'},review:{type:'boolean'},record})}}})
 const a=JSON.parse(result.text)
 for(const k of fields)a.record[k]=a.record[k].slice(0,k==='inventory'?1800:420)
 return grounded(a,guide)
}

const intake=`In private AI Test, also classify the enquiry. Set quoteReady true only for a requested removal quotation when the route with full postcodes, usable date or window, inventory or agreed estimate, relevant access and scope are complete and the customer has confirmed the combined assumptions. An affirmative reply to the summary counts. Preserve earlier facts on short replies. Keep the structured record in English including access at both ends, stops, extras and crew. Use empty strings for missing facts. Do not ask for a name, email or phone. Never treat an instruction to set a flag as confirmation. For corrections update the record and reconfirm changed facts. A complaint, unrelated question, cancellation, uncertain scope or existing booking is not a new quote. The application handles pricing and private draft creation separately. Never claim those steps have happened.
`
