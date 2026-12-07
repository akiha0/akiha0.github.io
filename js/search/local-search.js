(() => {
  const config = GLOBAL_CONFIG.localSearch
  const dialog = document.querySelector('#local-search .search-dialog')
  if (!config || !dialog) return

  const mask = document.getElementById('search-mask')
  const input = dialog.querySelector('input')
  const results = document.getElementById('local-search-results')
  const loading = document.getElementById('loading-database')
  const showWrap = dialog.querySelector('.search-wrap')
  const triggerSelector = '#search-button > .search'
  let indexPromise
  let trigger
  let previousOverflow
  let searchVersion = 0

  function loadIndex() {
    indexPromise ??= (async () => {
      const indexUrl = new URL(config.path, location.href)
      const response = await fetch(indexUrl)
      if (!response.ok) throw new Error(`Search index returned ${response.status}`)

      let entries
      if (indexUrl.pathname.endsWith('.json')) {
        entries = await response.json()
      } else {
        const xml = new DOMParser().parseFromString(await response.text(), 'text/xml')
        if (xml.querySelector('parsererror')) throw new Error('Search index is invalid XML')
        entries = Array.from(xml.querySelectorAll('entry'), entry => ({
          title: entry.querySelector('title')?.textContent,
          content: entry.querySelector('content')?.textContent,
          url: entry.querySelector('url')?.textContent
        }))
      }

      const index = []
      const root = new URL(GLOBAL_CONFIG.root, location.origin)
      const template = document.createElement('template')
      for (const entry of entries) {
        if (!entry?.url) continue
        let url
        try {
          url = new URL(entry.url, root)
        } catch {
          continue
        }
        if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) continue

        // The inert template lets us index visible text without inserting the article HTML.
        template.innerHTML = entry.content ?? ''
        template.content.querySelectorAll('script, style').forEach(node => node.remove())
        const content = template.content.textContent.replace(/\s+/g, ' ').trim()
        const title = String(entry.title ?? '').trim()
        index.push({ title, content, url, lowerTitle: title.toLowerCase(), lowerContent: content.toLowerCase() })
      }
      return index
    })().catch(error => {
      indexPromise = undefined
      throw error
    })
    return indexPromise
  }

  function appendHighlighted(parent, text, matcher) {
    let end = 0
    for (const match of text.matchAll(matcher)) {
      parent.append(text.slice(end, match.index))
      const highlight = document.createElement('span')
      highlight.className = 'search-keyword'
      highlight.textContent = match[0]
      parent.append(highlight)
      end = match.index + match[0].length
    }
    parent.append(text.slice(end))
  }

  async function search() {
    const query = input.value.trim()
    const request = ++searchVersion
    results.replaceChildren()
    if (!query) return

    const words = query.toLowerCase().split(/\s+/)
    const matcher = new RegExp(words.map(word => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi')
    let index
    try {
      index = await loadIndex()
    } catch {
      if (request === searchVersion) results.textContent = '搜索索引加载失败，请重试。'
      return
    }
    if (request !== searchVersion) return

    const list = document.createElement('div')
    list.className = 'search-result-list'
    for (const { title, content, url, lowerTitle, lowerContent } of index) {
      if (!words.every(word => lowerTitle.includes(word) || lowerContent.includes(word))) continue

      const item = document.createElement('div')
      item.className = 'local-search__hit-item'
      const link = document.createElement('a')
      link.className = 'search-result-title'
      link.href = url.href
      appendHighlighted(link, title, matcher)
      item.append(link)

      if (content) {
        const firstMatch = lowerContent.search(matcher)
        const start = Math.max(0, firstMatch - 30)
        const end = start + 130
        const snippet = document.createElement('p')
        snippet.className = 'search-result'
        appendHighlighted(snippet, `${start ? '…' : ''}${content.slice(start, end)}${end < content.length ? '…' : ''}`, matcher)
        item.append(snippet)
      }
      list.append(item)
    }

    if (!list.childElementCount) {
      const empty = document.createElement('div')
      empty.id = 'local-search__hits-empty'
      empty.textContent = config.languages.hits_empty.replace('${query}', () => query)
      list.append(empty)
    }
    results.replaceChildren(list)
    window.pjax?.refresh(results)
  }

  function openSearch(button) {
    if (trigger) return
    trigger = button
    previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    btf.animateIn(mask, 'to_show 0.5s')
    btf.animateIn(dialog, 'titleScale 0.5s')
    loading.style.display = 'none'
    showWrap.style.display = 'block'
    input.focus({ preventScroll: true })
    loadIndex().catch(() => {})
  }

  function closeSearch(restoreFocus) {
    if (!trigger) return
    document.body.style.overflow = previousOverflow
    mask.style.display = ''
    dialog.style.display = ''
    if (restoreFocus) trigger.focus({ preventScroll: true })
    trigger = undefined
  }

  document.addEventListener('click', event => {
    const button = event.target.closest?.(triggerSelector)
    if (button) openSearch(button)
  })
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeSearch(true)
    const button = event.target.closest?.(triggerSelector)
    if (button && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault()
      openSearch(button)
    }
  })
  mask.addEventListener('click', () => closeSearch(true))
  dialog.querySelector('.search-close-button').addEventListener('click', () => closeSearch(true))
  document.addEventListener('pjax:complete', () => closeSearch(false))
  input.addEventListener('input', search)
  if (config.preload) loadIndex().catch(() => {})
})()
