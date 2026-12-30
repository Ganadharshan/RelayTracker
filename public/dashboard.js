// Shared labels. Stage names from the rules stay unchanged in the data.
const stageNames = {Review: 'Needs fixing', Upcoming: 'Due soon', Wait: 'Waiting'}
const stageName = stage => stageNames[stage] || stage
const months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
function shortDate(value) {
    const [year, month, day] = String(value || '').split('-').map(Number)
    if (!day) return ''
    return months[month - 1] + ' ' + day + (year === Number(data.today.slice(0, 4)) ? '' : ', ' + year)
}

// Short facts side by side, separated by space.
const meta = (...facts) => '<small class="meta">' + facts.filter(Boolean).map(f => '<span>' + esc(f) + '</span>').join('') + '</small>'
const listed = names => names.length < 2 ? names.join('') : names.slice(0, -1).join(', ') + ' and ' + names.at(-1)

// All ranking is advisory. Only workbook rules set the reminder stage.
const projectDesk = (() => {
    const score = r => {
        if (!(r.late > 0) || r.stage === 'Review') return 0
        return Math.min(r.late, 30) + (r.priority === 'High' ? 20 : r.priority === 'Medium' ? 10 : 0) +
            5 * Math.min(r.count, 4) + (r.block ? 20 : 0)
    }
    const canDraft = r => ['Friendly', 'Firm', 'Escalate'].includes(r.stage)
    const itemAction = (row, index) => canDraft(row) ?
        `<button class="rd-action" data-review="${index}">${row.issues.length?'See hold':'View email'}</button>` : ''
    const byName = (rows, field) => {
        const grouped = new Map()
        rows.forEach(r => {
            const key = String(r[field] || 'Unassigned')
            if (!grouped.has(key)) grouped.set(key, [])
            grouped.get(key).push(r)
        })
        return [...grouped].sort(([a], [b]) => a.localeCompare(b))
    }
    const plural = (n, s) => `${n} ${s}${n===1?'':'s'}`
    const rank = (a, b) => score(b) - score(a) || b.late - a.late
    let grouping = 'project'
    // Filters stay put while you mark items received or switch pages.
    let filters = {query: '', stage: '', project: ''}
    const clear = () => filters = {query: '', stage: '', project: ''}

    function bind() {
        const host = $('view').querySelector('.rd')
        host.onclick = e => {
            const el = e.target.closest('button')
            if (!el) return
            const key = el.dataset
            if ('personReport' in key) return reportFor(key.personReport)
            if ('review' in key) return review(data.rows[+key.review].name)
            if ('receipt' in key) return receipt(data.rows[+key.receipt].key)
            if ('dot' in key) {
                const r = data.rows[+key.dot]
                if (canDraft(r)) return review(r.name)
                filters = {query: r.key, stage: '', project: ''}
                return go('Overdue')
            }
            if ('route' in key) {
                filters = {query: key.query || '', stage: '', project: key.project || ''}
                grouping = 'project'
                go(key.route)
            }
            if ('weekly' in key) return weeklyReports(key.weekly)
            if ('summary' in key) return copySummary(key.summary)
            if ('view' in key) return go(key.view)
            if ('group' in key) {
                grouping = key.group
                host.querySelector('.switcher').dataset.active=grouping
                host.querySelectorAll('[data-group]').forEach(b => b.setAttribute('aria-pressed', b.dataset.group === grouping))
                buildGroups()
            }
            if ('clear' in key) {
                for (const id of ['rd-stage', 'rd-search', 'rd-project']) $(id).value = ''
                $('rd-search').focus()
                applyFilters()
            }
        }
    }

    const stageOrder = ['Escalate', 'Firm', 'Friendly', 'Wait', 'Review']

    // One dot per overdue item. Position is days late, color is the stage.
    // Items that become overdue in the next two weeks wait off-screen for Look ahead.
    let dayShown = 0, playing = null

    function axis(longest) {
        const weeks = Array.from({length: Math.floor(longest / 7) + 1}, (_, i) => i * 7)
        const step = weeks.length > 7 ? Math.ceil(weeks.length / 6) : 1
        return weeks.filter((_, i) => i % step === 0)
    }

    function lateness() {
        const rows = data.rows.filter(r => r.late !== null && r.late + data.ahead.length - 1 > 0)
        const projects = byName(rows, 'project').sort(([, a], [, b]) => b.filter(r => r.late > 0).length - a.filter(r => r.late > 0).length)
        const busiest = Math.max(1, ...data.ahead.map(d => d.emails))
        return `<section class="panel"><div class="spread"><h2>How late everything is</h2><button id="play" class="link">Look ahead two weeks</button></div>
        <div class="legend" id="legend"></div>
        <div class="plot" id="plot">${projects.map(([name, list]) => {
            const used = {}
            const same = r => list.filter(x => x.late === r.late).length
            const height = Math.max(62, Math.max(...list.map(same)) * 20 + 26)
            const marks = [...list].sort((a, b) => stageOrder.indexOf(a.stage) - stageOrder.indexOf(b.stage)).map(r => {
                const place = used[r.late] = (used[r.late] ?? -1) + 1
                return `<button class="mark" data-dot="${data.rows.indexOf(r)}" style="top:calc(50% + ${(place - (same(r) - 1) / 2) * 20}px)"><i class="dot"></i></button>`
            }).join('')
            return `<button class="plot-name" data-route="Overdue" data-project="${esc(name)}">${esc(name)}<small data-count></small></button>
            <div class="plot-row" style="height:${height}px"><span class="grid-lines"></span>${marks}</div>`
        }).join('')}
        <div class="plot-axis"></div>
        <div class="tip-card" id="dotCard" hidden></div></div>
        <div class="ahead"><p id="aheadText" role="status"></p>
          <div class="load" aria-hidden="true">${data.ahead.map(d => `<i title="${d.date} · ${d.emails} emails" style="height:${4 + 34 * d.emails / busiest}px"><b style="height:${100*d.escalations/Math.max(1,d.emails)}%"></b></i>`).join('')}</div>
          <input type="range" id="day" min="0" max="${data.ahead.length - 1}" value="0" aria-label="Days ahead">
          <div class="spread"><small>Today</small><small>Emails due · red shows escalations</small><small>${shortDate(data.ahead.at(-1).date)}</small></div></div></section>`
    }

    function showDay(n) {
        dayShown = n
        const day = data.ahead[n], plot = $('plot')
        const rows = data.rows.filter(r => r.late !== null)
        const longest = Math.max(28, ...rows.map(r => r.late + (n ? data.ahead.length - 1 : 0))) + 1
        const ticks = axis(longest), at = days => 100 * days / longest
        plot.querySelectorAll('.grid-lines').forEach(g => g.innerHTML = ticks.map(t => `<i style="left:${at(t)}%"></i>`).join(''))
        plot.querySelector('.plot-axis').innerHTML = ticks.map(t => `<span style="left:${at(t)}%">${t === 0 ? 'Due today' : t === 7 ? '1 week late' : t / 7 + ' weeks'}</span>`).join('')
        const late = [], totals = {}
        plot.querySelectorAll('.mark').forEach(mark => {
            const r = data.rows[+mark.dataset.dot], days = r.late + n
            const stage = n ? day.stages[r.key] : r.stage
            const visible = days > 0
            mark.classList.toggle('gone', !visible)
            mark.disabled = !visible
            mark.style.left = at(Math.max(0, days)) + '%'
            mark.firstElementChild.className = 'dot ' + (visible ? stage : 'Friendly')
            if (!visible) return
            mark.setAttribute('aria-label', `${r.item}, ${r.name}, ${plural(days, 'day')} late, ${stageName(stage)}`)
            late.push(r)
            totals[stage] = (totals[stage] || 0) + 1
        })
        plot.querySelectorAll('.plot-name').forEach(b => b.querySelector('[data-count]').textContent = late.filter(r => r.project === b.dataset.project).length + ' overdue')
        $('legend').innerHTML = stageOrder.filter(s => totals[s]).map(s => `<span><i class="dot ${s}"></i>${esc(stageName(s))} <b>${totals[s]}</b></span>`).join('')
        const now = data.rows.filter(r => r.late > 0).length
        const weekday = new Date(day.date + 'T12:00:00Z').toLocaleDateString('en-CA', {weekday: 'long', timeZone: 'UTC'})
        $('aheadText').innerHTML = n ? `<b>${weekday}, ${shortDate(day.date)}.</b> If you send every reminder and nobody replies, ${day.emails ? `${plural(day.emails, 'person').replace('persons', 'people')} ${day.emails === 1 ? 'needs' : 'need'} an email that day${day.escalations ? `, and ${day.escalations === day.emails ? (day.emails === 1 ? 'it is an escalation' : 'all are escalations') : day.escalations + (day.escalations === 1 ? ' is an escalation' : ' are escalations')}` : ''}` : 'no emails are due that day'}. ${late.length > now ? `${late.length - now} more ${late.length - now === 1 ? 'item has' : 'items have'} gone overdue.` : ''}`
            : `<b>${day.emails} emails due today</b> · ${day.escalations} escalations · ${data.drafts.filter(d=>d.hold).length} on hold. Drag to see the next two weeks if nobody replies.`
        document.querySelectorAll('.load i').forEach((bar, i) => bar.classList.toggle('now', i === n))
        $('day').value = n
        $('dotCard').hidden = true
    }

    function stop() {
        clearInterval(playing)
        playing = null
        if ($('play')) $('play').textContent = dayShown ? 'Back to today' : 'Look ahead two weeks'
    }

    function play() {
        if (playing) return stop()
        if (dayShown) {
            showDay(0)
            return stop()
        }
        $('play').textContent = 'Pause'
        playing = setInterval(() => {
            if (!$('plot')) return stop()
            showDay(dayShown + 1)
            if (dayShown === data.ahead.length - 1) stop()
        }, 750)
    }

    // Group late items by the work they hold up, so the manager sees what each chase frees.
    function stuck(overdue) {
        const groups = new Map()
        overdue.filter(r => r.block).forEach(r => {
            const key = r.project + '\n' + r.block
            if (!groups.has(key)) groups.set(key, [])
            groups.get(key).push(r)
        })
        const list = [...groups.values()].map(rows => ({
            rows, block: rows[0].block, project: rows[0].project,
            weight: rows.reduce((sum, r) => sum + (score(r) || r.late), 0),
            late: Math.max(...rows.map(r => r.late))
        })).sort((a, b) => b.weight - a.weight)
        const shown = list.slice(0, 6)
        return `<section class="panel"><div class="spread"><h2>What it’s holding up</h2>${list.length > 6 ? `<button class="link" data-route="Overdue">See all ${overdue.length} overdue items</button>` : ''}</div>
        <div>${shown.map(g => `<button class="stuck" data-route="Overdue" data-project="${esc(g.project)}" data-query="${esc(g.block)}">
          <span><b>${esc(g.block)}</b><small>${esc(g.project)}, waiting on ${esc(listed([...new Set(g.rows.map(r => r.name))]))}</small></span>
          <span class="dots" aria-hidden="true">${[...g.rows].sort(rank).map(r => `<i class="dot ${r.stage}"></i>`).join('')}</span>
          <span class="late">${g.late} days late</span><i class="chevron" aria-hidden="true"></i></button>`).join('') || '<p class="muted">No overdue item is holding up other work.</p>'}</div></section>`
    }

    function showDot(mark) {
        const card = $('dotCard'), r = data.rows[+mark.dataset.dot], plot = card.parentElement
        card.innerHTML = `<b>${esc(r.item)}</b><small>${esc(r.name)}, ${plural(r.late + dayShown, 'day')} late${r.block ? '. Holding up ' + esc(r.block) : ''}.</small>${tag(dayShown ? data.ahead[dayShown].stages[r.key] : r.stage)}`
        card.hidden = false
        const box = plot.getBoundingClientRect(), dot = mark.getBoundingClientRect()
        const left = dot.left - box.left + dot.width / 2 - 130
        card.style.left = Math.max(0, Math.min(box.width - 260, left)) + 'px'
        const above = dot.top - card.offsetHeight - 8
        card.style.top = (above > 64 ? dot.top - box.top - card.offsetHeight - 6 : dot.bottom - box.top + 6) + 'px'
    }

    function overview(ready) {
        const overdue = data.rows.filter(r => r.late > 0)
        const people = new Set(overdue.map(r => r.name)).size
        const fixing = data.rows.filter(r => r.issues.length).length
        const upcoming=data.rows.filter(r=>r.stage==='Upcoming')
        const today=upcoming.filter(r=>r.late===0).length
        $('view').innerHTML = `<section class="summary"><div>
          <h2>${overdue.length ? plural(overdue.length, 'item') + ` from ${people} ${people === 1 ? 'person is' : 'people are'} overdue.` : 'Nothing is overdue.'}</h2>
          <p>${ready ? `${ready === 1 ? 'One email is' : ready + ' emails are'} written and ready for you to check.` : 'Every email that could go out has been reviewed.'}${fixing ? ` ${plural(fixing, 'item')} ${fixing === 1 ? 'needs' : 'need'} a detail fixed in the workbook.` : ''}</p><small>${data.rows.filter(r=>r.stage==='Upcoming').length} due soon · ${data.rows.filter(r=>r.stage==='Wait').length} waiting</small></div>
          ${revealButton(ready ? 'Review emails' : 'See data issues', 'nextTask')}</section>
        <div class="rd"><section class="week-tools spread">
          <button data-route="Due soon" id="headsUp"><b>${today} due today</b>${data.window?' · '+(upcoming.length-today)+' in the next '+plural(data.window,'day'):''} ↗</button>
          <button data-weekly="" id="weeklyButton">Weekly project summary</button></section>
          ${overdue.length ? lateness() + stuck(overdue) : ''}</div>`
        bind()
        const host = $('view').querySelector('.rd')
        if (overdue.length) {
            stop()
            showDay(0)
            stop()
            $('play').addEventListener('click', play)
            $('day').addEventListener('input', () => {
                clearInterval(playing)
                playing = null
                showDay(+$('day').value)
                stop()
            })
        }
        host.onpointerover = host.onfocusin = e => {
            const mark = e.target.closest('.mark')
            if (mark) showDot(mark)
        }
        host.addEventListener('focusin', host.onfocusin)
        const hide = e => {
            if (e.target.closest?.('.mark') && $('dotCard')) $('dotCard').hidden = true
        }
        host.addEventListener('pointerout', hide)
        host.addEventListener('focusout', hide)
    }

    function timeline(r) {
        const events = [
                [r.asked, 'Requested by ' + r.owner],
                [r.due, 'Due'],
                [r.last, 'Most recent reminder'],
                [data.today, 'Today, per the workbook'],
                [r.resume, 'Next reminder allowed']
            ]
            .filter(([d]) => d).sort(([a], [b]) => a.localeCompare(b))
        return `<details><summary>History</summary>
      <ol class="rd-timeline">${events.map(([d,text])=>`<li><time datetime="${esc(d)}">${shortDate(d)}</time> ${esc(text)}</li>`).join('')}</ol>
      <small>${esc(r.reason)}</small>
      ${r.copy?'<small>Escalates to '+esc(r.copyName)+'</small>':''}
      ${r.note?'<p class="rd-note">'+esc(r.note)+'</p>':''}
      <small>Register row ${r.registerRow}</small></details>`
    }

    // The weekly periods are anchored to the workbook date, independent of the heads-up setting.
    function week(project) {
        const dateAt = offset => new Date(Date.parse(data.today+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10)
        const start=dateAt(-6), end=dateAt(7)
        const belongs = r => (r.project || 'Unassigned') === project
        const open=data.rows.filter(belongs)
        const received=data.closed.filter(r=>belongs(r)&&r.status==='Received'&&r.date>=start&&r.date<=data.today)
        const late=open.filter(r=>r.late>0).sort(rank)
        const due=open.filter(r=>r.late!==null&&r.late<=0&&r.late>=-7).sort((a,b)=>a.due.localeCompare(b.due))
        const problems=open.filter(r=>r.issues.length)
        const item = r => [r.key,r.item,r.name].filter(Boolean).join(' · ')
        const outstanding = r => [item(r),'Due '+r.due,r.late>0?stageName(r.stage):r.late===0?'Today':'',
            r.resume?'Wait until '+r.resume:'',r.block?'Holding up '+r.block:''].filter(Boolean).join(' · ')
        const sections=[
            ['Received · '+start+' to '+data.today, received.map(r=>item(r)+' · '+r.date)],
            ['Overdue as of '+data.today, late.map(outstanding)],
            ['Due today and through '+end, due.map(outstanding)],
            ['Needs review',problems.map(r=>item(r)+' · '+r.issues.join(', '))]
        ]
        const counts=late.length+' overdue · '+received.length+' received this week · '+due.length+' due today or in the next seven days'
        return {counts,sections}
    }

    function weeklyReports(initial) {
        const modal=$('weekly')
        const projects=byName([...data.rows,...data.closed],'project').map(([name])=>name)
        if (!projects.length) return notify('No projects in this workbook.')
        modal.innerHTML=`<div class="spread"><h2 id="weeklyTitle">Weekly project summary</h2><button id="closeWeek">Close</button></div>
          <label>Project<select id="weekProject">${projects.map(p=>`<option ${p===initial?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
          <div id="weekText"></div>
          <div class="line"><button class="primary" id="copyWeek">Copy summary</button><button id="saveWeek">Download text</button></div>
          <small role="status" id="weekStatus"></small>`
        const select=$('weekProject')
        $('closeWeek').onclick=()=>modal.close()
        select.onchange=()=>{
            const project=select.value, {counts,sections}=week(project)
            const text=[project+' · Weekly summary · '+data.today,counts,...sections.map(([title,lines])=>
                title+'\n'+(lines.map(line=>'• '+line).join('\n')||'None'))].join('\n\n')
            $('weekStatus').textContent=''
            $('weekText').innerHTML=`<p>${esc(counts)}</p>`+sections.map(([title,lines])=>
                `<section><h3>${esc(title)}</h3>${lines.length?'<ul>'+lines.map(line=>'<li>'+esc(line)+'</li>').join('')+'</ul>':'<small>None</small>'}</section>`).join('')
            $('copyWeek').onclick=async()=>{
                try{
                    await navigator.clipboard.writeText(text)
                    $('weekStatus').textContent='Copied '+project+' to the clipboard.'
                }catch{
                    $('weekStatus').textContent='Copying is unavailable. Download the text instead.'
                }
            }
            $('saveWeek').onclick=()=>{
                const link=document.createElement('a')
                link.href=URL.createObjectURL(new Blob([text],{type:'text/plain;charset=utf-8'}))
                link.download=project.replace(/[^a-z0-9-]+/gi,'-')+'-weekly-'+data.today+'.txt'
                link.click()
                setTimeout(()=>URL.revokeObjectURL(link.href),5000)
            }
        }
        select.onchange()
        modal.showModal()
    }

    // A plain-text update the manager can paste into a message.
    function summary(project) {
        const rows = data.rows.filter(r => r.project === project), late = rows.filter(r => r.late > 0)
        const soon = rows.filter(r => r.stage === 'Upcoming')
        const line = r => `- ${r.item}: ${r.name}, ${r.late > 0 ? plural(r.late, 'day') + ' late' : 'due ' + shortDate(r.due)}${r.block ? ', holding up ' + r.block : ''}`
        const part = (title, list) => list.length ? '\n\n' + title + '\n' + list.map(line).join('\n') : ''
        const ranked = [...late].sort(rank)
        return `${project}, ${shortDate(data.today)}, ${data.today.slice(0, 4)}\n${plural(late.length, 'item')} overdue, ${late.filter(r => r.stage === 'Escalate').length} at escalation, ${soon.length} due in the next ${plural(data.window, 'day')}.`
            + part('Overdue', ranked) + part('Due soon', soon)
            + (rows.some(r => r.issues.length) ? '\n\nTo fix in the workbook\n' + rows.filter(r => r.issues.length).map(r => `- ${r.item}: ${r.issues.join(', ').toLowerCase()}`).join('\n') : '')
    }

    async function copySummary(project) {
        try {
            await navigator.clipboard.writeText(summary(project))
            notify('Summary of ' + project + ' copied')
        } catch {
            notify('Your browser blocked copying. Allow clipboard access and try again.')
        }
    }

    function subset() {
        return data.rows.filter(r => tab === 'Overdue' ? r.late > 0 : tab === 'Due soon' ? r.stage === 'Upcoming' : r.issues.length > 0)
    }

    // Build and index the register once for each grouping. Typing never
    // replaces the input, tables or timeline controls.
    let indexedGroups = []

    function normalize(value) {
        return value.trim().toLowerCase().replace(/\s+/g, ' ')
    }

    function applyFilters() {
        const query = normalize($('rd-search').value)
        const stage = $('rd-stage').value
        const project = $('rd-project').value
        filters = {query: $('rd-search').value, stage, project}
        $('view').querySelector('[data-clear]').hidden = !(query || stage || project)
        let total = 0, visibleGroups = 0
        for (const group of indexedGroups) {
            let count = 0, drafts = 0
            for (const {row, node, searchText} of group.entries) {
                const visible = (!project || row.project === project)
                    && (!stage || row.stage === stage)
                    && searchText.includes(query)
                node.hidden = !visible
                if (visible) {
                    count++
                    if (canDraft(row)) drafts++
                }
            }
            group.section.hidden = count === 0
            if (count) {
                group.count.textContent = count
                group.unit.textContent = count === 1 ? 'item' : 'items'
                group.drafts.textContent = drafts
                total += count
                visibleGroups++
            }
        }
        $('rd-empty').hidden = total !== 0
        const label = grouping === 'project' ? plural(visibleGroups, 'project')
            : plural(visibleGroups, 'person').replace('persons', 'people')
        $('rd-summary').textContent = plural(total, 'item') + ' across ' + label
    }

    function buildGroups() {
        const groups = byName(subset(), grouping)
        const indices = new Map(data.rows.map((row, index) => [row, index]))
        $('rd-groups').innerHTML = groups.map(([title, group]) => `<section class="panel">
      <div class="spread"><h3>${esc(title)}</h3><small><span data-count></span> <span data-unit></span>, <span data-drafts></span> in emails${grouping==='project'?`<button class="link" data-weekly="${esc(title)}">Weekly summary</button><button class="link" data-summary="${esc(title)}">Copy snapshot</button>`:`<button class="link" data-person-report="${esc(title)}">Person report</button>`}</small></div>
      <div class="rd-table"><table><thead><tr><th style="width:36%">Item</th><th style="width:14%">${grouping==='project'?'Owed by':'Project'}</th><th style="width:11%">Due</th><th style="width:17%">Stage</th><th style="width:22%"><span class="sr">Actions</span></th></tr></thead>
      <tbody>${group.sort(rank).map(r=>{
        const index=indices.get(r)
        return `<tr data-index="${index}"><td><b>${esc(r.item)}</b>${meta(r.key, r.priority + ' priority', r.block && 'Holding up ' + r.block)}${timeline(r)}</td>
        <td>${esc(grouping==='project'?r.name:r.project)}<small>For ${esc(r.owner)}</small></td>
        <td>${shortDate(r.due)||'Missing'}<small>${r.late===null?'':r.late===0?'Today':r.late>0?plural(r.late,'day')+' late':'In '+plural(-r.late,'day')}</small></td>
        <td>${tag(r.stage)}<small>${r.resume?'Until '+shortDate(r.resume):r.count?plural(r.count,'reminder')+' sent':r.stage==='Friendly'?'First reminder':''}</small>${r.issues.length?`<small class="warn">${esc(r.issues.join('. '))}</small>`:''}${tab==='Data issues'&&r.fix?`<small>${esc(r.fix)}</small>`:''}</td>
        <td class="row-actions">${itemAction(r,index)}<button class="rd-action" data-receipt="${index}">Mark received</button></td></tr>`
      }).join('')}</tbody></table></div></section>`).join('')
        indexedGroups = Array.from($('rd-groups').children, section => ({
            section,
            count: section.querySelector('[data-count]'),
            unit: section.querySelector('[data-unit]'),
            drafts: section.querySelector('[data-drafts]'),
            entries: Array.from(section.querySelectorAll('tbody tr'), node => {
                const row = data.rows[Number(node.dataset.index)]
                const searchText = normalize([row.key, row.name, row.project, row.owner,
                    row.item, row.block, row.stage, stageName(row.stage), row.priority, row.due, row.note,
                    ...row.issues].join(' '))
                return {row, node, searchText}
            })
        }))
        applyFilters()
    }

    function register() {
        const rows = subset()
        const count = {Overdue: data.rows.filter(r => r.late > 0).length, 'Due soon': data.rows.filter(r => r.stage === 'Upcoming').length, 'Data issues': data.rows.filter(r => r.issues.length).length}
        const labels = {Overdue: 'Overdue', 'Due soon': 'Due soon', 'Data issues': 'To fix'}
        const hint = {Overdue: '', 'Due soon': 'Due today or in the next ' + plural(data.window, 'day') + '. No reminder needed yet.', 'Data issues': 'Correct these cells in the workbook, then open it again.'}[tab]
        $('view').innerHTML = `<div class="rd"><section class="rd-filter">
      <div class="rd-tools"><div class="views" role="group" aria-label="Show">${Object.keys(labels).map(v=>`<button data-view="${v}" aria-pressed="${v===tab}">${labels[v]} <span>${count[v]}</span></button>`).join('')}</div>
      <input type="search" id="rd-search" aria-label="Search items" autocomplete="off" aria-controls="rd-groups" placeholder="Search a person, item or project"><button id="rd-submit">Search</button></div>
      <div class="rd-tools"><div class="switcher" role="group" aria-label="Group items" data-active="${grouping}"><button data-group="project" aria-pressed="${grouping==='project'}">By project</button>
      <button data-group="name" aria-pressed="${grouping==='name'}">By person</button></div>
      <select id="rd-project" aria-label="Project"><option value="">All projects</option>${byName(rows,'project').map(([name])=>`<option ${filters.project===name?'selected':''}>${esc(name)}</option>`).join('')}</select>
      <select id="rd-stage" aria-label="Stage"><option value="">All stages</option>${[...new Set(rows.map(r=>r.stage))].sort().map(s=>'<option value="'+esc(s)+'" '+(filters.stage===s?'selected':'')+'>'+esc(stageName(s))+'</option>').join('')}</select>
      <button class="link" data-clear>Clear filters</button><small id="rd-summary" role="status"></small></div>${hint?`<p class="muted">${hint}</p>`:''}</section>
      <div id="rd-groups" class="rd"></div><section id="rd-empty" class="panel" hidden>${rows.length?'Nothing matches. Clear the filters to see everything.':tab==='Data issues'?'Nothing to fix.':tab==='Due soon'?'Nothing is due soon.':'Nothing is overdue.'}</section></div>`
        bind()
        const search = $('rd-search')
        $('rd-submit').onclick = applyFilters
        search.value = filters.query
        // The input event also covers pasting, deleting and the native clear control.
        search.addEventListener('keydown', event => {
            if (event.key === 'Enter' && !event.isComposing) {
                event.preventDefault()
                applyFilters()
            }
        })
        search.addEventListener('input', applyFilters)
        search.addEventListener('search', applyFilters)
        search.addEventListener('compositionend', applyFilters)
        search.addEventListener('change', applyFilters)
        $('rd-stage').onchange = $('rd-project').onchange = applyFilters
        buildGroups()
    }
    return {
        clear,
        overview,
        register
    }
})()

function dashboard(ready) {
    projectDesk.overview(ready)
}

function register() {
    projectDesk.register()
}
