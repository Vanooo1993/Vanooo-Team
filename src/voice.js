export function audioFormat(buf,declared=''){
 const header=buf.subarray(0,12).toString('latin1')
 if(header.slice(4,8)==='ftyp')return 'audio/mp4'
 if(header.startsWith('RIFF')&&header.endsWith('WAVE'))return 'audio/wav'
 if(header.startsWith('OggS'))return 'audio/ogg'
 if(header.startsWith('ID3')||buf[0]===255&&buf[1]>=224)return 'audio/mpeg'
 if(buf.length>=4&&buf.readUInt32BE(0)===0x1a45dfa3)return 'audio/webm'
 return declared.toLowerCase().split(';')[0].trim().replace(/^video\//,'audio/').replace(/^audio\/(x-)?m4a$/,'audio/mp4')
}
export async function transcribe(key,buf,type,call=fetch,walkthrough=false){
 const formats={'audio/mpeg':'mp3','audio/mp4':'m4a','audio/ogg':'ogg','audio/webm':'webm','audio/wav':'wav'}
 const format=audioFormat(buf,type)
 if(!formats[format]||buf.length<250)throw Error('empty')
 for(const model of ['gpt-transcribe','gpt-4o-transcribe']){
  const form=new FormData()
  form.append('file',new Blob([buf],{type:format}),'note.'+formats[format])
  form.append('model',model)
  form.append('prompt',walkthrough?'English or Arabic removals walkthrough. Transcribe speech only. Preserve quantities, exclusions, negations and corrections. Return empty text if there is no speech.':'Vanooo Removals quotation edits in English or Arabic. Standard and Affordable, removals, packing, dismantling, reassembly. Preserve exact prices in pounds, numbers, postcodes and dates. Transcribe only speech.')
  let res
  try{res=await call('https://api.openai.com/v1/audio/transcriptions',{method:'POST',headers:{Authorization:'Bearer '+key},body:form,signal:AbortSignal.timeout(40000)})}catch{throw Error('connection')}
  const d=await res.json().catch(()=>({}))
  if(res.ok&&typeof d.text==='string'&&d.text.trim())return d.text.trim()
  if(model==='gpt-transcribe'&&([400,404,422].includes(res.status)||d.error?.code==='model_not_found'||res.ok))continue
  throw Error(res.ok?'silence':res.status===429?'limit':[401,403,404].includes(res.status)?'access':res.status>=500?'connection':'decode')
 }
}
export const voiceErrors={
 empty:'The clip is empty or too short. Record for at least two seconds.',
 silence:'No speech recognised. Play the clip and try again closer to the microphone.',
 limit:'Transcription is at its usage limit. Retry later or use keyboard dictation.',
 access:'The server cannot access the transcription model. Use keyboard dictation for now.',
 connection:'The transcription service did not respond. Retry the same clip.',
 decode:'The service could not read this recording. Try recording again or choose a voice memo.'
}
