// Development only. Run with jsdom@24 and the original sample workbook as argument.
const {JSDOM} = require('jsdom')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const read = file => fs.readFileSync(path.join(__dirname,'../public',file),'utf8')
const project = JSON.parse(execFileSync(process.env.PYTHON || 'python', [
    '-c', 'import sys;sys.path.insert(0,".");from engine import core;import json;print(json.dumps(core.present(core.process(open(sys.argv[1],"rb").read()),core.empty())))',
    path.resolve(process.argv[2])
], {cwd:path.join(__dirname,'..')}))

function create(saved) {
    const dom = new JSDOM(read('index.html'), {
        url: 'http://127.0.0.1:8765/', runScripts: 'outside-only',
        beforeParse(w) {
            w.matchMedia = query => ({matches:query.includes('color-scheme'), addEventListener(){}})
            w.scrollTo=()=>{}
            if (saved) w.localStorage.setItem('relay-theme',saved)
        }
    })
    const w=dom.window
    w.eval(w.document.querySelector('head script').textContent+'\n'+read('dashboard.js')+'\n'+read('ui.js')+'\nwindow.showProject = work=>{data=work;go("Overview")}')
    return w
}
let w=create()
const find=selector=>w.document.querySelector(selector)
const theme=()=>w.document.documentElement.dataset.theme
assert.equal(theme(),'dark')
find('#theme').click()
assert.equal(theme(),'light')
const preference=w.localStorage.getItem('relay-theme')
w.close()
w=create(preference)
assert.equal(theme(),'light')
w.showProject(project)
assert.equal(w.document.querySelectorAll('#nav [data-tab]').length,6)
assert.equal(find('#nav select'),null)
const heading=()=>find('#heading h1').textContent
for(const [tab,title] of Object.entries({Activity:'Activity',Settings:'Settings',Replies:'Replies',Overview:'Overview',Drafts:'Emails',Overdue:'Items'})){
    find('[data-tab="'+tab+'"] svg').dispatchEvent(new w.MouseEvent('click',{bubbles:true}))
    assert.equal(heading(),title)
}
for(const [view,total] of [['Due soon',4],['Data issues',5],['Overdue',24]]){
    find('[data-view="'+view+'"]').click()
    assert.equal(parseInt(find('#rd-summary').textContent),total)
}
const search=find('#rd-search')
search.value='Avery'
search.dispatchEvent(new w.Event('input'))
find('#theme').click()
assert.equal(theme(),'dark')
assert.equal(find('#rd-search').value,'Avery')
assert.equal(find('#rd-summary').textContent,'4 items across 3 projects')
find('[data-tab="Settings"]').click()
find('[data-tab="Overdue"]').click()
assert.equal(find('#rd-search').value,'Avery','filters survive a page change')
find('[data-tab="Drafts"]').click()
const editor=find('.mail textarea')
editor.value='Unsaved changes'
find('#theme').click()
assert.equal(find('.mail textarea').value,'Unsaved changes')
assert.equal(theme(),'light')
const modal=find('#reports')
modal.showModal=()=>modal.setAttribute('open','')
modal.close=()=>modal.removeAttribute('open')
find('#openReport').click()
const picker=find('#reportName')
assert.equal(project.rows.length+project.closed.length,project.total)
let snapshots=0
for(const option of picker.options){
    picker.value=option.value
    picker.onchange()
    const expected=[...project.rows,...project.closed].filter(r=>r.name===picker.value)
    const articles=[...w.document.querySelectorAll('#snapshot article')]
    assert.equal(articles.length,expected.length)
    for(const row of expected)assert(articles.some(a=>a.textContent.includes(row.key)))
    snapshots+=articles.length
}
assert.equal(snapshots,42)
picker.value='Avery Stone'
picker.onchange()
let downloaded
w.URL.createObjectURL=blob=>{downloaded=blob;return 'blob:test'}
w.HTMLAnchorElement.prototype.click=function(){assert.match(this.download,/Avery-Stone/)}
find('#saveReport').click()
assert(downloaded.size>1000)
assert(!find('#snapshot').textContent.includes('Daniel Cho'))
assert.equal(find('.mail textarea').value,'Unsaved changes')
console.log('Verified all 42 items across '+picker.options.length+' individual reports.')
w.close()
console.log('Passed device theme, saved preference, six destinations and three item views, search and draft preservation.')

async function checkConnection(){
    const dom = new JSDOM(read('index.html'), {url:'http://127.0.0.1:8765/',runScripts:'outside-only'})
    const win=dom.window
    win.matchMedia=()=>({matches:false,addEventListener(){}})
    win.scrollTo=()=>{}
    win.eval(win.document.querySelector('head script').textContent+'\n'+read('dashboard.js')+'\n'+read('ui.js')+'\n'+read('studio.js')+
        '\nwindow.setup = work=>{data=work;workbook={file:"",state:{}};go("Drafts");connectWriter()}')
    const el=id=>win.document.getElementById(id)
    el('studio').showModal=function(){this.open=true}
    el('studio').close=function(){this.open=false}
    win.setup(project)
    const provider=el('provider')
    for (const id of ['claude','gemini','copilot','ollama','custom','openai']) {
        provider.value=id
        provider.onchange()
        assert.equal(provider.value,id)
        if(id==='copilot'){
            assert.equal(el('connectModel').disabled,true)
            assert.equal(el('modelKey'),null)
        }else if(id==='ollama')assert.equal(el('modelKey'),null)
        else {
            assert.equal(el('modelKey').value,'')
            el('modelKey').value='private-to-'+id
        }
    }
    win.fetch=async()=>({ok:true,json:async()=>({models:['example']})})
    await el('discover').onclick()
    assert.equal(el('modelName').value,'example')
    const before=win.document.querySelector('.mail textarea').value
    el('modelKey').value='  pretend-key  '
    el('modelName').value='  pretend-model  '
    const submit=()=>el('modelForm').onsubmit({preventDefault(){}})
    let config
    win.fetch=async (url,options)=>{
        config=JSON.parse(options.body).config
        return {ok:false,status:400,text:async()=>'Rejected key'}
    }
    await submit()
    assert.equal(config.key,'pretend-key')
    assert.equal(config.model,'pretend-model')
    assert.equal(el('modelStatus').textContent,'Rejected key')
    assert.equal(win.document.querySelector('.mail textarea').value,before)
    assert.equal(el('modelFields').disabled,false)
    win.fetch=async()=>({ok:true,json:async()=>({ready:true})})
    await submit()
    assert.equal(el('connectionLabel').textContent,'OpenAI settings')
    assert.equal(win.document.body.classList.contains('busy'),false)
    assert(!JSON.stringify(win.localStorage).includes('pretend-key'))
    const q = selector=>win.document.querySelector(selector)
    assert.equal(q('.evidence'),null)
    const editor = q('.chat-editor')
    const box = editor.querySelector('textarea')
    const submitChat = ()=>editor.querySelector('form').onsubmit({preventDefault(){}})
    const requests=[]
    win.fetch=async(url,options)=>{
        const request=JSON.parse(options.body)
        if(request.op==='action')return {ok:true,json:async()=>({checks:{},tips:[]})}
        requests.push(request)
        return {ok:true,json:async()=>({subject:'Progress update',lead:'Checking in.',ask:'Could you share an update?',caught:[]})}
    }
    box.value='Shorten this'
    await submitChat()
    assert.equal(requests[0].current.lead,before)
    assert.equal(q('.letter textarea').value,before)
    box.value='Make that warmer'
    await submitChat()
    assert.deepEqual(requests[1].history,['Shorten this'])
    assert.equal(requests[1].current.subject,'Progress update')
    const opening=q('.letter textarea')
    opening.value='Typed after the preview'
    editor.querySelector('[data-apply]').click()
    assert.equal(opening.value,'Typed after the preview')
    box.value='Try again'
    await submitChat()
    assert.deepEqual(requests[2].history,[])
    assert.equal(requests[2].current.lead,opening.value)
    editor.querySelector('[data-apply]').click()
    assert.equal(opening.value,'Checking in.')
    assert.equal(q('.mail input').value,'Progress update')
    assert(q('.mail [id^=approve]').disabled)
    q('.queue button:not([aria-current])').click()
    assert(!q('.my-message'))
    assert(!JSON.stringify(win.localStorage).includes('Shorten this'))
    console.log('Chat preview, follow-up, stale edit protection, apply and recipient isolation passed.')
    win.close()
    console.log('Failed connection preserves draft and allows retry. Simulated connection passed.')
}
checkConnection().catch(error=>{console.error(error);process.exitCode=1})
