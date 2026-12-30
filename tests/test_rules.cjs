// Exercise the real Python engine behind the settings form and forecast.
const {JSDOM}=require('jsdom')
const {execFileSync}=require('node:child_process')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const cwd=path.join(__dirname,'..'),read=name=>fs.readFileSync(path.join(cwd,'public',name),'utf8')
const file=fs.readFileSync(process.argv[2]).toString('base64')
function run(payload){
    return JSON.parse(execFileSync(process.env.PYTHON||'python',['-c','from engine.core import handle;import json,sys;print(json.dumps(handle(json.load(sys.stdin))))'],{input:JSON.stringify(payload),cwd,maxBuffer:4000000}))
}
const dom=new JSDOM(read('index.html'),{url:'http://127.0.0.1:8765/',runScripts:'outside-only'})
const w=dom.window, q=s=>w.document.querySelector(s)
w.matchMedia=()=>({matches:false,addEventListener(){}})
w.scrollTo=()=>{}
w.fetch=async(url,options)=>{const result=run(JSON.parse(options.body));return {ok:true,json:async()=>result}}
w.eval(q('head script').textContent+'\n'+read('dashboard.js')+'\n'+read('ui.js')+
    '\nwindow.setup=(book,next)=>{workbook=book;data=next.view;keep(next.state);go("Settings")}')
const start=run({op:'load',file})
w.setup({file,key:'test'},start)
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function change(field,value,expected){
    q('#'+field).value=value
    q('#'+field).dispatchEvent(new w.Event('input',{bubbles:true}))
    await wait(240)
    assert(q('#impact').textContent.includes(expected),q('#impact').textContent)
    if(field==='gap')assert.equal(JSON.parse(w.localStorage.test).version,0)
    assert.equal(q('#applyRules').disabled,false)
    q('#applyRules').click()
    await wait(30)
    assert(q('#plot'))
    assert.equal(JSON.parse(w.localStorage.test).options['Days between reminders'],10)
}
;(async()=>{
    assert.equal(start.view.drafts.length,13)
    await change('gap','10','13 → 9')
    assert(q('#aheadText').textContent.includes('9 emails due'))
    assert.equal(q('[data-tab="Drafts"] span').firstChild.textContent,'7')
    assert.equal(q('#legend .Wait').parentElement.querySelector('b').textContent,'8')
    assert.equal(w.document.querySelectorAll('.load i').length,15)
    q('[data-tab="Settings"]').click()
    await change('window','14','4 → 8')
    assert(q('.summary').textContent.includes('8 due soon'))
    q('[data-tab="Settings"]').click()
    await change('threshold','3','9 → 9')
    assert(q('#aheadText').textContent.includes('0 escalations'))
    assert(q('#aheadText').textContent.includes('9 emails due'))
    q('[data-tab="Settings"]').click()
    q('#defaults').click()
    await wait(50)
    assert(q('#aheadText').textContent.includes('13 emails due'))
    console.log('Applied all three settings, verified chart, counts, persisted rules and restore.')
})().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>w.close())
