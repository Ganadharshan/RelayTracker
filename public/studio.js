// Connections are tab-local. Provider credentials are never part of saved progress.
let connection = null
const writerDialog = $('studio')
const providers = {
    nano: ['Gemini Nano'],
    openai: ['OpenAI','https://platform.openai.com/api-keys'],
    claude: ['Claude','https://platform.claude.com/settings/keys'],
    gemini: ['Gemini cloud','https://aistudio.google.com/apikey'],
    copilot: ['Microsoft 365 Copilot'],
    ollama: ['Ollama'],
    custom: ['Custom provider']
}
writerDialog.addEventListener('close', () => {
    if (!writerDialog.open) writerDialog.replaceChildren()
})

// Never include a Chrome session in a request, saved draft, or connection label.
const nanoSessions = new WeakMap()
async function activateNano(config, status, form) {
    const controller = new AbortController()
    const cancel = () => controller.abort()
    writerDialog.addEventListener('close',cancel)
    status.textContent = 'Preparing Gemini Nano…'
    try {
        const base = await window.LanguageModel.create({
            ...nanoOptions, signal:controller.signal,
            monitor(monitor) {
                monitor.addEventListener('downloadprogress',event=>{
                    const percent = Math.round(event.loaded * 100)
                    status.textContent = percent < 100 ? 'Downloading Gemini Nano · '+percent+'%' : 'Starting Gemini Nano…'
                })
            }
        })
        nanoSessions.set(config,base)
        if (!form.isConnected || !writerDialog.open) return
        status.textContent = 'Testing the local writer…'
        const sample = await nanoAnswer(config,{
            instructions:'Return the JSON object {"ready": true}.',
            facts:{}, schema:{type:'object',properties:{ready:{type:'boolean'}},required:['ready'],additionalProperties:false}
        })
        if(sample.ready!==true) throw Error('The local test failed.')
    } catch(error) {
        controller.abort()
        throw Error('Gemini Nano could not start. Check Chrome’s storage and connection, then retry. You can keep the current writer.')
    } finally {
        writerDialog.removeEventListener('close',cancel)
    }
}

async function nanoAnswer(config, request) {
    const base = nanoSessions.get(config)
    if (!base) throw Error('Enable Gemini Nano again. Your draft is unchanged.')
    let session
    try {
        // Each recipient and correction gets a fresh context, with no shared prompt history.
        session = await base.clone()
        const {style, ...context} = request.facts
        const parts = [request.instructions, 'Return only a JSON object.', 'Input data follows.', JSON.stringify(context)]
        if (style !== undefined) {
            parts.push('Latest edit request:', style || 'Write a fresh, clear version tailored to these items.')
            if (context.corrections) parts.push('Required corrections:', ...context.corrections)
        }
        const prompt = parts.join('\n')
        const text = await session.prompt(prompt,{responseConstraint:request.schema})
        return JSON.parse(text)
    } catch(error) {
        if(error.name==='QuotaExceededError') throw Error('This request is too long for Gemini Nano. Shorten it and retry.')
        throw Error('Gemini Nano could not complete this request. Retry or disconnect to use the built-in writer. Your draft is unchanged.')
    } finally {
        session?.destroy()
    }
}

async function runNano(payload,book) {
    const config = payload.config
    const answers = []
    // The local engine assembles workbook facts and validates each proposed revision.
    for(let attempt=0;attempt<=2;attempt++){
        const result = await requestRelay('model',{...payload,config:{provider:'nano',answers}},book)
        if(!result.browserPrompt) return result
        if(attempt===2) break
        answers.push(await nanoAnswer(config,result.browserPrompt))
    }
    throw Error('Gemini Nano could not produce a checked draft. The existing wording was kept.')
}

function releaseSession(config) {
    nanoSessions.get(config)?.destroy()
    nanoSessions.delete(config)
    if(config?.session) call('model',{task:'disconnect',session:config.session}).catch(()=>{})
}

function disconnectWriter() {
    releaseSession(connection)
    connection = null
    conversations.clear()
    writerDialog.close()
    render()
    notify('Disconnected. Your drafts are unchanged.')
}

function connectWriter(n,preferred) {
    const selected = preferred || connection?.provider || 'nano'
    writerDialog.innerHTML = `<div class="spread"><h2>Choose a model</h2><button id="closeModel" aria-label="Close">×</button></div>
    <form id="modelForm" autocomplete="off"><fieldset id="modelFields">
    <label>Provider<select id="provider">${Object.entries(providers).filter(([id])=>!hosted||!['copilot','ollama','custom'].includes(id)).map(([id,[label]])=>`<option value="${id}" ${selected===id?'selected':''}>${label}</option>`).join('')}</select></label>
    <div id="credentials"></div>
    <div class="line"><button class="primary" id="connectModel">Test and connect</button>
    ${connection?'<button type="button" id="disconnect">Disconnect</button>':''}</div>
    </fieldset></form><div role="status" id="modelStatus"></div>`
    if (!writerDialog.open) writerDialog.showModal()
    $('closeModel').onclick = () => writerDialog.close()
    if ($('disconnect')) $('disconnect').onclick = disconnectWriter
    const form = $('modelForm'), fields = $('modelFields'), choice = $('provider'), status = $('modelStatus')
    const active = () => form.isConnected && writerDialog.open
    function config() {
        return {provider:choice.value, label:providers[choice.value][0],
            model:$('modelName')?.value.trim() || '', key:$('modelKey')?.value.trim() || ''}
    }
    function showFields() {
        const id=choice.value, [label,url]=providers[id]
        const local=id==='ollama', custom=id==='custom', microsoft=id==='copilot'
        const env=id==='openai' && data.cloud
        const details=$('credentials'), submit=$('connectModel')
        status.textContent=''
        submit.disabled=custom&&!data.customEndpoint || microsoft&&!data.microsoft
        submit.textContent=microsoft?'Sign in with Microsoft':'Test and connect'
        if(id==='nano') {
            submit.disabled=true
            details.innerHTML='<p>Free · Runs in Chrome · No account or key</p><small id="nanoHelp">Checking this device…</small>'
            const help=$('nanoHelp')
            nanoAvailability().then(state=>{
                if(!help.isConnected)return
                const available=state==='available'
                submit.disabled=state==='unavailable'
                submit.textContent=available?'Enable Gemini Nano':state==='downloading'?'Continue download':'Download and enable'
                if(submit.disabled){
                    submit.textContent='Unavailable on this device'
                    help.textContent='Gemini Nano needs compatible desktop Chrome and enough free storage. The built-in writer still works without a download. You can also choose another provider above.'
                }else{
                    help.textContent=(available?'Ready on this device. ':'Chrome needs to download the model. This may use several gigabytes. ')+
                        'Use it for chat edits, batch drafts and matching replies. Your current drafts stay unchanged until you edit them.'
                }
            })
            return
        }
        if(microsoft) {
            details.innerHTML=`<p>Use a licensed Microsoft 365 Copilot work or school account.</p>
            <small>Microsoft requires delegated access to email, files, people, chats and meeting transcripts. Copilot can use work context. Only continue with organization approval.</small>
            ${data.microsoft?'':'<p class="warn">Ask your administrator to configure the Microsoft application identifier. Setup is in README.md.</p>'}`
            return
        }
        details.innerHTML=`${local?'<p>Run Ollama on this computer on port 11434. No key needed.</p>':
            `${custom?`<p>${data.customEndpoint?'Requests go to '+esc(data.customEndpoint):'Set RELAY_CHAT_ENDPOINT before launching Relay. See README.md.'}</p>`:
            `<a href="${url}" target="_blank" rel="noopener noreferrer">Get a ${label} developer key ↗</a>`}
            <label>${label} key<input type="password" id="modelKey" autocomplete="off" ${custom?'placeholder="Optional"':env?'placeholder="Leave blank to use the configured key"':'required'}></label>`}
            ${custom?'':'<button type="button" id="discover" class="link">Find available models</button>'}
            <label>Model<input required maxlength="160" list="modelChoices" id="modelName" placeholder="Choose or paste a model name" value="${esc(connection?.provider===id?connection.model:'')}"></label>
            <datalist id="modelChoices"></datalist>
            <small>${local?'Use a model with structured output.':(hosted?'Your key passes through this server. ':'')+'The connection test uses a short sample. Provider charges may apply. Keys stay out of saved progress.'}</small>`
        if(!custom) $('discover').onclick=async()=>{
            fields.disabled=true
            status.className='muted'
            status.textContent='Looking up models…'
            try{
                const result=await call('model',{task:'list',config:config()})
                if(!active())return
                const list=$('modelChoices')
                list.innerHTML=result.models.map(m=>`<option value="${esc(m)}"></option>`).join('')
                if(result.models.length===1)$('modelName').value=result.models[0]
                status.textContent=result.models.length?'Choose a model in the Model field. Only structured text models work.':'No models found. Enter the model name manually.'
                fields.disabled=false
                $('modelName').focus()
                try{$('modelName').showPicker?.()}catch{}
            }catch(error){status.className='warn';status.textContent=error.message}
            finally{fields.disabled=false}
        }
    }
    choice.onchange=showFields
    showFields()
    form.onsubmit=async e=>{
        e.preventDefault()
        const next=config()
        fields.disabled=true
        status.className='muted'
        status.textContent='Testing connection…'
        try{
            if(next.provider==='copilot'){
                status.textContent='Finish signing in with Microsoft in your browser.'
                next.model='Copilot'
                next.session=(await call('model',{task:'login'})).session
                if(!active())return releaseSession(next)
                status.textContent='Checking Copilot…'
            }
            if(next.provider==='nano'){
                next.model='On device'
                await activateNano(next,status,form)
            }else await call('model',{config:next,task:'test'})
            if(!active())return releaseSession(next)
            releaseSession(connection)
            if(connection)conversations.clear()
            connection=next
            writerDialog.close()
            render()
            $('editor'+n)?.querySelector('textarea')?.focus()
            notify(next.provider==='nano'?'Gemini Nano is ready. Type an edit or choose Write all with Gemini Nano.':'Connected to '+next.label+'.')
        }catch(error){
            releaseSession(next)
            status.className='warn'
            status.textContent=error.message
        }finally{fields.disabled=false}
    }
}

const sends = 'The connected model receives item details, blockers, reminder counts, notes and your directions. Check these for personal information first.'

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
        // Keep on-device memory bounded. Other providers can run up to four requests.
        const worker = async () => {
            while (names.length && !stopped) {
                const name = names.shift()
                try {
                    const draft = await call('model', {config: connection, name, style})
                    if (stopped || !writerDialog.open) return
                    const save = saving.then(async () => {
                        if (stopped || !writerDialog.open) return
                        data = await change({action: 'edit', name, lead: draft.lead, ask: draft.ask, source: connection.label + ', ' + connection.model})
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
        if(connection.provider==='nano') await worker()
        else await Promise.all([worker(), worker(), worker(), worker()])
        await saving
        pending = false
        if (tab === 'Drafts') cards()
        const summary = `Wrote ${done} of ${total}.` + (fixed ? ` Relay sent ${fixed} back for a fix.` : '') + (failed ? ` ${failed} kept the current wording.` : '')
        if (stopped) return notify(summary)
        $('modelStatus').textContent = summary
        $('writeStop').textContent = 'Review emails'
    }
}
