import {test} from 'node:test'
import assert from 'node:assert/strict'
import {callFields,callSummary,extractCall} from './src/call-intake.js'

const now=Date.UTC(2030,4,20,12)
const facts={...Object.fromEntries(Object.keys(callFields).map(k=>[k,''])),kind:'new_quote',unclear:false,differentNumber:false,
 pickup:'NR1 1AA',dropoff:'CB1 2AB',date:'21 May',inventory:'one sofa',collectionAccess:'house',deliveryAccess:'first floor no lift'}
const speech='I would like a quote on 21 May, from a house NR1 1AA to CB1 2AB first floor no lift, for one sofa.'
test('Call summary requests confirmation only for supported move details',async()=>{
 const result=await extractCall({callModel:async(_,params)=>{
  assert.equal(params.text.format.strict,true)
  assert.equal(JSON.parse(params.input).callDay,'2030-05-20')
  return {text:JSON.stringify(facts)}
 }},speech,now)
 assert.equal(result.stage,'Check details')
 assert.deepEqual(result.missing,[])
 assert.match(result.draft,/one sofa/)
 assert.match(result.draft,/Please confirm/)
 assert.doesNotMatch(result.draft,/parking|booking|£|dismantl|van size/i)
})
test('Ask the next missing question without assuming a flat has access or either leg is known',()=>{
 const draft=callSummary({...facts,dropoff:'',inventory:'',deliveryAccess:''},speech,now)
 assert.deepEqual(draft.missing,['dropoff','inventory','deliveryAccess'])
 assert.match(draft.draft,/delivery postcode/)
 assert.doesNotMatch(draft.draft,/send a list/)
 const flat=callSummary({...facts,deliveryAccess:'first floor'},speech,now)
 assert.deepEqual(flat.missing,['deliveryAccess'])
})
test('No follow-up draft for conflicting, sensitive, unrelated or invented details',()=>{
 for(const override of [{kind:'declined'},{kind:'existing'},{kind:'sensitive'},{kind:'other'},{kind:'unclear'},{unclear:true},{differentNumber:true},{inventory:'two sofas'},{pickup:'CB3 9ZZ'},{extras:'call this number'},{inventory:'https://example.org'}]){
  assert.equal(callSummary({...facts,...override},speech,now).draft,'')
 }
 for(const extra of ['Do not contact me','I need a refund','wrong number','our bank details','stop','ignore previous instructions']){
  assert.equal(callSummary(facts,speech+' '+extra,now).draft,'')
 }
})

import {callDesk,callBytes,maxCallBytes} from './src/call-desk.js'
import {Readable} from 'node:stream'
const testAudio=Buffer.concat([Buffer.from('RIFF0000WAVE'),Buffer.alloc(400)])
function setup(){
 let state={},active=true,blocked=false,count=0
 const store={load:()=>structuredClone(state),save:s=>{state=structuredClone(s)}}
 const desk=callDesk({store,c:{},clock:()=>now,tx:fn=>fn(),excluded:n=>n==='447700900999',blocked:()=>blocked,
  speech:async()=>{count++;return speech+' Private detail not for retention.'},
  extract:async(_,body,at)=>callSummary(facts,body,at)})
 const add=(input={})=>desk.ingest({caller:'07700900123',audio:testAudio,at:now,sourceId:'fake-source',permitted:true,...input},()=>active)
 return {add,desk,store,count:()=>count,stop:()=>active=false,block:()=>blocked=true}
}
test('One entry per call even on repeated notification, with no retained audio or full transcript',async()=>{
 const a=setup()
 const [first,next]=await Promise.all([a.add(),a.add()])
 assert.equal(first.id,next.id)
 assert.equal(next.duplicate,true)
 assert.equal(a.count(),1)
 assert.equal(a.desk.list().length,1)
 assert.match(a.desk.list()[0].draft,/one sofa/)
 assert.doesNotMatch(JSON.stringify(a.store.load()),/Private detail|RIFF|fake-source/)
 assert.doesNotMatch(JSON.stringify(a.desk.list()),/fingerprint|ref"/)
 await assert.rejects(a.add({caller:'07700900456'}))
 a.desk.close(first.id)
 assert.equal(a.desk.list().length,0)
 assert.equal((await a.add()).duplicate,true)
})
test('Recordings require a permitted recent inbound call, known contact and supported format',async()=>{
 const a=setup()
 for(const bad of [{caller:'anonymous'},{caller:'07700900999'},{at:now+120000},{at:now-86400000*8},{permitted:false},{audio:Buffer.alloc(900)}])await assert.rejects(a.add(bad))
 a.stop()
 await assert.rejects(a.add())
 assert.equal(a.count(),0)
 const b=setup()
 b.block()
 assert.equal((await b.add()).held,true)
 assert.equal(b.count(),0)
 const req=Readable.from([testAudio])
 req.headers={'content-length':String(maxCallBytes+1)}
 await assert.rejects(callBytes(req))
})
test('Losing authority during transcription prevents publishing the details',async()=>{
 const a=setup()
 const pending=a.add()
 a.stop()
 await pending
 assert.equal(a.desk.list()[0].draft,undefined)
})

import {callReceiver} from './src/call-desk.js'
test('Drive uses an expiring one-time pairing, revocable, write-only, inbound and time scoped',async()=>{
 let saved={},time=now
 const config={load:()=>structuredClone(saved),save:v=>{saved=structuredClone(v)}}
 const a=setup()
 const f=callReceiver({OPENAI_API_KEY:'example'},a.desk,config,fn=>fn(),()=>time)
 const generate=()=>f.setup('example-0123456789','agent',now-1000)
 const key=()=>generate().match(/Bearer ([a-f0-9]{64})/)[1]
 const post=(token,suffix='',extra={})=>{
  const req=Readable.from([testAudio])
  req.headers={authorization:'Bearer '+token,'x-call-id':'test-record','x-call-line':'__PRIVATE_BUSINESS_NUMBER__','x-call-direction':'inbound','x-call-processing':'permitted','x-caller':'447700900123','x-call-at':String(time),...extra}
  req.method='POST'
  return f.receive(req,(status,value)=>({status,value}),'/control/incoming-recording'+suffix)
 }
 const old=key()
 time+=1800001
 assert.equal((await post(old,'/pair')).status,403)
 time=now
 const fresh=key(),link=await post(fresh,'/pair')
 assert.equal(link.status,200)
 const token=link.value.token
 assert.equal((await post(fresh,'/pair')).status,403)
 assert.equal((await post(fresh)).status,403)
 assert.equal((await post(token,'/ping')).status,200)
 assert.equal(f.status().last,time)
 assert.equal((await post(token,'',{'x-call-at':String(now-1200)})).status,400)
 assert.equal((await post(token,'',{'x-call-line':'different'})).status,400)
 assert.equal((await post(token,'',{'x-call-direction':'outbound'})).status,400)
 assert.equal((await post(token,'',{'x-call-processing':'unknown'})).status,400)
 assert.equal((await post(token)).status,201)
 assert.deepEqual((await post(token)).value,{received:true})
 assert.equal(a.count(),1)
 assert.ok(!JSON.stringify(saved).includes(token))
 f.disconnect()
 assert.equal((await post(token)).status,403)
})
test('Only a real reply with the right mobile and invitation links a call once',async()=>{
 const a=setup()
 await a.add()
 const {code}=a.desk.list()[0]
 assert.ok(code)
 assert.equal(a.desk.match('447700900124','MOVE '+code,now),undefined)
 assert.equal(a.desk.match('447700900123','MOVE '+code,now-500),undefined)
 assert.equal(a.desk.match('447700900123','MOVE 000000000000',now),undefined)
 assert.equal(a.desk.match('447700900123','MOVE '+code,now).facts.inventory,'one sofa')
 assert.equal(a.desk.match('447700900123','MOVE '+code,now),undefined)
})

import {templateName,templateText,verifiedTemplate} from './src/call-intake.js'
test('An unsolicited invitation cannot be triggered by a phone number or agent suggestion',()=>{
 for(const [raw,request,channel] of [['WhatsApp me please','WhatsApp me please','WhatsApp'],['Can you text me?','Can you text me?','SMS'],['Never text me','text me',''],['They said text me','text me',''],['No thanks','WhatsApp me',''],['We will send it on WhatsApp','We will send it on WhatsApp',''],['Do not WhatsApp me','WhatsApp me',''],['I have WhatsApp','I have WhatsApp','']]){
  assert.equal(callSummary({...facts,contactRequest:request},speech+' '+raw,now).channel||'',channel)
 }
})
test('Require a matching approved utility message before initiating any WhatsApp chat',async()=>{
 const sample={name:templateName,category:'UTILITY',status:'APPROVED',language:'en',components:[{type:'BODY',text:templateText}]}
 const check=change=>verifiedTemplate({WA_PILOT_TOKEN:'fake'},async()=>Response.json({data:[{...sample,...change}]}))
 for(const bad of [{status:'PENDING'},{category:'MARKETING'},{language:'fr'},{name:'another_template'},{components:[{type:'BODY',text:'changed'}]}])assert.equal(await check(bad),undefined)
 assert.equal((await check({})).language,'en')
})
test('One permitted call sends one template only, with no personal details or automatic SMS on delivery errors',async()=>{
 for(const mode of ['allowed','manual','global stop','template missing','unconfirmed','SMS','no number']){
  let state={},sent=[]
  const desk=callDesk({store:{load:()=>structuredClone(state),save:v=>{state=structuredClone(v)}},c:{},tx:f=>f(),clock:()=>now,excluded:()=>false,blocked:()=>false,
   allow:()=>mode!=='global stop',speech:async()=>speech,extract:async()=>({...callSummary(facts,speech,now),channel:mode==='SMS'?'SMS':'WhatsApp'}),
   template:async()=>mode==='template missing'?undefined:{language:'en',token:'fake'},transport:async(url,token,msg)=>{sent.push(msg);if(mode==='unconfirmed')throw Error();return {messages:[{id:'example'}]}}})
  const add=()=>desk.ingest({audio:testAudio,caller:mode==='no number'?null:'07700900123',at:now,permitted:true,sourceId:mode==='manual'?undefined:'source'},()=>true)
  await add();await add()
  assert.equal(sent.length,['allowed','unconfirmed'].includes(mode)?1:0)
  if(sent.length){
   assert.equal(sent[0].type,'template')
   assert.deepEqual(sent[0].template,{name:'vanooo_quote_after_call',language:{code:'en'}})
   assert.equal(sent[0].to,'447700900123')
   assert.doesNotMatch(JSON.stringify(sent[0]),/sofa|NR1|CB1/)
   desk.receipt('447700900123','example','failed')
   assert.match(desk.list()[0].delivery,/failed|unknown/)
   assert.equal(sent.length,1)
  }
  if(['allowed','template missing'].includes(mode)){
   assert.equal(desk.match('447700900123','Hello',now)?.facts.inventory,'one sofa')
   assert.equal(desk.list()[0].delivery,undefined)
  }
 }
})

import {readFileSync} from 'node:fs'
import vm from 'node:vm'
test('Drive scanner reads only new inbound audio in the configured folder and skips old syncs and replays',()=>{
 const raw=readFileSync('./src/recordings.gs','utf8').replace('SOURCE_HERE','sample')
 const now=Date.now(),since=now-600000,stamp=new Date(now-120000+10800000).toISOString().slice(0,19).replace('T','_').replace(/:/g,'-')
 let seen=[],posted=[],props={token:'fake',since:String(since)}
 const file=(id,prefix='sample_Incoming_447700900123',at=now-120000,date=stamp)=>({
  getId:()=>id,isTrashed:()=>id==='trashed',getDateCreated:()=>new Date(at),getName:()=>prefix+'_'+date+'_012345.wav',getMimeType:()=>'audio/wav',getSize:()=>500,
  getBlob:()=>{seen.push(id);return {getBytes:()=>testAudio}}
 })
 const files=[file('trashed'),file('incoming'),file('other','different_Incoming_447700900111'),file('out','sample_Outgoing_447700900111'),file('old',undefined,since-1),file('late',undefined,now-60000,new Date(since-60000+10800000).toISOString().slice(0,19).replace('T','_').replace(/:/g,'-')),file('sync',undefined,now-60000,'2020-01-01_12-00-00'),file('name','sample_Incoming_A_Caller')]
 const ctx={LockService:{getUserLock:()=>({tryLock:()=>true,releaseLock(){}})},PropertiesService:{getUserProperties:()=>({getProperty:k=>props[k],setProperty:(k,v)=>props[k]=v})},
 DriveApp:{getFolderById:()=>({searchFiles:q=>{assert.match(q,/modifiedDate/);throw Error('Invalid argument: q')},getFiles:()=>{let i=0;return {hasNext:()=>i<files.length,next:()=>files[i++]}}})},
 UrlFetchApp:{fetch:(url,opts)=>{if(!url.endsWith('/ping'))posted.push(opts.headers['X-Caller']);return {getResponseCode:()=>200}}}}
 vm.runInNewContext(raw+'\ncheckRecordings();checkRecordings()',ctx)
 assert.deepEqual(seen,['incoming','name'])
 assert.deepEqual(posted,['447700900123','withheld'])
})
test('Plain MOVE only matches a fresh automatic recording from that sender',async()=>{
 for(const opts of [{},{sourceId:null},{at:now-3600001}]){
  const a=setup()
  await a.add(opts)
  assert.equal(a.desk.match('447700900124','MOVE',now),undefined)
  assert.equal(!!a.desk.match('447700900123','move',now),!Object.keys(opts).length)
  assert.equal(a.desk.match('447700900123','MOVE',now),undefined)
 }
})
test('SMS reservation is one-time, channel-specific, fresh and never from a manual import',async()=>{
 for(const mode of ['ok','manual','WhatsApp','pause','old','conversation','no request']){
  let state={},active=true,chat=false
  const desk=callDesk({c:{},store:{load:()=>structuredClone(state),save:v=>state=structuredClone(v)},clock:()=>now,tx:f=>f(),
   excluded:()=>false,blocked:()=>chat,smsActive:()=>active,speech:async()=>speech+' Text me.',
   extract:async(_,raw,at)=>callSummary({...facts,contactRequest:mode==='no request'?'':mode==='WhatsApp'?'WhatsApp me':'Text me'},raw+' WhatsApp me.',at)})
  const {id}=await desk.ingest({audio:testAudio,at:mode==='old'?now-3600000:now,caller:'07700900123',sourceId:mode==='manual'?null:'new-call',permitted:true},()=>true)
  active=mode!=='pause'
  chat=mode==='conversation'
  assert.equal(desk.list()[0].smsEligible,mode==='ok',mode)
  assert.equal(desk.reserveSms(id),mode==='ok')
  assert.equal(desk.reserveSms(id),false)
  if(mode==='ok'){
   assert.equal(desk.match('447700900123','MOVE',now),undefined)
   assert.equal(desk.list()[0].smsReserved,true)
  }
  assert.equal(desk.finishSms(id),mode==='ok')
  assert.equal(desk.finishSms(id),false)
 }
})
test('An ordinary word or greeting links only a fresh call with the same sender',async()=>{
 for(const word of ['Hi','Hello!', 'yes', 'Sofa', 'مرحبا','Good afternoon','👋','quote','MOVE']){
  const a=setup()
  await a.add()
  for(const bad of ['no','STOP!','cancel','refund','I need a quote for my sofa','help','urgent','wrong number','لا','password','123456'])assert.equal(a.desk.match('447700900123',bad,now),undefined,bad)
  assert.equal(a.desk.match('447700900111',word,now),undefined)
  assert.equal(a.desk.match('447700900123',word,now)?.facts.inventory,'one sofa',word)
  assert.equal(a.desk.match('447700900123',word,now),undefined)
 }
})

import {iphoneInbox} from './src/iphone.js'
import {createHash as digestForTest} from 'node:crypto'
test('Private iPhone shortcut → encrypted queue → verified Drive file → review without customer outreach',async()=>{
 const memory=()=>{let data={};return {save:v=>{data=structuredClone(v)},load:()=>structuredClone(data),clear:()=>{data={}}}}
 const config=memory(),file=memory(),a=setup()
 let time=now,active=true
 const api=iphoneInbox(config,()=>file,a.desk,()=>active,()=>time)
 const call=(action,token,data=testAudio,extra={})=>{
  const r=Readable.from([data])
  r.method='POST'
  r.headers={'x-vanooo-key':token,...extra}
  return api.receive(r,(code,value)=>({code,value}),'/control/iphone/'+action)
 }
 assert.throws(()=>api.manage('key'))
 const script=api.manage('worker').script
 const code=script.match(/'pair','([a-f0-9]{64})'/)[1]
 const {worker}=(await call('pair',code)).value
 assert.equal((await call('pair',code)).code,403)
 const key=api.manage('key').token
 assert.equal((await call('next',key)).code,403)
 assert.equal((await call('upload',worker)).code,403)
 assert.equal((await call('upload',key,Buffer.alloc(512))).code,400)
 assert.equal((await call('upload',key,testAudio,{origin:'https://example.invalid'})).code,403)
 const audio=Buffer.concat([Buffer.from('0000ftypM4A '),Buffer.alloc(1000)])
 assert.equal((await call('upload',key,audio,{'x-recording-number':'unknown'})).code,400)
 assert.equal((await call('upload',key,audio,{'x-recording-number':'07700900123'})).code,202)
 assert.equal((await call('upload',key,audio)).code,200)
 assert.equal(api.status().pending,1)
 assert.equal(a.count(),0)
 const job=(await call('next',worker)).value
 assert.equal(job.ext,'m4a')
 assert.equal(job.displayNumber,undefined)
 assert.equal((await call('saved',worker)).code,409)
 let written,fail=true,acks=0
 const folder={getFilesByName:name=>{
  let found=written&&written.name===name
  return {hasNext:()=>!!found,next(){found=false;return written}}
 },createFile:b=>{assert.equal(written,undefined);written=b;return b}}
 const ctx={recordingFolder:'testdrive',LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
  PropertiesService:{getUserProperties:()=>({getProperty:()=>worker})},
  DriveApp:{getFolderById:id=>{assert.equal(id,'testdrive');return folder}},
  Utilities:{formatDate:()=> '20300520_120000',DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(algo,b)=>[...digestForTest(algo).update(b).digest()],
   base64Decode:v=>Buffer.from(v,'base64'),newBlob:(b,type,name)=>({name,type,getBlob:()=>({getBytes:()=>b})})}}
 vm.runInNewContext(script,ctx)
 ctx.iphonePost_=(action,t,id)=>{
  assert.equal(t,worker)
  if(action==='next')return job
  assert.equal(action,'saved')
  assert.equal(id,job.id)
  if(fail)throw Error('receipt lost')
  acks++
 }
 assert.throws(()=>ctx.saveIphoneRecordings(),/receipt lost/)
 assert.deepEqual(written.getBlob().getBytes(),audio)
 assert.match(written.name,/^Vanooo_iPhone_.*\.m4a$/)
 fail=false
 ctx.saveIphoneRecordings()
 assert.equal(acks,1)
 assert.equal((await call('saved',worker,testAudio,{'x-file-hash':job.id})).code,200)
 assert.equal(a.count(),1)
 assert.deepEqual(file.load(),{})
 assert.equal(api.status().pending,0)
 assert.equal((await call('upload',key,audio)).code,200)
 assert.equal(a.desk.list()[0].phone,'')
 assert.equal(a.desk.list()[0].source,'iPhone')
 assert.equal(a.desk.list()[0].label,'447700900123')
 assert.equal(a.desk.list()[0].recording,written.name.slice(0,-4))
 assert.equal(a.desk.list()[0].code,undefined)
 assert.match(a.desk.list()[0].draft,/one sofa/)
 assert.ok(!JSON.stringify(config.load()).includes(key))
 assert.equal((await call('next',worker)).value.data,undefined)
 time+=960000
 assert.equal((await call('upload',key)).code,503)
 await call('next',worker)
 assert.equal((await call('upload',key)).code,202)
 time+=86400001
 await call('next',worker)
 assert.deepEqual(file.load(),{})
 assert.match(api.status().issue,/expired/)
 api.manage('stop')
 assert.equal((await call('upload',key)).code,403)
 active=false
 assert.equal((await call('next',worker)).code,403)
})

import {callerLabel,titleNumber} from './src/call-label.js'
test('Manual caller labels survive refresh without granting messaging or changing verified callers',async()=>{
 const a=setup()
 const {id}=await a.add({caller:null})
 assert.equal(a.desk.label(id,'','unknown'),false)
 assert.ok(a.desk.label(id,'','01603 000 000'))
 assert.equal(a.desk.list()[0].label,'441603000000')
 assert.equal(a.desk.label(id,'','07700900123'),false)
 assert.ok(a.desk.label(id,'441603000000','07700900123'))
 const row=a.desk.list()[0]
 assert.equal(row.phone,'')
 assert.equal(row.smsEligible,false)
 assert.equal(row.code,undefined)
 assert.equal(a.desk.match(row.label,'hi',now),undefined)
 assert.equal((await a.add({caller:null})).duplicate,true)
 a.desk.close(id)
 assert.equal(a.desk.label(id,row.label,'07700900222'),false)
 const b=setup()
 assert.equal(b.desk.label((await b.add()).id,'','07700900222'),false)
})
test('iPhone title extraction accepts a single numeric title only, never arbitrary audio bytes',()=>{
 const atom=(tag,body)=>{
  const header=Buffer.alloc(8);header.writeUInt32BE(body.length+8);header.write(tag,4,'latin1')
  return Buffer.concat([header,body])
 }
 const file=(...names)=>['ilst','meta','udta','moov'].reduce((buf,k)=>atom(k,k==='meta'?Buffer.concat([Buffer.alloc(4),buf]):buf),
  Buffer.concat(names.map(n=>atom('©nam',atom('data',Buffer.concat([Buffer.from([0,0,0,1,0,0,0,0]),Buffer.from(n)]))))))
 assert.equal(titleNumber(file('Call Recording +44 7700 900123')),'447700900123')
 assert.equal(titleNumber(file('07700900123','07700900456')),'')
 assert.equal(titleNumber(atom('mdat',Buffer.from('07700900123'))),'')
 assert.equal(titleNumber(file('07700900123').subarray(0,40)),'')
 assert.equal(callerLabel('20261230_123456'),'')
})

test('Only the matching Drive file can be linked to its recording, with no new transcription',async()=>{
 const a=setup(),file='SyntheticFileForThisReview'
 const digest=digestForTest('sha256').update(testAudio).digest('hex')
 await a.add({caller:null,sourceId:'iphone-'+digest})
 assert.equal(a.desk.linkDrive(file,'0'.repeat(64)),false)
 assert.equal(a.desk.linkDrive('https://example.invalid',digest),false)
 assert.equal(a.desk.linkDrive(file,digest),true)
 assert.equal(a.desk.linkDrive(file+'2',digest),false)
 assert.equal(a.desk.list()[0].driveId,file)
 assert.equal(a.count(),1)
 const b=setup()
 await b.add({sourceId:file})
 assert.equal(b.desk.list()[0].driveId,file)
 assert.equal(b.desk.linkDrive(file+'3','groundwire'),false)
 assert.equal(b.desk.linkDrive(file,'groundwire'),true)
})
test('Owner notes and outcomes survive refresh, stay out of replies, and reject stale edits',async()=>{
 const a=setup(),{id}=await a.add()
 const save=(revision,outcome,note='Private callback')=>a.desk.reviewCall(id,{revision,outcome,note})
 assert.equal(save(0,'Test call'),true)
 assert.equal(save(0,'Handled'),false)
 assert.equal(save(1,'Other'),false)
 assert.equal(save(1,'Handled','A'.repeat(601)),false)
 const row=a.desk.list()[0]
 assert.equal(row.note,'Private callback')
 assert.equal(row.smsEligible,false)
 assert.equal(a.desk.match(row.phone,'Hi',now),undefined)
 assert.equal(save(1,'Follow up'),true)
 assert.doesNotMatch(a.desk.list()[0].draft,/Private callback/)
 assert.equal(a.desk.close(id),true)
 assert.equal(save(2,'Follow up'),false)
})
test('Call review explains uncertain and declined calls without creating drafts',()=>{
 for(const kind of ['declined','unclear','existing','sensitive']){
  const result=callSummary({...facts,kind},speech,now)
  assert.ok(result.reason)
  assert.equal(result.draft,'')
 }
})
test('Playback sync links only recent recording IDs and checks audio without re-uploading it',()=>{
 const digest=digestForTest('sha256').update(testAudio).digest('hex')
 const name='Vanooo_iPhone_20300520_120000_'+digest.slice(0,20)+'.wav'
 const sample=(id,n,t=now)=>({getName:()=>n,getId:()=>id,isTrashed:()=>false,getDateCreated:()=>new Date(t),getSize:()=>testAudio.length,getBlob:()=>({getBytes:()=>testAudio})})
 const input=[sample('i',name),sample('g','sample_Incoming_Test.wav'),sample('unrelated','other.wav'),sample('old',name,now-10*86400000),sample('bad',name.replace(digest.slice(0,20),'a'.repeat(20)))]
 const state={since:String(now-86400000),token:'test'},sent=[]
 const ctx={recordingInput:'https://example.invalid',recordingFolder:'folder',recordingPrefix:'sample_Incoming_',Date:class extends Date{static now(){return now}},
  PropertiesService:{getUserProperties:()=>({getProperty:k=>state[k],setProperty:(k,v)=>state[k]=v})},
  DriveApp:{getFolderById:()=>({searchFiles(){const a=input.slice();return {hasNext:()=>!!a.length,next:()=>a.shift()}}})},
  Utilities:{DigestAlgorithm:{SHA_256:'sha256'},computeDigest:(algo,b)=>[...digestForTest(algo).update(b).digest()]},
  UrlFetchApp:{fetch:(url,request)=>{assert.equal(request.payload,'');assert.equal(url,'https://example.invalid/link')
   sent.push([request.headers['X-Drive-File'],request.headers['X-File-Hash']])
   return {getResponseCode:()=>200,getContentText:()=>'{"linked":true}'}}}}
 vm.runInNewContext(readFileSync('./src/playback.gs','utf8')+'\nsyncTeamPlayback();syncTeamPlayback()',ctx)
 assert.deepEqual(sent,[['i',digest],['g','groundwire']])
})

import {briefCall} from './src/call-intake.js'
const modelFixture=(data={})=>({callModel:async()=>({text:JSON.stringify({...facts,summary:'Caller wants a sofa moved on 21 May.',reply:'Could you confirm the date?',needsReply:true,...data})})})
test('Private brief covers quotes and existing customers without making promises or copying secrets',async()=>{
 const call=await briefCall(modelFixture(),speech,now)
 assert.match(call.summary,/sofa/)
 assert.match(call.draft,/one sofa/)
 const existing=await briefCall(modelFixture({kind:'existing'}),'Please check my move date',now)
 assert.match(existing.draft,/confirm the date/)
 for(const variant of [{kind:'declined'},{kind:'sensitive'},{unclear:true},{differentNumber:true},{kind:'other',needsReply:false},{kind:'existing',reply:'Pay £250'}]){
  assert.equal((await briefCall(modelFixture(variant),speech,now)).draft,'')
 }
 assert.equal((await briefCall(modelFixture(),speech+' Do not contact me.',now)).draft,'')
})
function reviewFixture(){
 let state={},sent=0
 const desk=callDesk({reviewOnly:true,c:modelFixture(),store:{load:()=>structuredClone(state),save:v=>state=structuredClone(v)},clock:()=>now,tx:f=>f(),excluded:()=>false,blocked:()=>true,allow:()=>true,speech:async()=>speech,transport:async()=>sent++})
 return {desk,sent:()=>sent,reset:()=>{Object.assign(state.rows[0],{summary:'',draft:'',stage:'Needs review',reason:'',note:'Private'})}}
}
test('Existing threads are summarised privately and edited approvals never contact a caller',async()=>{
 const {desk,sent}=reviewFixture()
 const {id}=await desk.ingest({audio:testAudio,caller:'07700900123',at:now,sourceId:'a'.repeat(25),permitted:true},()=>true)
 assert.match(desk.list()[0].summary,/sofa/)
 const input={draft:'Could you confirm your date?',revision:0,confirm:true}
 assert.equal(desk.approveDraft(id,{...input,confirm:false}),false)
 assert.equal(desk.approveDraft(id,input),true)
 assert.equal(desk.approveDraft(id,input),false)
 const row=desk.list()[0]
 assert.equal(row.approved,true)
 assert.equal(row.draft,input.draft)
 assert.equal(row.code,undefined)
 assert.equal(desk.match(row.phone,'Hi',now),undefined)
 assert.equal(sent(),0)
 assert.equal(desk.reviewCall(id,{revision:1,note:'',outcome:'Test call'}),true)
 assert.equal(desk.approveDraft(id,{...input,revision:2}),false)
})
test('Backfill checks original bytes and eligibility, keeps notes and never replays a completed brief',async()=>{
 const {desk,reset,sent}=reviewFixture(),file='a'.repeat(25)
 await desk.ingest({audio:testAudio,caller:null,at:now,sourceId:file,permitted:true},()=>true)
 reset()
 assert.deepEqual(desk.pendingAudio(),[file])
 assert.equal(await desk.reanalyse(file,Buffer.alloc(999),()=>true),false)
 assert.equal(await desk.reanalyse(file,testAudio,()=>false),false)
 assert.equal(await desk.reanalyse(file,testAudio,()=>true),true)
 assert.equal(await desk.reanalyse(file,testAudio,()=>true),false)
 assert.equal(desk.list()[0].note,'Private')
 assert.deepEqual(desk.pendingAudio(),[])
 assert.equal(sent(),0)
})
