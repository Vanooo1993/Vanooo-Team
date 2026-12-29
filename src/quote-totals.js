// Standard is a decimal pound string. Apply 80% to the whole edited
// amount in integer pence. The panel uses this same function.
export function affordableTotal(standard){
 if(typeof standard!=='string'||!/^\d{1,6}(?:\.\d{1,2})?$/.test(standard))return ''
 const [pounds,fraction='']=standard.split('.')
 const pence=Number(pounds)*100+Number(fraction.padEnd(2,'0'))
 return pence>0?(Math.round(pence*4/5)/100).toFixed(2):''
}
export function completeMileage(p,miles){
 if(miles===undefined)return
 if(p.journey?.totalMiles>0||typeof miles!=='string'||!/^\d{1,4}(?:\.\d{1,2})?$/.test(miles)||
   !(Number(miles)>0)||Number(miles)<Number(p.m)+(p.journey?.toPickupMiles||0)+(p.journey?.toBaseMiles||0)-1e-8)
  throw Error('Check the total road miles including both home legs.')
 p.journey={...p.journey,totalMiles:Number(miles)}
}
