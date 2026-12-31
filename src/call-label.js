import {number} from './commands.js'

// Display only. Never use a filename, title or transcript as a recipient.
export function callerLabel(input){
 if(typeof input!=='string'||input.length>40)return ''
 const value=input.trim().replace(/[ ()-]/g,'')
 return number(/^0[12378]\d{9}$/.test(value)?'44'+value.slice(1):value)
}

// Only read an explicit numeric title in an M4A metadata atom. No scanning
// audio bytes, dates, file identifiers or other incidental strings for digits.
export function titleNumber(audio){
 const matches=new Set()
 let budget=2048
 function walk(start,end,path){
  for(let i=start;i+8<=end&&budget-->0;){
   const size=audio.readUInt32BE(i),type=audio.toString('latin1',i+4,i+8)
   if(size<8||i+size>end)return
   if(type===path[0]){
    if(path.length>1)walk(i+8+(type==='meta'?4:0),i+size,path.slice(1))
    else if(size>16&&size<=128&&audio.readUInt32BE(i+8)===1){
     const label=callerLabel(audio.toString('utf8',i+16,i+size).replace(/^call recording (?:with )?/i,''))
     if(label)matches.add(label)
    }
   }
   i+=size
  }
 }
 walk(0,audio.length,['moov','udta','meta','ilst','©nam','data'])
 return matches.size===1?[...matches][0]:''
}
