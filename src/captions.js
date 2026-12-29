// Read only the customer-facing fenced text in the approved sending section.
function template(section,heading){
 const parts=section.split('### '+heading+'\n')
 if(parts.length!==2)throw Error('template heading')
 const blocks=[...parts[1].split('\n### ')[0].matchAll(/^`{3}(?:txt|text|plain text)? *\n([\s\S]*?)^`{3} *$/gm)]
 if(blocks.length!==1)throw Error('template block')
 return blocks[0][1].trim().split(/\n+/).map(x=>x.trim())
}
export function quotationCaptions(guide,move,sender,contact){
 const section=guide.split('## 4. Send approved quotations\n')[1]?.split('\n## ')[0]
 if(!section)throw Error('guide')
 const base=template(section,'Standard message for a bedroom-based initial estimate')
 const item=template(section,'Standard message for an itemised private estimate')
 const affordable=template(section,'Affordable message for every Affordable quotation')
 if(base.length!==6||item.length!==1||affordable.length!==3||
  !affordable[1].includes('does not include furniture protection')||
  !affordable[1].includes('due to the absence of protective wrapping would not be covered by our insurance.')||
  !affordable[2].includes('which option suits you best'))throw Error('notice')
 const name=/^\p{L}[\p{L} ’'-]{0,48}$/u.test(contact||'')?contact:'there'
 const greeting=base[0].replace('[Name]',name).replace('[Your Name]',sender)
 const sign=base[5].replace(/^Name\//,sender+'/')
 // Engine PDFs are estimates without a printed reference. Never infer a
 // bedroom count from the number of beds or request an inventory twice.
 const bedrooms=/^(?:standard contents of (?:a )?)?([1-9])[- ]bedroom (?:house|home)(?: contents)?\.?$/i.exec(move.inventory.trim())
 const body=bedrooms?[base[1].replace(' (Ref: [00])','').replace('[ ]-bedroom',bedrooms[1]+'-bedroom'),base[2]]:item
 const result=[[greeting,...body,base[3],base[4]+'\n'+sign].join('\n\n'),affordable.join('\n\n')]
 if(!greeting.startsWith('Hi '+name+',')||!greeting.includes(sender)||!sign.startsWith(sender+'/')||
  result.some(s=>!s||s.length>1024||/[\[\]{}<>£@]|https?:|www\.|\d{7}|anyvan|sort code|account number|satisfaction guarantee/i.test(s)))throw Error('invalid caption')
 return result
}
