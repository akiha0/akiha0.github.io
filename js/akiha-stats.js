// All public pages reuse the same sanitized report. No keys or visitor details in the browser.
(() => {
  'use strict'
  if (window.getAkihaStats) return
  const endpoint = 'https://akiha-tongji.1029297207.workers.dev/census-data.json'
  const fallback = '/census-data.json'
  const day = time => new Date(time + 28800000).toISOString().slice(0, 10)
  const isPublic = () => !/^\/personal\/(?:bb|love)(?:\/|$)/i.test(location.pathname) &&
    !document.getElementById('hexo-blog-encrypt')
  const count = v => Number.isSafeInteger(v) && v >= 0
  const hour = 3600000
  const slot = t => Math.floor(t / hour)
  let pending, latest, timer, expires = 0

  async function read(url, timeout) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeout)
    try {
      const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer',
        signal: ctrl.signal, cache: 'no-cache' })
      if (!res.ok) throw Error('Report unavailable')
      const data = await res.json()
      if (!count(data.totalPv) || !count(data.totalUv) || !data.pages ||
          !['regions', 'trend', 'sources'].every(k => Array.isArray(data[k])) ||
          !Number.isFinite(Date.parse(data.updatedAt)) || !/^\d{4}-\d{2}-\d{2}$/.test(data.endDate))
        throw Error('Invalid report')
      return data
    } finally {
      clearTimeout(timer)
    }
  }

  // Never relabel a prior day's snapshot as today's numbers.
  function forToday(data) {
    const now = Date.now()
    const today = day(now)
    if (today === data.endDate) return data
    const recent = day(now - 86400000) === data.endDate
    return { ...data, todayPv: null, todayUv: null,
      yesterdayPv: recent ? data.todayPv : null, yesterdayUv: recent ? data.todayUv : null,
      monthPv: today.slice(0, 7) === data.endDate.slice(0, 7) ? data.monthPv : null }
  }
  window.getAkihaStats = function () {
    if (!isPublic()) return Promise.reject(Error('Private page'))
    if (!pending || Date.now() >= expires) {
      expires = Math.min(Date.now() + 300000, (slot(Date.now()) + 1) * hour + 20000)
      pending = read(endpoint, 6500).catch(() => latest || read(fallback, 5000))
        .then(data => {
          if (!latest || Date.parse(data.updatedAt) >= Date.parse(latest.updatedAt)) latest = data
          schedule()
          return latest
        })
        .catch(err => { pending = null; throw err })
    }
    return pending.then(forToday)
  }

  function schedule() {
    clearTimeout(timer)
    if (document.hidden || !isPublic()) return
    const now = Date.now()
    const next = (slot(now) + 1) * hour + 20000
    const behind = !latest || slot(Date.parse(latest.updatedAt)) < slot(now)
    timer = setTimeout(updateOpenPage, Math.min(next - now, behind ? 300000 : hour + 20000))
  }
  async function updateOpenPage() {
    if (document.hidden || !isPublic()) return
    if (latest && slot(Date.parse(latest.updatedAt)) === slot(Date.now())) return schedule()
    expires = 0
    await render()
    if (document.getElementById('site-census')) window.akihaMountCensus?.(true)
    schedule()
  }
  async function render() {
    if (!isPublic() || !document.querySelector('#baidu_site_uv,#baidu_site_pv,#baidu_page_pv,#site-census')) return
    const path = location.pathname
    try {
      const data = await window.getAkihaStats()
      if (path !== location.pathname || !isPublic()) return
      const pv = data.pages[path] ?? (data.pagesComplete ? 0 : null)
      const time = new Date(data.updatedAt).toLocaleString('zh-CN', {timeZone: 'Asia/Shanghai'})
      for (const [id, value] of Object.entries({baidu_site_uv: data.totalUv,
        baidu_site_pv: data.totalPv, baidu_page_pv: pv})) {
        const element = document.getElementById(id)
        if (!element) continue
        element.textContent = count(value) ? value.toLocaleString('zh-CN') : '—'
        element.title = '百度统计 · www.akiha.vip · 自 ' + data.startDate + ' 起 · ' + time + ' 更新（北京时间）'
      }
    } catch { schedule() }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render, {once: true})
  else render()
  document.addEventListener('pjax:complete', render)
  document.addEventListener('visibilitychange', updateOpenPage)
})()
