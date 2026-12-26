const local=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'numeric',year:'numeric'})
export function dayAt(seconds,offset=0){
 const [d,m,y]=local.format(new Date(seconds*1000)).split('/').map(Number)
 return new Date(Date.UTC(y,m-1,d+offset)).toISOString().slice(0,10)
}
export function relative(body,seconds){
 const t=body.toLowerCase().trim()
 if(!/^(?:(?:hi|yes|please|ideally|preferably|actually|can we (?:do|move)|i(?:'d| would) like to move|i need to move|do (?:u|you) have availability|move|for|is|how about|what about)[, ]+)*(?:the day after tomorrow|day after tomorrow|today|tomorrow|tmrw|tmr|بكرا|بكرة|بعد بكرا|اليوم)(?:[ ,،]+(?:if possible|please|morning|afternoon|evening|if you can|would be great|would work|available|possible|if available|instead|is fine|إذا ممكن|اذا ممكن|لو سمحت))*[.?!؟،, ]*$/u.test(t))return null
 return dayAt(seconds,/after tomorrow|بعد بكرا/.test(t)?2:/today|اليوم/.test(t)?0:1)
}
export function display(day,ar){
 return new Intl.DateTimeFormat(ar?'ar-SY':'en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'))
}
