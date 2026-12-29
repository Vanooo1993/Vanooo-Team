import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {triage} from './src/customer-intent.js'
const panel=readFileSync('src/panel.html','utf8')
const text=panel.slice(panel.indexOf('const promoChannels='),panel.indexOf('function setupCampaign('))
const {promoChannels,campaignLinks,campaignHint}=Function(text+';return {promoChannels,campaignLinks,campaignHint}')()
test('all 32 destination variants match service and channel, no outbound request',()=>{
 assert.equal(promoChannels.length,8)
 for(const name of promoChannels)for(const service of ['house','piano']){
  const {form,chat}=campaignLinks(name,service,'norwich_local')
  const u=new URL(form),c=new URL(chat)
  assert.equal(u.origin,'https://vanooo.co.uk')
  assert.equal(u.pathname,'/'+service+'-removals-norwich')
  assert.equal(u.hash,'#vn-estimate')
  assert.equal(u.searchParams.get('utm_source'),name.toLowerCase())
  assert.equal(u.searchParams.get('utm_campaign'),'norwich_local')
  assert.equal(c.origin,'https://wa.me')
  const body=c.searchParams.get('text')
  assert.equal(triage(body),'Enquiry')
  assert.equal(campaignHint([{body}]),name+' · '+service+' · norwich_local')
 }
})
test('website messages, latest match, partial text and false attribution',()=>{
 const entry={body:'Hi Vanooo, could I get a quote for a house removal? (Website · House removal)'}
 const ad={body:"Hi Vanooo, I've submitted a quote request. My reference is VN-EXAMPLE. (Google Ads · Piano removal)"}
 assert.equal(campaignHint([entry]),'Website · house')
 assert.equal(campaignHint([entry,ad,{body:'ok'}]),'Google Ads · piano')
 for(const body of ['Hi, Google Ads','(Website · House removal)','Instagram','wrong number','Hi Vanooo, I found you on Fraud and would like a house removal quote. (spring)'])assert.equal(campaignHint([{body}]),'')
 assert.equal(campaignHint(),'')
})
test('only known public destinations and short campaign keys are accepted',()=>{
 for(const bad of ['','a@b.com','+440000000000','post_1234567','<b>','a'.repeat(46)])assert.equal(campaignLinks('Facebook','house',bad),null)
 assert.equal(campaignLinks('Other','piano','test'),null)
 assert.equal(campaignLinks('Leaflet','other','test'),null)
 assert.doesNotMatch(panel.slice(panel.indexOf('const promoChannels='),panel.indexOf('// Only projections.')),/fetch\(|window\.open|sendBeacon|localStorage|innerHTML/)
})
