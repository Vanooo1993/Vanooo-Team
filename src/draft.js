const money=n=>'£'+(n/100).toFixed(2)
export function draft(r={},command='DRAFT'){
 const lines=['PRIVATE DRAFT • For owner review only']
 const fields={dateISO:'Preferred date',window:'Window',pickup:'From',dropoff:'To',stops:'Other stops',inventory:'Inventory',access:'Access',crew:'Team',extras:'Extras',notes:'Notes',unresolved:'To check'}
 for(const [key,label] of Object.entries(fields))if(r[key])lines.push(label+' — '+r[key].replace(/[\r\n]+/g,' ').slice(0,key==='inventory'?1050:170))
 const missing=['dateISO','pickup','dropoff','inventory','access','crew'].filter(k=>!r[k]).map(k=>fields[k])
 if(missing.length)lines.push('Missing — '+missing.join(', '))
 const fixed=command.match(/^DRAFT FIXED £?(\d{1,5}(?:\.\d{1,2})?)$/i)
 const hourly=command.match(/^DRAFT HOURLY £?(\d{1,3}(?:\.\d{1,2})?) (\d{1,2}(?:\.(?:25|5|50|75))?) (NORWICH|NORFOLK)$/i)
 if(fixed&&+fixed[1]>0){
 const total=Math.round(+fixed[1]*100),dep=Math.round(total/4)
 lines.push('Proposed fixed total '+money(total),'25% deposit '+money(dep),'Balance '+money(total-dep))
 }else if(hourly&&+hourly[1]>0&&+hourly[2]>0){
 const rate=Math.round(+hourly[1]*100),hours=Math.max(+hourly[2],hourly[3].toLowerCase()==='norwich'?1:2),sum=Math.round(rate*hours)
 lines.push(hours+'h × '+money(rate)+'/h = '+money(sum),'First hour deposit '+money(rate),'Estimated balance '+money(sum-rate))
 }else lines.push('Price pending owner review.')
 lines.push('Check capacity, driving, crew, access and availability. No booking or payment recorded.')
 return lines.join('\n')
}
