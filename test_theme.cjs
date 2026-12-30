// Development only. Run with jsdom@24 and the original sample workbook as argument.
const {JSDOM} = require('jsdom')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const path = require('node:path')
const fs = require('node:fs')
const read = file => fs.readFileSync(path.join(__dirname,file),'utf8')
const project = JSON.parse(execFileSync(process.env.PYTHON || 'python', [
    '-c', 'import app,json,sys;print(json.dumps(app.present(app.process(app.Path(sys.argv[1]).read_bytes()),app.empty(),"test")))',
    path.resolve(process.argv[2])
], {cwd:__dirname}))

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
assert.equal(w.document.querySelectorAll('#nav [data-tab]').length,8)
assert.equal(find('#nav select'),null)
for(const tab of ['Due soon','Data issues','Activity','Settings','Replies','Overview','Overdue']){
    find('[data-tab="'+tab+'"] svg').dispatchEvent(new w.MouseEvent('click',{bubbles:true}))
    assert.equal(find('#heading h1').textContent,tab)
}
const search=find('#rd-search')
search.value='Avery'
search.dispatchEvent(new w.Event('input'))
find('#theme').click()
assert.equal(theme(),'dark')
assert.equal(find('#rd-search').value,'Avery')
assert.equal(find('#rd-summary').textContent,'4 items across 3 projects')
find('[data-tab="Drafts"]').click()
const editor=find('.mail textarea')
editor.value='Unsaved changes'
find('#theme').click()
assert.equal(find('.mail textarea').value,'Unsaved changes')
assert.equal(theme(),'light')
w.close()
console.log('Passed device theme, saved preference, eight destinations, search and draft preservation.')
