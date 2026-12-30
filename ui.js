const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", "&#39;")
const tag = t => '<span class="tag ' + esc(t) + '">' + esc(t) + '</span>'
let data, tab = 'Overview',
    timer, pair = [],
    replyUpdates = [],
    pending = false

function notify(message) {
    $('toast').textContent = message;
    $('toast').hidden = false
    clearTimeout(timer);
    timer = setTimeout(() => $('toast').hidden = true, 4800)
}
async function post(path, payload) {
    const r = await fetch(path, {
        method: 'POST',
        headers: {
            'X-Relay': '2'
        },
        body: path == '/load' ? payload : JSON.stringify({
            ...payload,
            id: data.id,
            revision: data.version
        })
    })
    if (!r.ok) throw Error(await r.text())
    return path == '/export' ? r.blob() : r.json()
}
async function loadFile(f) {
    if (!f) return
    try {
        if (pending) return
        if (edits.size && !confirm('Changing workbooks discards unsaved wording. Continue?')) return
        pending = true
        notify('Opening workbook…')
        let [next] = await Promise.all([post('/load', f), lazy('dashboard')]);
        $('toast').hidden = true
        compare = false
        edits.clear()
        data = next;
        pair = [];
        $('filename').textContent = f.name;
        $('export').hidden = false;
        go('Overview')
    } catch (e) {
        notify(e.message)
    } finally {
        pending = false
    }
}
$('file').onchange = e => {
    loadFile(e.target.files[0]);
    e.target.value = ''
}
async function download() {
    try {
        let b = await post('/export', {}),
            a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = 'Relay-updated.xlsx';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    } catch (e) {
        notify(e.message)
    }
}
async function act(payload, message) {
    if (pending) return
    pending = true;
    document.body.style.cursor = 'progress'
    try {
        const next = await post('/action', payload)
        if (payload.name) edits.delete(payload.name)
        if (['settings', 'defaults'].includes(payload.action)) edits.clear()
        if (payload.action === 'receive') {
            const affected = data.drafts.find(d => d.keys.includes(payload.key))
            if (affected) edits.delete(affected.name)
        }
        const before=data.rows.filter(r=>r.late>0).length
        data = next;
        render();
        if(payload.action==='receive'){
            const after=data.rows.filter(r=>r.late>0).length
            if(after<before)message+=' · '+before+' → '+after+' overdue'
        }
        notify(message)
    } catch (e) {
        notify(e.message)
    } finally {
        pending = false;
        document.body.style.cursor = ''
    }
}

const modules = {}

function lazy(name) {
    if (!modules[name]) modules[name] = new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = '/' + name + '.js?v=3.3';
        script.onload = resolve
        script.onerror = () => {
            delete modules[name];
            reject(Error('Unable to load this tool. Please try again.'))
        }
        document.head.append(script)
    })
    return modules[name]
}
async function startWriter(n, config = false) {
    try {
        await lazy('studio');
        if (tab === 'Drafts' && $('lead' + n)) openWriter(n, config)
    } catch (e) {
        notify(e.message)
    }
}
let compare = false

function go(t) {
    tab = t;
    render();
    window.scrollTo(0, 0)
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
function drawElevation() {
    document.querySelector('.scene')?.append($('elevation').content.cloneNode(true))
}
drawElevation()
const symbols = {
    Overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
    Overdue:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M12 7v6m0 3v.3',
    'Due soon':'M4 5h16v16H4z M4 10h16M8 3v4m8-4v4m-8 7h3m2 0h3',
    'Data issues':'M12 3 2 21h20L12 3z M12 10v4m0 3v.2',
    Drafts:'M13 5H4v15h15v-9 M10 14l1-4 8-8 3 3-8 8-4 1z',
    Replies:'M9 5 3 11l6 6v-4c6 0 9 1 12 6 0-8-4-11-12-11z',
    Activity:'M4 5v5h5M4 10a8.5 8.5 0 1 1 1 7 M12 7v5l4 2',
    Settings:'M3 7h5m4 0h9M3 17h9m4 0h5 M12 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M16 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
}
function navigation() {
    document.body.classList.add('workspace')
    $('nav').hidden = $('open').hidden = $('foot').hidden = false
    const counts = {
        Overdue:data.rows.filter(r=>r.late>0).length,
        'Due soon':data.rows.filter(r=>r.stage==='Upcoming').length,
        'Data issues':data.rows.filter(r=>r.issues.length).length,
        Drafts:data.drafts.length
    }
    const groups = [
        ['Register',['Overview','Overdue','Due soon','Data issues']],
        ['Follow-ups',['Drafts','Replies']],
        ['Workspace',['Activity','Settings']]
    ]
    $('nav').innerHTML=groups.map(([heading,items])=>`<div class="nav-set"><div class="kicker">${heading}</div>${items.map(name=>`
        <button data-tab="${name}" ${name===tab?'aria-current="page"':''}>
          <svg aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[name]}"/></svg>
          ${name}${name in counts?`<span>${counts[name]}</span>`:''}
        </button>`).join('')}</div>`).join('')
    $('nav').onclick = e => {
        const button = e.target.closest('[data-tab]')
        if (button) go(button.dataset.tab)
    }
    $('heading').innerHTML = `<div class="spread"><h1>${esc(tab)}</h1><small>${data.today} &nbsp; / &nbsp; ${data.rows.length} of ${data.total} items open &nbsp; / &nbsp; ${data.gap} days between reminders${data.custom?' · Custom rules':''}</small></div>`
}

function render() {
    navigation()
    if (tab == 'Overview') {
        dashboard()
        const due = data.drafts.filter(d => !d.hold && d.status === 'Draft' && Object.values(d.checks).every(Boolean))
        const late = data.rows.filter(r=>r.late>0)
        const breakdown = [
            ['In drafts',late.filter(r=>['Friendly','Firm','Escalate'].includes(r.stage)).length],
            ['Waiting',late.filter(r=>r.stage==='Wait').length],
            ['Need corrections',late.filter(r=>r.stage==='Review').length]
        ]
        $('view').insertAdjacentHTML('afterbegin', `<section class="guide">
            <div class="guide-copy"><div class="kicker">Today’s follow-ups</div><h2>${due.length?due.length+' reminder'+(due.length>1?'s':'')+' ready for review':'Review queue complete'}</h2>
            <p>${due.length?'Check each message before approval. Nothing is sent.':'Review missing details and conflicting dates.'}</p>
            <button class="primary" id="nextTask">${due.length?'Review drafts':'Check data issues'} &nbsp; →</button></div>
            <div class="breakdown"><h3>${late.length} overdue items</h3>
              <div class="strip" aria-hidden="true">${breakdown.map(([name,n])=>`<i style="flex:${n}"></i>`).join('')}</div>
              <div class="distribution">${breakdown.map(([name,n])=>`<div><b>${n}</b> ${name}</div>`).join('')}</div>
            </div></section>`)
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
    else if (tab == 'Activity') $('view').innerHTML = '<div class="panel"><h2>Workbook history</h2><p class="muted">Recorded on this computer. Reopen the same original file to resume.</p>' + (data.history.map(h => '<p class="pad"><small>' + esc(h.time) + '</small>' + esc(h.message) + '</p>').join('') || 'No decisions yet.') + '</div>'
    else register()
}

function confirmDecision(title, description, actionText, commit) {
    const modal=$('decisionDialog')
    modal.innerHTML=`<form method="dialog">
      <div class="kicker">Project register · ${esc(data.today)}</div>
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
    confirmDecision('Mark received?',r.project+' · '+r.item+' will leave the open register. Relay will rebuild any affected draft. Export Excel to keep the receipt in a new workbook.', 'Confirm receipt',()=>{
        pair=[]
        act({action:'receive',key}, key+' received')
    })
}

function settings() {
    $('view').innerHTML = `<div class="grid"><div class="panel"><h2>Reminder rules</h2><p>Workbook date · ${data.today}</p><form id="rules">${[['gap','Days between reminders'],['threshold','Reminders before escalation'],['window','Heads-up window in days']].map(([k,t])=>'<label>'+t+'<input id="'+k+'" type="number" min="1" max="365" required value="'+data[k]+'"></label>').join('')}
 <div class="line"><button class="primary">Apply rules</button><button type="button" onclick="changeRules(true)">Restore workbook rules</button></div></form><p class="muted">Changing rules rebuilds all drafts and clears current approvals. Decisions remain in Activity. Export saves the new settings.</p></div>
 <div class="panel"><h2>Writing and privacy</h2><p class="info">Connect a writing model in Drafts · OpenAI for replies ${data.cloud?'available on request':'not configured'}</p>
 <p>Relay inserts the register facts directly. Each draft has an editable opening and request. Check both for unsupported statements before approval.</p>
 <p>To enable optional OpenAI reply analysis, set OPENAI_API_KEY before starting Relay. Only select those actions with fictional material.</p><p>Project data stays in a local database.</p></div></div>`
    $('rules').onsubmit = e => {
        e.preventDefault();
        changeRules(false)
    }
}

function changeRules(reset) {
    if (!confirm('Rebuild all drafts and clear current approvals?')) return
    pair = [];
    act({
        action: reset ? 'defaults' : 'settings',
        gap: $('gap').value,
        threshold: $('threshold').value,
        window: $('window').value
    }, 'Reminder rules updated')
}

function review(name) {
    compare = false
    pair = [name];
    go('Drafts')
}

const edits = new Map()

function nextDraft() {
    const current = data.drafts.findIndex(d => d.name === pair[0])
    const ds = [...data.drafts.slice(current + 1), ...data.drafts.slice(0, current)].filter(d => d.status == 'Draft' && !d.hold && Object.values(d.checks).every(Boolean))
    if (!ds.length) return notify('No other drafts are ready.')
    review(ds[0].name)
}

// Show the actual batch results separately from each manager's edits.
function evidence() {
    const q=data.quality
    const cells=[
      [q.wordingPassed,q.drafts,'Drafts match stage wording','Original local openings and requests'],
      [q.itemsVerified,q.items,'Source items matched','Item, project, date and blocking detail'],
      [q.heldOutPassed,q.heldOutTotal,'Unseen combinations passed','Style combinations withheld from training'],
      [q.probesPassed,q.probesTotal,'Deliberate errors caught','Controlled tests, separate from the register']
    ]
    return `<details class="evidence"><summary>Writer results <span>Local model · before edits</span></summary>
    <div class="metrics">${cells.map(([n,total,title,explain])=>`<div><strong>${total?n+' / '+total:'—'}</strong><b>${title}</b><small>${explain}</small></div>`).join('')}</div>
    <p>Tests caught: ${esc(q.caught.join(', ')||'none')}. These are deliberately flawed examples, not mistakes found in your workbook.</p>
    <p>The local model learns from ${q.styleExamples} writing examples. These checks measure wording and source matches. They cannot judge every claim or assess an external writer. ${q.holds} original drafts have workbook issues that prevent approval.</p></details>`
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
    for(const field of document.querySelectorAll('.mail textarea:not([hidden])')){
        field.style.height='auto'
        field.style.height=Math.max(42,field.scrollHeight+3)+'px'
    }
}

function animateCount(node,value){
    if(!node)return
    try{
        if(!window.relayNumber || motion?.matches)throw Error()
        if(!node._flow)node._flow=window.relayNumber(node,value)
        else node._flow.update(value)
    }catch{
        node._flow=null
        node.textContent=value
    }
}

function cards() {
    const ds = data.drafts
    if (!ds.length) {
        $('view').innerHTML = '<p>No reminders due.</p>';
        return
    }
    const names = ds.map(d => d.name)
    pair = pair.filter(n => names.includes(n))
    for (let s of ['Friendly', 'Firm', ...ds.map(d => d.stage)]) {
        if (pair.length >= 2) break
        let option = ds.find(d => d.stage == s && !pair.includes(d.name))
        if (option) pair.push(option.name)
    }
    $('view').innerHTML = `<div class="spread"><h3>${ds.length} reminders · ${ds.filter(d=>d.status=='Approved').length} approved · ${ds.filter(d=>d.hold).length} on hold</h3><div class="line"><button id="connectionLabel" onclick="startWriter(${names.indexOf(pair[0])},true)">${typeof connection!=='undefined'&&connection?'Manage model':'Connect your model'}</button><button aria-pressed="${compare}" onclick="compare=!compare;cards()">${compare?'One at a time':'Compare drafts'}</button><button onclick="nextDraft()">Next to review →</button></div></div>${evidence()}<div class="${compare?'grid pad compare':'single'}">` + pair.slice(0, compare ? 2 : 1).map((name, j) => {
        const n = names.indexOf(name),
            d = ds[n],
            locked = d.status != 'Draft',
            buffer = edits.get(name) || d
        return `<article class="panel mail"><div class="spread"><select aria-label="Compare recipient ${j+1}" onchange="choosePerson(${j},+this.value)">${ds.map((x,k)=>`<option value="${k}" ${k==n?'selected':''}>${esc(x.name)} · ${x.keys.length} ${x.hold?'(hold)':x.status=='Draft'?'':x.status}</option>`).join('')}</select>${tag(d.stage)}</div>
 <p class="muted">To &nbsp; ${esc(d.email)}<br>${d.copy?'Copy &nbsp; '+esc(d.copyName)+' · '+esc(d.copy)+'<br>':''}From &nbsp; ${esc(d.owners.join(' and '))} · ${esc(d.source)}</p>
 ${d.hold?'<p class="warn">Approval on hold. '+esc(d.fix)+'</p>':''}
 ${locked?'':`<div class="spread pad"><small>Edit the opening and request. Item details stay fixed.</small><button class="rewrite" ${d.hold?'disabled':''} onclick="startWriter(${n})">Rewrite with my model</button></div>`}
 <h3 class="pad">${esc(d.subject)}</h3>Hi ${esc(name.split(' ')[0])},
 <textarea aria-label="Opening" id="lead${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(buffer.lead)}</textarea>
 <div class="facts">${esc(d.lines.join('\n\n'))}</div>
 <textarea aria-label="Request" id="ask${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(buffer.ask)}</textarea>
 Thanks,<br>${esc(d.owners.join(' and '))}
 <details><summary>Inspect ${d.keys.length} source item${d.keys.length==1?'':'s'}</summary>${data.rows.filter(i=>d.keys.includes(i.key)).map(i=>`<div class="info">${tag(i.stage)} ${esc(i.key)} · ${esc(i.item)}<p>Due ${i.due} · ${i.count} reminders · Last ${i.last||'none'} · ${esc(i.owner)}</p><p>Register row ${i.registerRow} · ${esc(i.reason)}</p><p>${esc(i.note)}</p><button onclick="receipt(data.rows[${data.rows.indexOf(i)}].key)">Mark received</button></div>`).join('')}</details>
 <details ${d.hold||!Object.values(d.checks).every(Boolean)?'open':''}><summary id="checkLabel${n}">${Object.values(d.checks).filter(Boolean).length} of 6 checks passed</summary><div id="checks${n}" class="checklist">${checks(d.checks)}</div></details>
 <div class="line mail-actions">${locked?tag(d.status)+(d.status==='Approved'?`<button class="primary" onclick="copyApproved(${n})">Copy approved draft</button><textarea hidden readonly id="copy${n}" aria-label="Approved email"></textarea>`:'')+`<button onclick="decision(${n},'edit')">Reopen</button>`:`<button class="primary" id="approve${n}" ${d.hold||!Object.values(d.checks).every(Boolean)?'disabled':''} onclick="decision(${n},'approve')">Approve draft</button><button onclick="decision(${n},'skip')">Skip</button><button onclick="decision(${n},'edit')">Save edits</button><button onclick="decision(${n},'reset')">Reset</button>`}</div></article>`
    }).join('') + '</div>'
    resizeLetters()
    for (const [name, edit] of edits) {
        const n = names.indexOf(name)
        if ($('approve' + n)) {
            $('lead' + n).dataset.original = JSON.stringify([edit.lead, edit.ask])
            $('lead' + n).dataset.writer = edit.source
            dirty(n)
        }
    }
}

function choosePerson(j, n) {
    if (pair.includes(data.drafts[n].name)) pair.reverse();
    else pair[j] = data.drafts[n].name;
    cards()
}

function checks(set) {
    return Object.entries(set).map(([k, v]) => '<span class="' + (v ? 'good' : 'warn') + '">' + (v ? '✓ ' : '✕ ') + esc(k) + '</span>').join('')
}

function draftPayload(n, action) {
    let d = data.drafts[n],
        lead = $('lead' + n).value,
        ask = $('ask' + n).value
    return {
        action,
        name: d.name,
        lead,
        ask,
        source: $('lead' + n).dataset.original === JSON.stringify([lead, ask]) ? $('lead' + n).dataset.writer : lead == d.lead && ask == d.ask ? d.source : 'Edited'
    }
}
const delays = {}

function dirty(n) {
    resizeLetters()
    let button = $('approve' + n),
        pane = $('checks' + n),
        payload = draftPayload(n, 'check')
    edits.set(payload.name, payload)
    $('checkLabel' + n).textContent = 'Checking edits…'
    button.disabled = true;
    pane.textContent = 'Checking edits…'
    clearTimeout(delays[n]);
    delays[n] = setTimeout(async () => {
        if (!button.isConnected) return
        try {
            let res = await post('/action', payload)
            if (button.isConnected && payload.lead == $('lead' + n).value && payload.ask == $('ask' + n).value) {
                pane.innerHTML = checks(res.checks);
                $('checkLabel' + n).textContent = Object.values(res.checks).filter(Boolean).length + ' of 6 checks passed'
                if (!Object.values(res.checks).every(Boolean)) pane.closest('details').open = true
                button.disabled = !Object.values(res.checks).every(Boolean) || data.drafts[n].hold
            }
        } catch (e) {
            if (button.isConnected) notify(e.message)
        }
    }, 250)
}

function decision(n, action) {
    let p = draftPayload(n, action)
    if(action==='approve'){
        const d=data.drafts[n]
        return confirmDecision('Approve for '+d.name+'?',d.stage+' · '+d.keys.length+' item'+(d.keys.length===1?'':'s')+(d.copy?' · Copy to '+d.copyName:'')+'. Confirm that the wording, recipients and dates are correct. No email will be sent.', 'Confirm approval',()=>{
            act({...p,confirmed:true},'Approved · Nothing sent')
        })
    }
    
    act(p, {
        skip: 'Skipped',
        edit: 'Draft saved',
        reset: 'Local wording restored',

    } [action])
}

function replies() {
    const names = [...new Set(data.rows.map(i => i.name))].sort()
    $('view').innerHTML = `<div class="grid"><section class="panel"><h2>Review an incoming reply</h2><p>Match a fictional message to open items. The original dates and status stay unchanged.</p>
 <select id="person" aria-label="Reply sender">${names.map(n=>'<option>'+esc(n)+'</option>').join('')}</select><textarea aria-label="Reply text" id="reply" rows="8" maxlength="6000" placeholder="Paste a fictional reply here"></textarea>
 <div class="line"><button class="primary" onclick="analyzeReply(false)">Match locally</button><button ${data.cloud?'':'disabled'} onclick="analyzeReply(true)">Analyze with OpenAI</button></div><p class="muted">Local matching uses keywords. OpenAI is optional. Keep relative dates as written until confirmed.</p></section>
 <section class="panel"><h2>Evidence and suggested notes</h2><div id="suggestions"></div></section></div>`
    $('reply').oninput = $('person').onchange = clearSuggestions;
    clearSuggestions()
}

function clearSuggestions() {
    replyUpdates = [];
    $('suggestions').textContent = 'Choose the sender and match a reply to review suggestions.'
}

async function analyzeReply(remote) {
    if (remote && !confirm('Send this fictional reply and the selected person’s open item descriptions and references to OpenAI?')) return
    let reply = $('reply').value,
        name = $('person').value,
        pane = $('suggestions')
    pane.textContent = 'Matching evidence…'
    try {
        let res = await post('/action', {
            action: 'analyze',
            remote,
            reply,
            name
        })
        if (!pane.isConnected || $('reply').value != reply || $('person').value != name) return
        replyUpdates = res.updates
        pane.innerHTML = '<p class="muted">' + (remote ? 'OpenAI' : 'Local keyword matching') + ' · Only select supported updates</p>' + replyUpdates.map((u, i) => `<div class="info"><label><input type="checkbox" id="update${i}"> ${esc(u.kind)} · ${esc(u.key)}</label><p>${esc(data.rows.find(r=>r.key==u.key).item)}</p>“${esc(u.quote)}”</div>`).join('') + (replyUpdates.length ? '<button class="primary" onclick="saveNotes()">Confirm selected notes</button><small>Resets the affected recipient’s draft. Nothing is marked received.</small>' : 'No clear matches. Review the register manually.')
    } catch (e) {
        pane.textContent = e.message
    }
}

function saveNotes() {
    act({
        action: 'note',
        name: $('person').value,
        reply: $('reply').value,
        selected: replyUpdates.filter((u, i) => $('update' + i).checked)
    }, 'Notes saved · Review in the timeline or Excel export')
}

const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)')
let frame = 0

function parallax() {
    if (frame || !window.requestAnimationFrame) return
    frame = requestAnimationFrame(() => {
        frame = 0
        const scene = document.querySelector('.scene')
        if (!scene) return
        const y = motion?.matches ? 0 : Math.min(window.scrollY, 650)
        for (const [k, v] of Object.entries({
                far: .14,
                mid: .08,
                near: .035
            })) scene.style.setProperty('--' + k, y * v + 'px')
    })
}
window.addEventListener('scroll', parallax, {
    passive: true
})
motion?.addEventListener?.('change', parallax)
window.addEventListener('resize',resizeLetters)
let magnet

function release() {
    if (magnet) {
        magnet.style.removeProperty('--mx');
        magnet.style.removeProperty('--my');
        magnet = null
    }
}
document.addEventListener('pointermove', e => {
    const b = e.target.closest('button.primary,button.lime')
    if (b !== magnet) release()
    if (!b || b.disabled || !finePointer?.matches || motion?.matches || e.pointerType !== 'mouse') return
    magnet = b
    const r = b.getBoundingClientRect()
    b.style.setProperty('--mx', ((e.clientX - r.left) / r.width - .5) * 7 + 'px')
    b.style.setProperty('--my', ((e.clientY - r.top) / r.height - .5) * 5 + 'px')
}, {
    passive: true
})
document.addEventListener('pointerout', e => {
    if (e.target === magnet) release()
})
document.addEventListener('keydown', release)
$('start').ondragover = e => {
    e.preventDefault();
    $('dropHint').textContent = 'Drop to open this workbook'
}
$('start').ondrop = e => {
    e.preventDefault();
    loadFile(e.dataTransfer.files[0])
}
