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
        let next = await post('/load', f);
        data = next;
        pair = [];
        $('filename').textContent = f.name;
        $('export').hidden = false;
        go('Overview')
    } catch (e) {
        notify(e.message)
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
        data = next;
        render();
        notify(message)
    } catch (e) {
        notify(e.message)
    } finally {
        pending = false;
        document.body.style.cursor = ''
    }
}

function go(t) {
    if (tab == 'Statistics') lockStats()
    tab = t;
    render();
    window.scrollTo(0, 0)
}

function render() {
    $('heading').innerHTML = '<div class="spread"><h1>' + esc(tab) + '</h1><small>' + data.today + ' · ' + data.total + ' items · ' + data.rows.length + ' open · ' + data.gap + ' days between reminders' + (data.custom ? ' · Custom rules' : '') + '</small></div>'
    $('nav').hidden = false
    $('nav').innerHTML = ['Overview', 'Overdue', 'Drafts', 'Replies', 'Data issues', 'Due soon', 'Statistics', 'Activity', 'Settings'].map(t => '<button class="' + (tab == t ? 'active' : '') + '" data-tab="' + t + '">' + t + '</button>').join('')
    $('nav').onclick = e => {
        if (e.target.dataset.tab) go(e.target.dataset.tab)
    }
    if (tab == 'Overview') dashboard()
    else if (tab == 'Statistics') statsPage()
    else if (tab == 'Drafts') cards()
    else if (tab == 'Replies') replies()
    else if (tab == 'Settings') settings()
    else if (tab == 'Activity') $('view').innerHTML = '<div class="panel"><h2>Workbook history</h2><p class="muted">Recorded on this computer. Reopen the same original file to resume.</p>' + (data.history.map(h => '<p class="pad"><small>' + esc(h.time) + '</small>' + esc(h.message) + '</p>').join('') || 'No decisions yet.') + '</div>'
    else register()
}

function receipt(key) {
    const r = data.rows.find(i => i.key == key)
    if (confirm('Record receipt of ' + r.item + ' on ' + data.today + '? Any affected draft will be rebuilt. Import completed deliveries in Statistics to update history.')) {
        pair = [];
        act({
            action: 'receive',
            key
        }, key + ' received · Removed from the open register')
    }
}

function settings() {
    $('view').innerHTML = `<div class="grid"><div class="panel"><h2>Reminder rules</h2><p>Workbook date · ${data.today}</p><form id="rules">${[['gap','Days between reminders'],['threshold','Reminders before escalation'],['window','Heads-up window in days']].map(([k,t])=>'<label>'+t+'<input id="'+k+'" type="number" min="1" max="365" required value="'+data[k]+'"></label>').join('')}
 <div class="line"><button class="primary">Apply rules</button><button type="button" onclick="changeRules(true)">Restore workbook rules</button></div></form><p class="muted">Changing rules rebuilds all drafts and clears current approvals. Decisions remain in Activity. Export saves the new settings.</p></div>
 <div class="panel"><h2>Writing and privacy</h2><p class="info">Local model active · OpenAI ${data.cloud?'available on request':'not configured'}</p>
 <p>Relay inserts the register facts directly. Each draft has an editable opening and request. Check both for unsupported statements before approval.</p>
 <p>To enable optional OpenAI actions, set OPENAI_API_KEY before starting Relay. Only select those actions with fictional material.</p><p>Project data stays in a local database. Statistics use a separate password-encrypted workbook. Set RELAY_LEDGER to its full path in your synced Microsoft 365 folder.</p></div></div>`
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
    pair = [name];
    go('Drafts')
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
    $('view').innerHTML = `<div class="spread"><h3>${ds.length} reminders · ${ds.filter(d=>d.status=='Approved').length} approved · ${ds.filter(d=>d.hold).length} on hold</h3><small>One per person · Highest eligible stage · Edit only the opening and request</small></div><div class="grid pad">` + pair.map((name, j) => {
        const n = names.indexOf(name),
            d = ds[n],
            locked = d.status != 'Draft'
        return `<article class="panel mail"><div class="spread"><select aria-label="Compare recipient ${j+1}" onchange="choosePerson(${j},+this.value)">${ds.map((x,k)=>`<option value="${k}" ${k==n?'selected':''}>${esc(x.name)} · ${x.keys.length} ${x.hold?'(hold)':x.status=='Draft'?'':x.status}</option>`).join('')}</select>${tag(d.stage)}</div>
 <p class="muted">To &nbsp; ${esc(d.email)}<br>${d.copy?'Copy &nbsp; '+esc(d.copy)+'<br>':''}From &nbsp; ${esc(d.owners.join(' and '))} · ${esc(d.source)}</p>
 ${d.hold?'<p class="warn">On hold. Repair missing contact or blocking information in the workbook.</p>':''}
 <h3 class="pad">${esc(d.subject)}</h3>Hi ${esc(name.split(' ')[0])},
 <textarea aria-label="Opening" id="lead${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(d.lead)}</textarea>
 <div class="facts">${esc(d.lines.join('\n\n'))}</div>
 <textarea aria-label="Request" id="ask${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(d.ask)}</textarea>
 Thanks,<br>${esc(d.owners.join(' and '))}
 <details><summary>Inspect ${d.keys.length} source item${d.keys.length==1?'':'s'}</summary>${data.rows.filter(i=>d.keys.includes(i.key)).map(i=>`<div class="info">${tag(i.stage)} ${esc(i.key)} · ${esc(i.item)}<p>Due ${i.due} · ${i.count} reminders · Last ${i.last||'none'} · ${esc(i.owner)}</p><p>${esc(i.note)}</p><button onclick="receipt(data.rows[${data.rows.indexOf(i)}].key)">Mark received</button></div>`).join('')}</details>
 <div id="checks${n}" class="checklist">${checks(d.checks)}</div>
 <div class="line">${locked?tag(d.status)+`<button onclick="decision(${n},'edit')">Reopen</button>`:`<button class="primary" id="approve${n}" ${d.hold||!Object.values(d.checks).every(Boolean)?'disabled':''} onclick="decision(${n},'approve')">Approve draft</button><button onclick="decision(${n},'skip')">Skip</button><button onclick="decision(${n},'edit')">Save edits</button><button onclick="decision(${n},'reset')">Reset</button><button ${data.cloud&&!d.hold?'':'disabled'} onclick="decision(${n},'generate')">Rewrite with OpenAI</button>`}</div></article>`
    }).join('') + '</div>'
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
        source: lead == d.lead && ask == d.ask ? d.source : 'Edited'
    }
}
const delays = {}

function dirty(n) {
    let button = $('approve' + n),
        pane = $('checks' + n),
        payload = draftPayload(n, 'check')
    button.disabled = true;
    pane.textContent = 'Checking edits…'
    clearTimeout(delays[n]);
    delays[n] = setTimeout(async () => {
        try {
            let res = await post('/action', payload)
            if (button.isConnected && payload.lead == $('lead' + n).value && payload.ask == $('ask' + n).value) {
                pane.innerHTML = checks(res.checks);
                button.disabled = !Object.values(res.checks).every(Boolean) || data.drafts[n].hold
            }
        } catch (e) {
            notify(e.message)
        }
    }, 250)
}

function decision(n, action) {
    let p = draftPayload(n, action)
    if (action == 'approve' && !(p.confirmed = confirm('I checked the wording, dates and recipients. Approve without sending?'))) return
    if (action == 'generate' && !confirm('Send fictional item descriptions, blockers, audience type and stage to OpenAI for rewriting? Usage charges may apply.')) return
    act(p, {
        approve: 'Approved · Nothing sent',
        skip: 'Skipped',
        edit: 'Draft saved',
        reset: 'Local wording restored',
        generate: 'OpenAI wording checked · Review before approval'
    } [action])
}

function replies() {
    const names = [...new Set(data.rows.map(i => i.name))].sort()
    $('view').innerHTML = `<div class="grid"><section class="panel"><h2>Review an incoming reply</h2><p>Match a fictional message to open items. The original dates and status stay unchanged.</p>
 <select id="person">${names.map(n=>'<option>'+esc(n)+'</option>').join('')}</select><textarea id="reply" rows="8" maxlength="6000" placeholder="Paste a fictional reply here"></textarea>
 <div class="line"><button class="primary" onclick="analyzeReply(false)">Match locally</button><button ${data.cloud?'':'disabled'} onclick="analyzeReply(true)">Analyze with OpenAI</button><button onclick="sampleReply()">Try example</button></div><p class="muted">Local matching uses keywords. OpenAI is optional. Keep relative dates as written until confirmed.</p></section>
 <section class="panel"><h2>Evidence and suggested notes</h2><div id="suggestions"></div></section></div>`
    $('reply').oninput = $('person').onchange = clearSuggestions;
    clearSuggestions()
}

function clearSuggestions() {
    replyUpdates = [];
    $('suggestions').textContent = 'Choose the sender and match a reply to review suggestions.'
}

function sampleReply() {
    $('person').value = 'Avery Stone';
    $('reply').value = 'The grading plan will be ready Thursday. The stormwater response is still awaiting municipal feedback.';
    clearSuggestions()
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
