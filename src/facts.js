// Zero and false in the pricing model are defaults, not evidence of access.
const levels=['Ground','First','Second','Third','Fourth','Fifth','Sixth','Seventh','Eighth','Ninth','Tenth']
export function accessLine(value=''){
 const s=value.toLowerCase().replace(/-/g,' ').replace(/\blower ground(?: floor)?\b/g,'lowerground')
 const named=levels.find(name=>new RegExp('\\b'+name+'\\b','i').test(s))
 const number=s.match(/\b(\d{1,3})(?:st|nd|rd|th)?\s*(?:floor|level)\b|\b(?:floor|level)\s*(\d{1,3})\b/)
 const n=number?Number(number[1]||number[2]):null
 const floor=s.includes('lowerground')?'Lower ground floor':/\bbasement\b/.test(s)?'Basement':n!==null?(levels[n]?levels[n]+' floor':'Floor '+n):named?named+' floor':'Floor unconfirmed'
 const lift=/\blift (?:not confirmed|unknown|unconfirmed|to confirm)\b/.test(s)?'Lift unconfirmed':/\b(?:no|without) (?:a )?lift\b|\blift\s*:?\s*(?:no|unavailable|not available|out of order|broken)\b/.test(s)?'No lift':
  /\b(?:with (?:a )?lift|has (?:a )?lift|lift\s*:?\s*(?:yes|available|present))\b/.test(s)?'Lift available':'Lift unconfirmed'
 return floor+' / '+lift
}
function accessPair(move){
 const s=move.access||''
 const from=/\b(?:collection|pickup|pick-up|from)\b/i,to=/\b(?:delivery|dropoff|drop-off|to)\b/i
 let a='',b=''
 const split=s.split(/\s+(?:to|->|→)\s+|\b(?:delivery|dropoff|drop-off)\b/i)
 if(to.test(s)&&from.test(s)&&s.search(to)<s.search(from)){
  b=s.slice(0,s.search(from));a=s.slice(s.search(from))
 }else if(/\bboth (?:ends|addresses|properties)\b/i.test(s)&&split.length===1)a=b=s
 else if(split.length===2&&!/\bto (?:confirm|be|check)\b/i.test(s)){
  a=split[0];b=split[1]
 }else if(from.test(s)&&!to.test(s))a=s
 else if(to.test(s)&&!from.test(s))b=s
 return [accessLine(move.collectionAccess??a),accessLine(move.deliveryAccess??b)]
}
function additions(value=''){
 return value.replace(/\b(?:van[o]+|we) (?:to |will )?(?:handle |do )?(?:all )?(?:the )?loading (?:and|&) unloading(?: at both ends)?/gi,'').replace(/^[, .-]+|[, .-]+$/g,'').split(/[;\n]|\.\s+|,\s*(?=no\b|pack\b|dismantle\b|assemble\b|van[o]+\b)/i)
  .map(x=>x.trim()).filter(x=>x&&!/^(?:no\b|none\b|not (?:needed|required|requested)|n\/a\b|nothing\b|(?:van[o]+|we|team|movers)\b.*\b(?:load(?:ing)?|unload(?:ing)?)\b|(?:all |full )?loading and unloading\b)/i.test(x))
  .join('. ')
}
export function formFacts(move){
 const [fromAccess,toAccess]=accessPair(move)
 const inventory=move.inventory.replace(/\s*\((?:assum(?:ed|ing)|estimated|for pricing|standard size)[^)]*\)/gi,'').replace(/^one sofa\.?$/i,'1 sofa')
 const stops=/^(?:no (?:extra |additional )?stops?|none|direct|n\/a)\.?$/i.test(move.stops?.trim())?'':move.stops
 return {fromAccess,toAccess,inventory,stops,crew:additions(move.crew),extras:additions(move.extras),access:move.accessNotes??move.access??''}
}
