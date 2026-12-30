// The key lives only in this tab, never in browser storage or saved progress.
let connection = null
const writerDialog = $('studio')

writerDialog.addEventListener('close', () => writerDialog.replaceChildren())

function disconnectWriter() {
    connection = null
    writerDialog.close()
    render()
    notify('OpenAI disconnected. Your drafts are unchanged.')
}

function openWriter(n, configure = false) {
    if (configure || !connection) connectWriter()
    else rewriteDraft(n)
}

function connectWriter() {
    writerDialog.innerHTML = `<div class="spread"><h2>Connect OpenAI</h2><button id="closeModel" aria-label="Close">×</button></div>
 <form id="modelForm" autocomplete="off"><fieldset id="modelFields">
 <label>OpenAI key<input type="password" id="modelKey" autocomplete="off" ${data.cloud?'placeholder="Leave blank to use OPENAI_API_KEY"':'required'}></label>
 <label>Model<input required maxlength="100" id="modelName" placeholder="Paste a model name from your account" value="${esc(connection?.model||'')}"></label>
 <small>${hosted?'Your key passes through this site to OpenAI and is not stored. ':''}OpenAI charges your account for use.</small>
 <button class="primary">Test and connect</button> ${connection?'<button type="button" onclick="disconnectWriter()">Disconnect</button>':''}
 </fieldset></form><div role="status" id="modelStatus"></div>`
    if (!writerDialog.open) writerDialog.showModal()
    $('closeModel').onclick = () => writerDialog.close()
    const form = $('modelForm')
    form.onsubmit = async e => {
        e.preventDefault()
        const config = {model: $('modelName').value.trim(), key: $('modelKey').value.trim()}
        const status = $('modelStatus'), fields = $('modelFields')
        fields.disabled = true
        status.className = 'muted'
        status.textContent = 'Checking…'
        try {
            await call('model', {config, task: 'test'})
            if (!form.isConnected || !writerDialog.open) return
            connection = config
            writerDialog.close()
            render()
            notify('Connected. Rewrite one email, or write them all.')
        } catch (error) {
            status.className = 'warn'
            status.textContent = error.message
        } finally {
            fields.disabled = false
        }
    }
}

function rewriteDraft(n) {
    const d = data.drafts[n]
    writerDialog.innerHTML = `<div class="spread"><h2>Rewrite for ${esc(d.name)}</h2><button id="closeModel" aria-label="Close">×</button></div>
 <form id="modelForm"><fieldset id="modelFields">
 <label>Tone<select id="tone"><option>Professional</option><option>Warm and appreciative</option><option>Direct and brief</option><option>Formal and diplomatic</option></select></label>
 <label>Directions (optional)<textarea id="style" maxlength="430" placeholder="For example, thank them for their time."></textarea></label>
 <small>${sends}</small>
 <button class="primary">Write it</button></fieldset></form><div role="status" id="modelStatus"></div><div id="suggestion"></div>`
    writerDialog.showModal()
    $('closeModel').onclick = () => writerDialog.close()
    const form = $('modelForm')
    form.onsubmit = async e => {
        e.preventDefault()
        const status = $('modelStatus'), fields = $('modelFields')
        const style = $('tone').value + '. ' + $('style').value
        fields.disabled = true
        status.className = 'muted'
        status.textContent = 'Writing and checking…'
        $('suggestion').replaceChildren()
        try {
            const proposal = await call('model', {config: connection, name: d.name, style})
            if (!form.isConnected || !writerDialog.open) return
            status.className = 'good'
            status.innerHTML = proposal.caught.length ? 'Relay sent the first version back and OpenAI fixed it.<small>' + proposal.caught.map(esc).join('<br>') + '</small>' : 'All checks passed.'
            $('suggestion').innerHTML = `<p class="sample">${esc(proposal.lead)}\n\n<span class="muted">[Item details from the workbook]</span>\n\n${esc(proposal.ask)}</p><button class="primary" id="acceptText">Use this wording</button> <button id="discardText">Keep the current wording</button>`
            $('discardText').onclick = () => writerDialog.close()
            $('acceptText').onclick = () => {
                const lead = $('lead' + n), ask = $('ask' + n)
                lead.value = proposal.lead
                ask.value = proposal.ask
                lead.dataset.writer = 'OpenAI, ' + connection.model
                lead.dataset.original = JSON.stringify([proposal.lead, proposal.ask])
                dirty(n)
                writerDialog.close()
                notify('Added to the draft. Save or approve it when you are happy.')
            }
            $('acceptText').scrollIntoView({block: 'nearest'})
        } catch (error) {
            status.className = 'warn'
            status.textContent = error.message
        } finally {
            fields.disabled = false
        }
    }
}

const sends = 'OpenAI receives item details, blockers, reminder counts, notes and your directions. Check these for personal information first.'

// Write every open draft in turn. A draft that cannot pass keeps its wording.
async function writeAll() {
    if (pending) return notify('Wait for the previous request to finish.')
    const waiting = queue().filter(d => d.status === 'Draft' && !d.hold && !edits.has(d.name)).map(d => d.name)
    if (!waiting.length) return notify('No drafts to write. Save or reset your edits first.')
    writerDialog.innerHTML = `<h2>Write ${waiting.length} emails?</h2><p>You still approve each one.</p>
 <label>Directions (optional)<textarea id="style" maxlength="430" placeholder="For example, keep each request to one sentence."></textarea></label>
 <small>${sends}</small>
 <div role="status" id="modelStatus"></div><ul id="written"></ul>
 <div class="line"><button class="primary" id="writeStart">Write emails</button><button id="writeStop">Cancel</button></div>`
    writerDialog.showModal()
    let stopped = false
    writerDialog.addEventListener('close', () => stopped = true, {once: true})
    $('writeStop').onclick = () => writerDialog.close()
    $('writeStart').onclick = async () => {
        const style = $('style').value, list = $('written')
        $('writeStart').remove()
        $('style').disabled = true
        $('writeStop').textContent = 'Stop'
        pending = true
        let done = 0, fixed = 0, failed = 0
        const report = line => {
            if (stopped) return
            const row = document.createElement('li')
            row.textContent = line
            $('modelStatus').textContent = `${done + failed} of ${waiting.length} done`
            list.append(row)
        }
        $('modelStatus').textContent = `Writing ${waiting.length} emails…`
        const total = waiting.length, names = [...waiting]
        let saving = Promise.resolve()
        // Four requests run at once. Saving stays in order so nothing is lost.
        const worker = async () => {
            while (names.length && !stopped) {
                const name = names.shift()
                try {
                    const draft = await call('model', {config: connection, name, style})
                    if (stopped || !writerDialog.open) return
                    const save = saving.then(async () => {
                        if (stopped || !writerDialog.open) return
                        data = await change({action: 'edit', name, lead: draft.lead, ask: draft.ask, source: 'OpenAI, ' + connection.model})
                        return true
                    })
                    saving = save.catch(() => {})
                    if (!await save) return
                    done++
                    if (draft.caught.length) fixed++
                    report('✓ ' + name + (draft.caught.length ? '. Sent back once: ' + draft.caught.join(' ') : ''))
                } catch (e) {
                    failed++
                    report('✕ ' + name + ' kept its current wording. ' + e.message)
                }
            }
        }
        await Promise.all([worker(), worker(), worker(), worker()])
        await saving
        pending = false
        if (tab === 'Drafts') cards()
        const summary = `Wrote ${done} of ${total}.` + (fixed ? ` Relay sent ${fixed} back for a fix.` : '') + (failed ? ` ${failed} kept the current wording.` : '')
        if (stopped) return notify(summary)
        $('modelStatus').textContent = summary
        $('writeStop').textContent = 'Review emails'
    }
}
