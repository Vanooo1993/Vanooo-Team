import {readFileSync} from 'node:fs'
const sources=new Map()
const purple='.19 .06 .47',ink='.12 .10 .2'
function lines(s,w,size){
 const out=[];let line=''
 for(const word of s.split(' ')){
  const t=(line+' '+word).trim()
  const width=[...t].reduce((n,c)=>n+('ijl.,:; '.includes(c)?.34:'wmMW@%'.includes(c)?1.03:/[a-z0-9]/.test(c)?.61:.84),0)
  if(width*size>w&&line){out.push(line);line=word}else line=t
 }
 if(line)out.push(line)
 return out
}
export function design(kind,v,price,opts={}){
 kind=kind[0].toUpperCase()+kind.slice(1).toLowerCase()
 const std=kind==='Standard',dy=std?0:25
 if(!['Standard','Affordable'].includes(kind))throw Error('kind')
 const pages=[]
 let stream=''
 function begin(){stream='q 1.17647059 0 0 1.17647059 0 1187.0399 cm\n'}
 const box=(x,y,w,h,col='1 1 1')=>{stream+=col+' rg '+x+' '+(-y-h)+' '+w+' '+h+' re f\n'}
 function text(x,y,s,z=10,b=true,col=ink){
  const hex=Buffer.from(s,'latin1').toString('hex')
  stream+='BT /V'+(b?'d':'a')+' '+z+' Tf '+col+' rg '+x+' '+(-y)+' Td <'+hex+'> Tj ET\n'
 }
 function fit(key,s,x,y,w,n,z=10){
  if(!s)return
  let a=lines(s,w,z)
  while(z>7.5&&a.length>n){z-=.5;a=lines(s,w,z)}
  if(a.length>n||a.some(t=>t.length*z>w*2.8||t.split(' ').some(wd=>wd.length*z*.88>w))){if(!opts.test)throw Error('long')
   const code=s.match(/\b[A-Z]{1,2}\d[A-Z0-9]?\s*\d[A-Z]{2}\b/i)?.[0]
   const label=['Collection','Delivery'].includes(key)&&code?code:'...'
   const shown=a.slice(0,n).filter(t=>t.split(' ').every(word=>word.length*z*.88<=w))
   if(label!=='...')a=[...shown.slice(0,n-1),label]
   else {
    const last=shown.pop()||''
    a=[...shown,last.slice(0,Math.floor(w/z)-3).trimEnd()+'...']
   }}
  a.forEach((t,i)=>text(x,y+i*(z+1),t,z))
 }
 begin()
 text(162,29,opts.test?'PRIVATE AI TEST':price?'QUOTATION':'Unpriced draft',15,true,purple)
 fit('Date',v['Move date'],162,46,280,2,11)
 if(opts.test)text(162,74,opts.estimate?'Private estimate - test number only':'For review only - do not send',9,false)
 fit('Customer',opts.test?'AI Test':v.Customer,200,145+dy,115,2,9)
 if(price&&(!opts.test||opts.estimate))text(201,188+dy,'£'+price,price.length>8?12:14,true,purple)
 if(opts.estimate&&!price)text(201,188+dy,'Review needed',10,true,purple)
 if(opts.estimate){
  if(opts.marketRef)text(201,200+dy,opts.marketRef,8,true,purple)
  box(18,204+dy,300,16)
  if(opts.breakdown)text(22,216+dy,opts.breakdown,9,true,purple)
 }
 if(opts.customerCopy&&opts.reference)text(162,63,'Ref '+opts.reference,10,true,purple)
 else if(opts.reference){box(19,204+dy,300,19);text(22,216+dy,opts.reference,10,true,purple)}
 const bg='.925 .914 .957'
 if(opts.volume){box(500,93,127,19,bg);text(507,107,'Approx. '+opts.volume+' m³',11,true,purple)}
 box(385,112,242,18,bg)
 if(opts.estimate&&opts.trip){
  text(394,124,'Round trip '+opts.trip,9,false)
  text(519,124,'Total '+opts.total,10,true,purple)
 }else text(394,124,'Round trip and total time pending',9,false)
 fit('Collection',v.Collection,394,158,231,opts.fromAccess?2:3,10)
 if(opts.fromAccess)text(394,181,opts.fromAccess,9,true,purple)
 fit('Delivery',v.Delivery,394,226,231,opts.toAccess?2:3,10)
 if(opts.toAccess)text(394,249,opts.toAccess,9,true,purple)
 box(27,471,365,36)
 fit('Inventory',v.Inventory,31,482,364,opts.customerCopy&&v.Exclusions?2:3,9)
 if(!std){
  box(408,447,234,62,'.965 .953 .985')
  const notice='Please note that this option does not include furniture protection. Consequently, any scratches or damage that may occur to your items during transit due to the absence of protective wrapping would not be covered by our insurance.'
  lines(notice,220,8.5).forEach((s,i)=>text(414,457+i*9.5,s,8.5,false))
 }
 if(opts.test){
  fit('Extras',opts.extras,22,(opts.breakdown?235:231)+dy,305,std?1:2,8)
  fit('Access',opts.access,18,788,615,1,9)
  if(opts.crew)fit('Crew',opts.crew,opts.breakdown?18:85,opts.breakdown?225+dy:216+dy,300,1,8)
 }else if(opts.customerCopy){
  fit('Crew',v['Team and vehicle'],22,217+dy,305,1,9)
  fit('Services',v['Included services'],22,233+dy,322,std?1:2,8)
  fit('Notes',v.Exclusions,31,502,360,1,8)
  fit('Terms',v['Terms and conditions'],84,849,555,1,8)
 }else{
  fit('Crew',v['Team and vehicle'],79,213+dy,270,2,8)
  fit('Services',v['Included services'],19,233+dy,330,std?1:2,8)
  fit('Notes',[v.Exclusions,v['Optional extras']].filter(Boolean).join(' / '),18,788,618,1,8)

  fit('Terms',v['Terms and conditions'],26,849,600,1,8)
 }
 pages.push(stream+'Q\n')
 const name=kind+'1.pdf'
 if(!sources.has(name))sources.set(name,readFileSync(new URL('./'+name,import.meta.url)))
 const out=Buffer.from(sources.get(name))
 pages.forEach((s,i)=>{
  const pos=out.indexOf('%VANOOO'+i)
  if(pos<0||s.length>99999)throw Error('layout')
  out.write(s,pos,'ascii')
 })
 return out
}
