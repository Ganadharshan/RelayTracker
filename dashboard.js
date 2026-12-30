// All ranking is advisory. Only workbook rules set the reminder stage.
const projectDesk = (() => {
    const styles = `<style>
  .rd{display:grid;gap:18px}.rd .panel{min-width:0}.rd h2,.rd h3{margin:0}
  .rd small{display:block;font-weight:400;line-height:1.5;margin-top:4px}
  .rd .spread,.rd .line{flex-wrap:wrap;gap:9px}
  .rd-counts{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:12px}
  .rd-counts button{text-align:left;padding:17px;background:#fff;border:1px solid #d6e3de;color:#24483f;border-radius:14px}
  .rd-counts button:first-child{background:#104c42;color:white}
  .rd-counts button:first-child small{color:#d2eee2}
  .rd-counts strong{display:block;font-size:34px;margin-top:8px;letter-spacing:-1px}
  .rd-counts button:hover,.rd-chart:hover{box-shadow:0 0 0 2px #82c6ad}
  .rd-chart{padding:11px 4px;width:100%;border:0;background:transparent;text-align:left;display:block;color:inherit}
  .rd-track{display:block;background:#e8eeec;height:10px;border-radius:10px;margin:9px 0 5px}
  .rd-fill{display:block;background:#1b796a;height:100%;border-radius:10px}
  .rd-chart:first-of-type .rd-fill{background:#c66935}
  .rd summary{cursor:pointer;font-weight:600;color:#16594c;padding:7px 0}
  .rd details{font-size:14px;line-height:1.5}
  .rd-priority{padding:13px 0;border-top:1px solid #e1eae7;margin-top:10px}
  .rd-priority b{font-size:15px;line-height:1.5}
  .rd .rd-action{font-size:13px;padding:7px 11px}
  .rd .rd-tools{display:flex;flex-wrap:wrap;gap:9px;align-items:center}
  .rd-tools input{flex:1;min-width:160px}
  .rd .rd-tools [aria-pressed=true]{background:#14594c;color:#fff}
  .rd-table{overflow:auto;margin-top:12px}.rd table{min-width:790px;width:100%;table-layout:fixed}
  .rd td,.rd th{vertical-align:top;overflow-wrap:anywhere;text-align:left;padding:12px 9px}
  .rd-timeline{list-style:none;margin:5px 0 10px 7px;padding:0 0 0 13px;border-left:2px solid #9bcdc0}
  .rd-timeline li{position:relative;margin:9px 0}
  .rd-timeline li:before{content:'';position:absolute;left:-18px;top:5px;width:8px;height:8px;border-radius:50%;background:#216d5e}
  .rd-timeline time{font-variant-numeric:tabular-nums;color:#215e52}
  .rd-note{padding:9px;background:#edf5ef;white-space:pre-line;overflow-wrap:anywhere}
  .rd tbody button{margin:0 0 5px}.rd .warn{color:#983c19}
  .rd .rd-panels{display:grid;gap:18px;grid-template-columns:1fr 1fr}
  @media(max-width:1000px){.rd .rd-panels{grid-template-columns:1fr}}
  </style>`
    const score = r => {
        if (!(r.late > 0) || r.stage === 'Review') return 0
        return Math.min(r.late, 30) + (r.priority === 'High' ? 20 : r.priority === 'Medium' ? 10 : 0) +
            5 * Math.min(r.count, 4) + (r.block ? 20 : 0)
    }
    const canDraft = r => ['Friendly', 'Firm', 'Escalate'].includes(r.stage)
    const itemAction = (row, index) => canDraft(row) ?
        `<button class="rd-action" data-review="${index}">${row.issues.length?'Inspect hold':'View draft'}</button>` : ''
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
    let focus = '',
        grouping = 'project'

    function bind() {
        const host = $('view').querySelector('.rd')
        host.onclick = e => {
            const el = e.target.closest('button')
            if (!el) return
            const key = el.dataset
            if ('review' in key) return review(data.rows[+key.review].name)
            if ('receipt' in key) return receipt(data.rows[+key.receipt].key)
            if ('route' in key) {
                focus = key.project || ''
                grouping = 'project'
                go(key.route)
            }
            if ('group' in key) {
                grouping = key.group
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

    function overview() {
        const overdue = data.rows.filter(r => r.late > 0)
        const waiting = overdue.filter(r => r.stage === 'Wait').length
        const issues = data.rows.filter(r => r.issues.length)
        const held = data.drafts.filter(d => d.hold).length
        const stats = [
            ['Overdue', overdue.length, plural(new Set(overdue.map(r => r.name)).size, 'person').replace('persons', 'people') + ' · ' + waiting + ' waiting'],
            ['Drafts', data.drafts.length, overdue.filter(canDraft).length + ' items · ' + held + ' drafts on hold'],
            ['Data issues', issues.length, 'Rows needing review'],
            ['Due soon', data.rows.filter(r => r.stage === 'Upcoming').length, 'Today and the next ' + plural(data.window, 'day')]
        ]
        const groups = byName(overdue, 'project').map(([name, rows]) => ({
            name,
            rows,
            points: rows.reduce((sum, r) => sum + score(r), 0)
        })).sort((a, b) => b.points - a.points)
        const top = overdue.filter(r => score(r) > 0).sort(rank).slice(0, 4)
        $('view').innerHTML = styles + `<div class="rd">
      <div class="rd-counts">${stats.map(([route,count,detail])=>`<button data-route="${route}">${route} <span style="float:right">↗</span><strong>${count}</strong><small>${esc(detail)}</small></button>`).join('')}</div>
      <div class="rd-panels">
        <section class="panel"><h2>Project risk</h2><small>Choose a project to inspect its overdue work.</small>
        ${groups.map(g=>`<button class="rd-chart" data-route="Overdue" data-project="${esc(g.name)}">
          <span class="spread"><b>${esc(g.name)}</b><span>${g.points} points ↗</span></span>
          <span class="rd-track"><span class="rd-fill" style="width:${100*g.points/Math.max(groups[0].points,1)}%"></span></span>
          <small>${g.rows.length} overdue · ${g.rows.filter(r=>r.block).length} blocking work · ${g.rows.filter(r=>r.stage==='Review').length} excluded from score</small>
        </button>`).join('')||'<p>No overdue projects.</p>'}
        <details><summary>How are the points calculated?</summary>
        Add one point per day overdue (up to 30), 20 for high priority or 10 for medium, five per previous reminder (up to 20) and 20 for blocking work. Each project sums its items, so the total reflects workload as well as urgency. Bars are relative to the highest total. Rows marked Review are excluded. Waiting items still count. These points never change reminder eligibility.</details>
        </section>
        <section class="panel"><div class="spread"><h2>Highest risk items</h2><button class="rd-action" data-route="Overdue">All overdue ↗</button></div>
        ${top.map(r=>`<div class="rd-priority"><div class="spread"><b>${score(r)} points · ${esc(r.name)}</b>${tag(r.stage)}</div>
          <small>${esc(r.project)} · ${esc(r.item)}</small>
          <div class="spread"><small>${plural(r.late,'day')} late · ${esc(r.priority)} priority · ${plural(r.count,'reminder')}</small>${itemAction(r,data.rows.indexOf(r))}</div>
          ${r.block?'<small>Blocks '+esc(r.block)+'</small>':''}
          ${r.resume?'<small>Wait until '+esc(r.resume)+'</small>':''}
          ${r.issues.length?'<small class="warn">'+esc(r.issues.join(' · '))+'</small>':''}
        </div>`).join('')||'<p>No items to rank.</p>'}
        </section>
      </div>
    </div>`
        bind()
    }

    function timeline(r) {
        const events = [
                [r.asked, 'Requested by ' + r.owner],
                [r.due, 'Due'],
                [r.last, 'Most recent reminder'],
                [data.today, 'Workbook date'],
                [r.resume, 'Eligible again']
            ]
            .filter(([d]) => d).sort(([a], [b]) => a.localeCompare(b))
        return `<details><summary>Timeline · ${esc(r.key)}</summary>
      <ol class="rd-timeline">${events.map(([d,text])=>`<li><time>${esc(d)}</time><br>${esc(text)}</li>`).join('')}</ol>
      <small>${esc(r.count)} reminders sent. The register records only the last reminder date.</small>
      ${r.copy?'<small>Escalation copy · '+esc(r.copy)+'</small>':''}
      ${r.note?'<p class="rd-note">'+esc(r.note)+'</p>':''}</details>`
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
      <div class="spread"><h3>${esc(title)} · <span data-count></span></h3><small><span data-drafts></span> in drafts</small></div>
      <div class="rd-table"><table><thead><tr><th style="width:32%">Item</th><th style="width:17%">${grouping==='project'?'Owed by':'Project'}</th><th style="width:14%">Due date</th><th style="width:19%">Stage</th><th>Actions</th></tr></thead>
      <tbody>${group.sort(rank).map(r=>{
        const index=indices.get(r)
        return `<tr data-index="${index}"><td><b>${esc(r.item)}</b><small>${esc(r.priority)} priority${score(r)?' · '+score(r)+' risk points':''}</small>
        ${r.block?'<small>Blocks '+esc(r.block)+'</small>':''}${timeline(r)}</td>
        <td>${esc(grouping==='project'?r.name:r.project)}<small>Requested by ${esc(r.owner)}</small></td>
        <td>${esc(r.due)||'Missing'}<small>${r.late===null?'':r.late===0?'Today':r.late>0?plural(r.late,'day')+' late':'In '+plural(-r.late,'day')}</small></td>
        <td>${tag(r.stage)}<small>${r.resume?'Resume '+esc(r.resume):esc(r.count)+' sent'}</small><small class="warn">${esc(r.issues.join(' · '))}</small></td>
        <td>${itemAction(r,index)}<button class="rd-action" data-receipt="${index}">Mark received</button></td></tr>`
      }).join('')}</tbody></table></div></section>`).join('')
        indexedGroups = Array.from($('rd-groups').children, section => ({
            section,
            count: section.querySelector('[data-count]'),
            drafts: section.querySelector('[data-drafts]'),
            entries: Array.from(section.querySelectorAll('tbody tr'), node => {
                const row = data.rows[Number(node.dataset.index)]
                const searchText = normalize([row.key, row.name, row.project, row.owner,
                    row.item, row.block, row.stage, row.priority, row.due, row.note,
                    ...row.issues].join(' '))
                return {row, node, searchText}
            })
        }))
        applyFilters()
    }

    function register() {
        const rows = subset()
        $('view').innerHTML = styles + `<div class="rd"><section class="panel">
      <div class="spread"><h2>${esc(tab)}</h2><span id="rd-summary" role="status" class="muted"></span></div>
      <small>${tab==='Data issues'?'Correct these details in the source workbook before reloading.':tab==='Due soon'?'Open items from today through the next '+plural(data.window,'day')+'. No reminders yet.':'Expand an item timeline to see the recorded dates and notes.'}</small>
      <div class="rd-tools" style="margin-top:14px">
      <button data-group="project" aria-pressed="${grouping==='project'}">By project</button>
      <button data-group="name" aria-pressed="${grouping==='name'}">By person</button>
      <div class="register-search"><input type="search" id="rd-search" aria-label="Search register" autocomplete="off" aria-controls="rd-groups" placeholder="Search people or items">
      <button id="rd-submit" type="button" class="primary" aria-controls="rd-groups">Search</button></div>
      <select id="rd-project" aria-label="Project"><option value="">All projects</option>${byName(rows,'project').map(([name])=>`<option ${focus===name?'selected':''}>${esc(name)}</option>`).join('')}</select>
      <select id="rd-stage" aria-label="Stage"><option value="">All stages</option>${[...new Set(rows.map(r=>r.stage))].sort().map(s=>'<option>'+esc(s)+'</option>').join('')}</select>
      <button data-clear>Clear</button></div></section>
      <div id="rd-groups" class="rd"></div><section id="rd-empty" class="panel" hidden>No matches. Try another search or clear the filters.</section></div>`
        focus = ''
        bind()
        const search = $('rd-search')
        // The input event also covers pasting, deleting and the native clear control.
        $('rd-submit').addEventListener('click', applyFilters)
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
        overview,
        register
    }
})()

function dashboard() {
    projectDesk.overview()
}

function register() {
    projectDesk.register()
}
