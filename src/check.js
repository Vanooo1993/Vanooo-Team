export const model='gpt-6.3-astra'
export async function request(c,params){
 const res=await fetch('https://api.openai.com/v1/responses',{method:'POST',signal:AbortSignal.timeout(85000),headers:{Authorization:'Bearer '+c.OPENAI_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({...params,model,reasoning:{effort:'high'},store:false})})
 const data=await res.json()
 if(!res.ok)throw Error('api_'+res.status+'_'+String(data.error?.code||data.error?.type||'unknown').replace(/[^a-zA-Z0-9_-]/g,'').slice(0,55))
 if(data.status!=='completed'||!data.model?.startsWith(model))throw Error('unexpected_'+(data.incomplete_details?.reason||'model'))
 return {model:data.model,text:data.output.flatMap(x=>x.content||[]).find(x=>x.type==='output_text')?.text,usage:data.usage}
}
