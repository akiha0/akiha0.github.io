(function () {
  'use strict'

  if (window.akihaMountCensus) {
    window.akihaMountCensus()
    return
  }

  const echartsUrl = 'https://cdn.jsdelivr.net/npm/echarts@5.4.3/dist/echarts.min.js'
  const chinaMapUrl = 'https://npm.elemecdn.com/echarts@4.9.0/map/js/china.js'
  const formatNumber = new Intl.NumberFormat('zh-CN')
  const dayPattern = /^\d{4}-\d{2}-\d{2}$/
  const monthPattern = /^\d{4}-(0[1-9]|1[0-2])$/
  let echartsPromise
  let chinaMapPromise
  let currentPage = null

  function count(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : null
  }

  function rows(data) {
    if (!Array.isArray(data)) return []
    return data.slice(0, 300).flatMap(row => {
      const name = typeof row?.name === 'string' ? row.name.replace(/[\x00-\x1f\x7f<>|{}]/g, '').trim().slice(0, 80) : ''
      const value = count(row?.value)
      return name && value !== null ? [{ name, value }] : []
    })
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement('script')
      function finish(loaded) {
        clearTimeout(timer)
        script.onload = script.onerror = null
        if (loaded) resolve()
        else {
          script.remove()
          reject(new Error('Chart resource unavailable'))
        }
      }
      const timer = setTimeout(() => finish(false), 10000)
      script.src = src
      script.onload = () => finish(true)
      script.onerror = () => finish(false)
      document.head.appendChild(script)
    })
  }

  function getEcharts() {
    if (window.echarts?.init) return Promise.resolve(window.echarts)
    echartsPromise ??= loadScript(echartsUrl).then(() => {
      if (!window.echarts?.init) throw new Error('Chart library unavailable')
      return window.echarts
    }).catch(error => {
      echartsPromise = undefined
      throw error
    })
    return echartsPromise
  }

  async function getChinaFeatures(echarts) {
    if (!echarts.getMap('china')) {
      chinaMapPromise ??= loadScript(chinaMapUrl).catch(() => {
        chinaMapPromise = undefined
      })
      await chinaMapPromise
    }
    const map = echarts.getMap('china')
    return map?.geoJSON?.features ?? map?.geoJson?.features ?? []
  }

  function chartColors() {
    const root = document.documentElement
    const css = getComputedStyle(root)
    const accent = css.getPropertyValue('--theme-color').trim() || '#39c5bb'
    const dark = root.getAttribute('data-theme') === 'dark'
    return {
      accent,
      text: dark ? '#d6dce3' : '#4c4948',
      grid: dark ? '#3a4148' : '#dfe6eb',
      mapBase: dark ? '#252b32' : '#e6eaee',
      card: css.getPropertyValue('--card-bg').trim() || (dark ? '#17191c' : '#ffffff'),
      series: [accent, '#658ddd', '#e99864', '#a183ce', '#48a793', '#d87590', '#9a9852']
    }
  }

  function chartBase(colors, trigger, data) {
    const description = data.map(row => row.name + ' ' + formatNumber.format(row.value) + ' 次').join('，')
    return {
      textStyle: { color: colors.text },
      aria: { enabled: true, label: { description: '浏览量，' + description } },
      tooltip: { trigger, renderMode: 'richText', confine: true },
      animation: !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    }
  }

  function regionChart(data, features, note) {
    const shortName = name => name.replace(/(?:特别行政区|维吾尔自治区|壮族自治区|回族自治区|自治区|省|市)$/, '')
    const names = new Map(features.flatMap(({ properties }) =>
      typeof properties?.name === 'string' ? [[shortName(properties.name), properties.name]] : []))
    const countsByRegion = new Map()
    const unplaced = []
    for (const row of data) {
      const name = names.get(shortName(row.name))
      if (!name) unplaced.push(row)
      else countsByRegion.set(name, (countsByRegion.get(name) ?? 0) + row.value)
    }

    if (!countsByRegion.size) {
      note.textContent = '地图暂不能展示这些地区，以下按浏览量列出。'
      note.hidden = false
      const ranked = [...data].sort((a, b) => b.value - a.value)
      if (ranked.length > 10) note.textContent += ' 显示浏览量最高的 10 个地区。'
      const visible = ranked.slice(0, 10)
      return colors => ({
        ...chartBase(colors, 'axis', visible),
        grid: { top: 18, bottom: 16, left: 12, right: 25, containLabel: true },
        xAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
        yAxis: { type: 'category', inverse: true, data: visible.map(row => row.name), axisLabel: { width: 90, overflow: 'truncate' } },
        series: [{ name: '浏览量', type: 'bar', data: visible.map(row => row.value), itemStyle: { color: colors.accent } }]
      })
    }

    if (unplaced.length) {
      const examples = unplaced.slice(0, 4).map(row => row.name).join('、')
      const total = unplaced.reduce((sum, row) => sum + row.value, 0)
      note.textContent = `地图未标注：${examples}${unplaced.length > 4 ? '等' : ''}，共 ${formatNumber.format(total)} 次浏览。`
      note.hidden = false
    }
    const mapped = Array.from(countsByRegion, ([name, value]) => ({ name, value }))
    return colors => ({
      ...chartBase(colors, 'item', mapped),
      tooltip: { trigger: 'item', renderMode: 'richText', confine: true,
        formatter: row => row.name + '  ' + (count(row.value) === null ? '暂无数据' : formatNumber.format(row.value) + ' 次') },
      visualMap: {
        min: 0, max: Math.max(1, ...mapped.map(row => row.value)), bottom: 4, left: 'center',
        orient: 'horizontal', text: ['高', '低'], textStyle: { color: colors.text },
        inRange: { color: [colors.mapBase, colors.accent] }
      },
      series: [{
        name: '浏览量', type: 'map', map: 'china', data: mapped,
        layoutCenter: ['50%', '46%'], layoutSize: '92%',
        itemStyle: { areaColor: colors.mapBase, borderColor: colors.card },
        emphasis: { label: { color: colors.text }, itemStyle: { areaColor: colors.accent } }
      }]
    })
  }

  function trendChart(data, echarts, colors) {
    return {
      ...chartBase(colors, 'axis', data),
      grid: { top: 28, bottom: 14, left: 12, right: 22, containLabel: true },
      xAxis: { type: 'category', boundaryGap: data.length === 1, data: data.map(row => row.name), axisLabel: { hideOverlap: true } },
      yAxis: { type: 'value', minInterval: 1, splitLine: { lineStyle: { color: colors.grid } } },
      series: [{
        name: '浏览量', type: 'line', data: data.map(row => row.value),
        symbol: 'circle', symbolSize: data.length === 1 ? 9 : 6,
        label: { show: data.length === 1, position: 'top', color: colors.text },
        lineStyle: { color: colors.accent, width: 3 }, itemStyle: { color: colors.accent },
        areaStyle: { color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
          { offset: 0, color: colors.accent }, { offset: 1, color: colors.card }
        ]), opacity: 0.32 },
        markLine: data.length > 1 ? {
          silent: true, symbol: 'none', label: { show: false },
          lineStyle: { type: 'dashed', color: colors.text },
          data: [{ type: 'average', name: '月均浏览量' }]
        } : undefined
      }]
    }
  }

  function sourceChart(data, colors) {
    return {
      ...chartBase(colors, 'item', data),
      color: colors.series,
      legend: { type: 'scroll', bottom: 5, left: 'center', width: '94%', textStyle: { color: colors.text } },
      series: [{
        name: '浏览量', type: 'pie', data,
        radius: ['31%', '62%'], center: ['50%', '44%'],
        label: { show: false }, itemStyle: { borderColor: colors.card, borderWidth: 2 }
      }]
    }
  }

  function showChartMessage(element, message) {
    const box = document.createElement('div')
    box.className = 'census-fallback'
    box.setAttribute('role', 'status')
    box.style.cssText = 'display:grid;place-items:center;height:100%;padding:12px;text-align:center;color:var(--census-muted)'
    box.textContent = message
    element.replaceChildren(box)
  }

  function beijingDate(instant) {
    return new Date(instant + 8 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ')
  }

  async function getStats() {
    if (typeof window.getAkihaStats !== 'function' && document.readyState === 'loading') {
      await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, { once: true }))
    }
    if (typeof window.getAkihaStats !== 'function') throw new Error('Statistics unavailable')
    return window.getAkihaStats()
  }

  function mount(root) {
    const updated = root.querySelector('#census-updated')
    const totals = root.querySelector('#statistic')
    const kpis = root.querySelectorAll('[data-census-field]')
    const period = root.querySelector('#census-period')
    const regionNote = root.querySelector('#census-region-note')
    regionNote.hidden = true
    regionNote.textContent = ''
    const chartHosts = Array.from(root.querySelectorAll('.census-chart'))
    const charts = new Map()
    const visibleTasks = new Map()
    let disposed = false

    const isCurrent = () => !disposed && root.isConnected
    const resize = () => charts.forEach(({ chart }) => chart.resize())
    const recolor = () => {
      if (!charts.size) return
      const colors = chartColors()
      charts.forEach(({ chart, options }) => chart.setOption(options(colors), true))
    }
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null
    if (!resizeObserver) window.addEventListener('resize', resize)
    const themeObserver = typeof MutationObserver === 'function' ? new MutationObserver(recolor) : null
    themeObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    const themeColor = document.getElementById('themeColor')
    if (themeColor) themeObserver?.observe(themeColor, { childList: true, subtree: true, characterData: true })

    const visibilityObserver = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue
        visibilityObserver.unobserve(target)
        visibleTasks.get(target)?.()
        visibleTasks.delete(target)
      }
    }, { rootMargin: '140px' }) : null

    function displayChart(id, data, makeOptions, needsMap = false) {
      const element = root.querySelector(id)
      if (!data.length) {
        showChartMessage(element, '暂无统计数据')
        return
      }

      const render = async () => {
        if (!isCurrent()) return
        let chart
        try {
          const echarts = await getEcharts()
          if (!isCurrent()) return
          const features = needsMap ? await getChinaFeatures(echarts) : null
          if (!isCurrent()) return
          const options = makeOptions(echarts, features)
          element.replaceChildren()
          chart = echarts.init(element)
          chart.setOption(options(chartColors()))
          charts.set(element, { chart, options })
          resizeObserver?.observe(element)
        } catch {
          chart?.dispose()
          if (isCurrent()) showChartMessage(element, '图表暂时无法加载，可刷新后重试')
        }
      }

      if (!visibilityObserver) render()
      else {
        visibleTasks.set(element, render)
        visibilityObserver.observe(element)
      }
    }

    chartHosts.forEach(element => showChartMessage(element, '正在读取统计数据…'))
    getStats().then(stats => {
      if (!isCurrent()) return
      if (!stats || typeof stats !== 'object') throw new Error('Statistics unavailable')

      const stale = dayPattern.test(stats.endDate) && stats.endDate < beijingDate(Date.now()).slice(0, 10)
      let hasTotals = false
      for (const element of kpis) {
        const value = count(stats[element.dataset.censusField])
        if (value !== null) hasTotals = true
        element.textContent = value === null ? '—' : formatNumber.format(value)
      }
      totals.dataset.state = hasTotals ? 'ready' : 'empty'
      totals.setAttribute('aria-busy', 'false')
      const time = typeof stats.updatedAt === 'string' ? Date.parse(stats.updatedAt) : NaN
      updated.textContent = Number.isFinite(time) ? `${beijingDate(time)} 更新（UTC+8）` : '更新时间未知'
      if (stale) updated.textContent += ' · 今日数据待更新'
      else if (Date.now() - time > 75 * 60000) updated.textContent += ' · 当前显示上次成功获取的报表'
      else updated.textContent += ' · 每小时自动刷新'
      if (!hasTotals) updated.textContent += ' · 暂无访客指标'

      if (dayPattern.test(stats.startDate) && dayPattern.test(stats.endDate)) {
        period.textContent = `统计范围 ${stats.startDate} 至 ${stats.endDate}，按北京时间汇总。`
        period.hidden = false
      }

      const regions = rows(stats.regions)
      const trend = rows(stats.trend).filter(row => monthPattern.test(row.name)).sort((a, b) => a.name.localeCompare(b.name))
      const sources = rows(stats.sources).filter(row => row.value > 0)
      displayChart('#map-chart', regions, (echarts, features) => regionChart(regions, features, regionNote), true)
      displayChart('#trends-chart', trend, echarts => colors => trendChart(trend, echarts, colors))
      displayChart('#sources-chart', sources, () => colors => sourceChart(sources, colors))
    }).catch(() => {
      if (!isCurrent()) return
      totals.dataset.state = 'error'
      totals.setAttribute('aria-busy', 'false')
      updated.textContent = '统计数据暂不可用，可刷新后重试'
      chartHosts.forEach(element => showChartMessage(element, '统计数据暂不可用'))
    })

    return () => {
      disposed = true
      visibilityObserver?.disconnect()
      themeObserver?.disconnect()
      resizeObserver?.disconnect()
      if (!resizeObserver) window.removeEventListener('resize', resize)
      charts.forEach(({ chart }) => chart.dispose())
      charts.clear()
      visibleTasks.clear()
    }
  }

  function refresh(force = false) {
    const root = document.getElementById('site-census')
    if (root === currentPage?.root && force !== true) return
    currentPage?.dispose()
    currentPage = root ? { root, dispose: mount(root) } : null
  }

  window.akihaMountCensus = refresh
  document.addEventListener('pjax:complete', refresh)
  refresh()
})()
