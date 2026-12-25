import { replyEntry } from './replies'
import { load } from 'cheerio/slim'
import { DAY, isChinese, teaser, type Source, type Story } from '../shared/model'
import { classify, clean, hash, eventKey } from './parse'
import { officialX, isCompanyX, isExpertX, xIndex } from '../shared/official'
import type { request } from '../rules/http'

export function accountOf(input: string) {
  const match =
    /^(?:(?:https:\/\/)?(?:www\.|mobile\.)?(?:twitter|x)\.com\/|@)?([a-z0-9_]{1,15})(?:\/)?(?:\?[^#\s]*)?$/i.exec(
      input.trim()
    )
  const name = match?.[1]?.toLowerCase()
  if (
    !name ||
    /^(?:i|home|login|messages|settings|search|notifications|intent|privacy|explore|tos|share|compose|hashtag)$/.test(
      name
    )
  )
    throw Error('请输入 X 用户名或账号主页链接')
  return name
}

function profile(url: string) {
  const name = /^https:\/\/x\.com\/([a-zA-Z0-9_]{1,15})\/?$/i.exec(url)?.[1].toLowerCase()
  if (!name) throw Error('请输入有效的 X 账号主页地址')
  return name
}

function status(href: string) {
  return /^(?:https:\/\/(?:www\.)?(?:twitter|x)\.com)?\/([a-z0-9_]{1,15})\/status\/(\d{10,20})\/?(?:\?[^#]*)?$/i.exec(
    href
  )
}

// X's public desktop profile can omit <time>. Modern post IDs contain the
// millisecond timestamp above the 22 low bits. Never use the sync time as a date.
function postTime(id: string, datetime?: string) {
  const explicit = Date.parse(datetime || '')
  return Number.isFinite(explicit) ? explicit : Number(BigInt(id) >> 22n) + 1288834974657
}

export function twitterPosts(html: string, source: Source, now = Date.now()): Story[] {
  const account = profile(source.url)
  const $ = load(html)
  $('script,style,svg,noscript,iframe,button,[data-slot="embedded-tweet-frame"],article article').remove()
  const posts = new Map<string, Story>()
  let valid = 0
  for (const article of $('article').slice(0, 60).toArray()) {
    const row = $(article)
    if (
      row
        .find('[data-testid="socialContext"]')
        .text()
        .match(/\breposted\b|\bretweeted\b|转帖|转发/i)
    )
      continue
    const indicator = row.find('[data-testid="replyIndicator"]')
    const link = row.find('a[href*="/status/"]').first()
    const match = status(link.attr('href') || '')
    if (!match || match[1].toLowerCase() !== account) continue
    const id = match[2]
    if (posts.has(id)) continue
    const message = row.find('[data-testid="tweetText"],div[lang],p[lang]').first()
    row.find('br').replaceWith('\n')
    message.find('img[alt]').each((_, img) => {
      $(img).replaceWith($('<span>').text($(img).attr('alt') || ''))
    })
    // Public X Articles use a separate linked preview with a headline and excerpt.
    const card = !message.length
      ? row
          .find('a[href*="/status/"]')
          .filter((_, n) => {
            const ref = status($(n).attr('href') || '')
            return (
              ref?.[1].toLowerCase() === account &&
              ref[2] === id &&
              !!$(n).find('img[alt="Article cover image"], [data-testid="twitterArticleRichTextView"]').length
            )
          })
          .first()
      : undefined
    const preview =
      card
        ?.find('div[dir="auto"]')
        .map((_, n) => clean($(n).text()))
        .get()
        .filter(Boolean) || []
    const body = preview.length
      ? preview.join('\n')
      : message.text().split(/\n+/).map(clean).filter(Boolean).join('\n')
    const addressed = /^(?:@([A-Za-z0-9_]{1,15})\b)/.exec(body)
    const response = /(?:replying to|回复|回覆)\s*@(\w{1,15})\b/i.exec(row.text().slice(0, 180))
    const mention =
      addressed &&
      addressed[1].toLowerCase() !== account &&
      !/^@\w+\s+(?:\+|&|and\b|is\b|was\b|has\b|just\b|started\b)/i.test(body)
    const replying = !!(indicator.length || mention || response)
    const image = row.find('img[src^="https://pbs.twimg.com/media/"]').first().attr('src')
    const video = row.find('video,[data-testid="videoPlayer"]').length > 0
    if (!body && !image && !video) continue
    valid++
    const published = postTime(id, link.find('time').attr('datetime'))
    if (published > now + 60000 || published < now - 45 * DAY) continue
    if (replying) {
      const reply = replyEntry(source, id, body, published, { to: response?.[1] || addressed?.[1] }, image)
      if (reply) posts.set(id, reply)
      continue
    }
    const summary = body || (video ? '这条帖文包含视频，可在 X 查看。' : '这条帖文包含图片。')
    posts.set(id, originalPost(source, account, id, published, summary, image, !!preview.length))
  }
  if (!valid) throw Error('X 未提供可读取的公开原创帖文')
  if (!posts.size) throw Error('X 公开主页暂未显示近 45 天的原创帖文')
  return [...posts.values()].sort((a, b) => b.published - a.published)
}

function originalPost(
  source: Source,
  account: string,
  id: string,
  published: number,
  summary: string,
  image?: string,
  article = false
): Story {
  const url = 'https://x.com/' + account + '/status/' + id
  const title = teaser(summary.split('\n')[0], 92)
  const extra = classify(title, summary, source)
  const product = officialX(source.id)
  // Keep the status ID even if an official launch also has a newsroom version.
  const release = product
    ? eventKey(title.replace(/\bis here\b|\bis our new flagship\b/i, 'is now available'))
    : ''
  if (product) {
    extra.score = 99
    extra.reasons.unshift('官方 X 原创帖 · 最高优先级')
  }
  if (!product && (isCompanyX(source.id) || isExpertX(source.id))) {
    extra.score = Math.max(extra.score, isCompanyX(source.id) ? 86 : 82)
    extra.reasons.unshift(isCompanyX(source.id) ? '官方账号动态' : '核心人物发言')
  }
  return {
    ...extra,
    id: hash(url),
    event: 'x:' + id,
    ...(release.startsWith('release:') ? { coverage: release } : {}),
    ...(article ? { xArticle: true } : {}),
    source: source.id,
    sourceName: source.name,
    url,
    published,
    lang: isChinese(summary) ? 'zh' : 'en',
    title,
    summary,
    image,
    tags: [...new Set(['@' + account, 'X 动态', ...(product ? [product] : []), ...extra.tags])].slice(0, 6),
    reasons: ['关注的 X 账号', ...extra.reasons],
    readAt: 0,
    savedAt: 0
  }
}

// Only fixed, built-in handles may reach the public RSS index. It supplies
// candidate IDs, never article text, authors, images, or URLs to fetch.
const indexHost = 'shitter.privacy2026.st'
const maxAge = 45 * DAY
const indexTtl = 40 * 60000
const interrupted = (e: unknown): e is Error =>
  e instanceof Error && /^(?:请求超时|数据接收中断)$/.test(e.message)

// A pooled connection may expire between refreshes. Retry one interrupted
// read, but never retry HTTP errors, redirects, certificate or access errors.
async function readPublic(fetch: typeof request, url: string, timeout: number, cap?: number) {
  const opts = { timeout, cap, redirects: 0 }
  try {
    return await fetch(url, opts)
  } catch (e) {
    if (!interrupted(e)) throw e
    return fetch(url, { ...opts, timeout: Math.min(timeout, 8500), headers: { Connection: 'close' } })
  }
}

function indexedIds(xml: string, account: string, now: number) {
  const $ = load(xml, { xml: true })
  const channel = $('rss > channel')
  if (
    channel.length !== 1 ||
    !channel
      .children('title')
      .first()
      .text()
      .trim()
      .toLowerCase()
      .endsWith('/ @' + account)
  )
    throw Error('公开索引与 X 账号不符')
  const ids = new Map<string, number>()
  for (const node of channel.children('item').slice(0, 160).toArray()) {
    const item = $(node)
    if (item.children('dc\\:creator').text().trim().toLowerCase() !== '@' + account) continue
    if (/^(?:Pinned:\s*)?(?:RT by|R to|RT)\s+@/i.test(item.children('title').text().trim())) continue
    const link = item.children('link').text().trim()
    const m = /^https?:\/\/([^/]+)\/([\w]{1,15})\/status\/(\d{18,19})(?:#m)?$/i.exec(link)
    if (!m || m[1].toLowerCase() !== indexHost || m[2].toLowerCase() !== account) continue
    const time = postTime(m[3])
    const stamp = Date.parse(item.children('pubDate').text().trim())
    if (!Number.isFinite(stamp) || Math.abs(stamp - time) > 2000 || time < now - maxAge || time > now + 60000)
      continue
    ids.set(m[3], time)
  }
  return [...ids].sort((a, b) => b[1] - a[1]).slice(0, 5)
}

function embeddedPost(json: string, source: Source, account: string, id: string, published: number) {
  const post = JSON.parse(json)
  const ref = status(String(post?.url || ''))
  if (
    !ref ||
    ref[1].toLowerCase() !== account ||
    ref[2] !== id ||
    typeof post.author_url !== 'string' ||
    profile(post.author_url) !== account ||
    typeof post.html !== 'string'
  )
    throw Error('X 未确认帖文作者或编号')
  const $ = load(post.html)
  $('script,style,iframe,svg,noscript,blockquote blockquote').remove()
  const quote = $('blockquote.twitter-tweet')
  const p = quote.children('p').first()
  const matches = quote
    .children('a')
    .toArray()
    .some((a) => {
      const link = status($(a).attr('href') || '')
      return link?.[1].toLowerCase() === account && link[2] === id
    })
  if (quote.length !== 1 || !matches) throw Error('X 未确认原帖链接')
  p.find('br').replaceWith('\n')
  const summary = p.text().split(/\n+/).map(clean).filter(Boolean).join('\n').slice(0, 4800)
  if (!summary) throw Error('X 未返回可展示的帖文')
  const item = originalPost(source, account, id, published, summary)
  item.reasons.unshift('公开 RSS 索引 · 正文来自 X 嵌入预览')
  return item
}

type Timeline = { items: Story[]; indexed?: boolean; partial?: boolean; cached?: boolean }
export class PublicXIndex {
  private limited = false
  constructor(private known: (id: string) => Story | undefined = () => undefined) {}

  async read(source: Source, fetch: typeof request, now: number, reason = 'X 主页无帖文'): Promise<Timeline> {
    const account = profile(source.url)
    const builtin = xIndex.get(source.id)
    if (!builtin || builtin.handle.toLowerCase() !== account || source.group !== 'twitter')
      throw Error(reason + '，手动关注的账号不会发送到公开索引')
    if (source.xIndexAt && !source.error && now >= source.xIndexAt && now - source.xIndexAt < indexTtl)
      return { items: [], cached: true }
    try {
      if (this.limited) throw Error('公开索引或 X 预览已限流，暂停本轮补查')
      const feed = await readPublic(
        fetch,
        'https://' + indexHost + '/' + builtin.handle + '/rss',
        11000,
        1200000
      )
      const ids = indexedIds(feed.data.toString('utf8'), account, now)
      if (!ids.length) throw Error('公开索引没有近 45 天可核对的原帖')
      const items: Story[] = []
      let previewError = ''
      for (const [id, published] of ids) {
        const url = 'https://x.com/' + account + '/status/' + id
        const known = this.known(hash(url))
        if (known?.source === source.id && known.url === url && known.event === 'x:' + id) {
          items.push(known)
          continue
        }
        if (this.limited) break
        const original = 'https://x.com/' + builtin.handle + '/status/' + id
        try {
          const response = await readPublic(
            fetch,
            'https://publish.x.com/oembed?omit_script=true&url=' + encodeURIComponent(original),
            6500,
            96000
          )
          items.push(embeddedPost(response.data.toString('utf8'), source, account, id, published))
        } catch (e) {
          if (/HTTP 429\b/.test(String(e))) this.limited = true
          if (e instanceof Error && /^(?:HTTP \d{3}|请求超时|数据接收中断|网络连接失败)/.test(e.message))
            previewError = ' · ' + e.message
          if (!/HTTP 404\b/.test(String(e))) break
        }
      }
      if (!items.length)
        throw Error(this.limited ? 'X 预览已限流' : 'X 未能核对公开索引中的原帖' + previewError)
      return { items, indexed: true, partial: items.length < ids.length }
    } catch (e) {
      if (/HTTP 429\b/.test(String(e))) this.limited = true
      throw Error(reason + '，' + (e instanceof Error ? e.message : '公开索引不可用'))
    }
  }
}

export async function readTimeline(
  source: Source,
  fetch: typeof request,
  now: number,
  index?: PublicXIndex
): Promise<Timeline> {
  const account = profile(source.url)
  const builtin = xIndex.get(source.id)
  let result
  try {
    result = await readPublic(fetch, 'https://x.com/' + (builtin?.handle || account), 11000)
  } catch (e) {
    // Only an exhausted transient read may use the optional public index.
    // Never disclose custom handles or recover from access, TLS or rate-limit errors here.
    if (!index || !interrupted(e) || builtin?.handle.toLowerCase() !== account || source.group !== 'twitter')
      throw e
    return index.read(source, fetch, now, 'X 主页' + e.message)
  }
  const html = result.data.toString('utf8')
  if (!/<article\b/i.test(html) && /<title>\s*X\s*<\/title>/i.test(html) && /<script\b/i.test(html)) {
    if (index) return index.read(source, fetch, now, 'X 主页需要 JavaScript')
    throw Error('X 主页需要 JavaScript，未返回公开原创帖文')
  }
  return { items: twitterPosts(html, source, now) }
}

export async function twitterFeed(source: Source, fetch: typeof request, now = Date.now()): Promise<Story[]> {
  return (await readTimeline(source, fetch, now)).items
}
