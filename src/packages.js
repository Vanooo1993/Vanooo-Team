import {replyLanguage} from './reply-language.js'

// These customer-facing sentences must also be present in the active Notion
// guide. Never quote arbitrary page text or use the customer's own terms as policy.
const english=[
 "Standard includes basic furniture protection with covers, blankets and straps. The Standard quote also lists a fully insured service.",
 "Affordable leaves out furniture protection. Our insurance does not cover scratches or damage during transit caused by the lack of protective wrapping.",
 "Both options include a moving team, a large van, arrival updates and placing your items in the rooms you choose."
]
const arabic=[
 "الخيار العادي (Standard) يشمل حماية أساسية للأثاث بالأغطية والبطانيات وأحزمة التثبيت، ويذكر العرض أن الخدمة مؤمّنة بالكامل.",
 "الخيار الاقتصادي (Affordable) لا يشمل حماية الأثاث. لا يغطي التأمين الخدوش أو الأضرار أثناء النقل الناتجة عن غياب التغليف الواقي.",
 "الخياران يشملان فريق نقل وشاحنة كبيرة وتحديثات عن موعد الوصول ووضع الأغراض في الغرف التي تختارها."
]

function normalise(text){
 return text.toLowerCase().normalize('NFKC').replace(/[أإآ]/g,'ا').replace(/[\u064b-\u065f]/g,'')
  .replace(/['’]/g,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
}
const standard=/\bstandard\b|ستاندرد|ستاندارد|العادي/
const affordable=/\baffordable\b|افوردبل|افوردابل|الاقتصادي/
const namesBoth=t=>standard.test(t)&&affordable.test(t)
const hold=/\b(?:stop (?:contacting|messaging|texting|replying)|(?:do not|dont|never) (?:contact|message|text|reply)|unsubscribe|speak to (?:a |your )?(?:human|person|manager)|complaint|payment dispute|staff takeover)\b|لا (?:ترد|تراسل|تتواصل)|بدي احكي مع موظف|شكوى/
function isComparison(ctx){
 const t=normalise(ctx.incoming.body)
 if(!t||t.length>220)return false
 const history=ctx.history||[]
 if(history.some(m=>hold.test(normalise(m.body||''))||/a member of our team needs to review|staff (?:is|are) handling/i.test(m.sent||'')))return false
 const explicit=namesBoth(t)
 const recent=history.slice(-3).some(m=>namesBoth(normalise((m.body||'')+' '+(m.sent||''))))
 const twoOptions=/\b(?:the|both|two|these|your) (?:two )?(?:options|packages|tiers|quotations|quotes)\b|الخيارين|العرضين/.test(t)
 if(!explicit&&!recent)return false
 if(!explicit&&!twoOptions&&/\b(?:standard|affordable)\b/.test(t))return false
 // Route compound requests, booking changes and questions about a specific
 // incident through the normal assistant with its full review and silence rules.
 const question=/\b(?:differences?|differ|different|compare|compared|comparison|vs|versus|explain|distinction|includes?|included|covers?|protection|between)\b|فرق|مقارن|قارن|شو بيشمل|ماذا يشمل/
 if(!explicit&&!/difference|differ|compare|vs|versus|explain|فرق|قارن/.test(t))return false
 if(!question.test(t)&&!(explicit&&/^(standard|affordable)( (and|or))? (standard|affordable)( options| packages)?$/.test(t)))return false
 const words=/^(?:hi|hey|hello|sorry|also|thanks|thank|you|please|pls|kindly|can|could|would|will|i|want|like|to|know|tell|give|show|me|us|your|my|our|the|a|an|of|on|at|in|about|for|what|whats|whatre|how|hows|which|is|are|do|does|it|they|them|these|those|this|that|there|two|both|each|and|or|between|with|from|standard|affordable|option[s]?|package[s]?|quote[s]?|quotation[s]?|service[s]?|plan[s]?|tier[s]?|move[s]?|removal[s]?|vs|versus|differences?|different|differ|compare|compared|comparison|distinction|explain|included|include[s]?|cover[s]?|protection|furniture|main|key|biggest|exact|exactly|actual|really|basic|specifically|get|getting|if|choose|go|again|clearly|briefly|just|more|details|one[s]?)$/
 const arWords=/^(?:مرحبا|لو|سمحت|ممكن|هل|توضح|تشرح|اشرح|لي|شو|ايش|ايه|ما|هو|ماهو|الفرق|فرق|بين|الخيارين|الباقتين|العرضين|الخيار|الباقة|العرض|العادي|الاقتصادي|وعادي|والخيار|والعرض|والباقة|والاقتصادي|والعادي|ستاندرد|ستاندارد|والستاندرد|الستاندرد|افوردبل|افوردابل|الافوردبل|والافوردبل|وافوردبل|وافوردابل|و|او|قارن|مقارنة|ماذا|يشمل|بيشمل|كل|واحد|منهم|في|بينهم|الاثنين|الحماية|مرة|ثانية|وaffordable|وstandard)$/
 return t.split(' ').every(word=>words.test(word)||arWords.test(word))
}
export function packageAnswer(ctx,guide){
 if(!isComparison(ctx))return null
 const language=replyLanguage(ctx.incoming.body,ctx.history,'',ctx.replyLanguage)
 if(!['ar','en'].includes(language))return null
 const lines=language==='ar'?arabic:english
 const section=guide.split('### Standard and Affordable compared')[1]?.split('\n##')[0]
 if(!section||!lines.every(line=>section.includes(line)))return null
 return {packageComparison:true,quoteReady:false,record:{...ctx.previous},silent:false,review:false,evidence:lines,replyLanguage:language,reply:lines.join('\n\n')}
}

