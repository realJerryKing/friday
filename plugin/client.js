window.__ModuleLoader__.load({
  id: '@realjerryking/friday',
  factory(require) {
    const React = require('react')
    const { createElement: h, useState, useRef, useEffect } = React
    const ns = 'friday.rehearsal'
    const zh = {
      stale: '同步中断 · 显示上次结果',
      title: 'Friday · 会议演练', privacy: '仅回放合成文本，不录音、不连接会议。操作与同步结果会写入会话记录。',
      idle: '未开始', running: '演练中', paused: '已暂停', ended: '已结束',
      start: '开始演练', restart: '重新演练', pause: '暂停', resume: '恢复', stop: '结束', latest: '回到最新',
      status: '刷新', close: '关闭', loading: '正在同步', failed: '无法同步 Friday，请刷新重试。',
      transcript: '发言原文', notes: '问题与回应线索', cite: '查看原文',
      empty: '开始演练后，合成发言将按时间出现。', waiting: '等待下一条发言…',
      hint: '要点旁的时间可跳转到对应发言。', none: '本次演练暂无内容。',
    }
    const en = {
      stale: 'Sync interrupted · Last known results',
      title: 'Friday · Meeting rehearsal', privacy: 'Synthetic text only. No recording or meeting connection. Actions and sync results appear in session history.',
      idle: 'Ready', running: 'Playing', paused: 'Paused', ended: 'Ended',
      start: 'Start rehearsal', restart: 'Replay', pause: 'Pause', resume: 'Resume', stop: 'End', latest: 'Jump to latest',
      status: 'Refresh', close: 'Close', loading: 'Syncing', failed: 'Could not sync Friday. Refresh to retry.',
      transcript: 'Transcript', notes: 'Questions and possible replies', cite: 'Show source',
      empty: 'Start the rehearsal to see the sample conversation unfold.', waiting: 'Waiting for the next line…',
      hint: 'Select a timestamp to see the source.', none: 'Nothing to show for this rehearsal.',
    }
    const css = `
      .friday-entry, .friday-panel button {
        display:inline-flex; align-items:center; justify-content:center; gap:6px; cursor:pointer;
        font:inherit; font-weight:500; color:var(--dsw-alias-label-primary); box-shadow:none;
        background:transparent; border:1px solid var(--dsw-alias-border-l1); border-radius:9px; padding:5px 11px;
      }
      .friday-entry { pointer-events:auto; padding:2px 7px; font-size:12px; border-color:transparent; color:var(--dsw-alias-label-secondary) }
      .friday-panel { pointer-events:auto; margin:auto; padding:0; box-sizing:border-box; overflow:auto; overscroll-behavior:contain;
        width:min(800px,94vw); max-width:94vw; max-height:90dvh; border:1px solid var(--dsw-alias-border-l2); border-radius:18px;
        background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); font:inherit; font-size:14px;
        line-height:1.6; text-align:left; white-space:normal; overflow-wrap:anywhere; user-select:text }
      .friday-panel::backdrop { background:color-mix(in srgb,var(--dsw-alias-label-primary) 18%,transparent) }
      .friday-panel header, .friday-panel nav { display:flex; flex-wrap:wrap; align-items:center; gap:8px; padding:16px 20px 0 }
      .friday-panel header strong { font-size:17px; margin-right:auto }
      .friday-panel small, .friday-panel time { color:var(--dsw-alias-label-secondary); font-size:12px }
      .friday-panel time, .friday-panel button { font-variant-numeric:tabular-nums }
      .friday-panel .friday-status { margin-right:auto; display:flex; align-items:center; gap:8px }
      .friday-panel .friday-primary, .friday-panel .friday-cite, .friday-panel [data-current] {
        color:var(--dsw-alias-brand-primary); background:color-mix(in srgb,var(--dsw-alias-brand-primary) 10%,transparent); border-color:transparent }
      .friday-panel .friday-cite { font-size:12px; padding:1px 6px; margin-inline-start:6px }
      .friday-entry:hover, .friday-panel button:enabled:hover { background:var(--dsw-alias-bg-layer-2); border-color:var(--dsw-alias-border-l2) }
      .friday-panel button:disabled { opacity:.55; cursor:wait }
      .friday-entry:focus-visible, .friday-panel :focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:1px }
      .friday-panel .friday-columns { display:grid; grid-template-columns:1fr 1fr; margin-top:16px; border-top:1px solid var(--dsw-alias-border-l1) }
      .friday-panel section { min-width:0; padding:14px 18px; background:var(--dsw-alias-bg-base) }
      .friday-panel section + section { background:var(--dsw-alias-bg-layer-1) }
      .friday-panel .friday-list { height:min(42dvh,350px); overflow:auto; margin-top:8px; overscroll-behavior:contain }
      .friday-panel article { padding:9px; margin:3px; border-radius:9px }
      .friday-panel article small { display:flex; justify-content:space-between; gap:6px; margin-bottom:4px }
      .friday-panel .friday-error { color:var(--dsw-alias-state-error-primary); padding:8px 20px 0 }
      @media (max-width:580px) { .friday-panel .friday-columns { grid-template-columns:1fr } .friday-panel .friday-list { height:22dvh } }
    `
    function clock(ms) {
      const seconds = Math.floor(ms / 1000)
      return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':')
    }
    function Elapsed({ snapshot }) {
      const [delta, setDelta] = useState(0)
      useEffect(() => {
        setDelta(0)
        if (snapshot.state !== 'running' || !Number.isFinite(snapshot.nextMs)) return
        const since = performance.now()
        const tick = setInterval(() => setDelta(Math.min(snapshot.nextMs, performance.now() - since)), 1000)
        return () => clearInterval(tick)
      }, [snapshot])
      return h('time', null, clock(snapshot.elapsedMs + delta))
    }
    function valid(data) {
      const text = value => typeof value === 'string'
      return ['idle', 'running', 'paused', 'ended'].includes(data?.state) && Number.isFinite(data.elapsedMs)
        && Array.isArray(data.rows) && data.rows.every(row => text(row?.id) && text(row.text) && text(row.speaker) && Number.isFinite(row.atMs))
        && Array.isArray(data.notes) && data.notes.every(note => text(note?.text) && Array.isArray(note.refs) && note.refs.every(text))
    }
    function Panel({ ctx, sessionId, t, close }) {
      const dialog = useRef(null)
      const pending = useRef(null)
      const [snapshot, setSnapshot] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [current, setCurrent] = useState(null)
      const sources = useRef(new Map())
      const { state, rows = [], notes = [], nextMs } = snapshot || {}
      const active = state === 'running' || state === 'paused'

      async function run(action) {
        if (pending.current) return
        const id = pending.current = Symbol(action)
        setBusy(true)
        setError('')
        try {
          const rpc = await ctx.remote.commands.execute(sessionId, `/friday ${action}`, [])
          if (id !== pending.current) return
          const result = rpc.ok && rpc.value?.result
          if (result?.kind === 'error') return setError(result.text || t('failed'))
          if (result?.kind !== 'success') throw new Error()
          const data = JSON.parse(result.text)
          if (!valid(data)) throw new Error()
          if (action === 'start') setCurrent(null)
          setSnapshot(data)
        } catch {
          if (id === pending.current) setError(t('failed'))
        } finally {
          if (id === pending.current) {
            pending.current = null
            setBusy(false)
          }
        }
      }
      useEffect(() => {
        const node = dialog.current
        node.showModal()
        const init = setTimeout(() => run('status'), 0)
        return () => { clearTimeout(init); pending.current = null; node.close() }
      }, [])
      // Every command enters session history. Sync at the next scripted event, never on clock ticks.
      useEffect(() => {
        if (busy || error || state !== 'running' || !Number.isFinite(nextMs)) return
        const timer = setTimeout(() => run('status'), Math.max(500, nextMs + 80))
        return () => clearTimeout(timer)
      }, [snapshot, busy, error])
      useEffect(() => {
        if (!current) sources.current.get(rows.at(-1)?.id)?.scrollIntoView({ block: 'nearest' })
      }, [rows.length, current])
      function cite(id) {
        const node = sources.current.get(id)
        setCurrent(id)
        node?.focus({ preventScroll: true })
        node?.scrollIntoView({ block: 'center' })
      }
      function control(action, label = action, primary = false) {
        return h('button', { type: 'button', disabled: busy, className: primary ? 'friday-primary' : '', onClick: () => run(action) }, t(label))
      }
      function column(title, items, empty) {
        return h('section', null, h('strong', null, t(title)), ' ', h('small', null, items.length),
          title === 'transcript' && current && h('button', { type: 'button', className: 'friday-cite', onClick: () => setCurrent(null) }, t('latest')),
          h('div', { className: 'friday-list' }, items.length ? items : h('small', null, t(state === 'ended' ? 'none' : empty))))
      }
      const byId = new Map(rows.map(row => [row.id, row]))
      return h('dialog', { ref: dialog, className: 'friday-panel', 'aria-label': t('title'), onClose: () => { if (!dialog.current?.open) close() } },
        h('header', null, h('strong', null, t('title')), h('button', { type: 'button', onClick: () => dialog.current.close() }, t('close'))),
        h('small', { style: { display: 'block', padding: '6px 20px 0' } }, t('privacy')),
        h('nav', null,
          h('span', { className: 'friday-status' }, h('span', { role: 'status' }, busy ? t('loading') : error && snapshot ? t('stale') : state && t(state)),
            snapshot && !error && h(Elapsed, { snapshot }), busy && h('progress', { style: { width: 42 } })),
          control('status'),
          snapshot && !error && (active ? control(state === 'running' ? 'pause' : 'resume', state === 'running' ? 'pause' : 'resume', true)
            : control('start', state === 'ended' ? 'restart' : 'start', true)), active && !error && control('stop')),
        error && h('div', { role: 'alert', className: 'friday-error' }, error),
        snapshot && h('div', { className: 'friday-columns' },
          column('transcript', rows.map(row => h('article', { key: row.id, tabIndex: -1,
            ref: node => { if (node) sources.current.set(row.id, node); else sources.current.delete(row.id) },
            'data-current': current === row.id ? '' : undefined },
            h('small', null, row.speaker, h('time', null, clock(row.atMs))), row.text)), state === 'running' ? 'waiting' : 'empty'),
          column('notes', notes.map((note, i) => h('article', { key: i }, note.text,
            note.refs.filter(id => byId.has(id)).map(id => h('button', { key: id, type: 'button', className: 'friday-cite',
              title: `${t('cite')} · ${byId.get(id).speaker}`, onClick: () => cite(id) }, clock(byId.get(id).atMs))))), 'hint')))
    }
    function Entry({ ctx, sessionId, t }) {
      const [open, setOpen] = useState(false)
      return h(React.Fragment, null, h('style', null, css),
        h('button', { type: 'button', className: 'friday-entry', title: t('title'), 'aria-haspopup': 'dialog', onClick: () => setOpen(true) },
          h('svg', { width: 15, height: 15, viewBox: '0 0 16 16', 'aria-hidden': true },
            h('path', { d: 'M2 7v2m3-5v8m3-10v12m3-9v6m3-4v2', stroke: 'var(--dsw-alias-brand-primary)', strokeWidth: 1.7, strokeLinecap: 'round' })), t('title')),
        open && h(Panel, { ctx, sessionId, t, close: () => setOpen(false) }))
    }
    return {
      inject: ['slots', 'locale', 'remote', 'remote:commands'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, { zh, en }))
        const t = ctx.locale.bind(ns)
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock', id: 'friday', order: 5, label: () => t('title'),
        }, ({ sessionId }) => h(Entry, { key: sessionId, ctx, sessionId, t })))
      },
    }
  },
})
