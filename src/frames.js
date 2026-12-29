// Decode only in a disposable WASM filesystem. No host paths or network protocols in the input.
import {workerData,parentPort} from 'node:worker_threads'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
const require=createRequire(import.meta.url)
globalThis.self={location:{href:'file:///media'}}
const f=await require(workerData.core)({wasmBinary:readFileSync(workerData.wasm)})
f.FS.writeFile('clip.mp4',workerData.bytes)
const input=['-protocol_whitelist','file','-f','mov','-threads','1','-max_pixels','9000000','-i','clip.mp4']
let seconds=0
f.setLogger(({message})=>{
 const m=message.match(/Duration: (\d+):(\d+):([\d.]+)/)
 if(m)seconds=3600*Number(m[1])+60*Number(m[2])+Number(m[3])
})
f.exec(...input,'-frames:v','1','-an','-f','null','-')
if(!seconds||seconds>120)throw Error()
f.reset()
const frames=[]
// Cover the end of the walkthrough too. Cap decoding time and model input.
const samples=Math.min(10,Math.max(5,Math.ceil(seconds/10)))
for(let i=0;i<samples;i++){
 const result=f.exec(...input.slice(0,-2),'-ss',String(Math.max(0,seconds-Math.min(.4,seconds*.08))*i/(samples-1)),'-i','clip.mp4','-an','-frames:v','1','-vf','scale=768:768:force_original_aspect_ratio=decrease','frame'+i+'.jpg')
 if(!result&&f.FS.analyzePath('frame'+i+'.jpg').exists)frames.push(f.FS.readFile('frame'+i+'.jpg'))
 f.reset()
}
parentPort.postMessage(frames)
