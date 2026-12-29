import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const panel=readFileSync('src/panel.html','utf8')
const calc=Function(panel.slice(panel.indexOf('function jobProjection'),panel.indexOf('let jobSetup='))+';return jobProjection')()
const job={hours:4,miles:80,workers:2,other:6,fuel:0.5,wage:8,amount:190,fee:0}
test('whole journey includes mileage, paid workers and direct costs exactly once',()=>{
 assert.deepEqual(calc(job,[20]),{road:40,labour:64,cost:110,floors:[{price:190,rate:20}],net:190,profit:80,perHour:20,meets:true})
})
test('extra load shows three thresholds and no fabricated payout',()=>{
 const r=calc({...job,hours:2,miles:20,other:0,amount:null},[10,15,20])
 assert.deepEqual(r.floors.map(x=>x.price),[62,72,82])
 assert.ok(!('profit' in r))
})
test('minimum gross bid clears fee and threshold, one penny below misses',()=>{
 for(const fee of [0,2.35,10,15,17.99,20,37.5,99]){
  for(const hours of [0.01,0.4,1.75,2.05,6.61,12]){
   const x={...job,hours,fee,miles:1.37,other:0.51}
   const amount=calc(x,[20]).floors[0].price
   const a=calc({...x,amount},[20]),b=calc({...x,amount:Math.round(amount*100-1)/100},[20])
   assert.ok(a.meets&&a.perHour>=20)
   assert.ok(!b.meets&&b.perHour<20)
  }
 }
})
test('invalid operating estimates fail closed and zero payout remains a loss',()=>{
 for(const bad of [{miles:-1},{fuel:NaN},{hours:0},{workers:1.5},{fee:100},{amount:Infinity}])assert.equal(calc({...job,...bad},[20]),null)
 assert.equal(calc({...job,amount:0},[20]).profit,-110)
})
test('only the admin response includes rates, and calculator cannot submit',()=>{
 const server=readFileSync('src/control.js','utf8')
 assert.match(server,/const jobRates=viewer\?\.admin\?\{[^\n]+\}:undefined/)
 const block=panel.slice(panel.indexOf('function jobProjection'),panel.indexOf('function inboxRank'))
 assert.doesNotMatch(block,/fetch\(|sendBeacon|localStorage|sessionStorage|window\.open/)
 assert.match(block,/onsubmit=e=>e.preventDefault\(\)/)
 assert.match(panel,/showJobTool\(null,true\)\s+data=null/)
})
