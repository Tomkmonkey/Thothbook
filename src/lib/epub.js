/**
 * EPUB 解析
 * 只依赖 JSZip + DOMParser：解 container.xml → OPF → spine → XHTML 正文
 * 输出结构：
 *  { meta:{title,author,cover}, chapters:[{title, blocks:[{type,text}]}], chars }
 */
import JSZip from 'jszip'
import { segmentBlocks } from './segment'

const BLOCK_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre',
  'dt', 'dd', 'figcaption', 'td', 'th', 'div',
])
const LEAF_BLOCK = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'pre', 'dt', 'dd', 'figcaption', 'td', 'th'])
const SKIP_TAGS = new Set(['script', 'style', 'head', 'title', 'svg', 'nav', 'noscript', 'iframe', 'audio', 'video', 'object'])

function dirname(path) {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i + 1)
}

function resolvePath(base, href) {
  const clean = href.split('#')[0].split('?')[0]
  if (!clean) return ''
  if (clean.startsWith('/')) return clean.slice(1)
  const parts = (base + clean).split('/')
  const stack = []
  for (const p of parts) {
    if (!p || p === '.') continue
    if (p === '..') stack.pop()
    else stack.push(p)
  }
  return stack.join('/')
}

function tryDecode(p) {
  try {
    return decodeURIComponent(p)
  } catch {
    return p
  }
}

function findFile(zip, path) {
  if (!path) return null
  return zip.file(path) || zip.file(tryDecode(path)) || zip.file(path.replace(/ /g, '%20')) || null
}

export function normalizeText(input) {
  let t = String(input || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ' ')
    .replace(/\u00ad/g, '')
    .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  // 中文之间多余的断行空格
  t = t.replace(/([\u3000-\u9fff\uff00-\uffef])\s+([\u3000-\u9fff\uff00-\uffef])/g, '$1$2')
  return t
}

/** 从一章 XHTML 里抽出「段落序列」 */
export function extractBlocks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const body = doc.body
  const blocks = []

  const pushBlock = (el, type) => {
    const clone = el.cloneNode(true)
    clone.querySelectorAll('br').forEach((br) => br.replaceWith(doc.createTextNode(' ')))
    clone.querySelectorAll('script,style').forEach((n) => n.remove())
    const text = normalizeText(clone.textContent)
    if (text.length < 1) return
    // 目录 / 页码之类噪声过滤
    if (/^\d{1,4}$/.test(text) && type === 'p') return
    blocks.push({ type, text })
  }

  const walk = (node) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase()
      if (SKIP_TAGS.has(tag)) continue
      if (!BLOCK_TAGS.has(tag)) {
        // 行内元素或未知容器：直接递归
        walk(child)
        continue
      }
      const hasBlockChild = Array.from(child.querySelectorAll('*')).some((n) =>
        LEAF_BLOCK.has(n.tagName.toLowerCase())
      )
      if (hasBlockChild) {
        walk(child)
      } else {
        const type = /^h[1-6]$/.test(tag) ? 'h' : 'p'
        pushBlock(child, type)
      }
    }
    // 直接挂在容器下的裸文本
    for (const n of Array.from(node.childNodes)) {
      if (n.nodeType === 3) {
        const text = normalizeText(n.nodeValue)
        if (text.length > 1) blocks.push({ type: 'p', text })
      }
    }
  }

  if (body) walk(body)
  if (!blocks.length) {
    const text = normalizeText(body ? body.textContent : '')
    if (text) blocks.push({ type: 'p', text })
  }
  return blocks
}

async function readCover(zip, opf, baseDir, manifest) {
  let href = ''
  const coverMeta = Array.from(opf.getElementsByTagName('meta')).find(
    (m) => (m.getAttribute('name') || '').toLowerCase() === 'cover'
  )
  if (coverMeta) {
    const item = manifest.find((m) => m.id === coverMeta.getAttribute('content'))
    if (item) href = item.href
  }
  if (!href) {
    const item = manifest.find((m) => (m.properties || '').includes('cover-image'))
    if (item) href = item.href
  }
  if (!href) return ''
  const file = findFile(zip, resolvePath(baseDir, href))
  if (!file) return ''
  try {
    const blob = await file.async('blob')
    if (blob.size > 900 * 1024) return ''
    return await new Promise((resolve) => {
      const fr = new FileReader()
      fr.onload = () => resolve(String(fr.result || ''))
      fr.onerror = () => resolve('')
      fr.readAsDataURL(blob)
    })
  } catch {
    return ''
  }
}

/** 解析 NCX / nav 目录，拿到 href → 标题 */
async function readToc(zip, opf, baseDir, manifest) {
  const map = new Map()
  const navItem = manifest.find((m) => (m.properties || '').includes('nav'))
  const ncxItem = manifest.find((m) => m.mediaType === 'application/x-dtbncx+xml')

  const parseDoc = (text) => new DOMParser().parseFromString(text, 'text/html')

  if (navItem) {
    const f = findFile(zip, resolvePath(baseDir, navItem.href))
    if (f) {
      const doc = parseDoc(await f.async('string'))
      doc.querySelectorAll('nav a[href]').forEach((a) => {
        const href = resolvePath(dirname(resolvePath(baseDir, navItem.href)), a.getAttribute('href'))
        const label = normalizeText(a.textContent)
        if (href && label && !map.has(href)) map.set(href, label)
      })
    }
  }
  if (!map.size && ncxItem) {
    const f = findFile(zip, resolvePath(baseDir, ncxItem.href))
    if (f) {
      const xml = await f.async('string')
      const doc = new DOMParser().parseFromString(xml, 'application/xml')
      const ncxBase = dirname(resolvePath(baseDir, ncxItem.href))
      doc.querySelectorAll('navPoint').forEach((np) => {
        const label = normalizeText(np.querySelector('navLabel')?.textContent || '')
        const src = np.querySelector('content')?.getAttribute('src') || ''
        const href = resolvePath(ncxBase, src)
        if (href && label && !map.has(href)) map.set(href, label)
      })
    }
  }
  return map
}

/**
 * @param {File|Blob} file
 * @param {(p:{percent:number,label:string})=>void} onProgress
 */
export async function parseEpub(file, onProgress = () => {}) {
  onProgress({ percent: 4, label: '解压文件' })
  const zip = await JSZip.loadAsync(file)

  const containerFile = zip.file('META-INF/container.xml')
  if (!containerFile) throw new Error('不是有效的 EPUB：缺少 META-INF/container.xml')
  const containerXml = await containerFile.async('string')
  const containerDoc = new DOMParser().parseFromString(containerXml, 'application/xml')
  const rootPath = containerDoc.querySelector('rootfile')?.getAttribute('full-path')
  if (!rootPath) throw new Error('不是有效的 EPUB：找不到 OPF 文件')

  const opfFile = findFile(zip, rootPath)
  if (!opfFile) throw new Error('OPF 文件读取失败')
  const opfText = await opfFile.async('string')
  const opf = new DOMParser().parseFromString(opfText, 'application/xml')
  const baseDir = dirname(rootPath)

  const getDC = (name) => {
    const ns = opf.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', name)
    if (ns && ns.length) return normalizeText(ns[0].textContent)
    const plain = opf.getElementsByTagName(`dc:${name}`)
    return plain && plain.length ? normalizeText(plain[0].textContent) : ''
  }

  const manifest = Array.from(opf.getElementsByTagName('item')).map((el) => ({
    id: el.getAttribute('id') || '',
    href: el.getAttribute('href') || '',
    mediaType: el.getAttribute('media-type') || '',
    properties: el.getAttribute('properties') || '',
  }))
  const spineIds = Array.from(opf.getElementsByTagName('itemref'))
    .map((el) => el.getAttribute('idref'))
    .filter(Boolean)

  const manById = new Map(manifest.map((m) => [m.id, m]))
  const docs = spineIds
    .map((id) => manById.get(id))
    .filter((m) => m && /x?html|xml/.test(m.mediaType) && !/ncx/.test(m.mediaType))

  if (!docs.length) throw new Error('这本 EPUB 没有可读的正文')

  const toc = await readToc(zip, opf, baseDir, manifest)
  onProgress({ percent: 10, label: '提取目录' })

  const chapters = []
  let chars = 0

  for (let i = 0; i < docs.length; i++) {
    const item = docs[i]
    const path = resolvePath(baseDir, item.href)
    const f = findFile(zip, path)
    if (!f) continue
    let html = ''
    try {
      html = await f.async('string')
    } catch {
      continue
    }
    const blocks = extractBlocks(html).map((b) => ({ ...b, text: b.text }))
    const bodyText = blocks.map((b) => b.text).join('')
    if (bodyText.replace(/\s/g, '').length < 24) continue

    let title = toc.get(path) || toc.get(tryDecode(path)) || ''
    if (!title) {
      const h = blocks.find((b) => b.type === 'h' && b.text.length < 60)
      title = h ? h.text : ''
    }
    if (!title) title = `第 ${chapters.length + 1} 节`

    // 去掉与标题重复的首个标题块，避免展示重复
    let body = blocks
    if (body.length > 1 && body[0].type === 'h' && normalizeText(body[0].text) === normalizeText(title)) {
      body = body.slice(1)
    }

    const seg = segmentBlocks(body, { max: 96 })
    if (!seg.count) continue

    chapters.push({
      index: chapters.length,
      title,
      blocks: seg.blocks,
      segments: seg.count,
      chars: bodyText.length,
    })
    chars += bodyText.length

    if (i % 3 === 0 || i === docs.length - 1) {
      onProgress({
        percent: 10 + Math.round((76 * (i + 1)) / docs.length),
        label: `解析正文 ${i + 1}/${docs.length}`,
      })
    }
  }

  if (!chapters.length) throw new Error('正文解析失败，可能是不支持的 EPUB 排版')

  onProgress({ percent: 90, label: '生成封面' })
  const cover = await readCover(zip, opf, baseDir, manifest)

  const meta = {
    title: getDC('title') || (file.name ? file.name.replace(/\.epub$/i, '') : '未命名'),
    author: getDC('creator') || '',
    cover,
    chars,
    chapterCount: chapters.length,
    segmentCount: chapters.reduce((n, c) => n + c.segments, 0),
  }

  onProgress({ percent: 100, label: '完成' })
  return { meta, chapters }
}
