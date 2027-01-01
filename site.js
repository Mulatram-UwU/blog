const $ = (selector) => document.querySelector(selector)
const root = document.documentElement

const dark = () => root.dataset.theme === 'dark'
$('#theme').onclick = () => {
  const theme = dark() ? 'light' : 'dark'
  root.dataset.theme = theme
  try {
    localStorage.theme = theme
  } catch {}
  $('.giscus-frame')?.contentWindow.postMessage({ giscus: { setConfig: { theme } } }, 'https://giscus.app')
}
const posts = $('#posts')
if (posts) {
  const switches = document.querySelectorAll('[data-view]')
  function setView(view) {
    posts.classList.toggle('grid', view === 'grid')
    for (const button of switches) button.setAttribute('aria-pressed', button.dataset.view === view)
  }
  try {
    setView(localStorage.view || 'list')
  } catch {}
  for (const button of switches)
    button.onclick = () => {
      setView(button.dataset.view)
      try {
        localStorage.view = button.dataset.view
      } catch {}
    }
}

const search = $('#search'),
  input = $('#search input'),
  results = $('#results')
let index
function renderResults() {
  if (!index) return
  const q = input.value.trim().toLowerCase()
  results.replaceChildren()
  for (const post of index) {
    const offset = post.text.toLowerCase().indexOf(q)
    if (offset === -1 && ![post.title, ...post.tags].some((s) => s.toLowerCase().includes(q))) continue
    const link = document.createElement('a')
    link.href = post.path
    link.textContent = post.title
    const snippet = document.createElement('small')
    const start = Math.max(0, offset - 18)
    snippet.textContent = (start ? '…' : '') + post.text.slice(start, start + 88)
    link.append(snippet)
    results.append(link)
  }
  if (!results.childElementCount) results.textContent = '没有找到相关文章，换个关键词试试。'
}
async function openSearch() {
  search.showModal()
  input.focus()
  input.select()
  if (!index) {
    results.textContent = '正在加载文章…'
    try {
      const response = await fetch('/search.json')
      if (!response.ok) throw Error(response.statusText)
      index = await response.json()
    } catch {
      results.textContent = '文章索引加载失败，请重新打开搜索。'
      return
    }
  }
  renderResults()
}
$('#find').onclick = openSearch
input.oninput = renderResults
input.onkeydown = (event) => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault()
    results.querySelector('a')?.click()
  }
}
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !$('dialog[open]')) {
    event.preventDefault()
    openSearch()
  }
})
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close()
  }
}
for (const button of document.querySelectorAll('.copy')) {
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(button.closest('.code').querySelector('code').textContent)
      button.textContent = '已复制'
    } catch {
      button.textContent = '请手动复制'
    }
    setTimeout(() => {
      button.textContent = '复制代码'
    }, 1600)
  }
}
const zoom = $('#zoom')
if (zoom) {
  zoom.onclick = () => zoom.close()
  for (const img of document.querySelectorAll('.prose img')) {
    if (img.closest('a')) continue
    img.tabIndex = 0
    img.setAttribute('role', 'button')
    img.setAttribute('aria-label', '查看原图 ' + img.alt)
    img.onclick = () => {
      $('#zoom img').src = img.src
      $('#zoom img').alt = img.alt
      zoom.showModal()
    }
    img.onkeydown = (event) => {
      if (event.key === 'Enter') img.click()
    }
  }
}
const comments = $('.load-comments')
if (comments)
  comments.onclick = () => {
    comments.disabled = true
    comments.textContent = '正在加载…'
    const script = document.createElement('script')
    script.src = 'https://giscus.app/client.js'
    script.crossOrigin = 'anonymous'
    Object.assign(script.dataset, {
      repo: 'Mulatram-UwU/blog',
      repoId: 'R_kgDOSyKQVQ',
      category: 'Announcements',
      categoryId: 'DIC_kwDOSyKQVc4C-lHG',
      mapping: 'pathname',
      reactionsEnabled: '1',
      theme: dark() ? 'dark' : 'light',
      lang: 'zh-CN',
    })
    script.onload = () => comments.remove()
    script.onerror = () => {
      script.remove()
      comments.disabled = false
      comments.textContent = '加载失败，点击重试'
    }
    comments.after(script)
  }
