// Exercise the served pages against the original workbook. No model credentials or delivery.
const {JSDOM}=require('jsdom')
const {spawn,execFileSync}=require('node:child_process')
const {once}=require('node:events')
const readline=require('node:readline')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const cwd=path.join(__dirname,'..'),python=process.env.PYTHON||'python'
const raw=fs.readFileSync(process.argv[2])
const server=spawn(python,['relay.py','--quiet'],{cwd})
const lines=readline.createInterface({input:server.stdout})
async function demo(){
    const [first]=await once(lines,'line')
    const base=first.match(/http:\/\/127\.0\.0\.1:\d+\//)[0]
    let download, copied
    const dom=await JSDOM.fromURL(base,{resources:'usable',runScripts:'dangerously',pretendToBeVisual:true,beforeParse(w){
        w.matchMedia=()=>({matches:false,addEventListener(){}})
        w.scrollTo=()=>{}
        Object.defineProperty(w.crypto,'subtle',{value:require('node:crypto').webcrypto.subtle})
        w.fetch=(url,options)=>{assert.equal(url,'/api');return fetch(new URL(url,base),options)}
        w.HTMLDialogElement.prototype.showModal=function(){this.open=true}
        w.HTMLDialogElement.prototype.close=function(){this.open=false}
        w.navigator.clipboard={writeText:async text=>{copied=text}}
        w.URL.createObjectURL=blob=>{download=blob;return 'blob:test'}
        w.HTMLAnchorElement.prototype.click=function(){}
    }})
    const w=dom.window,q=sel=>w.document.querySelector(sel),all=sel=>[...w.document.querySelectorAll(sel)]
    const wait=async test=>{
        for(let i=0;i<500;i++){
            if(test())return
            await new Promise(resolve=>setTimeout(resolve,20))
        }
        throw Error('Timed out waiting for '+test+' · '+q('#toast')?.textContent)
    }
    const tab=name=>q('[data-tab="'+name+'"]').click()
    try{
        await wait(()=>q('#file')?.onchange)
        const file=new w.File([raw],path.basename(process.argv[2]))
        file.arrayBuffer=async()=>Uint8Array.from(raw).buffer
        Object.defineProperty(q('#file'),'files',{value:[file]})
        q('#file').dispatchEvent(new w.Event('change'))
        await wait(()=>q('#plot'))
        assert(q('#heading').textContent.includes('34 of 42'))
        assert(q('.summary').textContent.includes('24 items'))
        tab('Overdue')
        assert.equal(all('#rd-groups tbody tr').length,24)
        assert.equal(all('#rd-groups section').length,5)
        q('[data-group="name"]').click()
        assert(q('#rd-summary').textContent.includes('people'))
        assert.equal(all('#rd-groups tbody tr').length,24)
        tab('Drafts')
        assert.equal(q('.mail h2').textContent,'Daniel Cho')
        q('[id^=compareTones]').click()
        const [left,right]=all('#tones section')
        assert.match(left.querySelector('select').selectedOptions[0].textContent,/Friendly/)
        assert.match(right.querySelector('select').selectedOptions[0].textContent,/Firm/)
        assert.equal(left.querySelector('.facts').textContent,right.querySelector('.facts').textContent)
        assert.notEqual(left.querySelector('.tone-wording').textContent,right.querySelector('.tone-wording').textContent)
        q('#closeTones').click()
        q('.mail [id^=approve]').click()
        await wait(()=>q('.mail .Approved'))
        const item=q('.mail .source')
        assert(item.textContent.includes('OI-009'))
        item.querySelector('button').click()
        await wait(()=>q('[data-tab="Overdue"] span').firstChild.textContent==='23')
        tab('Overdue')
        assert.equal(all('#rd-groups tbody tr').length,23)
        assert(!q('#rd-groups').textContent.includes('OI-009'))
        console.log('Demo passed. Workbook → both groupings → friendly and firm → approve → receipt → 24 to 23.')
        tab('Drafts')
        const choose=name=>all('.queue button').find(b=>b.textContent.startsWith(name)).click()
        choose('Avery Stone')
        assert.equal(all('.mail .source').length,4)
        assert(q('.mail .Escalate'))
        choose('Omar Haddad')
        assert(q('.mail [id^=approve]').disabled && q('.mail .warn').textContent.includes('On hold'))
        tab('Overview')
        assert.match(q('#headsUp').textContent,/1 due today.*3 in the next 3 days/)
        q('#weeklyButton').click()
        const projects=q('#weekProject')
        assert.equal(projects.options.length,5)
        for(const option of projects.options){
            projects.value=option.value
            projects.onchange()
            q('#copyWeek').click()
            assert(copied.startsWith(option.value+' · Weekly summary'))
            assert(copied.includes('2026-12-23 to 2026-12-29'))
            assert(copied.includes('2027-01-05'))
            if(option.value==='Project Elm'){
                for(const key of ['OI-009','OI-040','OI-034','OI-008'])assert(copied.includes(key),key)
                for(const key of ['OI-022','OI-028'])assert(!copied.includes(key),key)
            }
        }
        q('#closeWeek').click()
        q('#headsUp').click()
        assert.equal(all('#rd-groups tbody tr').length,4)
        tab('Replies')
        q('#person').value='Avery Stone'
        q('#reply').value='The grading plan will be ready Thursday.'
        q('#reply').dispatchEvent(new w.Event('input'))
        q('#view .primary').click()
        await wait(()=>q('#suggestions input'))
        assert(q('#suggestions').textContent.includes('Delivery estimate'))
        q('#suggestions button').click()
        await wait(()=>q('#toast').textContent.includes('Note saved'))
        q('#export').click()
        await wait(()=>download)
        const bytes=Buffer.from(await download.arrayBuffer())
        execFileSync(python,['-c',`from io import BytesIO
import sys,openpyxl
s=openpyxl.load_workbook(BytesIO(sys.stdin.buffer.read()))['Register']
assert s['L10'].value=='Received' and str(s['M10'].value).startswith('2026-12-29')
assert s['N10'].value==0
assert 'ready Thursday' in s['R3'].value and s['L3'].value=='Open'`],{input:bytes})
        assert.deepEqual(fs.readFileSync(process.argv[2]),raw)
        console.log('Verified mixed stages, missing escalation, heads-up, five weekly summaries, confirmed reply note and exported workbook.')
    }finally{w.close()}
}
demo().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>{server.kill();lines.close()})
