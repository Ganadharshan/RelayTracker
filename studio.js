// Model credentials live only in this tab, never in browser storage or project state.
let connection = null
const writerDialog = $('studio')
const providers = {
    OpenAI: ['gpt-4.1-mini', 'Use a chat model available in your OpenAI account. Usage charges may apply.'],
    Ollama: ['', 'Start Ollama on this computer. Use the full installed model name, including its tag.'],
    'LM Studio': ['', 'Load a chat model in LM Studio, start its local server on port 1234, and copy its model identifier.']
}

function disconnectWriter() {
    connection = null
    writerDialog.close()
    cards()
    notify('Model disconnected. Your local drafts are still available.')
}
writerDialog.addEventListener('close', () => writerDialog.replaceChildren())
window.addEventListener('pagehide', () => {
    connection = null;
    writerDialog.close();
    writerDialog.replaceChildren()
})

function openWriter(n, configure = false) {
    const d = data.drafts[n],
        setup = configure || !connection
    const recipient = esc(d.name)
    const provider = connection?.provider || 'OpenAI'
    writerDialog.innerHTML = `<div class="spread"><h2>${setup?'Connect your model':'Write for '+recipient}</h2><button id="closeModel" aria-label="Close">×</button></div>
 <form id="modelForm" autocomplete="off"><fieldset id="modelFields">
 ${setup?`<label>Where does your model run?<select id="provider">${Object.keys(providers).map(p=>'<option '+(p===provider?'selected':'')+'>'+p+'</option>').join('')}</select></label>
 <small id="providerHelp"></small><button type="button" id="discover">Find local models</button><select id="found" aria-label="Installed models" hidden></select><label>Model name<input required maxlength="160" id="modelName" placeholder="Enter the exact name"></label>
 <label>Access key<input type="password" id="modelKey" autocomplete="off" placeholder="Only if required"></label>
 <small id="keyHelp"></small><small>The connection test sends only a sample instruction. Your key stays in memory for this tab and is passed to the chosen provider. Disconnect or reload to clear it.</small>`:
 `<div class="spread"><b>${esc(connection.provider)} · ${esc(connection.model)}</b><button type="button" onclick="openWriter(${n},true)">Change model</button></div>
 <p class="info">${esc(d.stage)} reminder · ${d.keys.length} item${d.keys.length>1?'s':''}. Names, dates, blocked work and the required stage stay fixed.</p>
 <label>Tone<select id="tone"><option>Professional</option><option>Warm and appreciative</option><option>Direct and brief</option><option>Formal and diplomatic</option></select></label>
 <label>How should it sound?<textarea id="style" maxlength="430" placeholder="For example, thank them for their time and keep the request to one sentence."></textarea></label>
 <small>Preview sends your directions, fictional item descriptions, blocked work, audience type and stage to ${esc(connection.provider)}. Review for accuracy before approving.</small>`}
 <button class="primary" type="submit">${setup?'Test and connect':'Preview rewrite'}</button>
 ${connection?'<button type="button" onclick="disconnectWriter()">Disconnect</button>':''}
 </fieldset></form>
 <div role="status" id="modelStatus"></div><div id="suggestion"></div>`
    if (!writerDialog.open) writerDialog.showModal()
    if (setup) {
        const change = () => {
            const p = $('provider').value
            $('modelName').value = p === connection?.provider ? connection.model : providers[p][0]
            $('providerHelp').textContent = providers[p][1]
            $('modelKey').value = ''
            $('discover').hidden = p === 'OpenAI';
            $('found').hidden = true
            $('modelKey').required = p == 'OpenAI' && !data.cloud
            $('keyHelp').textContent = p === 'OpenAI' ? (data.cloud ? 'Leave blank to use the configured server key.' : 'Enter your OpenAI developer key. Do not use your account password.') : 'Usually blank. Only enter a token issued by your local server.'
        }
        $('provider').onchange = change;
        change()
        $('discover').onclick = async () => {
            const node = $('found'),
                status = $('modelStatus'),
                provider = $('provider').value
            status.textContent = 'Looking for models…'
            try {
                const result = await post('/model', {
                    discover: true,
                    config: {
                        provider,
                        key: $('modelKey').value.trim()
                    }
                })
                if (!node.isConnected || provider !== $('provider').value) return
                node.innerHTML = result.names.map(item => '<option>' + esc(item) + '</option>').join('')
                node.hidden = false;
                node.onchange = () => $('modelName').value = node.value;
                node.onchange()
                status.textContent = 'Select your model, then test the connection.'
            } catch (e) {
                status.textContent = e.message
            }
        }
    }
    $('closeModel').onclick = () => writerDialog.close()
    const form = $('modelForm')
    form.oninput = () => {
        $('suggestion').replaceChildren();
        $('modelStatus').textContent = ''
    }
    form.onsubmit = async e => {
        e.preventDefault()
        const config = setup ? {
            provider: $('provider').value,
            model: $('modelName').value.trim(),
            key: $('modelKey').value.trim()
        } : connection
        const status = $('modelStatus'),
            fields = $('modelFields')
        fields.disabled = true;
        status.className = 'muted';
        status.textContent = setup ? 'Checking your connection…' : 'Writing and checking your draft…'
        $('suggestion').replaceChildren()
        try {
            const proposal = await post('/model', {
                config,
                test: setup,
                name: d.name,
                style: setup ? '' : $('tone').value + '. ' + $('style').value
            })
            if (!form.isConnected || !writerDialog.open) return
            if (setup) {
                connection = config;
                $('connectionLabel').textContent = 'Manage model'
                if (d.status != 'Draft' || d.hold) {
                    writerDialog.close();
                    notify('Connected. Choose a draft that is ready for editing.')
                } else openWriter(n)
                return
            }
            status.className = 'good';
            status.textContent = 'Checks passed. Review both changes below.'
            $('suggestion').innerHTML = `<p class="sample">${esc(proposal.lead)}\n\n<span class="muted">[Original item details stay here]</span>\n\n${esc(proposal.ask)}</p><button class="primary" id="acceptText">Use this wording</button> <button id="discardText">Keep original</button>`
            $('discardText').onclick = () => writerDialog.close()
            $('acceptText').onclick = () => {
                $('lead' + n).value = proposal.lead;
                $('ask' + n).value = proposal.ask
                $('lead' + n).dataset.writer = config.provider + ' · ' + config.model
                $('lead' + n).dataset.original = JSON.stringify([proposal.lead, proposal.ask])
                dirty(n);
                writerDialog.close();
                notify('Wording applied. Save edits or approve after review.')
            }
        } catch (error) {
            status.className = 'warn';
            status.textContent = error.message
        } finally {
            fields.disabled = false
        }
    }
}
