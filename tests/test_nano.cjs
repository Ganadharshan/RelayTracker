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
            selectedName='Daniel Cho'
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
        const requests=[]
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
                                const facts=JSON.parse(prompt.split('Input data follows.\n').pop().split('\n')[0])
                                const request=prompt.split('Latest edit request:\n')[1]?.split('\n')[0]
                                requests.push({request,facts,schema})
                                if(schema.properties.updates)return JSON.stringify({updates:[
                                    {key:'OI-003',kind:'Reported sent',quote:'servicing brief is attached'},
                                    {key:'OI-003',kind:'Reported sent',quote:'invented'}
                                ]})
                                if(request==='Shorten the opening'){
                                    if(!facts.corrections)return JSON.stringify({lead:'I need it by Friday.'})
                                    retry=true
                                    return JSON.stringify({lead:'Just checking in.'})
                                }
                                if(request==='Shorten the subject')return JSON.stringify({subject:'Schedule update'})
                                if(request==='Make it warmer'){
                                    if(!facts.corrections)return JSON.stringify({lead:facts.current.lead,ask:facts.current.ask})
                                    return JSON.stringify({lead:'Thanks for your help with this.',ask:'Could you share an update when convenient?'})
                                }
                                if(request==='Make it more formal')return JSON.stringify({lead:facts.current.lead.toUpperCase(),ask:facts.current.ask+'!'})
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
        const edit=async text=>{
            q('.composer textarea').value=text
            await q('.composer').onsubmit({preventDefault(){}})
        }
        assert.deepEqual([...requests[0].schema.required],['lead'])
        assert(requests[1].facts.corrections.join().includes('Friday'))
        const ask=q('[aria-label="Request"]').value
        await edit('Shorten the subject')
        assert.deepEqual([...requests.at(-1).schema.required],['subject'])
        q('[data-apply]').click()
        assert.equal(q('[aria-label="Subject"]').value,'Schedule update')
        assert.equal(q('[aria-label="Request"]').value,ask)
        await edit('Make it warmer')
        assert.equal(requests.at(-1).request,'Make it warmer')
        assert(requests.at(-1).facts.corrections.join().includes('unchanged'))
        assert.equal(requests.at(-1).facts.current.subject,'Schedule update')
        q('[data-apply]').click()
        assert.equal(q('.letter textarea').value,'Thanks for your help with this.')
        await edit('Make it more formal')
        assert.equal(requests.filter(r=>r.request==='Make it more formal').length,2)
        assert.equal(w.document.querySelectorAll('.revision').length,3)
        assert.match(q('.thread .warn').textContent,/two attempts/)
        assert(!q('[data-apply]'))
        assert.equal(q('.letter textarea').value,'Thanks for your help with this.')
        console.log('Passed latest instruction, precise edits, duplicate retry and repeated output rejection.')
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
