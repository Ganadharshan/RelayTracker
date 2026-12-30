// Run with jsdom and Patry's workbook. Simulate only the Chrome model and dialog.
const {JSDOM}=require('jsdom')
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const readline=require('node:readline')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const cwd=path.join(__dirname,'..'),read=name=>fs.readFileSync(path.join(cwd,'public',name),'utf8')
const file=fs.readFileSync(process.argv[2]).toString('base64')
const server=spawn(process.env.PYTHON||'python',['relay.py','--quiet'],{cwd})
const lines=readline.createInterface({input:server.stdout})
const pause=()=>new Promise(resolve=>setTimeout(resolve,10))
async function test(){
    const [first]=await once(lines,'line')
    const base=first.match(/http:\/\/127\.0\.0\.1:\d+\//)[0]
    const dom=new JSDOM(read('index.html'),{url:base,runScripts:'outside-only'})
    const w=dom.window,q=s=>w.document.querySelector(s)
    w.matchMedia=()=>({matches:false,addEventListener(){}})
    w.scrollTo=()=>{}
    w.isSecureContext=true
    w.fetch=(url,options)=>{
        assert.equal(url,'/api')
        const request=JSON.parse(options.body)
        if(request.op==='model'){
            assert.equal(request.config.provider,'nano')
            assert(!('key' in request.config))
        }
        return fetch(new URL(url,base),options)
    }
    const modal=q('#studio')
    modal.showModal=()=>{modal.open=true}
    modal.close=()=>{modal.open=false;modal.dispatchEvent(new w.Event('close'))}
    w.eval(q('head script').textContent+'\n'+read('dashboard.js')+'\n'+read('ui.js')+'\n'+read('studio.js')+`
        modules.studio=Promise.resolve()
        window.setup=async file=>{
            workbook={file,key:"test"}
            const result=await call('load')
            keep(result.state)
            data=result.view
            pair=['Daniel Cho']
            go('Drafts')
        }
        window.check=()=>({data,connection})
        window.batch=writeAll
        window.picker=connectWriter
        window.navigate=go; window.suggest=()=>analyzeReply(true)
    `)
    try {
        await w.setup(file)
        const original=q('.letter textarea').value
        assert(q('#enableNano').hidden)
        w.picker(0,'nano')
        await pause()
        assert(q('#connectModel').disabled)
        modal.close()
        let created=0,clones=0,released=0,closed=false,retry=false,fail=true
        w.LanguageModel={
            availability:async()=>'downloadable',
            async create(opts){
                created++
                if(fail) throw Error('Download failed')
                opts.monitor({addEventListener(name,fn){fn({loaded:.5})}})
                assert(q('#modelStatus').textContent.includes('50%'))
                return {
                    destroy(){closed=true},
                    async clone(){
                        clones++
                        return {
                            destroy(){released++},
                            async prompt(prompt,{responseConstraint:schema}){
                                if(schema.properties.ready)return '{"ready":true}'
                                const facts=JSON.parse(prompt.split('Input data follows.\n').pop())
                                if(schema.properties.updates)return JSON.stringify({updates:[
                                    {key:'OI-003',kind:'Reported sent',quote:'servicing brief is attached'},
                                    {key:'OI-003',kind:'Reported sent',quote:'invented'}
                                ]})
                                if(schema.properties.subject){
                                    if(!facts.corrections)return JSON.stringify({lead:'Checking in.',subject:'Update',ask:'Please send an update by Friday.'})
                                    retry=true
                                    return JSON.stringify({lead:'Just checking in.',subject:'Schedule update',ask:'Could you share an update?'})
                                }
                                const lead=facts.stage==='Escalate'?'I am escalating these items.':'Checking in.'
                                const ask=facts.stage==='Friendly'?'Could you share an update?':'Please confirm a delivery date.'
                                return JSON.stringify({lead,ask})
                            }
                        }
                    }
                }
            }
        }
        await w.setup(file)
        await pause()
        assert(!q('#enableNano').hidden)
        q('#enableNano').click()
        await pause()
        assert.equal(q('#provider').value,'nano')
        assert(!q('#modelKey')&&!q('#modelName'))
        assert.equal(created,0)
        const connect=()=>q('#modelForm').onsubmit({preventDefault(){}})
        await connect()
        assert(!w.check().connection)
        assert.equal(q('.letter textarea').value,original)
        fail=false
        await connect()
        assert.equal(w.check().connection.provider,'nano')
        q('.composer textarea').value='Shorten the opening'
        await q('.composer').onsubmit({preventDefault(){}})
        assert(retry)
        assert.equal(q('.letter textarea').value,original)
        q('[data-apply]').click()
        assert.equal(q('.letter textarea').value,'Just checking in.')
        w.navigate('Replies')
        q('#person').value='Avery Stone'
        q('#reply').value='The servicing brief is attached.'
        q('#reply').dispatchEvent(new w.Event('input'))
        assert(q('#view .primary').textContent.includes('Gemini Nano'))
        await w.suggest()
        assert.equal(w.document.querySelectorAll('#suggestions input').length,1)
        assert(q('#suggestions').textContent.includes('servicing brief is attached'))
        assert(!q('#suggestions').textContent.includes('invented'))
        w.navigate('Drafts')
        await w.batch()
        await q('#writeStart').onclick()
        assert.equal(q('#written').children.length,10)
        assert(!q('#written').textContent.includes('✕'),q('#written').textContent)
        assert(w.check().data.drafts.every(d=>d.status==='Draft'))
        assert.equal(w.check().data.drafts.filter(d=>d.source.includes('Gemini Nano')).length,10)
        assert.equal(clones,released)
        modal.close()
        w.picker()
        q('#disconnect').click()
        assert(closed && !w.check().connection)
        console.log('Gemini Nano simulation passed. Checked unsupported browser, download failure, progress, retry, chat edits, reply matching, batch, disconnect and approvals.')
    } finally {w.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.kill();lines.close()})
