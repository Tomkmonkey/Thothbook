/**
 * 智能切片
 * 目标：把段落切成「语义完整、长度适中」的朗读单元
 *  - 以句为单位（Intl.Segmenter 处理中日韩标点 / 省略号 / 引号）
 *  - 短句合并到目标长度，长句在逗号处软切，超长再硬切
 *  - 每个切片保留原文边界，前端可原位高亮
 */

const CLOSERS = '”’」』）)】》>"\'”'
const SOFT_BREAKS = '，,、；;：: 　—–'

function fallbackSplit(text) {
  const out = []
  let buf = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    buf += ch
    const isEnd = '。！？!?…‥'.includes(ch)
    if (isEnd) {
      // 把紧随其后的引号 / 括号收进同一句
      while (i + 1 < text.length && CLOSERS.includes(text[i + 1])) {
        buf += text[++i]
      }
      out.push(buf)
      buf = ''
    }
  }
  if (buf.trim()) out.push(buf)
  return out
}

export function splitSentences(text) {
  if (!text) return []
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    try {
      const seg = new Intl.Segmenter('zh', { granularity: 'sentence' })
      const arr = [...seg.segment(text)].map((s) => s.segment).filter((s) => s && s.trim())
      if (arr.length) return arr
    } catch {
      /* 落到正则 */
    }
  }
  return fallbackSplit(text)
}

function softCut(text, limit) {
  const window = text.slice(0, limit)
  for (let i = window.length - 1; i > limit * 0.45; i--) {
    if (SOFT_BREAKS.includes(window[i])) return i + 1
  }
  return limit
}

/**
 * @param {string} text 段落文本（已归一化空白）
 * @param {{max?:number,min?:number}} opts
 * @returns {string[]}
 */
export function chunkText(text, opts = {}) {
  const max = opts.max ?? 130
  const min = opts.min ?? 28
  const raw = String(text || '').replace(/\s+/g, ' ').trim()
  if (!raw) return []
  if (raw.length <= max) return [raw]

  const sentences = splitSentences(raw)
  const chunks = []
  let cur = ''

  const flush = () => {
    if (cur.trim()) chunks.push(cur)
    cur = ''
  }

  for (const s of sentences) {
    if (!cur) {
      cur = s
    } else if (cur.length + s.length <= max) {
      cur += s
    } else {
      flush()
      cur = s
    }
    // 单句仍然超长 → 软切 / 硬切
    while (cur.length > max) {
      const cut = softCut(cur, max)
      chunks.push(cur.slice(0, cut))
      cur = cur.slice(cut)
    }
  }
  flush()

  // 收尾：太短的尾块并回上一块
  if (chunks.length > 1) {
    const last = chunks[chunks.length - 1]
    const prev = chunks[chunks.length - 2]
    if (last.trim().length < min && prev.length + last.length <= max * 1.35) {
      chunks.splice(chunks.length - 2, 2, prev + last)
    }
  }

  return chunks.map((c) => c.trim()).filter(Boolean)
}

/** 段落 → 带切片的块 */
export function segmentBlocks(blocks, { max = 130 } = {}) {
  let marked = 0
  const out = blocks.map((b) => {
    const pieces = chunkText(b.text, { max })
    return {
      type: b.type,
      text: b.text,
      segments: pieces.map((t) => ({ text: t, pidx: -1 })),
    }
  })
  return { blocks: out, count: out.reduce((n, b) => n + b.segments.length, 0) }
}

/** 语言粗判：中文 / 日文 / 韩文 / 拉丁 */
export function detectLang(text) {
  const sample = String(text || '').slice(0, 4000)
  const cjk = (sample.match(/[\u4e00-\u9fff]/g) || []).length
  const kana = (sample.match(/[\u3040-\u30ff]/g) || []).length
  const hangul = (sample.match(/[\uac00-\ud7af]/g) || []).length
  const latin = (sample.match(/[A-Za-z]/g) || []).length
  if (kana > cjk * 0.35 && kana > 12) return 'ja'
  if (hangul > latin * 0.4 && hangul > 12) return 'ko'
  if (cjk > latin * 0.6) return 'zh-CN'
  if (latin > 60) return 'en'
  return 'zh-CN'
}

export function formatDuration(seconds) {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`
  return `${m}:${String(ss).padStart(2, '0')}`
}
