(function () {
  'use strict'

  if (window.akihaGitCalendarReady) return

  const dayMs = 86400000
  const hourMs = 3600000
  const refreshOffset = 31 * 60000 + 30000
  const fallbackUrl = new URL('/gitcalendar-data.json', location.origin).href
  const months = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月']
  const formatNumber = new Intl.NumberFormat('zh-CN')
  const feeds = new Map()
  let current
  let timer

  const calendarMarkup = `<div class="position-relative">
    <div class="border py-2 graph-before-activity-overview">
      <div class="js-gitcalendar-graph mx-md-2 mx-3 d-flex flex-column flex-items-end flex-xl-items-center overflow-hidden pt-1 is-graph-loading graph-canvas gitcalendar-graph height-full text-center">
        <div id="gitcalendarcanvasbox"><canvas id="gitcanvas" style="animation:none" role="img"></canvas></div>
      </div>
      <div id="git_tooltip_container"><div class="gitmessage" style="position:fixed;z-index:9999;pointer-events:none;display:none">
        <div class="angle-wrapper" style="display:block"></div>
      </div></div>
      <div class="contrib-footer clearfix mt-1 mx-3 px-3 pb-1">
        <div class="float-left text-gray">数据来源 <a data-git-profile target="_blank" rel="noopener">GitHub</a><span data-git-status></span></div>
        <div class="contrib-legend text-gray">Less
          <ul class="legend"><li></li><li></li><li></li><li></li><li></li></ul>More
        </div>
      </div>
    </div>
  </div>
  <div style="display:flex;width:100%">
    <div class="contrib-column contrib-column-first table-column">
      <span class="text-muted">过去一年贡献</span><span class="contrib-number" data-git-total></span><span class="text-muted" data-git-span></span>
    </div>
    <div class="contrib-column table-column">
      <span class="text-muted">最近 30 天贡献</span><span class="contrib-number" data-git-total></span><span class="text-muted" data-git-span></span>
    </div>
    <div class="contrib-column table-column">
      <span class="text-muted">最近 7 天贡献</span><span class="contrib-number" data-git-total></span><span class="text-muted" data-git-span></span>
    </div>
  </div>`

  function isoDay(day) {
    return new Date(day * dayMs).toISOString().slice(0, 10)
  }

  function weekday(day) {
    return new Date(day * dayMs).getUTCDay()
  }

  function normalizeCalendar(data) {
    if (!Array.isArray(data?.contributions) || data.contributions.length > 54 ||
        !Number.isSafeInteger(data.total) || data.total < 0) return null

    const days = new Map()
    for (const week of data.contributions) {
      if (!Array.isArray(week) || week.length > 7) return null
      for (const entry of week) {
        if (typeof entry?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)) return null
        const day = Date.parse(entry.date + 'T00:00:00Z') / dayMs
        if (!Number.isInteger(day) || isoDay(day) !== entry.date || days.has(day)) return null
        if (!Number.isSafeInteger(entry.count) || entry.count < 0 ||
            !Number.isInteger(entry.level) || entry.level < 0 || entry.level > 4) return null
        days.set(day, { date: entry.date, count: entry.count, level: entry.level })
      }
    }
    if (!days.size) return null

    const ordered = [...days].sort(([a], [b]) => a - b)
    const first = ordered[0][0]
    const last = ordered[ordered.length - 1][0]
    const firstSunday = first - weekday(first)
    const lastSunday = last - weekday(last)
    const weekCount = (lastSunday - firstSunday) / 7 + 1
    if (weekCount > 54) return null

    const weeks = Array.from({ length: weekCount }, () => Array(7))
    let total = 0
    for (const [day, entry] of ordered) {
      weeks[Math.floor((day - firstSunday) / 7)][weekday(day)] = entry
      total += entry.count
    }
    if (total !== data.total) return null

    const ranges = [last - first + 1, 30, 7].map(length => {
      const start = Math.max(first, last - length + 1)
      const contributions = ordered.reduce((sum, [day, entry]) => day >= start ? sum + entry.count : sum, 0)
      return { count: contributions, span: isoDay(start) + ' - ' + isoDay(last) }
    })
    const updated = typeof data.updatedAt === 'string' ? Date.parse(data.updatedAt) : NaN
    const updatedAt = Number.isFinite(updated)
      ? new Date(updated + 8 * hourMs).toISOString().slice(0, 16).replace('T', ' ')
      : ''
    return { weeks, ranges, updatedAt }
  }

  async function readCalendar(url) {
    const abort = new AbortController()
    const timeout = setTimeout(() => abort.abort(), 6000)
    try {
      const response = await fetch(url, {
        signal: abort.signal, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer'
      })
      if (!response.ok) return null
      return normalizeCalendar(await response.json())
    } catch {
      return null
    } finally {
      clearTimeout(timeout)
    }
  }

  async function refreshFeed(feed) {
    const latest = feed.url && await readCalendar(feed.url)
    if (latest) return { calendar: latest, status: feed.url === fallbackUrl ? '本站快照' : '' }
    if (feed.snapshot) return { calendar: feed.snapshot.calendar, status: '上次可用数据' }
    if (feed.url !== fallbackUrl) {
      const fallback = await readCalendar(fallbackUrl)
      if (fallback) return { calendar: fallback, status: '本站快照' }
    }
    return null
  }

  function themeColors(configured) {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--theme-color').trim()
    const rgb = raw.match(/^rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)/i)
    const hex = raw.match(/^#([\da-f]{3}|[\da-f]{6})$/i)
    if (!rgb && !hex) {
      const fallback = ['#e4dfd7', '#f7e8aa', '#f8df72', '#fcc515', '#fb8b05']
      return fallback.map((color, level) => configured?.[level * 2] || color)
    }

    let components
    if (rgb) components = rgb.slice(1, 4).map(Number)
    else {
      const digits = hex[1].length === 3 ? hex[1].replace(/./g, digit => digit.repeat(2)) : hex[1]
      components = digits.match(/../g).map(pair => parseInt(pair, 16))
    }
    return ['rgba(128,134,140,.22)', ...[.28, .52, .76, .94].map(alpha =>
      'rgba(' + components.join(',') + ',' + alpha + ')')]
  }

  function fillCell(ctx, x, y, size) {
    const radius = size * 0.3
    ctx.beginPath()
    ctx.moveTo(x + radius, y)
    ctx.arcTo(x + size, y, x + size, y + size, radius)
    ctx.arcTo(x + size, y + size, x, y + size, radius)
    ctx.arcTo(x, y + size, x, y, radius)
    ctx.arcTo(x, y, x + size, y, radius)
    ctx.closePath()
    ctx.fill()
  }

  function paint(view) {
    if (!view?.canvas || !view.snapshot || !view.box.isConnected) return false
    const colors = themeColors(view.colors)
    view.box.querySelectorAll('.contrib-legend li').forEach((item, level) => {
      item.style.backgroundColor = colors[level]
    })
    const { canvas, wrap } = view
    const weeks = view.snapshot.calendar.weeks
    const width = wrap.clientWidth
    if (!width) return false
    const ratio = window.devicePixelRatio || 1
    const step = width * 0.96 / weeks.length
    const height = Math.ceil(step * 9)
    const size = step * 0.8
    const left = width * 0.02
    const top = step * 1.3
    canvas.style.width = '100%'
    canvas.style.height = height + 'px'
    canvas.width = Math.round(width * ratio)
    canvas.height = Math.round(height * ratio)
    const ctx = canvas.getContext('2d')
    if (!ctx) return false
    ctx.scale(ratio, ratio)
    view.grid = { width, height, step, size, left, top }

    ctx.font = '600 10px Arial'
    ctx.fillStyle = '#aaa'
    const labels = document.body.clientWidth > 700 && step >= 10
    if (labels) {
      for (const [day, label] of [[0, '日'], [2, '二'], [4, '四'], [6, '六']]) {
        ctx.fillText(label, 0, top + day * step + size * 0.8)
      }
    }

    let month = ''
    let lastLabelX = -Infinity
    weeks.forEach((week, column) => {
      week.forEach((entry, row) => {
        const x = left + column * step
        const y = top + row * step
        ctx.fillStyle = colors[entry.level]
        fillCell(ctx, x, y, size)
        const nextMonth = entry.date.slice(0, 7)
        if (labels && nextMonth !== month) {
          const label = months[Number(entry.date.slice(5, 7)) - 1]
          if (x - lastLabelX > ctx.measureText(label).width + 3) {
            ctx.fillStyle = '#aaa'
            ctx.fillText(label, x, step * 0.9)
            lastLabelX = x
          }
        }
        month = nextMonth
      })
    })
    return true
  }

  function hideTooltip() {
    if (current?.tooltip) current.tooltip.style.display = 'none'
  }

  function showTooltip(view, event) {
    if (!view.grid || !view.snapshot) return
    hideTooltip()
    const rect = view.canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const { width, height, left, top, size, step } = view.grid
    const x = (event.clientX - rect.left) * width / rect.width - left
    const y = (event.clientY - rect.top) * height / rect.height - top
    if (x < 0 || y < 0 || x % step >= size || y % step >= size) return
    const entry = view.snapshot.calendar.weeks[Math.floor(x / step)]?.[Math.floor(y / step)]
    if (!entry) return

    const tip = view.tooltip
    tip.firstElementChild.textContent = entry.date + ' · ' + formatNumber.format(entry.count) + ' 次贡献'
    tip.style.left = Math.max(8, Math.min(event.clientX - 60, window.innerWidth - 200)) + 'px'
    tip.style.top = Math.max(8, event.clientY - 48) + 'px'
    tip.style.display = 'block'
  }

  function render(view, snapshot) {
    // The plugin puts a style hiding the calendar inside its loading indicator.
    view.scope.querySelectorAll('#git_loading').forEach(loader => loader.remove())
    if (view.snapshot === snapshot) return
    view.snapshot = snapshot
    const updated = document.getElementById('gitcalendar-updated')
    if (!snapshot) {
      if (updated) updated.textContent = '数据暂不可用'
      view.box.innerHTML = '<div role="status" style="display:grid;place-items:center;min-height:180px;opacity:.75;">📅 贡献日历暂不可用，可稍后刷新。</div>'
      return
    }

    if (updated) {
      const time = snapshot.calendar.updatedAt
      const sourceTime = time ? time + ' 更新（UTC+8）' : '更新时间未知'
      updated.textContent = snapshot.status ? sourceTime + ' · ' + snapshot.status : sourceTime
    }

    if (!view.canvas) {
      view.box.innerHTML = calendarMarkup
      view.canvas = view.box.querySelector('#gitcanvas')
      view.wrap = view.box.querySelector('#gitcalendarcanvasbox')
      view.tooltip = view.box.querySelector('.gitmessage')
      view.canvas.onmousemove = event => showTooltip(view, event)
      view.canvas.onmouseleave = hideTooltip
      const profile = view.box.querySelector('[data-git-profile]')
      profile.href = new URL(view.user, 'https://github.com/').href
      profile.textContent = view.user ? '@' + view.user : 'GitHub'
      view.resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => paint(view)) : null
      view.resizeObserver?.observe(view.wrap)
    }

    hideTooltip()
    view.box.querySelector('[data-git-status]').textContent = snapshot.status ? ' · ' + snapshot.status : ''
    const numbers = view.box.querySelectorAll('[data-git-total]')
    const spans = view.box.querySelectorAll('[data-git-span]')
    snapshot.calendar.ranges.forEach(({ count, span }, index) => {
      numbers[index].textContent = formatNumber.format(count)
      spans[index].textContent = span
    })
    const [year, month, week] = snapshot.calendar.ranges
    view.canvas.setAttribute('aria-label', '过去一年 ' + year.count + ' 次贡献，最近 30 天 ' + month.count +
      ' 次，最近 7 天 ' + week.count + ' 次。')
    paint(view)
  }

  function stopCurrent() {
    clearTimeout(timer)
    current?.resizeObserver?.disconnect()
    current = undefined
  }

  function checkForUpdate() {
    clearTimeout(timer)
    if (!current?.box.isConnected) {
      stopCurrent()
      return
    }
    if (document.hidden) return

    const now = Date.now()
    const slot = Math.floor((now - refreshOffset) / hourMs)
    timer = setTimeout(checkForUpdate, (slot + 1) * hourMs + refreshOffset - now)
    const { feed } = current
    if (feed.pending || feed.slot === slot) return

    feed.slot = slot
    feed.pending = refreshFeed(feed).then(snapshot => {
      feed.snapshot = snapshot
      if (current?.feed === feed && current.box.isConnected) render(current, snapshot)
    }).finally(() => {
      feed.pending = undefined
      if (current?.feed === feed) checkForUpdate()
    })
  }

  function calendarEndpoint(config) {
    try {
      const endpoint = new URL(config, location.href)
      if ((endpoint.protocol === 'https:' || endpoint.origin === location.origin) &&
          !endpoint.username && !endpoint.password) return endpoint.href
    } catch {}
    return null
  }

  window.GitCalendarInit = function (configuredUrl, colors, username) {
    const scope = document.getElementById('gitZone') || document
    const containers = Array.from(scope.querySelectorAll('#git_container'))
    const box = containers.includes(current?.box) ? current.box : containers[0]
    if (!box) return

    for (const duplicate of containers) if (duplicate !== box) duplicate.remove()
    const user = typeof username === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,38})$/i.test(username) ? username : ''
    const url = typeof configuredUrl === 'string' ? calendarEndpoint(configuredUrl) : null
    const key = user + '|' + (url ?? '')
    if (!feeds.has(key)) feeds.set(key, { url, snapshot: null, slot: null, pending: undefined })
    const feed = feeds.get(key)
    if (current?.box === box && current.feed === feed) {
      if (feed.snapshot || (feed.slot !== null && !feed.pending)) render(current, feed.snapshot)
      checkForUpdate()
      return
    }
    stopCurrent()
    current = { scope, box, colors, user, feed }
    if (feed.snapshot || (feed.slot !== null && !feed.pending)) render(current, feed.snapshot)
    checkForUpdate()
  }

  window.GitCalendarRefresh = () => paint(current)
  document.addEventListener('visibilitychange', checkForUpdate)
  document.addEventListener('pjax:complete', checkForUpdate)
  window.addEventListener('scroll', hideTooltip, { passive: true })
  if (typeof ResizeObserver !== 'function') window.addEventListener('resize', () => paint(current))
  if (typeof MutationObserver === 'function') {
    new MutationObserver(() => paint(current)).observe(document.documentElement, {
      attributes: true, attributeFilter: ['data-theme']
    })
  }
  window.akihaGitCalendarReady = true
})()
