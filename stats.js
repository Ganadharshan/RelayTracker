// Encrypted history is only held in memory while the Statistics view is open.
(() => {
    let ledger, secret, person, category, lastAction, idleTimer, generation = 0,
        busy = false;
    const idleMs = 5 * 60 * 1000;
    const empty = '—';
    const kinds = ['Payment', 'Delivery'];
    const dates = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
    const typical = (start, mean) => {
        if (mean == null) return empty;
        return new Date(Date.parse(start) + Math.round(mean) * 86400000).toISOString().slice(0, 10);
    };
    const days = n => n == null ? empty : n + (Math.abs(n) === 1 ? ' day' : ' days');
    const timing = n => n == null ? empty : n === 0 ? 'On time' : days(Math.abs(n)) + (n < 0 ? ' early' : ' late');
    const unique = values => Array.from(new Set(values.filter(Boolean))).sort();
    const style = `<style>
    #rh {--deep:#104c42;--jade:#21816c;--peach:#b84c32;--muted:#58736e;--edge:#dbe7e2; font-size:14px}
    #rh *{box-sizing:border-box}
    #rh h2,#rh h3,#rh p {margin:0}
    #rh p {line-height:1.55;margin:7px 0}
    #rh .rh-box{background:white;border:1px solid var(--edge);border-radius:14px;padding:20px;min-width:0}
    #rh .rh-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
    #rh .rh-between{justify-content:space-between}
    #rh .rh-fade, #rh small {color:var(--muted);font-size:13px;line-height:1.5}
    #rh button{font-size:14px}
    #rh .rh-login {max-width:600px;margin:28px auto;padding:30px}
    #rh .rh-login h2 {margin:12px 0}
    #rh label {font-size:13px;font-weight:bold;display:block}
    #rh label input,#rh label select {display:block;width:100%;margin-top:6px;font-weight:400}
    #rh .rh-form {display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:16px 0}
    #rh .rh-caps {font-size:11px;text-transform:uppercase;letter-spacing:1.4px;font-weight:bold;color:var(--muted)}
    #rh .rh-layout {display:grid;grid-template-columns:minmax(215px,1fr) minmax(0,3fr);gap:16px;margin:15px 0;align-items:start}
    #rh .rh-people{max-height:550px;overflow:auto;margin-top:12px}
    #rh .rh-people button {display:block;width:100%;text-align:left;padding:12px 10px;border:0;background:white;border-radius:8px;line-height:1.35}
    #rh .rh-people .rh-chosen {background:#e2f3eb;color:var(--deep)}
    #rh .rh-people small {display:block;font-weight:400;margin-top:4px}
    #rh .rh-cards {display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:16px 0}
    #rh .rh-score {padding:14px;border-radius:10px;background:#f4f7f6;text-align:left;border:2px solid transparent;min-width:0}
    #rh .rh-score[aria-pressed=true] {background:#ecf8f1;border-color:var(--jade)}
    #rh .rh-score strong {font-size:29px;letter-spacing:-1px}
    #rh .rh-score small{font-weight:normal}
    #rh .rh-bar {display:block;height:7px;background:#d9e5e0;overflow:hidden;border-radius:9px;margin:10px 0}
    #rh .rh-bar i {display:block;background:var(--jade);height:100%;border-radius:9px}
    #rh .rh-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:8px;margin:14px 0}
    #rh .rh-metrics > div{border-left:2px solid var(--edge);padding:4px 12px}
    #rh .rh-metrics strong {display:block;font-size:17px;margin-top:5px}
    #rh table{border-collapse:collapse;width:100%;table-layout:auto;text-align:left;line-height:1.45}
    #rh td,#rh th {padding:12px 8px;border-bottom:1px solid var(--edge);white-space:nowrap;font-size:13px;vertical-align:middle}
    #rh th {font-size:11px;letter-spacing:.5px;color:var(--muted);text-transform:uppercase}
    #rh .rh-description{white-space:normal;max-width:225px;min-width:110px;overflow-wrap:anywhere}
    #rh .rh-plot {position:relative;height:12px;background:#f0f4f2;border-radius:4px;margin-bottom:6px;width:100%;min-width:108px}
    #rh .rh-plot::before{content:'';position:absolute;left:50%;top:-2px;bottom:-2px;width:1px;background:#638079}
    #rh .rh-plot i{position:absolute;top:2px;height:8px;border-radius:3px;background:var(--jade)}
    #rh .rh-late{color:var(--peach)}
    #rh .rh-early{color:var(--deep)}
    #rh details{font-size:13px;line-height:1.5;margin:14px 0}
    #rh summary{cursor:pointer;font-weight:bold}
    #rh code{overflow-wrap:anywhere}
    #rh-error{color:#a33520;font-size:14px;font-weight:600}
    #rh [hidden]{display:none}
    @media(max-width:980px){#rh .rh-layout{grid-template-columns:1fr}#rh .rh-people{max-height:145px}#rh .rh-form{grid-template-columns:1fr}}
    </style>`;

    function lock() {
        generation++;
        clearTimeout(idleTimer);
        busy = false;
        ledger = secret = person = category = lastAction = undefined;
        const root = $('rh');
        if (root) root.remove();
    }

    function refreshTimer() {
        clearTimeout(idleTimer);
        if (ledger) idleTimer = setTimeout(() => {
            const visible = !!$('rh');
            lock();
            if (visible) {
                render();
                notify('Statistics locked after five minutes of inactivity.');
            }
        }, idleMs);
    }

    function login(create) {
        return `<form id="rh-login" class="rh-box rh-login">
        <span class="rh-caps">Private register · Excel</span>
        <h2>${create ? 'Create an encrypted workbook' : 'Unlock reliability history'}</h2>
        <p>Track payment and delivery timing separately. A password protects the workbook. It locks here after five minutes of inactivity.</p>
        <p><label>Workbook password<input id="rh-pass" type="password" autocomplete="off" required ${create ? 'minlength="12" placeholder="At least 12 characters"' : ''}></label></p>
        ${create ? '<p><label>Repeat password<input type="password" id="rh-repeat" autocomplete="off" required></label></p><p class="rh-fade">Keep your password safe. There is no password recovery.</p>' : ''}
        <div class="rh-row" style="margin:18px 0">
        <button class="primary" type="submit">${create ? 'Create workbook' : 'Unlock workbook'}</button>
        <button type="button" data-act="${create ? 'login' : 'new'}">${create ? 'Back to unlock' : 'First time? Create'}</button></div>
        <details><summary>Use a shared Microsoft 365 workbook</summary><p>Before starting Relay, set <code>RELAY_LEDGER</code> to the full path of a dedicated .xlsx file in a shared OneDrive or SharePoint folder synced to this computer. Otherwise Relay uses a local workbook. Let one person write at a time and wait for synchronization between edits.</p></details>
        <small>Only use fictional data. The project workbook contains no payment history.</small>
        </form>`;
    }

    function entry(index) {
        const row = ledger.records[index] || {
            name: person,
            kind: category || 'Payment'
        };
        const edit = index != null;
        const field = (key, label, type = 'text', optional = false) => `<label>${label}
          <input name="${key}" type="${type}" ${!optional ? 'required' : ''} ${key === 'name' ? 'list="rh-names"' : ''}
           ${edit && key === 'key' ? 'readonly' : ''} value="${esc(row[key] || '')}"></label>`;
        return `<form class="rh-box" id="rh-entry" data-mode="${edit ? 'edit' : 'add'}">
        <h2>${edit ? 'Update record' : 'New record'}</h2>
        <p class="rh-fade">Keep the original due date. Enter the confirmed date separately. Leave the actual date blank while the item is open.</p>
        <div class="rh-form">
        <label>Type<select name="kind">${kinds.filter(k=>!edit || k===row.kind).map(k=>`<option ${k === row.kind ? 'selected' : ''}>${k}</option>`).join('')}</select></label>
        ${field('key','Unique reference')}${field('name','Person')}${field('project','Project (optional)','text',true)}
        ${field('item','Description (optional)','text',true)}${field('start','Invoice or request date','date')}
        ${field('due','Original due date','date')}${field('confirmed','Confirmed date (optional)','date',true)}
        ${field('actual','Paid or received on (optional)','date',true)}
        </div><datalist id="rh-names">${unique([...ledger.records,...data.rows].map(r=>r.name)).map(n=>`<option value="${esc(n)}"></option>`).join('')}</datalist>
        <div class="rh-row"><button class="primary" type="submit">Save record</button><button type="button" data-act="cancel">Cancel</button></div></form>`;
    }

    function scoreCard(name, kind) {
        const s = ledger.summary.find(x => x.name === name && x.kind === kind);
        return `<button class="rh-score" data-act="kind" data-kind="${kind}" aria-pressed="${category===kind}">
        <span class="rh-row rh-between"><span>${kind} score</span><span><strong>${s?.score ?? empty}</strong> <small>/ 100</small></span></span>
        <span class="rh-bar"><i style="width:${Number(s?.score) || 0}%"></i></span>
        <small>${s?.count ? s.count + ' completed · ' + s.onTime + '% on time or early' : 'No completed records'}</small></button>`;
    }

    function history() {
        const s = ledger.summary.find(x => x.name === person && x.kind === category);
        const records = ledger.records.filter(r => r.name === person && r.kind === category)
            .sort((a, b) => b.due.localeCompare(a.due));
        const open = records.filter(x => !x.actual);
        const max = Math.max(1, ...records.filter(r => r.actual).map(r => Math.abs(dates(r.actual, r.due))));
        const metric = (caption, value) => `<div><small>${caption}</small><strong>${esc(value)}</strong></div>`;
        const actualLabel = category === 'Payment' ? 'Paid' : 'Received';
        return `<h2>${esc(person)}</h2>
        <div class="rh-cards">${kinds.map(k=>scoreCard(person,k)).join('')}</div>
        <div class="rh-row rh-between"><h3>${category} history</h3><small>${open.length} open · ${open.filter(r=>r.due<data.today).length} past due on ${esc(data.today)}</small></div>
        <div class="rh-metrics">
        ${metric('Average turnaround',days(s?.averageDays))}
        ${metric('Against due date',timing(s?.averageLate))}
        ${metric('Against confirmed date',timing(s?.averageConfirmed))}
        ${metric('Confirmations scored',s?.confirmedCount ?? 0)}
        </div>
        ${records.length ? `<small>Early ← &nbsp; Due date &nbsp; → Late &nbsp; · &nbsp; Bars show calendar days from the original due date.</small>
        ${open.length ? '<p class="rh-fade">Typical dates use the start plus average turnaround rounded to whole days. These are estimates only.</p>' : ''}
        <div style="overflow:auto"><table><thead><tr><th>Reference</th><th>Start / due</th>${open.length ? '<th>Typical date</th>' : ''}<th>Confirmed</th><th>${actualLabel}</th><th>Timing</th><th>Record</th></tr></thead>
        <tbody>${records.map(r=>{
            const delta = r.actual ? dates(r.actual,r.due) : null;
            const width = 50*Math.abs(delta)/max;
            const bar = delta===null ? '<span class="rh-fade">Open</span>' : `<div class="rh-plot"><i style="left:${delta<0 ? 50-width : 50}%;width:${width}%;background:var(--${delta>0?'peach':'jade'})"></i></div><span class="${delta>0?'rh-late':'rh-early'}">${timing(delta)}</span>`;
            return `<tr><td class="rh-description"><b>${esc(r.key)}</b><br><small>${esc([r.project,r.item].filter(Boolean).join(' · '))}</small></td>
            <td>${esc(r.start)}<br><b>${esc(r.due)}</b></td>
            ${open.length ? '<td>'+(!r.actual ? typical(r.start,s?.averageDays) : empty)+'</td>' : ''}
            <td>${esc(r.confirmed || empty)}<br><small>${r.confirmed && r.actual ? timing(dates(r.actual,r.confirmed)) : ''}</small></td>
            <td>${esc(r.actual || empty)}<br><small>${r.actual ? days(dates(r.actual,r.start)) : ''}</small></td>
            <td>${bar}</td><td><button data-act="edit" data-index="${ledger.records.indexOf(r)}">Edit</button></td></tr>`;
        }).join('')}</tbody></table></div>` : '<p>No records for this category. Add a record to begin.</p>'}
        <details><summary>How these scores work</summary>
        <p>Each completed record starts at 100. Each day beyond the original due date deducts five points, down to zero. Each score averages the latest 20 completed records for that person and category. Open items are excluded. Early completion earns 100. Confirmations are compared separately.</p>
        <p>Small samples can mislead. This measures historical timing only and should never determine credit eligibility.</p></details>`;
    }

    function dashboard() {
        const people = unique(ledger.records.map(r => r.name));
        if (!people.includes(person)) person = people[0];
        if (!category) category = ledger.records.find(r => r.name === person)?.kind || 'Payment';
        return `<div class="rh-box"><div class="rh-row rh-between"><h2>Reliability history</h2><div class="rh-row">
            <button data-act="refresh">Refresh</button><button data-act="lock">Lock</button></div></div>
            <p class="rh-fade">Encrypted workbook · ${esc(ledger.location.split(/[\\/]/).pop())} · ${ledger.records.length} records</p>
            <div class="rh-row"><button class="primary" data-act="add">+ New record</button>
            <button data-act="import">Import completed deliveries</button>
            <button data-act="demo">Add fictional payments</button></div></div>
            ${people.length ? `<div class="rh-layout">
            <div class="rh-box"><h3>People · ${people.length}</h3>
            <input type="search" aria-label="Find a person" id="rh-filter" style="width:100%;margin-top:12px" placeholder="Find a person">
            <div class="rh-people">${people.map((name,i)=>`<button data-act="person" data-index="${i}" class="${person===name?'rh-chosen':''}">${esc(name)}
            <small>${kinds.map(k=>k+' '+(ledger.summary.find(s=>s.name===name && s.kind===k)?.score ?? empty)).join(' · ')}</small></button>`).join('')}</div>
            </div><div class="rh-box">${history()}</div></div>` : `<div class="rh-box" style="margin-top:16px"><h3>Start a history</h3><p>Import received items from the project workbook, or log a payment. The sample workbook has no payment records. The optional fictional payments are stored in this workbook.</p></div>`}`;
    }

    async function request(action, password, record) {
        if (busy) return;
        const id = generation;
        busy = true;
        $('rh-error').textContent = 'Working…';
        try {
            const next = await post('/ledger', {
                action,
                password,
                version: ledger?.version,
                record
            });
            if (id !== generation || !$('rh')) return;
            ledger = next;
            secret = password;
            if (record) {
                person = record.name;
                category = record.kind;
            } else if (action === 'demo' || action === 'import') {
                category = action === 'demo' ? 'Payment' : 'Delivery';
                person = ledger.records.find(r => r.kind === category)?.name;
            }
            render();
            if (action !== 'unlock') notify('Encrypted workbook saved.');
        } catch (e) {
            if (id === generation && $('rh-error')) $('rh-error').textContent = e.message || 'Workbook unavailable.';
        } finally {
            if (id === generation) busy = false;
        }
    }

    function render(mode = 'main', index) {
        lastAction = mode;
        $('view').innerHTML = `<section id="rh">${style}<p id="rh-error" role="status"></p>${!ledger?login(mode==='create'):mode==='entry'?entry(index):dashboard()}</section>`;
        const root = $('rh');
        refreshTimer();
        root.oninput = e => {
            refreshTimer();
            if (e.target.id === 'rh-filter') root.querySelectorAll('.rh-people button').forEach(el => {
                el.hidden = !el.textContent.toLowerCase().includes(e.target.value.toLowerCase());
            });
        };
        root.onsubmit = e => {
            e.preventDefault();
            if (busy) return;
            if (ledger) {
                const record = Object.fromEntries(new FormData(e.target));
                record.name = record.name.trim();
                record.key = record.key.trim();
                if (e.target.dataset.mode === 'add' && ledger.records.some(r => r.key === record.key && r.kind === record.kind)) {
                    $('rh-error').textContent = 'This reference already exists. Edit the existing record or choose a different reference.';
                    return;
                }
                return request('save', secret, record);
            }
            const value = $('rh-pass').value;
            if (lastAction === 'create' && value !== $('rh-repeat').value) {
                $('rh-error').textContent = 'Passwords do not match.';
                return;
            }
            e.target.reset();
            return request(lastAction === 'create' ? 'create' : 'unlock', value);
        };
        root.onclick = e => {
            refreshTimer();
            const btn = e.target.closest('button[data-act]');
            if (!btn) return;
            const a = btn.dataset.act;
            if (a === 'lock') {
                lock();
                render();
                return;
            }
            if (busy) return;
            if (a === 'new') return render('create');
            if (a === 'add' || a === 'edit') return render('entry', a === 'edit' ? Number(btn.dataset.index) : undefined);
            if (a === 'refresh') return request('unlock', secret);
            if (a === 'demo' || a === 'import') {
                if (confirm(a === 'demo' ? 'Store fictional payment examples in this encrypted workbook?' : 'Add completed deliveries from the current project to this encrypted workbook?')) request(a, secret);
                return;
            }
            if (a === 'person') {
                person = unique(ledger.records.map(r => r.name))[Number(btn.dataset.index)];
                if (!ledger.records.some(r => r.name === person && r.kind === category)) category = ledger.records.find(r => r.name === person).kind;
            }
            if (a === 'kind') category = btn.dataset.kind;
            render();
        };
    }

    window.lockStats = lock;
    window.statsPage = () => render();
})();
