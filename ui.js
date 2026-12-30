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

const modules = {}

function lazy(name) {
    if (!modules[name]) modules[name] = new Promise((resolve, reject) => {
        const script = document.createElement('script')
        script.src = '/' + name + '.js';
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
    if (tab == 'Statistics' && window.lockStats) lockStats()
    tab = t;
    render();
    window.scrollTo(0, 0)
}

function render() {
    const menus = ['Overview', 'Overdue', 'Drafts', 'Replies']
    const other = ['Data issues', 'Due soon', 'Statistics', 'Activity', 'Settings']
    $('heading').innerHTML = '<div class="spread"><h1>' + esc(tab) + '</h1><small>' + data.today + ' · ' + data.total + ' items · ' + data.rows.length + ' open · ' + data.gap + ' days between reminders' + (data.custom ? ' · Custom rules' : '') + '</small></div>'
    $('nav').hidden = false
    $('nav').innerHTML = menus.map(t => '<button class="' + (tab == t ? 'active' : '') + '" data-tab="' + t + '">' + t + '</button>').join('') + '<select aria-label="More tools" onchange="if(this.value)go(this.value)"><option value="">More</option>' + other.map(t => '<option ' + (tab == t ? 'selected' : '') + '>' + t + '</option>').join('') + '</select>'
    $('nav').onclick = e => {
        if (e.target.dataset.tab) go(e.target.dataset.tab)
    }
    if (tab == 'Overview') {
        dashboard()
        const due = data.drafts.filter(d => !d.hold && d.status === 'Draft')
        $('view').insertAdjacentHTML('afterbegin', `<div class="spread guide"><div><div class="kicker">Your next step</div><h2>${due.length?due.length+' reminder'+(due.length>1?'s':'')+' ready for review':'Review queue complete'}</h2><small>${due.length?'Check the wording and approve each email. Nothing is sent.':'Check any missing details before you finish.'}</small></div><button class="primary" id="nextTask">${due.length?'Review drafts':'Check data issues'} &nbsp; →</button></div>`)
        $('nextTask').onclick = () => {
            if (due.length) {
                pair = [(due.find(x => x.stage == 'Friendly') || due[0]).name];
                compare = false;
                go('Drafts')
            } else go('Data issues')
        }
    } else if (tab == 'Statistics') {
        $('view').innerHTML = '<p class="panel">Loading statistics…</p>'
        lazy('stats').then(() => {
            if (tab == 'Statistics') statsPage()
        }).catch(e => notify(e.message))
    } else if (tab == 'Drafts') cards()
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
 <div class="panel"><h2>Writing and privacy</h2><p class="info">Connect a writing model in Drafts · OpenAI for replies ${data.cloud?'available on request':'not configured'}</p>
 <p>Relay inserts the register facts directly. Each draft has an editable opening and request. Check both for unsupported statements before approval.</p>
 <p>To enable optional OpenAI reply analysis, set OPENAI_API_KEY before starting Relay. Only select those actions with fictional material.</p><p>Project data stays in a local database. Statistics use a separate password-encrypted workbook. Set RELAY_LEDGER to its full path in your synced Microsoft 365 folder.</p></div></div>`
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
    const ds = [...data.drafts.slice(current + 1), ...data.drafts.slice(0, current)].filter(d => d.status == 'Draft' && !d.hold)
    if (!ds.length) return notify('No other drafts are ready.')
    review(ds[0].name)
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
    $('view').innerHTML = `<div class="spread"><h3>${ds.length} reminders · ${ds.filter(d=>d.status=='Approved').length} approved · ${ds.filter(d=>d.hold).length} on hold</h3><div class="line"><button id="connectionLabel" onclick="startWriter(${names.indexOf(pair[0])},true)">${typeof connection!=='undefined'&&connection?'Manage model':'Connect your model'}</button><button onclick="compare=!compare;cards()">${compare?'One at a time':'Compare drafts'}</button><button onclick="nextDraft()">Next to review →</button></div></div><div class="${compare?'grid pad':'single'}">` + pair.slice(0, compare ? 2 : 1).map((name, j) => {
        const n = names.indexOf(name),
            d = ds[n],
            locked = d.status != 'Draft',
            buffer = edits.get(name) || d
        return `<article class="panel mail"><div class="spread"><select aria-label="Compare recipient ${j+1}" onchange="choosePerson(${j},+this.value)">${ds.map((x,k)=>`<option value="${k}" ${k==n?'selected':''}>${esc(x.name)} · ${x.keys.length} ${x.hold?'(hold)':x.status=='Draft'?'':x.status}</option>`).join('')}</select>${tag(d.stage)}</div>
 <p class="muted">To &nbsp; ${esc(d.email)}<br>${d.copy?'Copy &nbsp; '+esc(d.copy)+'<br>':''}From &nbsp; ${esc(d.owners.join(' and '))} · ${esc(d.source)}</p>
 ${d.hold?'<p class="warn">On hold. Repair missing contact or blocking information in the workbook.</p>':''}
 ${locked?'':`<div class="spread pad"><small>Edit the opening and request. Item details stay fixed.</small><button class="rewrite" ${d.hold?'disabled':''} onclick="startWriter(${n})">✦ Rewrite with my model</button></div>`}
 <h3 class="pad">${esc(d.subject)}</h3>Hi ${esc(name.split(' ')[0])},
 <textarea aria-label="Opening" id="lead${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(buffer.lead)}</textarea>
 <div class="facts">${esc(d.lines.join('\n\n'))}</div>
 <textarea aria-label="Request" id="ask${n}" ${locked?'readonly':''} oninput="dirty(${n})">${esc(buffer.ask)}</textarea>
 Thanks,<br>${esc(d.owners.join(' and '))}
 <details><summary>Inspect ${d.keys.length} source item${d.keys.length==1?'':'s'}</summary>${data.rows.filter(i=>d.keys.includes(i.key)).map(i=>`<div class="info">${tag(i.stage)} ${esc(i.key)} · ${esc(i.item)}<p>Due ${i.due} · ${i.count} reminders · Last ${i.last||'none'} · ${esc(i.owner)}</p><p>${esc(i.note)}</p><button onclick="receipt(data.rows[${data.rows.indexOf(i)}].key)">Mark received</button></div>`).join('')}</details>
 <details ${d.hold||!Object.values(d.checks).every(Boolean)?'open':''}><summary id="checkLabel${n}">${Object.values(d.checks).filter(Boolean).length} of 6 checks passed</summary><div id="checks${n}" class="checklist">${checks(d.checks)}</div></details>
 <div class="line">${locked?tag(d.status)+`<button onclick="decision(${n},'edit')">Reopen</button>`:`<button class="primary" id="approve${n}" ${d.hold||!Object.values(d.checks).every(Boolean)?'disabled':''} onclick="decision(${n},'approve')">Approve draft</button><button onclick="decision(${n},'skip')">Skip</button><button onclick="decision(${n},'edit')">Save edits</button><button onclick="decision(${n},'reset')">Reset</button>`}</div></article>`
    }).join('') + '</div>'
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
    let button = $('approve' + n),
        pane = $('checks' + n),
        payload = draftPayload(n, 'check')
    edits.set(payload.name, payload)
    $('checkLabel' + n).textContent = 'Checking edits…'
    button.disabled = true;
    pane.textContent = 'Checking edits…'
    clearTimeout(delays[n]);
    delays[n] = setTimeout(async () => {
        try {
            let res = await post('/action', payload)
            if (button.isConnected && payload.lead == $('lead' + n).value && payload.ask == $('ask' + n).value) {
                pane.innerHTML = checks(res.checks);
                $('checkLabel' + n).textContent = Object.values(res.checks).filter(Boolean).length + ' of 6 checks passed'
                if (!Object.values(res.checks).every(Boolean)) pane.closest('details').open = true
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

const motion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
const finePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)')
let frame = 0

function parallax() {
    if (frame || !window.requestAnimationFrame) return
    frame = requestAnimationFrame(() => {
        frame = 0
        const scene = document.querySelector('.scene,.guide')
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
