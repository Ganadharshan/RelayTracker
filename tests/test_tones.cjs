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

const dom=new JSDOM(read('index.html'),{url:'http://127.0.0.1:8765/',runScripts:'outside-only'})
const w=dom.window
w.matchMedia=()=>({matches:false,addEventListener(){}})
w.scrollTo=()=>{}
const q=selector=>w.document.querySelector(selector)
const modal=q('#tones')
modal.showModal=()=>modal.open=true
modal.close=()=>{modal.open=false;modal.onclose?.()}
w.eval(q('head script').textContent+'\n'+read('dashboard.js')+'\n'+read('ui.js')+
    '\nwindow.setup=work=>{data=work;go("Drafts")}')
w.setup(project)
const slider=()=>q('.tone-strip input')
const change=(el,value)=>{el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}))}
const lead=()=>q('.letter textarea')
const facts=q('.letter .facts').textContent
assert.equal(q('.tone-strip output').textContent,'Neutral')
const subject=q('.mail input').value
const recipient=q('.mail h2').textContent
change(lead(),'Checking in about the outstanding work.')
change(q('[aria-label="Your note"]'),'Thank you for your help.')
const baseline=lead().value
const versions=new Set()
for (const [value,label] of ['Warm','Courteous','Neutral','Concise','Direct'].entries()) {
    change(slider(),value)
    assert.equal(slider().getAttribute('aria-valuetext'),label)
    versions.add(lead().value+' '+q('[aria-label="Request"]').value)
    assert.equal(q('.letter .facts').textContent,facts)
    assert.equal(q('.mail input').value,subject)
    assert.equal(q('[aria-label="Your note"]').value,'Thank you for your help.')
    assert(q('[id^=approve]').disabled)
}
assert.equal(versions.size,5)
change(slider(),2)
assert.equal(q('.tone-strip output').textContent,'Neutral')
assert.notEqual(lead().value,baseline)
q('[id^=restoreTone]').click()
assert.equal(lead().value,baseline)
q('[id^=compareTones]').click()
assert(modal.open)
const panels=modal.querySelectorAll('section')
assert.equal(panels.length,2)
assert(modal.textContent.includes(recipient))
for(const panel of panels)assert.equal(panel.querySelector('.facts').textContent,facts)
const right=panels[1].querySelector('select')
assert(right.options[0].disabled)
right.value='1'
right.onchange()
const courteous=panels[1].querySelector('.tone-wording').textContent
assert.notEqual(courteous,baseline)
q('#closeTones').click()
assert.equal(lead().value,baseline)
q('[id^=compareTones]').click()
const direct=q('#tones section:last-child .tone-wording').textContent
q('#tones section:last-child button').click()
assert.equal(lead().value,direct)
assert.equal(slider().value,'4')
assert(!q('#compareRecipients'))
assert.equal(w.document.querySelectorAll('.mail').length,1)
assert(!q('.mail select'))
const current=q('.queue [aria-current]').dataset.person
q('.queue button:not([aria-current])').click()
q(`.queue button[data-person="${current}"]`).click()
assert.equal(slider().value,'4')
change(slider(),2)
assert.equal(q('.tone-strip output').textContent,'Neutral')
assert.notEqual(lead().value,baseline)
q('[id^=restoreTone]').click()
assert.equal(lead().value,baseline)
q('.queue button:not([aria-current])').click()
assert.notEqual(q('.mail h2').textContent,recipient)
assert.equal(slider().value,'2')
w.close()
console.log('Passed five tone positions, same-email previews, apply, cancel, restoration and switching recipients.')
