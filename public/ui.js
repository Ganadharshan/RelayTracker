const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", "&#39;")
const tag = t => '<span class="tag ' + esc(t) + '">' + esc(typeof stageName === 'function' ? stageName(t) : t) + '</span>'
const revealButton = (text, id) => `<button class="reveal" id="${id}"><span>${esc(text)}</span><span aria-hidden="true">${esc(text)} <svg viewBox="0 0 24 24"><path d="M5 12h14m-7-7 7 7-7 7"/></svg></span></button>`
let data, tab = 'Overview',
    timer, pair = [],
    replyUpdates = [],
    pending = false

// The engine stores nothing. This page holds the workbook, and the browser
// remembers your decisions for each file.
let workbook = null
const hosted = !['127.0.0.1', 'localhost'].includes(location.hostname)

function notify(message, undo) {
    const toast = $('toast')
    toast.textContent = message
    if (undo) {
        const button = document.createElement('button')
        button.textContent = 'Undo'
        button.onclick = undo
        toast.append(button)
    }
    toast.hidden = false
    clearTimeout(timer)
    timer = setTimeout(() => toast.hidden = true, undo ? 8000 : 4800)
}

let activeRequests = 0
async function call(...args) {
    activeRequests++
    document.body.classList.add('busy')
    try {
        if (args[0]==='model' && args[1]?.config?.provider==='nano')
            return await runNano(args[1],args[2] || workbook)
        return await requestRelay(...args)
    } finally {
        if (!--activeRequests) document.body.classList.remove('busy')
    }
}
async function requestRelay(op, payload = {}, book = workbook) {
    let r
    try {
        r = await fetch('/api', {
            method: 'POST',
            headers: {'X-Relay': '3', 'Content-Type': 'application/json'},
            body: JSON.stringify({...payload, op, file: book.file, state: book.state})
        })
    } catch {
        throw Error(hosted ? 'No connection. Try again.' : 'Relay has stopped. Start it again, then reopen the workbook.')
    }
    if (!r.ok) throw Error(r.status === 413 ? 'Use a workbook under 3 MB.' : r.status >= 500 ? 'Relay took too long to answer. Try again.' : await r.text())
    return op === 'export' ? r.blob() : r.json()
}

function saved(key) {
    try { return JSON.parse(localStorage.getItem(key)) } catch { return null }
}

function keep(state) {
    workbook.state = state
    try { localStorage.setItem(workbook.key, JSON.stringify(state)) } catch {}
}

async function change(payload) {
    const other = saved(workbook.key)
    if (other && other.version > workbook.state.version) throw Error('This workbook changed in another tab. Open it again here.')
    const next = await call('action', payload)
    keep(next.state)
    return next.view
}

async function readFile(f) {
    if (f.size > 3000000) throw Error('Use a workbook under 3 MB.')
    const bytes = new Uint8Array(await f.arrayBuffer())
    let text = ''
    for (let i = 0; i < bytes.length; i += 32768) text += String.fromCharCode(...bytes.subarray(i, i + 32768))
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const key = 'relay-' + Array.from(hash, b => b.toString(16).padStart(2, '0')).join('')
    return {file: btoa(text), key, state: saved(key)}
}

async function loadFile(f) {
    if (!f || pending) return
    if (edits.size && !confirm('Opening a workbook discards your unsaved edits. Continue?')) return
    pending = true
    try {
        notify('Opening workbook…')
        const book = await readFile(f)
        const [next] = await Promise.all([call('load', {}, book), lazy('dashboard')])
        $('toast').hidden = true
        compare = false
        edits.clear()
        conversations.clear()
        workbook = book
        keep(next.state)
        data = next.view
        pair = []
        draftReply = {name: '', text: ''}
        projectDesk.clear()
        $('filename').textContent = f.name
        $('export').hidden = false
        go('Overview')
        if (next.state.version) notify('Picked up where you left off. To begin again, use Start over in Activity.')
    } catch (e) {
        notify(e.message)
    } finally {
        pending = false
    }
}
$('file').onchange = e => {
    loadFile(e.target.files[0])
    e.target.value = ''
}
async function download() {
    try {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(await call('export'))
        link.download = 'Relay-updated.xlsx'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 5000)
    } catch (e) {
        notify(e.message)
    }
}
async function act(payload, message, undo) {
    if (pending) return
    pending = true
    document.body.style.cursor = 'progress'
    try {
        const affected = payload.key && data.drafts.find(d => d.keys.includes(payload.key))
        const before = data.rows.filter(r => r.late > 0).length
        const old = data
        data = await change(payload)
        const rebuilt = payload.action==='restart'||old.gap!==data.gap||old.threshold!==data.threshold
        // Keep words typed while the request was running.
        const typed = edits.get(payload.name)
        if (typed && (!('lead' in payload) || payload.action === 'reset' || ['lead', 'ask', 'subject', 'extra'].every(k => typed[k] === payload[k]))) edits.delete(payload.name)
        if (rebuilt) edits.clear()
        if (rebuilt) conversations.clear()
        if (affected) conversations.delete(affected.name)
        if (payload.name && payload.action !== 'edit') conversations.delete(payload.name)
        if (affected) edits.delete(affected.name)
        const y = window.scrollY
        render()
        window.scrollTo(0, y)
        if (document.activeElement === document.body) $('heading').querySelector('h1').focus({preventScroll: true})
        const after = data.rows.filter(r => r.late > 0).length
        if (payload.key && after !== before) message += '. Overdue: ' + before + ' → ' + after
        notify(message, undo)
        return true
    } catch (e) {
        notify(e.message)
    } finally {
        pending = false
        document.body.style.cursor = ''
    }
}

const modules = {}

function lazy(name) {
    if (!modules[name]) modules[name] = new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = '/' + name + '.js?v=14';
        script.onload = resolve
        script.onerror = () => {
            delete modules[name];
            reject(Error('Unable to load this tool. Please try again.'))
        }
        document.head.append(script)
    })
    return modules[name]
}
// Only check availability on page load. Chrome must start setup from a user gesture.
const nanoOptions = {
    expectedInputs:[{type:'text',languages:['en']}],
    expectedOutputs:[{type:'text',languages:['en']}]
}
async function nanoAvailability() {
    try {
        if (!window.isSecureContext || !window.LanguageModel?.create) return 'unavailable'
        const state = await window.LanguageModel.availability(nanoOptions)
        return ['available','downloadable','downloading'].includes(state) ? state : 'unavailable'
    } catch { return 'unavailable' }
}
async function offerNano(n) {
    const button = $('enableNano')
    if (!button) return
    const state = await nanoAvailability()
    if (!button.isConnected) return
    if (state === 'unavailable') {
        const hint = $('nanoAvailability')
        if (hint) hint.textContent='Gemini Nano is unavailable here. You can still use the built-in writer.'
        return
    }
    button.hidden = false
    button.onclick = () => startWriter(n,'nano')
}

async function startWriter(n,preferred) {
    try {
        await lazy('studio')
        if (tab === 'Settings' || tab === 'Replies' || (tab === 'Drafts' && data.drafts[n])) connectWriter(n,preferred)
    } catch (e) {
        notify(e.message)
    }
}
let compare = false

function go(t) {
    tab = t
    $('toast').hidden = true
    const byNav = $('nav').contains(document.activeElement)
    render()
    window.scrollTo(0, 0)
    const target = byNav ? $('nav').querySelector('[aria-current]') : $('heading').querySelector('h1')
    target.focus({preventScroll: true})
}

function updateTheme() {
    const dark = document.documentElement.dataset.theme === 'dark'
    $('theme').title = dark ? 'Switch to light mode' : 'Switch to dark mode'
    $('theme').setAttribute('aria-label', $('theme').title)
    $('theme').querySelector('span').textContent = dark ? 'Light mode' : 'Dark mode'
}
$('theme').onclick = () => {
    appearance = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = appearance
    try { localStorage.setItem('relay-theme', appearance) } catch {}
    updateTheme()
}
systemDark?.addEventListener?.('change', e => {
    if (!appearance) {
        document.documentElement.dataset.theme = e.matches ? 'dark' : 'light'
        updateTheme()
    }
})
updateTheme()
const symbols = {
    Overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    Overdue:'M8 6h13M8 12h13M8 18h13 M3.5 6h.01M3.5 12h.01M3.5 18h.01',
    Drafts:'M3 5h18v14H3z M3 7l9 6 9-6',
    Replies:'M9 5 3 11l6 6v-4c6 0 9 1 12 6 0-8-4-11-12-11z',
    Activity:'M4 5v5h5M4 10a8.5 8.5 0 1 1 1 7 M12 7v5l4 2',
    Settings:'M3 7h5m4 0h9M3 17h9m4 0h5 M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
}
// Overdue, due soon and data issues are three views of one Items page.
const itemViews = ['Overdue', 'Due soon', 'Data issues']
const pageName = name => itemViews.includes(name) ? 'Items' : name === 'Drafts' ? 'Emails' : name

function navigation() {
    document.body.classList.add('workspace')
    $('nav').hidden = $('open').hidden = false
    const left = data.drafts.filter(d => d.status === 'Draft' && ready(d)).length
    const counts = {Overdue: data.rows.filter(r => r.late > 0).length, Drafts: left}
    const spoken = {Overdue: 'overdue', Drafts: 'to review'}
    const page = itemViews.includes(tab) ? 'Overdue' : tab
    $('nav').innerHTML = [['Overview', 'Overdue', 'Drafts', 'Replies'], ['Activity', 'Settings']].map(items => `<div class="nav-set">${items.map(name => `
        <button data-tab="${name}" ${name === page ? 'aria-current="page"' : ''}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[name]}"/></svg>
          ${pageName(name)}${counts[name] ? `<span>${counts[name]}<i class="sr"> ${spoken[name]}</i></span>` : ''}
        </button>`).join('')}</div>`).join('')
    $('nav').onclick = e => {
        const button = e.target.closest('[data-tab]')
        if (button) go(button.dataset.tab)
    }
    $('heading').innerHTML = `<div class="spread"><h1 tabindex="-1" ${tab==='Overview'?'class="sr"':''}>${pageName(tab)}</h1>${meta('Today is ' + shortDate(data.today) + ', ' + data.today.slice(0, 4), data.rows.length + ' of ' + data.total + ' items open', data.gap + ' days between reminders', 'Escalate after ' + data.threshold, 'Due soon · ' + data.window + ' days')}<button id="openReport">Person report</button></div>`
    $('openReport').onclick = () => reportFor()
}

function render() {
    navigation()
    if (tab == 'Overview') {
        const due = queue().filter(d => d.status === 'Draft' && ready(d))
        dashboard(due.length)
        $('nextTask').onclick = () => {
            if (due.length) {
                pair = [(due.find(x => x.stage == 'Friendly') || due[0]).name];
                compare = false;
                go('Drafts')
            } else go('Data issues')
        }
    } else if (tab == 'Drafts') cards()
    else if (tab == 'Replies') replies()
    else if (tab == 'Settings') settings()
    else if (tab == 'Activity') activity()
    else register()
}

function activity() {
    $('view').innerHTML = `<div class="grid"><section class="panel"><h2>What you did</h2>
      ${data.history.map(h=>`<p class="event"><time>${esc(h.time.replace('T', ' ').slice(0, 16))}</time>${esc(h.message)}</p>`).join('')||'<p class="muted">Nothing yet.</p>'}</section>
      <div class="rd"><section class="panel"><h2>Marked received</h2>
      ${data.received.map((r,i)=>`<div class="source"><div><b>${esc(r.item)}</b>${meta(r.key, r.name)}</div><button data-undo="${i}">Undo</button></div>`).join('')||'<p class="muted">Nothing yet.</p>'}</section>
      <section class="panel"><h2>Marked as sent</h2>
      ${data.sent.map((s,i)=>`<div class="source"><div><b>${esc(s.name)}</b><small>${esc(s.keys.join(', '))}</small></div><button data-unsend="${i}">Undo</button></div>`).join('')||'<p class="muted">Nothing yet.</p>'}</section>
      <section class="panel"><h2>Start over</h2><p class="muted">Clear every approval, sent mark, receipt, note and rule change. Your Excel file stays as it is.</p>
      <button id="restart">Start over</button></section></div></div>`
    $('view').querySelectorAll('[data-undo]').forEach(b => b.onclick = () => act({action: 'unreceive', key: data.received[b.dataset.undo].key}, 'Back on the open list'))
    $('view').querySelectorAll('[data-unsend]').forEach(b => b.onclick = () => act({action: 'unsend', name: data.sent[b.dataset.unsend].name}, 'Sent mark removed'))
    $('restart').onclick = () => confirmDecision('Start over?', 'This clears every approval, receipt, note and rule change you made for this workbook. It cannot be undone.', 'Start over', () => {
        pair = []
        act({action: 'restart'}, 'Back to the original workbook')
    })
}

function confirmDecision(title, description, actionText, commit) {
    const modal=$('decisionDialog')
    modal.innerHTML=`<form method="dialog">
      <h2 id="decisionTitle">${esc(title)}</h2>
      <p>${esc(description)}</p>
      <div class="line"><button value="cancel" autofocus>Cancel</button>
      <button class="primary" value="confirm">${esc(actionText)}</button></div>
    </form>`
    modal.returnValue=''
    modal.onclose=()=>{
        if(modal.returnValue==='confirm')commit()
        modal.onclose=null
    }
    modal.showModal()
}

function receipt(key) {
    const r = data.rows.find(i => i.key == key)
    const draft = data.drafts.find(d => d.keys.includes(key))
    const undo = () => act({action: 'unreceive', key}, key + ' is back on the open list')
    const commit = () => act({action: 'receive', key}, key + ' received', undo)
    if (!draft || !edits.has(draft.name)) return commit()
    confirmDecision('Mark received?', 'Relay will rebuild the email to ' + draft.name + ', and your unsaved edits to it will be lost.', 'Mark received', commit)
}

function impact(view) {
    return {
        'Emails due':view.drafts.length,
        'On hold':view.drafts.filter(d=>d.hold).length,
        'Escalations':view.drafts.filter(d=>d.stage==='Escalate').length,
        'Waiting items':view.rows.filter(r=>r.stage==='Wait').length,
        'Due soon':view.rows.filter(r=>r.stage==='Upcoming').length
    }
}

function settings() {
    const fields = [
        ['gap','Days between reminders','A longer interval can move emails to Waiting.'],
        ['threshold','Reminders before escalation','Changes the stage and who is copied.'],
        ['window','Heads-up window in days','Only changes Due soon. It never sends an early reminder.']
    ]
    $('view').innerHTML = `<div class="grid"><section class="panel"><h2>Reminder rules</h2><form id="rules">
    ${fields.map(([k,title,hint])=>`<label>${title}<input id="${k}" type="number" min="${k==='window'?0:1}" max="365" required value="${data[k]}"><small>${hint}</small></label>`).join('')}
    <div class="line pad"><button class="primary" id="applyRules" disabled>Apply rules</button><button type="button" id="defaults" ${data.custom?'':'disabled'}>Restore workbook rules</button></div></form></section>
    <section class="panel"><h2>Effect on reminders</h2><div id="impact" aria-live="polite"></div>
    <small>Due dates come from Excel. Changing reminder rules leaves the overdue total unchanged.</small></section>
    <section class="panel"><h2>Email writer</h2><p>${typeof connection!=='undefined' && connection ? esc(connection.label+' · '+connection.model) : 'Built-in writer · runs offline'}</p>
    <button hidden id="enableNano" class="primary">Enable free AI</button> <button id="providerSettings">Choose a model</button><small id="nanoAvailability" role="status"></small></section></div>`
    if(typeof connection==='undefined'||!connection) offerNano()
    $('providerSettings').onclick=()=>startWriter()
    const form=$('rules'), target=$('impact'), applyButton=$('applyRules')
    let ticket=0, delay
    const values=()=>Object.fromEntries(fields.map(([k])=>[k,$(k).valueAsNumber]))
    const show=(view,changed)=>{
        const before=impact(data),after=impact(view)
        const high=Math.max(1,...data.ahead.concat(view.ahead).map(a=>a.emails))
        target.innerHTML=`<p>${changed?'Current → Preview · not yet applied':'Current rules'}</p>${Object.entries(after).map(([k,v])=>
            `<div class="spread rule-count"><span>${k}</span><b>${changed?before[k]+' → ':''}${v}</b></div>`).join('')}
            <h3 class="pad">Emails due over two weeks</h3>
            <div class="rule-chart">${view.ahead.map((a,i)=>`<span title="${a.date} · ${data.ahead[i].emails} → ${a.emails} emails"><i style="height:${100*data.ahead[i].emails/high}%"></i><i style="height:${100*a.emails/high}%"></i></span>`).join('')}</div>
            <small>Today through ${shortDate(view.ahead.at(-1).date)} · Grey shows current rules. Blue shows ${changed?'the preview':'the same schedule'}.</small>
            <p>${view.drafts.length-view.drafts.filter(d=>d.hold).length} eligible emails after holds. All require approval.</p>`
    }
    show(data,false)
    form.oninput=()=>{
        const id=++ticket, options=values()
        clearTimeout(delay)
        applyButton.disabled=true
        if(!form.checkValidity()){target.textContent='Enter whole numbers within the allowed range.';return}
        if(fields.every(([k])=>options[k]===data[k]))return show(data,false)
        target.textContent='Recalculating…'
        delay=setTimeout(async()=>{
            try{
                const result=await call('previewRules',{...options})
                if(id!==ticket||!form.isConnected)return
                show(result,true)
                applyButton.disabled=false
            }catch(error){if(id===ticket)target.textContent=error.message}
        },160)
    }
    function save(reset) {
        const payload={...values(),action:reset?'defaults':'settings'}
        const rebuild=reset||payload.gap!==data.gap||payload.threshold!==data.threshold
        const commit=async()=>{
            if(await act(payload,reset?'Workbook rules restored':'Rules updated')){
                if(rebuild)pair=[]
                if(tab==='Settings')go('Overview')
            }
        }
        if(rebuild && (edits.size || data.drafts.some(d=>d.status!=='Draft'||d.source!=='Built-in writer')))
            confirmDecision('Rebuild emails?', 'Changing the schedule clears existing approvals and draft edits.', 'Apply rules',commit)
        else commit()
    }
    form.onsubmit=e=>{e.preventDefault();if(!applyButton.disabled)save(false)}
    $('defaults').onclick=()=>save(true)
}
function review(name) {
    if (!compare) pair = [name]
    else pair = [name, ...pair.filter(n => n !== name)].slice(0, 2)
    go('Drafts')
}

const edits = new Map()

// Most serious stage first, in the same order everywhere on the Drafts page.
const stageOrder = ['Escalate', 'Firm', 'Friendly']
const queue = () => stageOrder.flatMap(s => data.drafts.filter(d => d.stage === s))
const ready = d => !d.hold && Object.values(d.checks).every(Boolean)

function nextDraft() {
    const ordered = queue()
    const current = ordered.findIndex(d => d.name === pair[0])
    const next = [...ordered.slice(current + 1), ...ordered.slice(0, Math.max(current, 0))].find(d => d.status === 'Draft' && ready(d))
    if (!next) return notify('That was the last one.')
    review(next.name)
}

// Keep conversations in this tab only. A new workbook or changed source starts fresh.
const conversations = new Map()
function mountEditor(n) {
    const host = $('editor'+n)
    if (!host) return
    const d = data.drafts[n]
    const model = typeof connection !== 'undefined' && connection
    const identity = JSON.stringify([d.keys,d.lines,d.stage,model?.model,model?.provider])
    let thread = conversations.get(d.name)
    if (!thread || thread.identity !== identity) {
        thread = {identity, turns:[], text:thread?.identity && !JSON.parse(thread.identity)[3] ? thread.text : ''}
        conversations.set(d.name, thread)
    }
    host.innerHTML = `<div class="spread"><h3>Email editor</h3>
        <button class="link" type="button" data-clear-chat>Clear chat</button></div>
        <small>${model?esc(model.provider==='nano'?'Gemini Nano · On device':model.model):'Connect a model to edit by chat'} · Changes stay in preview until you apply them.</small>
        <div role="log" aria-label="Edits for ${esc(d.name)}" class="thread" aria-live="polite"></div>
        <div class="line prompts"><button>Make it warmer</button><button>Shorten the subject</button><button>Be more direct</button></div>
        <form class="composer"><textarea aria-label="Describe edits for ${esc(d.name)}" rows="2" maxlength="500" placeholder="How should I change this email?"></textarea>
        <button class="primary" aria-label="${model?'Send edit request':'Connect a model'}">${model?'↑':'Connect'}</button></form>
        <small>Your selected model receives the subject, opening, request, item details, workbook notes and recent instructions. Recipients, item lines and your added note stay fixed.</small>`
    const find = selector => host.querySelector(selector)
    const log = find('.thread'), form = find('form'), box = find('textarea')
    const read = () => ({subject:$('subject'+n).value,lead:$('lead'+n).value,ask:$('ask'+n).value})
    const same = (a,b) => JSON.stringify(a) === JSON.stringify(b)
    const last = () => thread.turns.at(-1)
    box.value = thread.text
    box.oninput = () => { thread.text = box.value }
    function paint() {
        if (box.value !== thread.text) box.value = thread.text
        const latest = last()
        find('[data-clear-chat]').hidden = !thread.turns.length && !thread.busy
        find('.prompts').hidden = !!thread.turns.length || !!thread.busy
        find('form button').disabled = !!thread.busy
        box.placeholder = latest ? 'What else should change?' : 'How should I change this email?'
        log.innerHTML = thread.turns.map(t => `<div class="my-message">${esc(t.prompt)}</div>
          <div class="revision"><b>${esc(t.subject)}</b><p>${esc(t.lead)}</p>
          <small>${d.keys.length===1?'Item unchanged':d.keys.length+' items unchanged'}</small><p>${esc(t.ask)}</p>
          ${t.applied?'<small>Applied to draft</small>':t===latest&&!thread.busy&&!thread.error&&!t.stale?'<button type="button" class="primary" data-apply>Apply changes</button>':''}</div>`).join('') +
          (thread.busy?`<div class="my-message">${esc(thread.busy)}</div><small class="thinking">Revising and checking…</small>`:'') +
          (thread.error?`<p class="warn">${esc(thread.error)}</p>`:'')
        log.scrollTop = log.scrollHeight
        const apply = find('[data-apply]')
        if (apply) apply.onclick = () => {
            if (!same(read(),latest.original)) {
                latest.stale = true
                thread.error = 'The email changed. Ask again to revise the current wording.'
                return paint()
            }
            for (const key of ['subject','lead','ask']) $(key+n).value = latest[key]
            $('lead'+n).dataset.original = JSON.stringify([latest.lead,latest.ask])
            $('lead'+n).dataset.writer = model.label+', '+model.model
            latest.applied = true
            thread.error = ''
            dirty(n)
            paint()
            notify('Applied to the draft. Review it before approving.')
        }
    }
    thread.paint = paint
    find('[data-clear-chat]').onclick = () => {
        conversations.delete(d.name)
        mountEditor(n)
    }
    for (const chip of host.querySelectorAll('.prompts button')) chip.onclick = () => {
        box.value = thread.text = chip.textContent
        box.focus()
    }
    box.onkeydown = e => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault()
            form.requestSubmit()
        }
    }
    form.onsubmit = async e => {
        e.preventDefault()
        if (thread.busy || pending) return
        if (!model) return startWriter(n,'nano')
        const prompt = box.value.trim()
        if (!prompt) return box.focus()
        const original = read(), prior = last()
        const follow = prior && !prior.stale && (prior.applied ?
            same(original,{subject:prior.subject,lead:prior.lead,ask:prior.ask}) : same(original,prior.original))
        const current = follow ? {subject:prior.subject,lead:prior.lead,ask:prior.ask} : original
        const history = follow ? [...prior.history,prior.prompt].slice(-4) : []
        thread.busy = prompt
        thread.text = box.value = thread.error = ''
        paint()
        try {
            const answer = await call('model',{config:model,task:'chat',name:d.name,style:prompt,current,history})
            if(model.provider==='nano' && follow && !/\b(restore|revert|undo|previous|original)\b/i.test(prompt)){
                const signature=t=>[t.subject,t.lead,t.ask].map(v=>v.toLowerCase().replace(/[\s\p{P}]+/gu,'')).join('|')
                if(thread.turns.slice(-4).some(t=>signature(t)===signature(answer))){
                    throw Error('Gemini Nano repeated an earlier version. Your draft is unchanged. Try specifying a phrase to add or remove.')
                }
            }
            thread.turns.push({...answer,prompt,original,history})
        } catch(error) {
            thread.error = error.message
            if (!thread.text) thread.text = prompt
        } finally {
            thread.busy = ''
            if (conversations.get(d.name) === thread) thread.paint()
        }
    }
    paint()
}

async function copyApproved(n) {
    const d=data.drafts[n]
    if(d.status!=='Approved'||d.hold||!Object.values(d.checks).every(Boolean))return
    const text=['From: '+d.owners.join(' and '),'To: '+d.email,d.copy?'Copy: '+d.copy:'','Subject: '+d.subject].filter(Boolean).join('\n')+'\n\n'+d.body
    try{
        await navigator.clipboard.writeText(text)
        notify('Approved draft copied. Nothing sent.')
    }catch{
        const copy=$('copy'+n)
        copy.hidden=false
        copy.value=text
        copy.focus()
        copy.select()
        notify('Use your keyboard to copy the selected text.')
    }
}

function resizeLetters() {
    for(const field of document.querySelectorAll('.letter textarea:not([hidden])')){
        field.style.height='auto'
        field.style.height=Math.max(42,field.scrollHeight+3)+'px'
    }
}

// Tone is a wording choice, independent of the register's reminder stage.
const toneNames = ['Warm', 'Courteous', 'Neutral', 'Concise', 'Direct', 'My wording']
const toneKeys = ['Warmer', 'Courteous', 'Neutral', 'Shorter', 'More direct']
const toneMemory = new WeakMap()

function toneWords(d, state, position) {
    return position === 5 ? state.original : d.quick[toneKeys[position]]
}

function syncTone(n) {
    const d = data.drafts[n]
    const {lead,ask,source} = draftPayload(n,'check')
    let state = toneMemory.get(d)
    // Keep manual and chat revisions separate from the five presets.
    const current = state && toneWords(d,state,state.position)
    if (!current || current[0] !== lead || current[1] !== ask) {
        const match = toneKeys.findIndex(k=>d.quick[k][0]===lead && d.quick[k][1]===ask)
        state = {original:[lead,ask],source,position:match<0?5:match}
        toneMemory.set(d,state)
    }
    const slider = $('tone'+n)
    if (slider) {
        const stop=state.position===5?2:state.position
        $('restoreTone'+n).hidden=lead===state.original[0] && ask===state.original[1]
        slider.value = stop
        const label = state.position===5 && state.source==='Built-in writer' ? 'Neutral' : toneNames[state.position]
        slider.setAttribute('aria-valuetext',label)
        slider.style.setProperty('--position',stop*25+'%')
        $('toneLabel'+n).textContent = label
    }
    return state
}

function setTone(n,position) {
    const d=data.drafts[n]
    if (d.status !== 'Draft' || !$('lead'+n)) return
    const state=syncTone(n)
    if (state.position===position) return
    state.position=position
    const [lead,ask]=toneWords(d,state,position)
    const opening=$('lead'+n)
    opening.value=lead
    $('ask'+n).value=ask
    opening.dataset.original=JSON.stringify([lead,ask])
    opening.dataset.writer=position===5 ? state.source : 'Tone preset · '+toneNames[position]
    dirty(n)
}

function bindTone(n) {
    const slider=$('tone'+n)
    if(!slider)return
    syncTone(n)
    slider.oninput=()=>setTone(n,Number(slider.value))
    $('neutralTone'+n).onclick=()=>setTone(n,2)
    $('restoreTone'+n).onclick=()=>setTone(n,5)
    $('compareTones'+n).onclick=()=>compareTones(n)
}

function compareTones(n) {
    const draft=data.drafts[n], state=syncTone(n)
    const {subject,extra}=draftPayload(n,'check')
    const modal=$('tones')
    const positions=[state.position,state.position===4?0:4]
    const signature=position=>JSON.stringify(toneWords(draft,state,position))
    // A saved draft may already use one of the presets.
    if(signature(positions[0])===signature(positions[1]))positions[1]=0
    modal.innerHTML=`<div class="spread"><h2 id="tonesTitle">Compare tones</h2><button id="closeTones">Close</button></div>
        <div class="spread"><p><b>${esc(draft.name)}</b> · ${esc(draft.email)}</p>${tag(draft.stage)}</div>
        ${draft.copy?'<small>Copy · '+esc(draft.copy)+'</small>':''}
        <p>${esc(subject||draft.standardSubject)}</p>
        <div class="tone-pair">${positions.map((pos,i)=>`<section>
            <label>Version ${i+1}<select aria-label="Tone for version ${i+1}">${toneNames.map((name,j)=>`<option value="${j}" ${j===pos?'selected':''}>${name}</option>`).join('')}</select></label>
            <p>Hi ${esc(draft.name.split(' ')[0])},</p>
            <p class="tone-wording"></p><div class="facts">${esc(draft.lines.join('\n\n'))}</div>
            <p class="tone-wording"></p>${extra?'<p>'+esc(extra)+'</p>':''}
            ${draft.copying?'<p>'+esc(draft.copying)+'</p>':''}
            <p>Thanks,<br>${esc(draft.owners.join(' and '))}</p>
            <button class="primary"></button></section>`).join('')}</div>
        <small>Only the highlighted wording changes. Review and approve the email after choosing a version.</small>`
    const panels=modal.querySelectorAll('section')
    function paint() {
        panels.forEach((panel,i)=>{
            const position=positions[i], select=panel.querySelector('select')
            for(const option of select.options)option.disabled=signature(Number(option.value))===signature(positions[1-i])
            const words=toneWords(draft,state,position)
            panel.querySelectorAll('.tone-wording').forEach((p,j)=>p.textContent=words[j])
            const use=panel.querySelector('button')
            use.textContent=position===state.position?'Keep current wording':position===5?'Restore my wording':'Use '+toneNames[position].toLowerCase()+' wording'
            use.onclick=()=>{
                modal.close()
                if(data.drafts[n]===draft && $('tone'+n))setTone(n,position)
            }
            select.onchange=()=>{positions[i]=Number(select.value);paint()}
        })
    }
    paint()
    $('closeTones').onclick=()=>modal.close()
    modal.onclose=()=>modal.replaceChildren()
    modal.showModal()
}

function cards() {
    const ds = data.drafts
    if (!ds.length) {
        $('view').innerHTML = '<div class="panel">No emails to write. Nothing overdue is ready for a reminder.</div>';
        return
    }
    if(ds.length<2)compare=false
    const names = ds.map(d => d.name)
    pair = pair.filter(n => names.includes(n))
    for (let s of ['Friendly', 'Firm', ...ds.map(d => d.stage)]) {
        if (pair.length >= 2) break
        if (pair.length && ds.find(d => d.name === pair[0]).stage === s && ds.some(d => d.stage !== s)) continue
        let option = ds.find(d => d.stage == s && !pair.includes(d.name))
        if (option) pair.push(option.name)
    }
    const open = ds.filter(d => !d.hold)
    const reviewed = open.filter(d => d.status !== 'Draft').length
    const held = ds.length - open.length
    const sent = data.sent.length
    const connected = typeof connection !== 'undefined' && connection
    const state = d => d.hold ? 'On hold' : d.status === 'Draft' ? '' : d.status
    const shown = pair.slice(0, compare ? 2 : 1)
    $('view').innerHTML = `<div class="spread toolbar"><div class="progress"><b>${reviewed + sent} of ${open.length + sent} reviewed</b><span class="track"><i style="width:${100 * (reviewed + sent) / Math.max(1, open.length + sent)}%"></i></span>${sent ? `<small>${sent} sent</small>` : ''}${held ? `<small>${held} on hold until the workbook is fixed</small>` : ''}</div><div class="line"><button hidden id="enableNano" class="primary">Enable free AI</button><button id="connectionLabel" onclick="startWriter(${names.indexOf(pair[0])})">${connected?esc(connection.label)+' settings':'Connect a model'}</button>${connected?`<button class="rewrite" onclick="writeAll()">Write all with ${esc(connection.label)}</button>`:''}<button id="compareRecipients" aria-pressed="${compare}" ${ds.length<2&&!compare?'disabled':''}>${compare?'One at a time':'Compare recipients'}</button></div></div>
    <div class="${compare?'grid compare':'desk'}">${compare?'':`<div class="queue" role="group" aria-label="Choose a draft">${stageOrder.map(s=>{
        const list=ds.filter(d=>d.stage===s)
        return list.length?`<h3><i class="dot ${s}"></i>${s}</h3>`+list.map(d=>`<button data-person="${names.indexOf(d.name)}" ${d.name===pair[0]?'aria-current="true"':''}>${esc(d.name)}<small>${d.status==='Approved'?'✓ Approved':state(d)||d.keys.length+(d.keys.length===1?' item':' items')}</small></button>`).join(''):''
    }).join('')}</div>`}` + shown.map((name, j) => {
        const n = names.indexOf(name),
            d = ds[n],
            locked = d.status != 'Draft',
            buffer = edits.get(name) || d,
            edited = edits.has(name),
            passed = Object.values(d.checks).filter(Boolean).length
        return `<article class="panel mail"><div class="spread">${compare?`<select aria-label="Compare recipient ${j+1}" onchange="choosePerson(${j},+this.value)">${queue().map(x=>`<option value="${names.indexOf(x.name)}" ${x.name===name?'selected':''}>${esc(x.name)}${state(x)?' ('+state(x).toLowerCase()+')':''}</option>`).join('')}</select>`:`<h2>${esc(d.name)}</h2>`}${tag(d.stage)}</div>
 <dl><dt>To</dt><dd>${esc(d.email)}</dd>${d.copy?`<dt>Copy</dt><dd>${esc(d.copyName)}, ${esc(d.copy)}</dd>`:''}<dt>From</dt><dd>${esc(d.owners.join(' and '))}</dd><dt>Subject</dt><dd>${locked?`<b>${esc(d.subject)}</b>`:`<input id="subject${n}" aria-label="Subject" maxlength="150" value="${esc(buffer.subject??d.subject)}" oninput="dirty(${n})">`}</dd></dl>
 ${locked?'':`<div class="quick" role="group" aria-label="Quick edits">${compare?Object.keys(d.quick).map(q=>`<button onclick="quickEdit(${n},'${q}')">${q}</button>`).join(''):`
 <div class="tone-strip">
   <div class="spread"><label for="tone${n}">Tone · <output id="toneLabel${n}">Neutral</output></label><button id="compareTones${n}">Compare tones</button></div>
   <input type="range" min="0" max="4" step="1" value="2" id="tone${n}" aria-label="Email tone" aria-describedby="toneHint${n}">
   <div class="tone-scale"><span>Warm</span><button class="link" id="neutralTone${n}">Neutral</button><span>Direct</span></div>
   <small id="toneHint${n}">Slide to change the opening and request. Choose Neutral for a balanced tone.</small>
   <button hidden class="link" id="restoreTone${n}">Restore my wording</button>
 </div>`}<button id="addNote${n}" ${buffer.extra?'hidden':''} onclick="openNote(${n})">Add a note</button></div>`}
 ${d.hold?'<p class="warn">On hold. '+esc(d.fix)+'</p>':''}
 <div class="letter"><p>Hi ${esc(name.split(' ')[0])},</p>
 <textarea aria-label="Opening" id="lead${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(buffer.lead)}</textarea>
 <div class="facts">${esc(d.lines.join('\n\n'))}</div>
 <textarea aria-label="Request" id="ask${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(buffer.ask)}</textarea>
 <textarea aria-label="Your note" id="extra${n}" maxlength="400" placeholder="Add a sentence of your own" ${buffer.extra?'':'hidden'} ${locked?'readonly':''} oninput="dirty(${n})">${esc(buffer.extra||'')}</textarea>
 ${d.copying?`<p>${esc(d.copying)}</p>`:''}<p>Thanks,<br>${esc(d.owners.join(' and '))}</p></div>
 ${locked||d.hold?'':`<section class="chat-editor" id="editor${n}"></section>`}
 <details ${passed<6?'open':''}><summary id="checkLabel${n}">${passed} of 6 checks passed</summary><div id="checks${n}" class="checklist">${checks(d.checks, d.tips)}</div><small>Wording from ${esc(d.source === 'Built-in writer' ? 'the built-in writer' : d.source === 'Edited' ? 'your edits' : d.source === 'Quick edit' ? 'a quick edit' : d.source)}. Item details come from the workbook and stay fixed.</small></details>
 <details><summary>${d.keys.length===1?'Item in this email':d.keys.length+' items in this email'}</summary>${data.rows.filter(i=>d.keys.includes(i.key)).map(i=>`<div class="source"><div><b>${esc(i.item)}</b><small>${esc(i.key)}, Register row ${i.registerRow}. ${esc(i.reason)}</small>${i.note?`<small>Note: ${esc(i.note)}</small>`:''}</div><button onclick="receipt(data.rows[${data.rows.indexOf(i)}].key)">Mark received</button></div>`).join('')}</details>
 <div class="line mail-actions"><button onclick="reportFor(data.drafts[${n}].name)">Person report</button>${locked?tag(d.status)+(d.status==='Approved'?`<button class="primary" onclick="copyApproved(${n})">Copy email</button><button onclick="markSent(${n})">Mark as sent</button><button onclick="nextDraft()">Next email</button><textarea hidden readonly id="copy${n}" aria-label="Approved email"></textarea>`:'')+`<button onclick="decision(${n},'edit')">Edit</button>`:`<button class="primary" id="approve${n}" ${ready(d)?'':'disabled'} onclick="decision(${n},'approve')">Approve</button><button onclick="decision(${n},'skip')">Skip</button><button id="save${n}" ${edited?'':'hidden'} onclick="decision(${n},'edit')">Save edits</button><button id="reset${n}" ${edited||d.source!=='Built-in writer'?'':'hidden'} onclick="decision(${n},'reset')">Reset wording</button>`}</div></article>`
    }).join('') + '</div>'
    $('view').querySelector('.queue')?.addEventListener('click', e => {
        const button = e.target.closest('[data-person]')
        if (!button) return
        choosePerson(0, +button.dataset.person)
        $('view').querySelector('.queue [aria-current]')?.focus({preventScroll: true})
    })
    $('compareRecipients').onclick=()=>{compare=!compare;cards()}
    if(!connected) offerNano(names.indexOf(pair[0]))
    for (const name of shown) mountEditor(names.indexOf(name))
    resizeLetters()
    for (const [name, edit] of [...edits]) {
        const n = names.indexOf(name)
        if ($('approve' + n)) {
            $('lead' + n).dataset.original = JSON.stringify([edit.lead, edit.ask])
            $('lead' + n).dataset.writer = edit.source
            dirty(n)
        }
    }
    if(!compare)bindTone(names.indexOf(pair[0]))
}

function choosePerson(j, n) {
    if (pair.includes(data.drafts[n].name)) pair.reverse();
    else pair[j] = data.drafts[n].name;
    cards()
}

function checks(set, tips = []) {
    return Object.entries(set).map(([k, v]) => '<span class="' + (v ? 'good' : 'warn') + '">' + (v ? '✓ ' : '✕ ') + esc(k) + '</span>').join('')
        + tips.map(t => '<strong class="tip">' + esc(t) + '</strong>').join('')
}

function draftPayload(n, action) {
    let d = data.drafts[n],
        lead = $('lead' + n).value,
        ask = $('ask' + n).value,
        subject = $('subject' + n)?.value ?? d.subject,
        extra = $('extra' + n).value
    return {
        action,
        name: d.name,
        lead,
        ask,
        subject,
        extra,
        source: $('lead' + n).dataset.original === JSON.stringify([lead, ask]) ? $('lead' + n).dataset.writer : lead == d.lead && ask == d.ask ? d.source : 'Edited'
    }
}
const delays = {}

function dirty(n) {
    syncTone(n)
    resizeLetters()
    const button = $('approve' + n),
        pane = $('checks' + n),
        label = $('checkLabel' + n),
        payload = draftPayload(n, 'check'),
        d = data.drafts[n],
        changed = ['lead', 'ask', 'subject', 'extra'].some(k => payload[k] !== (d[k] || ''))
    if (changed) edits.set(payload.name, payload)
    else edits.delete(payload.name)
    $('save' + n).hidden = !changed
    $('reset' + n).hidden = !changed && d.source === 'Built-in writer'
    label.textContent = 'Checking…'
    button.disabled = true
    clearTimeout(delays[n])
    delays[n] = setTimeout(async () => {
        if (!button.isConnected) return
        const current = () => button.isConnected && ['lead', 'ask', 'subject', 'extra'].every(k => payload[k] === $(k + n).value)
        try {
            const res = await call('action', payload)
            if (!current()) return
            const passed = Object.values(res.checks).filter(Boolean).length
            pane.innerHTML = checks(res.checks, res.tips)
            label.textContent = passed + ' of 6 checks passed' + (changed ? ', unsaved edits' : '')
            if (passed < 6) pane.closest('details').open = true
            button.disabled = passed < 6 || d.hold
        } catch (e) {
            if (!current()) return
            label.textContent = 'Could not check this wording'
            pane.innerHTML = '<span class="warn">' + esc(e.message) + '</span><button type="button">Check again</button>'
            pane.querySelector('button').onclick = () => dirty(n)
            pane.closest('details').open = true
        }
    }, 250)
}

function quickEdit(n, name) {
    const [lead, ask] = data.drafts[n].quick[name]
    $('lead' + n).value = lead
    $('ask' + n).value = ask
    $('lead' + n).dataset.original = JSON.stringify([lead, ask])
    $('lead' + n).dataset.writer = 'Quick edit'
    dirty(n)
}

function openNote(n) {
    $('addNote' + n).hidden = true
    $('extra' + n).hidden = false
    resizeLetters()
    $('extra' + n).focus()
}

function markSent(n) {
    const name = data.drafts[n].name
    act({action: 'send', name}, 'Recorded. ' + name + ' moves to Waiting for ' + data.gap + ' days', () => act({action: 'unsend', name}, 'Sent mark removed'))
}

function decision(n, action) {
    const p = draftPayload(n, action), d = data.drafts[n]
    if (action === 'approve') return act({...p, confirmed: true}, 'Approved. Nothing was sent.', () => {
        const again = data.drafts.findIndex(x => x.name === d.name)
        if (tab === 'Drafts' && $('lead' + again)) decision(again, 'edit')
        else act({...p, action: 'edit'}, 'Reopened')
    })
    if (action === 'reset') {
        return confirmDecision('Reset the wording?', 'This replaces your wording with the built-in version.', 'Reset wording', () => act(p, 'Wording reset'))
    }
    act(p, action === 'skip' ? 'Skipped' : d.status === 'Draft' ? 'Edits saved' : 'Reopened')
}

let draftReply = {name: '', text: ''}

let replyRequest=0
function replies() {
    const model=typeof connection!=='undefined'&&connection
    const names = [...new Set(data.rows.map(i => i.name))].sort()
    $('view').innerHTML = `<div class="grid"><section class="panel"><h2>Paste a reply</h2>
 <label>From<select id="person">${names.map(n=>`<option ${n===draftReply.name?'selected':''}>${esc(n)}</option>`).join('')}</select></label><label>Reply<textarea id="reply" rows="8" maxlength="6000" placeholder="The grading plan will be ready Thursday.">${esc(draftReply.text)}</textarea></label>
 <div class="line">${model?`<button class="primary" onclick="analyzeReply(true)">Suggest with ${esc(model.label)}</button>`:'<button id="replyConnect">Connect a model</button>'}
 <button class="${model?'':'primary'}" onclick="analyzeReply(false)">Match by keywords</button></div>
 <small class="pad">${model?'The model receives the reply and this person’s open item descriptions.':'Use a connected model for suggested updates, or match locally by keywords.'} Review each quote before saving. A note never marks an item received.</small></section>
 <section class="panel"><h2>Suggested notes</h2><div id="suggestions"></div></section></div>`
    if(!model)$('replyConnect').onclick=()=>startWriter()
    $('reply').oninput = $('person').onchange = () => {
        draftReply = {name: $('person').value, text: $('reply').value}
        clearSuggestions()
    }
    clearSuggestions()
}

function clearSuggestions() {
    replyRequest++
    replyUpdates = [];
    $('suggestions').textContent = 'Suggestions appear here for you to confirm.'
}

async function analyzeReply(remote) {
    let reply = $('reply').value,
        name = $('person').value,
        pane = $('suggestions')
    const request=++replyRequest
    if(!reply.trim()){pane.textContent='Paste a reply first.';return}
    pane.textContent = 'Reading the reply…'
    try {
        const res = remote
            ? await call('model', {task: 'reply', config: connection, reply, name})
            : await call('action', {action: 'analyze', reply, name})
        if (request!==replyRequest || !pane.isConnected || $('reply').value != reply || $('person').value != name) return
        replyUpdates = res.updates
        pane.innerHTML = replyUpdates.map((u, i) => `<div class="info"><label><input type="checkbox" id="update${i}" checked> ${esc(u.kind)}: ${esc(data.rows.find(r=>r.key==u.key).item)}</label><small>${esc(u.key)}: “${esc(u.quote)}”</small></div>`).join('') + (replyUpdates.length ? '<button class="primary" onclick="saveNotes()">Save as notes</button>' : 'No clear match. Name the item or its ID, or update the workbook yourself.')
    } catch (e) {
        if(request===replyRequest)pane.textContent = e.message
    }
}

async function saveNotes() {
    const name = $('person').value
    const selected = replyUpdates.filter((u, i) => $('update' + i).checked)
    const draft = data.drafts.find(d => d.name === name && selected.some(u => d.keys.includes(u.key)))
    if (draft && edits.has(name) && !confirm('Saving this note discards your unsaved edits to ' + name + '. Continue?')) return
    if (!draft && edits.has(name)) {
        const typed = edits.get(name)
        if (await act({action: 'note', name, reply: $('reply').value, selected}, 'Note saved')) edits.set(name, typed)
        return
    }
    await act({action: 'note', name, reply: $('reply').value, selected}, 'Note saved. See it under History on the item.')
}

window.addEventListener('resize',resizeLetters)
document.addEventListener('dragover', e => {
    if (!e.dataTransfer?.types.includes('Files')) return
    e.preventDefault()
    document.body.classList.add('dropping')
})
document.addEventListener('dragleave', e => {
    if (!e.relatedTarget) document.body.classList.remove('dropping')
})
document.addEventListener('drop', e => {
    if (!e.dataTransfer?.files.length) return
    e.preventDefault()
    document.body.classList.remove('dropping')
    loadFile(e.dataTransfer.files[0])
})
window.addEventListener('beforeunload', e => {
    if (edits.size) e.preventDefault()
})

// The preview, downloadable document and print view share the same snapshot.
// Only the selected person's register fields leave this page.
function reportFor(person) {
    const modal = $('reports')
    const names = [...new Set([...data.rows, ...data.closed].map(r => r.name).filter(Boolean))].sort()
    if (!names.length) return notify('No named people in this workbook.')
    modal.innerHTML = `<div class="spread"><label>Person <select id="reportName">${names.map(n =>
        `<option ${n===person?'selected':''}>${esc(n)}</option>`).join('')}</select></label>
        <button id="closeReport">Close</button></div>
        <div id="snapshot"></div><div class="line">
        <button class="primary" id="saveReport">Download report</button>
        <button id="printReport">Print or save as PDF</button></div>`
    $('closeReport').onclick = () => modal.close()
    $('printReport').onclick = () => window.print()
    const select = $('reportName')
    select.onchange = () => {
        const name = select.value
        const rows = data.rows.filter(r => r.name === name).sort((a,b) => (a.due || '9999').localeCompare(b.due || '9999'))
        const closed = data.closed.filter(r => r.name === name)
        const late = rows.filter(r => r.late > 0).length
        const missing = rows.filter(r => r.late === null).length
        const counts = [['Overdue',late,'#c54246'],['Not yet late',rows.length-late-missing,'#3978bf'],
            ['Missing date',missing,'#b16e11'],['Received',closed.filter(r=>r.status==='Received').length,'#158061'],
            ['Cancelled',closed.filter(r=>r.status==='Cancelled').length,'#767681']]
        const draft = data.drafts.find(d => d.name===name)
        const markup = `<section class="brief"><small>Relay · Work summary · ${esc(data.today)}</small>
          <h2>${esc(name)}</h2><p>${rows.length} open · ${rows.filter(r=>r.block).length} blocking other work</p>
          <div class="bands" aria-hidden="true">${counts.map(([,n,color])=>n?`<i style="flex:${n};background:${color}"></i>`:'').join('')}</div>
          <p>${counts.filter(([,n])=>n).map(([label,n])=>label+' '+n).join(' · ')}</p>
          <p>${draft?esc(draft.stage)+' reminder · '+(draft.hold?'On hold':esc(draft.status))+' · '+draft.keys.length+' included':'No current reminder'}</p>
          ${rows.map(r=>`<article><b>${esc(r.item)}</b><div>${esc(r.project)} · ${esc(r.key)} · ${esc(r.priority)} priority</div>
            <div>Due ${esc(r.due||'date missing')}${r.late>0?' · '+r.late+' days late':''} · ${esc(stageName(r.stage))}${r.resume?' until '+esc(r.resume):''}</div>
            <div>Previous reminders · ${esc(r.count)}${r.last?' · Last '+esc(r.last):''}</div>
            ${r.block?'<div>Holding up '+esc(r.block)+'</div>':''}
            ${r.issues.length?'<div>Check · '+esc(r.issues.join(' · '))+'</div>':''}</article>`).join('')}
          ${closed.map(r=>`<article><b>${esc(r.item)}</b><div>${esc(r.project)} · ${esc(r.key)} · ${esc(r.status)} ${esc(r.date)}</div></article>`).join('')}
          </section>`
        $('snapshot').innerHTML = markup
        $('saveReport').onclick = () => {
            const doc = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(name)} · Work summary</title>
            <style>body{max-width:680px;margin:auto;padding:5%;font:15px/1.5 system-ui;color:#202327;overflow-wrap:anywhere}h2{font-size:28px;margin:8px 0}.bands{display:flex;height:10px;border-radius:6px;overflow:hidden;print-color-adjust:exact}article{border-top:1px solid #ddd;padding:12px 0;break-inside:avoid}</style>${markup}</html>`
            const link = document.createElement('a')
            link.href = URL.createObjectURL(new Blob([doc],{type:'text/html;charset=utf-8'}))
            link.download = 'Relay-'+name.replace(/[^a-z0-9-]+/gi,'-')+'-'+data.today+'.html'
            link.click()
            setTimeout(()=>URL.revokeObjectURL(link.href),30000)
        }
    }
    select.onchange()
    modal.showModal()
}
