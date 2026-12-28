window.__ModuleLoader__.load({
  id: '@realjerryking/friday',
  factory(require) {
    const React = require('react')
    const { createElement: h, useState, useRef, useEffect } = React
    const ns = 'friday.rehearsal'
    function createStore(ctx) {
      let snapshot = { meetings: [], busy: true, error: false }
      let timer, pending, closed = false
      const listeners = new Set()
      function publish(next) {
        snapshot = next
        for (const fn of listeners) fn()
      }
      async function run(action = 'status', id) {
        if (closed || (pending && snapshot.busy)) return
        clearTimeout(timer)
        pending?.abort()
        const request = pending = new AbortController()
        const timeout = setTimeout(() => request.abort(), 8000)
        if (action !== 'status') publish({ ...snapshot, busy: true })
        try {
          const result = await ctx.connection.rpc.call('/friday', 'rehearsal', id ? { action, id } : { action }, request.signal)
          if (closed || request !== pending) return
          if (!result.ok || !Array.isArray(result.value?.meetings)) throw Error()
          publish({ meetings: result.value.meetings, busy: false, error: false })
        } catch {
          if (!closed && request === pending) publish({ ...snapshot, busy: false, error: true })
        } finally {
          clearTimeout(timeout)
          if (!closed && request === pending) {
            pending = null
            const next = snapshot.meetings.flatMap(m => m.state === 'running' ? [m.nextMs + 50] : [])
            timer = setTimeout(run, snapshot.error ? 10000 : Math.min(4000, ...next))
          }
        }
      }
      ctx.effect(() => {
        run()
        return () => { closed = true; clearTimeout(timer); pending?.abort(); listeners.clear() }
      })
      return { run, getSnapshot: () => snapshot, subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) } }
    }

    const zh = {
      brand: 'Friday', title: '会议中心', entry: 'Friday · 会议中心', back: '返回对话', open: '进入工作台',
      privacy: '仅回放合成文本，不录音、不连接真实会议。', live: '演练中', lines: '发言', links: '线索',
      idle: '未开始', running: '演练中', paused: '已暂停', ended: '已结束',
      start: '开始演练', restart: '重新演练', pause: '暂停', resume: '继续', stop: '结束', latest: '回到最新',
      status: '刷新', loading: '正在同步', failed: '无法同步 Friday，请刷新重试。', stale: '同步中断，显示上次结果。请刷新重试。',
      transcript: '发言原文', notes: '问题与回应线索', cite: '查看原文',
      empty: '开始演练后，合成发言将按时间出现。', waiting: '等待发言…',
      hint: '出现关联线索后，点击时间可查看对应发言。', none: '本次演练暂无内容。',
    }
    const en = {
      brand: 'Friday', title: 'Meeting center', entry: 'Friday · Meeting center', back: 'Back to chat', open: 'Open workspace',
      privacy: 'Synthetic text only. No recording or connection to real meetings.', live: 'Playing', lines: 'Lines', links: 'Clues',
      idle: 'Ready', running: 'Playing', paused: 'Paused', ended: 'Ended',
      start: 'Start rehearsal', restart: 'Replay', pause: 'Pause', resume: 'Resume', stop: 'End', latest: 'Jump to latest',
      status: 'Refresh', loading: 'Syncing', failed: 'Could not sync Friday. Refresh to retry.', stale: 'Sync interrupted. Showing the last results. Refresh to retry.',
      transcript: 'Transcript', notes: 'Questions and possible replies', cite: 'Show source',
      empty: 'Start the rehearsal to see the sample conversation unfold.', waiting: 'Waiting for speech…',
      hint: 'When a clue appears, select its timestamp to see the source.', none: 'Nothing to show for this rehearsal.',
    }
    const css = `
      .friday-panel { container-type:inline-size; flex:1; width:100%; height:100%; min-height:0; min-width:0; overflow:auto; overscroll-behavior:contain;
        background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); font-size:14px; line-height:1.6; text-align:left;
        white-space:normal; overflow-wrap:anywhere; user-select:text; --accent:var(--dsw-alias-brand-primary); --line:var(--dsw-alias-border-l1);
        --tint:color-mix(in srgb,var(--accent) 10%,transparent) }
      .friday-panel * { box-sizing:border-box }
      .friday-panel .friday-inner { margin:auto; max-width:1120px; padding:clamp(16px,4cqw,44px) }
      .friday-panel header, .friday-panel nav, .friday-panel .friday-row { display:flex; flex-wrap:wrap; align-items:center; gap:10px }
      .friday-panel header { padding-bottom:15px; border-bottom:1px solid var(--line) }
      .friday-panel .friday-grow { margin-inline-end:auto }
      .friday-panel h1 { font-size:23px; line-height:1.35; margin:0; font-weight:600 }
      .friday-panel nav { margin:24px 0 16px }
      .friday-panel small, .friday-panel time { color:var(--dsw-alias-label-secondary); font-size:12px }
      .friday-panel time, .friday-panel button { font-variant-numeric:tabular-nums }
      .friday-entry, .friday-panel button { display:inline-flex; align-items:center; justify-content:center; gap:6px; cursor:pointer; font:inherit;
        font-weight:500; color:var(--dsw-alias-label-primary); background:transparent; border:1px solid var(--dsw-alias-border-l1); border-radius:9px; padding:5px 11px }
      .friday-entry { pointer-events:auto; padding:2px 7px; font-size:12px; border-color:transparent; color:var(--dsw-alias-label-secondary) }
      .friday-panel .friday-primary, .friday-panel .friday-cite, .friday-panel [data-current] { color:var(--accent); background:var(--tint); border-color:transparent }
      .friday-panel .friday-cite { font-size:12px; padding:2px 7px; margin:4px 5px 0 0 }
      .friday-entry:hover, .friday-panel button:enabled:hover { background:var(--dsw-alias-bg-layer-2); border-color:var(--dsw-alias-border-l2) }
      .friday-panel button:disabled { opacity:.55; cursor:wait }
      .friday-entry:focus-visible, .friday-panel :focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px }
      .friday-panel .friday-state { display:inline-flex; align-items:center; gap:6px; font-size:12px; color:var(--dsw-alias-label-secondary) }
      .friday-panel .friday-state::before { content:''; background:currentColor; width:6px; height:6px; border-radius:50% }
      .friday-panel [data-state=running] { color:var(--accent) }
      .friday-panel .friday-cards, .friday-panel .friday-columns { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr)); gap:14px; margin-top:20px }
      .friday-panel .friday-card, .friday-panel section { min-width:0; padding:18px; border:1px solid var(--line); border-radius:14px; background:var(--dsw-alias-bg-layer-1) }
      .friday-panel .friday-card { display:flex; flex-direction:column; align-items:stretch; text-align:left; gap:12px }
      .friday-panel .friday-card strong { flex:1; font-size:17px }
      .friday-panel .friday-open { display:flex; justify-content:space-between; color:var(--accent); border-top:1px solid var(--line); padding-top:12px; font-size:13px }
      .friday-panel .friday-columns { grid-template-columns:1.15fr 1fr }
      .friday-panel .friday-list { height:clamp(230px,calc(100dvh - 330px),780px); overflow:auto; margin-top:12px; border-top:1px solid var(--line) }
      .friday-panel article { padding:10px; margin:6px 3px; border-radius:9px }
      .friday-panel article small { display:flex; justify-content:space-between; gap:6px; margin-bottom:4px }
      .friday-panel .friday-error { color:var(--dsw-alias-state-error-primary); margin-top:12px }
      @container (max-width:650px) { .friday-panel .friday-columns { grid-template-columns:1fr } .friday-panel .friday-list { height:max(160px,27dvh) } }
    `
    function Icon({ size, active }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 20 20', 'aria-hidden': true },
        h('path', { d: 'M2 9v2m4-6v10m4-13v16m4-12v8m4-6v4', stroke: active ? 'var(--dsw-alias-brand-primary)' : 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }))
    }
    function Badge({ store, t, wide }) {
      const { meetings, error } = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
      const count = meetings.filter(m => m.state === 'running').length
      if (!count && !error) return null
      const label = error ? t('failed') : `${t('live')} · ${count}`
      const color = error ? 'var(--dsw-alias-state-error-primary)' : 'var(--dsw-alias-brand-primary)'
      return h('span', { title: label, 'aria-label': label, role: 'img', style: wide
        ? { color, fontSize: 12, fontWeight: 600, padding: '0 6px', borderRadius: 9, background: `color-mix(in srgb,${color} 12%,transparent)` }
        : { display: 'block', background: color, width: 7, height: 7, borderRadius: '50%' } }, wide ? error ? '!' : count : null)
    }
    function clock(ms) {
      const seconds = Math.floor(ms / 1000)
      return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
    }
    function Elapsed({ meeting, error }) {
      const [delta, setDelta] = useState(0)
      useEffect(() => {
        setDelta(0)
        if (error || meeting.state !== 'running' || !Number.isFinite(meeting.nextMs)) return
        const since = performance.now()
        const tick = setInterval(() => setDelta(Math.min(meeting.nextMs, performance.now() - since)), 1000)
        return () => clearInterval(tick)
      }, [meeting, error])
      return h('time', null, clock(meeting.elapsedMs + delta))
    }
    function State({ meeting, t }) {
      return h('span', { className: 'friday-state', 'data-state': meeting.state }, t(meeting.state))
    }
    function Workspace({ meeting, store, t, busy, error }) {
      const [current, setCurrent] = useState(null)
      const sources = useRef(new Map())
      const { state, rows, notes } = meeting
      const active = state === 'running' || state === 'paused'
      const byId = new Map(rows.map(row => [row.id, row]))
      useEffect(() => {
        if (current && !sources.current.has(current)) setCurrent(null)
        if (!current) {
          const list = sources.current.get(rows.at(-1)?.id)?.parentElement
          if (list) list.scrollTop = list.scrollHeight
        }
      }, [rows.length, current])
      function cite(id) {
        const node = sources.current.get(id)
        setCurrent(id)
        node?.focus({ preventScroll: true })
        node?.scrollIntoView({ block: 'center' })
      }
      function control(action, label = action) {
        return h('button', { type: 'button', disabled: busy || error, className: action === 'stop' ? '' : 'friday-primary', onClick: () => {
          if (action === 'start') setCurrent(null)
          store.run(action, meeting.id)
        } }, t(label))
      }
      function column(title, items, empty) {
        return h('section', null, h('div', { className: 'friday-row' }, h('strong', null, t(title)), h('small', { className: 'friday-grow' }, items.length),
          title === 'transcript' && current && h('button', { type: 'button', className: 'friday-cite', onClick: () => setCurrent(null) }, t('latest'))),
          h('div', { className: 'friday-list' }, items.length ? items : h('article', null, h('small', null, t(state === 'ended' ? 'none' : empty)))))
      }
      return h(React.Fragment, null,
        h('nav', null, h('h1', { className: 'friday-grow' }, meeting.title), h(State, { meeting, t }), h(Elapsed, { meeting, error }),
          active ? control(state === 'running' ? 'pause' : 'resume') : control('start', state === 'ended' ? 'restart' : 'start'), active && control('stop')),
        h('div', { className: 'friday-columns' },
          column('transcript', rows.map(row => h('article', { key: row.id, tabIndex: -1,
            ref: node => { if (node) sources.current.set(row.id, node); else sources.current.delete(row.id) },
            'data-current': current === row.id ? '' : undefined },
            h('small', null, row.speaker, h('time', null, clock(row.atMs))), row.text)), state === 'idle' ? 'empty' : 'waiting'),
          column('notes', notes.map((note, i) => h('article', { key: i }, note.text,
            h('div', null, note.refs.filter(id => byId.has(id)).map(id => {
              const row = byId.get(id)
              const label = `${t('cite')} · ${row.speaker} · ${clock(row.atMs)}`
              return h('button', { key: id, type: 'button', className: 'friday-cite', title: label, 'aria-label': label,
                'aria-pressed': current === id, onClick: () => cite(id) }, row.speaker, clock(row.atMs))
            })))), 'hint')))
    }
    function Center({ ctx, store, t }) {
      const { meetings, busy, error } = React.useSyncExternalStore(store.subscribe, store.getSnapshot)
      const [selected, select] = useState(null)
      const meeting = meetings.find(m => m.id === selected)
      return h('div', { className: 'friday-panel' }, h('style', null, css), h('div', { className: 'friday-inner' },
        h('header', null, h(Icon, { size: 19, active: true }), h('strong', { className: 'friday-grow' }, t('brand')),
          busy && h('progress', { style: { width: 42 }, 'aria-label': t('loading') }),
          h('button', { type: 'button', disabled: busy, onClick: () => store.run('status') }, t('status')),
          h('button', { type: 'button', onClick: () => meeting ? select(null) : ctx.layout.selectPanel(null) }, '← ', t(meeting ? 'title' : 'back'))),
        error && h('div', { role: 'alert', className: 'friday-error' }, t(meetings.length ? 'stale' : 'failed')),
        !meeting && h('nav', null, h('h1', null, t('title')), h('small', null, meetings.length)),
        h('small', { style: { display: 'block', marginTop: 12 } }, t('privacy')),
        meeting ? h(Workspace, { key: meeting.id, meeting, store, t, busy, error }) :
          h('div', { className: 'friday-cards' }, meetings.map(m => h('button', { key: m.id, type: 'button', className: 'friday-card', onClick: () => select(m.id) },
            h('span', { className: 'friday-row' }, h('span', { className: 'friday-grow' }, h(State, { meeting: m, t })), h(Elapsed, { meeting: m, error })),
            h('strong', null, m.title), h('small', null, `${t('lines')} ${m.rows.length} · ${t('links')} ${m.notes.length}`),
            h('span', { className: 'friday-open' }, t('open'), h('span', { 'aria-hidden': true }, '→')))))))
    }
    return {
      inject: ['slots', 'locale', 'layout', 'connection'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, { zh, en }))
        const t = ctx.locale.bind(ns)
        const store = createStore(ctx)
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist', id: 'friday', order: 40, label: () => t('brand'),
        }, Icon))
        ctx.slots.inject('sidebar.panellist.trailing', () => ctx.slots.register({
          name: 'sidebar.panellist.trailing', id: 'friday',
        }, ({ wide }) => h(Badge, { wide, store, t })))
        ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'friday' }, () => h(Center, { ctx, store, t })))
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'friday', order: 5, label: () => t('entry'),
        }, () => h(React.Fragment, null, h('style', null, css),
          h('button', { type: 'button', className: 'friday-entry', title: t('entry'), onClick: () => ctx.layout.selectPanel('friday') },
            h(Icon, { size: 15, active: true }), t('entry')))))
      },
    }
  },
})
