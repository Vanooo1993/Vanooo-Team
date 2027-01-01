import test from 'node:test'
import assert from 'node:assert/strict'
import {replyLanguage,localiseReply} from './src/reply-language.js'
import {practice} from './src/practice.js'
import {Readable} from 'node:stream'
test('Language follows meaningful text, preserving prior language for content-free messages',()=>{
 assert.equal(replyLanguage('بدي نقل عفش',[]),'ar')
 assert.equal(replyLanguage('I need a move',[{body:'بدي نقل'}]),'en')
 assert.equal(replyLanguage('YES',[],undefined,'ar'),'ar')
 assert.equal(replyLanguage('NR1 1AA',[],undefined,'fr'),'fr')
 assert.equal(replyLanguage('نعم',[]),'ar')
 assert.equal(replyLanguage('Bonjour, je voudrais un devis',[],'fr'),'fr')
})
test('Automatic translation preserves quote literals, numerical facts and postcodes',async()=>{
 const original='Your Standard quote is £500 for 1 sofa to NR1 1AA. Reply YES.'
 const output='عرض Standard بقيمة £500 لنقل 1 كنبة إلى NR1 1AA. أرسل YES.'
 const provider=async(c,p)=>{
  assert.equal(JSON.parse(p.input).language,'ar')
  assert.equal(JSON.parse(p.input).reply,original)
  return {text:JSON.stringify({reply:output})}
 }
 assert.equal(await localiseReply({},original,'ar',provider),output)
 assert.equal(await localiseReply({},original,'en',()=>assert.fail()),original)
 await assert.rejects(localiseReply({},original,'ar',async()=>({text:JSON.stringify({reply:output.replace('500','600')})})),/translation needs review/)
 await assert.rejects(localiseReply({},original,'ar',async()=>({text:JSON.stringify({reply:output.replace('YES','نعم')})})),/translation needs review/)
})

test('AI Test verifies the selected language on native and automatic replies',async()=>{
 const languages=[]
 const api=practice({practiceAI:async ctx=>({record:{},replyLanguage:'fr',reply:ctx.incoming.body==='YES'?'The price is £500.':'Quel jour souhaitez-vous déménager ?',review:ctx.incoming.body==='YES'}),practiceTranslate:async(c,text,language)=>{
   languages.push(language)
   assert.equal(language,'fr')
   return text.startsWith('Quel')?text:'Notre équipe doit vérifier cela.'
 }},()=>({op:'staff',admin:false}),null)
 const send=body=>api(Readable.from([body]),'/control/test/send','demo',(status,data)=>({status,data}),{reserveTest:()=>true})
 const first=await send('Bonjour, je souhaite déménager.')
 assert.equal(first.data.messages.at(-1).sent,'Quel jour souhaitez-vous déménager ?')
 const second=await send('YES')
 // The neutral English confirmation must not switch the French conversation.
 assert.equal(second.status,200)
 assert.equal(second.data.messages.at(-1).sent,'Notre équipe doit vérifier cela.')
 assert.deepEqual(languages,['fr','fr'])
})
