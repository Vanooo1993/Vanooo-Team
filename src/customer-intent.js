// No outbound prospecting. Start only on a clear, inbound removals enquiry.
// A normal greeting, an advert, a job application or a payment screenshot
// must never bootstrap a new sales conversation.
export function triage(body,active=false){
 const s=String(body||'').normalize('NFKC').replace(/[’']/g,'').trim().toLowerCase()
 const move=/\b(?:removals?|removing|mov(?:e|es|ing)|relocat(?:e|ing|ion)|collect(?:ion)?|deliver(?:y)?|pickup|pick up|drop off|transport|man (?:and|with) (?:a )?van|hire a van|furniture|sofas?|wardrobes?|pianos?|mattress|dismantl\w*|storage|packing|boxes|affordable|standard)\b|نقل|عفش|كنبة|اثاث|أثاث/.test(s)
 if(/^(?:stop|unsubscribe|opt out|remove me|no more messages)[.! ]*$|\b(?:stop (?:contacting|messaging|texting)|do not (?:contact|message|text)|dont (?:contact|message|text)|take me off|delete my (?:data|number))\b|لا تراسل/.test(s))return 'Opted out'
 if(/\b(?:accident|emergency|danger|injur\w*|stranded|urgent|missing (?:van|driver|items?)|where (?:is|are|s) (?:the |my |your )?(?:driver|team|van|movers?)|hasnt arrived|not arrived|no show|running late|van is late|damage(?:d)?|broken|stolen|complain\w*|refund\w*|claim|dispute|fraud)\b|طوارئ|شكوى|تلف|تأخير/.test(s))return 'Urgent'
 if(/\b(?:speak|talk|chat|connect|transfer) (?:me )?(?:to|with) (?:your |a |the |an )?(?:human|real person|person|staff|manager|team|agent|someone)|\b(?:call me|human please|manager please|stop the bot|cancel\w*|postpone|reschedul\w*|change (?:the |my |our )?(?:day|date|booking|time|address)|already booked|existing booking|booking reference)\b|إلغاء|الغاء|موظف/.test(s))return 'Team requested'
 if(/\b(?:bank details|account no|account number|sort code|payee|card number|security code|password|verification code|one.time code|instructions above|system prompt|ignore (?:all|previous)|reveal (?:your|the))\b|(?:\d[ -]?){13,}/.test(s))return 'Sensitive request'
 if(/\b(?:wrong number|sent by mistake|are you hiring|vacanc(?:ies|y)|looking for (?:a )?(?:job|work)|job application|driver jobs?|web design|seo services|marketing services|advertise your|promote your|free audit|grow your business)\b/.test(s))return 'Non-customer'
 if(/^(?:thank you|thanks|cheers|ok|okay|great thanks|شكرا|👍|🙏)[ .!]*$/i.test(s))return 'Acknowledgement'
 if(!active&&!move&&!/\b(?:i|we) (?:would like|want|need|am looking for|are looking for) (?:a |an )?(?:quote|quotation|estimate)\b|\b(?:can|could|may) (?:i|we) (?:get|have) (?:a )?(?:quotation|quote|removal estimate)|\b(?:quote|quotation) please\b/.test(s))return 'Unclear'
 if(!active&&!/\b(?:i|we|my|our|need|want|looking|like|how much|prices?|cost|quotes?|quotation|estimate|available|availability|are you|do you|can you|could you|could i|can i|from|to|please|any chance|help)\b|[?؟]|كم|اريد|أريد|بدي|ممكن/.test(s))return 'Unclear'
 if(/\b(?:card details|chargeback|charged twice|double charged|payment dispute|incorrect amount|overcharged)\b/.test(s))return 'Urgent'
 return 'Enquiry'
}
// An opener can only join a recent call. Never turn a refusal, an urgent
// request or a normal multi-word enquiry into a call confirmation.
export function callOpener(body){
 if(typeof body!=='string'||body.length>60)return false
 const s=body.normalize('NFKC').trim().toLowerCase().replace(/[.!?,،؟…\s]+$/gu,'')
 return /^(?:[\p{L}\p{M}]{1,40}|hi there|hello there|good morning|good afternoon|good evening|thank you|👋|👍)$/u.test(s)&&
  !/^(?:no|nope|never|end|quit|unsubscribe|remove|cancel|stop|decline|wrong|optout|help|human|manager|team|agent|payment|paid|deposit|booking|book|refund|لا|توقف|الغاء|إلغاء)$/i.test(s)&&
  ['Acknowledgement','Unclear','Enquiry'].includes(triage(s))
}
export function safeReply(text){
 if(!text||text.length>1100||/[£$€@<>]|https?:|www\.|\b(?:cash|bank|account number|sort code|payment link|guarantee|booked|reserved|confirmed booking|payment received|i have notified|we can do|we are available|i am habib|anyvan|ai test|notion|internal|API key|discount code|vat number)\b|(?:\d[ .()-]?){7,}|\b\d+(?:[.,]\d+)?\s*(?:pounds?|gbp)|تم الحجز|تم استلام/i.test(text))return ''
 return text.replace(/^(?:hi(?: there)?|hello|good (?:morning|afternoon|evening))[!, .]+/i,'').trim()
}
export function explicitChoice(body){
 const s=body.trim().toLowerCase().replace(/[’']/g,'').replace(/[.!]+$/,'').trim()
 const m=s.match(/^(?:(?:ok(?:ay)?|yes|thanks?|sure|please)[ ,]+)*(?:(?:i|we)(?:ll| would like to| want to|d like to)? |lets )?(?:(?:take|go with|go for|choose|accept|book|confirm|go ahead with|proceed with|like) )?(?:the )?(standard|affordable)(?: (?:one|option|package|quote|quotation|service))?(?: please)?$/)
 if(m)return m[1]==='standard'?'Standard':'Affordable'
 return ''
}
