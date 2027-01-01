import {transcribe} from './voice.js'
import {triage} from './customer-intent.js'
import {bookingIntent} from './intent.js'

// Both channels provide 16 kHz, mono, signed little-endian PCM.
export async function walkthrough(c,pcm,unreadable=false){
 if(unreadable)return {unclear:true}
 if(!pcm)return {}
 const data=Buffer.from(pcm)
 if(!data.length||data.length%2||data.length>3840000)return {unclear:true}
 let audible=0
 for(let i=0;i<data.length;i+=2)if(Math.abs(data.readInt16LE(i))>40&&++audible>=160)break
 if(audible<160)return {}
 const wav=Buffer.alloc(44+data.length)
 wav.write('RIFF');wav.writeUInt32LE(data.length+36,4);wav.write('WAVEfmt ',8)
 wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
 wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28)
 wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34)
 wav.write('data',36);wav.writeUInt32LE(data.length,40);data.copy(wav,44)
 try{
  const text=(await (c.practiceSpeech||transcribe)(c.OPENAI_API_KEY,wav,'audio/wav',fetch,true)).trim()
  if(!text||text.length>4500)return {unclear:true}
  const tag=triage(text,true)
  if(tag==='Opted out')return {hold:'declined'}
  if(['Team requested','Urgent','Sensitive request'].includes(tag)||bookingIntent(text,true)||/\b(?:deposit|invoice|payment|password|receipt|bank|damage|claim)\b|(?:\d[ -]?){13,}/i.test(text))return {hold:'sensitive'}
  return {text}
 }catch{return {unclear:true}}
}
