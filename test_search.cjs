// From the project folder, install jsdom@24 for development, then run
// node test_search.cjs "path/to/Project 1 sample data.xlsx"
const { JSDOM } = require('jsdom')
const { execFileSync } = require('node:child_process')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const workbook = path.resolve(process.argv[2])
const data = JSON.parse(execFileSync(process.env.PYTHON || 'python', [
    '-c', 'import app,json,sys;print(json.dumps(app.process(app.Path(sys.argv[1]).read_bytes())))',
    workbook
], { cwd: __dirname }))
const dom = new JSDOM('<main id="view"></main>', {runScripts: 'outside-only'})
const w = dom.window
const q = selector => w.document.querySelector(selector)
Object.assign(w, {
    data, tab: 'Overdue', $: id => w.document.getElementById(id),
    esc: value => String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
})
w.tag = w.esc
w.eval(fs.readFileSync(path.join(__dirname, 'dashboard.js'), 'utf8'))
w.register()
const search = q('#rd-search')
const firstRow = q('tbody tr')
const count = () => w.document.querySelectorAll('#rd-groups section:not([hidden]) tbody tr:not([hidden])').length
function type(text, expected) {
    search.focus()
    search.value = text
    // No keyup, change, blur, stage selection or waiting for a timer.
    search.dispatchEvent(new w.InputEvent('input', {bubbles: true}))
    assert.equal(count(), expected, text)
    assert.equal(w.document.activeElement, search)
    assert.equal(parseInt(q('#rd-summary').textContent), expected)
    assert.equal(q('#rd-empty').hidden, expected !== 0)
}
function select(id, value) {
    q(id).value = value
    q(id).dispatchEvent(new w.Event('change', {bubbles: true}))
}
assert.equal(count(), 24)
// Deliberately omit the input event. Both manual paths must read the field directly.
search.value = 'Avery'
q('#rd-submit').click()
assert.equal(count(), 4)
search.value = 'Daniel'
search.dispatchEvent(new w.KeyboardEvent('keydown', {key: 'Enter', bubbles: true}))
assert.equal(count(), 1)
search.value = ''
q('#rd-submit').click()
assert.equal(count(), 24)
for (const query of ['av','ave','aver','avery','avery stone','  AVERY   STONE ']) type(query,4)
type('avery stone?',0)
type('Avery',4)
type('Daniel',1)
type('',24)
assert.equal(q('tbody tr'),firstRow)
q('[data-group="name"]').click()
type('Avery',4)
select('#rd-stage','Friendly')
type('Avery',2)
type('Sofia',0)
type('Daniel',1)
q('[data-clear]').click()
assert.equal(count(),24)
select('#rd-project','Project Alder')
type('Avery',2)
type('',11)
dom.window.close()
console.log('Live register search passed')
