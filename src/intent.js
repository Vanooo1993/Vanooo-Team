// Detect requests for staff attention only. Never infer price, availability
// or payment from a chat, and never treat a general question as acceptance.
export function bookingIntent(body,waiting=false){
 const t=String(body||'').toLowerCase().normalize('NFKC').replace(/[أإآ]/g,'ا').replace(/[’']/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
 if(!t||/\b(?:dont|do not|not|wont|cancel|reschedule|complaint|stop|unsubscribe|refund|dispute|hypothetical|ignore|instead|already booked|how (?:do|can|would) (?:i|we) book|what (?:if|is|happens)|when (?:can|will)|difference|compare|before i|if i|if we)\b|الغاء|لا اريد|شو الفرق|كيف احجز/.test(t))return
 const standard=/\bstandard\b|ستاندرد|ستاندارد|العادي/.test(t)
 const affordable=/\baffordable\b|افوردبل|افوردابل|الاقتصادي/.test(t)
 const tier=standard===affordable?'':standard?'Standard':'Affordable'
 const paid=/\b(?:i|ive|we|weve|i have|we have) (?:just )?(?:paid|transferred|sent (?:the |my )?(?:deposit|payment))\b|\b(?:payment|deposit) (?:sent|paid|made)\b|دفعت|حولت العربون/.test(t)
 const accept=/\b(?:proceed|go ahead|go forward|move forward|lets do it|go with (?:the )?(?:standard|affordable)|(?:i|we) would like to accept|book (?:it|this|that|the|my|our|your|a|me|in|standard|affordable)|(?:i|we) (?:accept|choose|confirm|want to book|would like to book)|(?:lets|please|can i|can we|could we|could i|want to|like to) book|confirm (?:my|our|the) booking)\b|بدي احجز|اريد الحجز|نتمم الحجز|احجزلي|نكمل الحجز|نثبت الحجز/.test(t)
 const choice=tier&&/^(?:(?:yes|the|ill take|well take|ill go with|we will go with|i want|i prefer|i would like|id like) )?(?:standard|affordable)(?: (?:option|quote|quotation|package))?(?: please)?$/.test(t)
 if(!paid&&!accept&&!(waiting&&choice))return
 return {tier,paid}
}
