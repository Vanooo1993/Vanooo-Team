import {version} from './version.mjs'
import {stage} from './release.mjs'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'

// Avoid logging private paths, database contents or rendered configuration.
async function start(){
 process.env.TEAM_SOURCE_ID=version()
 const release=stage(process.env)
 console.log('Team Git release: storage and assets verified')
 await import(pathToFileURL(join(release,'server.js')).href)
}
start().catch(()=>{
 console.error('Team startup failed. Check private storage, configuration and release before retrying.')
 process.exit(1)
})
