const $ = (selector) => document.querySelector(selector)
const prose = $('.prose')
const canonical = $('link[rel=canonical]').href
const repo = 'Mulatram-UwU/blog'
const github = `https://github.com/${repo}/issues`
const api = `https://api.github.com/repos/${repo}/issues`
// A single searchable word avoids GitHub tokenizing Chinese paths or returning the whole repository.
const articleKey = $('.note-bar').dataset.article
const searchUrl = new URL('https://api.github.com/search/issues')
searchUrl.searchParams.set('q', `repo:${repo} is:issue is:open in:title ${articleKey}`)
const dialog = $('#notes')
const form = $('#note-form')
const field = form.querySelector('textarea')
const add = $('#note-add')
const refresh = $('#note-refresh')
const status = $('#note-status')
const list = $('#note-list')
const count = $('#note-count')
const drafts = new Map()
let selection,
  active,
  threads = [],
  loading = false,
  error = '',
  pending = false

// Index rendered text once. KaTeX includes an invisible MathML copy of each formula.
const nodes = []
let text = ''
const walker = document.createTreeWalker(prose, NodeFilter.SHOW_TEXT)
while (walker.nextNode()) {
  const node = walker.currentNode
  if (!node.length || node.parentElement.closest('button,script,style,.katex-mathml,[hidden]')) continue
  nodes.push({ node, start: text.length })
  text += node.data
}
function rangeAt(start, end) {
  const first = nodes.findLast((p) => p.start <= start)
  const last = nodes.findLast((p) => p.start < end)
  const range = new Range()
  range.setStart(first.node, start - first.start)
  range.setEnd(last.node, end - last.start)
  return range
}
function selectedText(range) {
  if (range.collapsed || !prose.contains(range.commonAncestorContainer)) return
  const first = nodes.find(({ node }) => range.comparePoint(node, node.length) >= 0)
  const last = nodes.findLast(({ node }) => range.comparePoint(node, 0) <= 0)
  if (!first || !last) return
  if (first.start > last.start) return
  if (first === last && !range.intersectsNode(first.node)) return
  const from = first.start + (range.startContainer === first.node ? range.startOffset : 0)
  const to = last.start + (range.endContainer === last.node ? range.endOffset : last.node.length)
  const raw = text.slice(from, to)
  const quote = raw.trim()
  if (!quote) return
  const start = from + raw.indexOf(quote)
  return { start, quote }
}

// Quote and position form a readable, portable anchor. Never guess between repeated matches after edits.
function parseThread(issue) {
  if (issue.pull_request || !issue.body || !issue.title.startsWith('[批注] ')) return
  const body = issue.body.replaceAll('\r\n', '\n')
  const parts = /^> ([^\n]*(?:\n> [^\n]*)*)\n\n\[原文\]\(([^\n]+)#note-(\d+)-(\d+)\)\n\n([\s\S]+)$/.exec(body)
  if (!parts || parts[2] !== canonical) return
  const quote = parts[1].replaceAll('\n> ', '\n')
  if (!quote.trim() || quote.length > 240 || quote.length !== Number(parts[4])) return
  let start = Number(parts[3])
  if (!text.startsWith(quote, start)) {
    start = text.indexOf(quote)
    if (start !== text.lastIndexOf(quote)) start = -1
  }
  const range = start < 0 ? null : rangeAt(start, start + quote.length)
  return { issue, quote, range, start, body: parts[5].trim() }
}
function issueLink({ start, quote }, body) {
  const link = new URL(`${github}/new`)
  const cite = '> ' + quote.replaceAll('\n', '\n> ')
  const title = Array.from($('.reading h1').textContent).slice(0, 80).join('')
  const excerpt = Array.from(quote).slice(0, 32).join('').replace(/\s+/g, ' ')
  link.searchParams.set('title', `[批注] ${title} · ${excerpt} · ${articleKey}`)
  link.searchParams.set('body', `${cite}\n\n[原文](${canonical}#note-${start}-${quote.length})\n\n${body}`)
  return link
}
async function* pages(url) {
  for (let page = 1; ; page++) {
    const target = new URL(url)
    target.searchParams.set('per_page', '100')
    target.searchParams.set('page', page)
    const response = await fetch(target, {
      signal: AbortSignal.timeout(12000),
      referrerPolicy: 'no-referrer',
      cache: 'no-cache',
    })
    if (!response.ok)
      throw Error(
        response.status === 403 || response.status === 429
          ? 'GitHub 请求受限，请稍后再试。'
          : 'GitHub 加载失败。',
      )
    const result = await response.json()
    if (result.incomplete_results) throw Error('GitHub 搜索未完成，请稍后重试。')
    yield result.items ?? result
    if (!response.headers.get('link')?.includes('rel="next"')) return
  }
}
function element(tag, content, parent) {
  const el = document.createElement(tag)
  el.textContent = content
  parent.append(el)
  return el
}
function discussionLink(parent, label, number = '') {
  const a = element('a', label, parent)
  a.href = typeof number === 'number' ? `${github}/${number}` : github + number
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
}
function author(parent, item) {
  element('small', `@${item.user?.login || '已注销'} · ${item.created_at.slice(0, 10)}`, parent)
}
function renderThread(note) {
  const { issue, quote, range, body } = note
  const card = element('section', '', list)
  author(card, issue)
  if (!active) {
    const original = element(range ? 'button' : 'blockquote', quote, card)
    original.className = 'note-quote'
    if (range) {
      original.title = '定位原文'
      original.onclick = () => {
        dialog.close()
        const top = range.getBoundingClientRect().top
        window.scrollBy({ top: top - innerHeight / 3 })
        if (CSS.highlights) CSS.highlights.set('focused-note', new Highlight(range))
      }
    } else element('small', '原文已修改，无法唯一定位', card)
  }
  element('p', body, card)
  const actions = element('div', '', card)
  if (issue.comments) {
    const replies = element('button', `查看 ${issue.comments} 条回复`, actions)
    replies.onclick = async () => {
      replies.disabled = true
      replies.textContent = '加载中…'
      const fragment = document.createDocumentFragment()
      try {
        for await (const page of pages(`${api}/${issue.number}/comments`)) {
          for (const reply of page) {
            author(fragment, reply)
            element('p', reply.body, fragment)
          }
        }
        replies.remove()
        card.append(fragment)
      } catch {
        replies.disabled = false
        replies.textContent = '回复加载失败，重试'
      }
    }
  }
  discussionLink(actions, '在 GitHub 回复', issue.number)
}
function render() {
  const shown = active ? threads.filter((n) => n.start === active.start && n.quote === active.quote) : threads
  list.replaceChildren()
  status.textContent = loading
    ? '正在读取批注…'
    : error ||
      (shown.length
        ? `${shown.length} 条公开批注`
        : active
          ? '这段话还没有批注。'
          : '还没有批注，选中正文写下第一条吧。')
  if (error) discussionLink(list, '在 GitHub 查看', `?q=${encodeURIComponent('is:open ' + articleKey)}`)
  for (const note of shown) renderThread(note)
}
async function load() {
  if (loading) return
  pending = false
  loading = refresh.disabled = true
  error = ''
  if (dialog.open) render()
  try {
    const found = []
    for await (const page of pages(searchUrl)) {
      for (const issue of page) {
        const note = parseThread(issue)
        if (note) found.push(note)
      }
    }
    threads = found
    if (CSS.highlights) {
      CSS.highlights.delete('focused-note')
      CSS.highlights.set('public-notes', new Highlight(...threads.map((n) => n.range).filter(Boolean)))
    }
    count.textContent = String(threads.length)
  } catch (err) {
    error = err.message.startsWith('GitHub') ? err.message : '批注暂时无法加载，请稍后再试。'
    count.textContent = ' · 连接失败'
  } finally {
    loading = refresh.disabled = false
    if (dialog.open) render()
  }
}
function open(note) {
  active = note
  add.hidden = true
  form.hidden = !note
  if (note) {
    form.querySelector('blockquote').textContent = note.quote
    field.value = drafts.get(note.start + ':' + note.quote) || ''
    field.setCustomValidity('')
  }
  $('#note-title').textContent = note ? '批注这段文字' : '公开批注'
  render()
  dialog.showModal()
  dialog.querySelector('.note-content').scrollTop = 0
  if (note) field.focus()
}
function updateSelection() {
  const sel = getSelection()
  selection = !document.querySelector('dialog[open]') && sel.rangeCount && selectedText(sel.getRangeAt(0))
  add.hidden = !selection
  if (!selection) return
  const rect = sel.getRangeAt(0).getBoundingClientRect()
  if (rect.bottom < 0 || rect.top > innerHeight) {
    add.hidden = true
    return
  }
  add.disabled = selection.quote.length > 240
  add.textContent = add.disabled ? '请选取 240 字以内' : '写批注'
  const x = Math.min(rect.left + (rect.width - add.offsetWidth) / 2, innerWidth - add.offsetWidth - 12)
  add.style.left = `${Math.max(12, x)}px`
  const above = rect.top > 58 && !matchMedia('(pointer: coarse)').matches
  add.style.top = `${above ? rect.top - 48 : Math.min(innerHeight - 50, rect.bottom + 16)}px`
}
document.addEventListener('selectionchange', updateSelection)
window.addEventListener(
  'scroll',
  () => {
    if (selection) updateSelection()
  },
  { passive: true },
)
window.addEventListener('resize', updateSelection)
add.onpointerdown = (event) => event.preventDefault()
add.onclick = () => open(selection)
prose.addEventListener('click', (event) => {
  if (!getSelection().isCollapsed || event.target.closest('a,button,img')) return
  const note = threads.find(
    (n) =>
      n.range &&
      [...n.range.getClientRects()].some(
        (r) =>
          event.clientX >= r.left &&
          event.clientX <= r.right &&
          event.clientY >= r.top &&
          event.clientY <= r.bottom,
      ),
  )
  if (note) open(note)
})
$('#notes-open').onclick = () => open(null)
$('#note-close').onclick = () => dialog.close()
refresh.onclick = load
field.oninput = () => {
  drafts.set(active.start + ':' + active.quote, field.value)
  field.setCustomValidity('')
}
form.onsubmit = (event) => {
  event.preventDefault()
  const url = issueLink(active, field.value.trim())
  if (!field.value.trim() || url.href.length > 8000) {
    field.setCustomValidity(field.value.trim() ? '链接太长，请缩短批注。' : '请输入批注内容。')
    field.reportValidity()
    return
  }
  pending = true
  window.open(url, '_blank', 'noopener,noreferrer')
  status.textContent = '提交后请刷新，GitHub 索引可能稍有延迟。'
}
window.addEventListener('focus', () => {
  if (pending) load()
})
$('.note-bar').hidden = false
function followQuote() {
  const deepLink = /^#note-(\d+)-(\d+)$/.exec(location.hash)
  if (!deepLink) return
  const start = Number(deepLink[1]),
    length = Number(deepLink[2])
  if (length > 0 && length <= 240 && start + length <= text.length) {
    const range = rangeAt(start, start + length)
    if (dialog.open) dialog.close()
    window.scrollBy({ top: range.getBoundingClientRect().top - innerHeight / 3 })
    getSelection().removeAllRanges()
    getSelection().addRange(range)
  }
}
window.addEventListener('hashchange', followQuote)
followQuote()
load()
