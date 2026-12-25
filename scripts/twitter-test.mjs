import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bundled } from './lib.mjs'

const { request, twitterPosts, twitterFeed, readTimeline, PublicXIndex } = await bundled(
  "export * from './src/domain/twitter'; export * from './src/rules/http';",
  'twitter'
)
const source = {
  id: 'x-thsottiaux',
  group: 'twitter',
  name: 'Tibo',
  url: 'https://x.com/thsottiaux',
  lang: 'en',
  enabled: true
}
const now = Date.parse('2026-12-15T03:00:00Z')
const id = '2132579380165849579'
const post = (owner, number, body, tail = '', time = '') =>
  '<article><a href="/' +
  owner +
  '">@' +
  owner +
  '</a><a href="/' +
  owner +
  '/status/' +
  number +
  '">' +
  time +
  '</a><div lang="en">' +
  body +
  '</div>' +
  tail +
  '</article>'

test('public X profile uses original author, only top-level posts, and exact post identity', () => {
  const quote = post('other', '2132540349994438860', 'Quote body')
  const entry = post(
    'thsottiaux',
    id,
    'Alpha &amp; Beta<br>Second line<script>skip me</script>',
    '<div data-slot="embedded-tweet-frame">' + quote + '</div>'
  )
  const page =
    entry +
    quote +
    entry +
    post('thsottiaux', '2132541970656772548', '@other ignored reply') +
    post('thsottiaux', '2132542840286879982', '回复内容', '<div data-testid="replyIndicator">reply</div>') +
    post(
      'thsottiaux',
      '2132557034906361913',
      'repost',
      '<span data-testid="socialContext">Tibo reposted</span>'
    ) +
    post('THSOTTIAUX', '2132540349994438860', '这是一个中文帖') +
    post('thsottiaux', '2106610099720720811', 'Ancient pinned post')
  const records = twitterPosts(page, source, now)
  assert.equal(records.length, 2)
  assert.equal(records[0].event, 'x:' + id)
  assert.equal(records[0].url, 'https://x.com/thsottiaux/status/' + id)
  assert.equal(records[0].published, Date.parse('2026-12-14T20:52:00.297Z'))
  assert.equal(records[0].sourceName, source.name)
  assert.equal(records[0].title, 'Alpha & Beta')
  assert.equal(records[0].summary, 'Alpha & Beta\nSecond line')
  assert.equal(records[1].lang, 'zh')
  assert.equal(records[1].title, records[1].summary)
  assert.equal(records[0].id, twitterPosts(entry, source, now + 50000)[0].id)
})

test('dynamic X accounts use only their own public profile and respect explicit dates', async () => {
  const profile = { ...source, id: 'x-ada', name: 'Ada', url: 'https://x.com/Ada/' }
  const created = '2026-12-14T20:40:04Z'
  const data = Buffer.from(
    post('ada', id, 'Project update', '', '<time datetime="' + created + '">2h</time>')
  )
  const [item] = await twitterFeed(
    profile,
    async (url, options) => {
      assert.equal(url, 'https://x.com/ada')
      assert.equal(options.redirects, 0)
      assert.equal(options.headers, undefined)
      return { data }
    },
    now
  )
  assert.equal(item.published, Date.parse(created))
  assert.equal(item.url, 'https://x.com/ada/status/' + id)
  assert.equal(item.source, profile.id)
  assert.ok(item.tags.includes('@ada'))
})

test('X sync fails visibly for inaccessible or stale pages and never retries after a limit', async () => {
  for (const url of [
    'https://example.org/a',
    'https://x.com/@someone',
    'https://x.com/name?key=foo',
    'https://x.com/../../a'
  ]) {
    await assert.rejects(
      twitterFeed({ ...source, url }, async () => assert.fail('unexpected request')),
      /账号/
    )
  }
  assert.throws(() => twitterPosts('<body>Sign in</body>', source, now), /X 未提供/)
  assert.throws(() => twitterPosts(post('other', id, 'someone else'), source, now), /X 未提供/)
  assert.throws(() => twitterPosts(post('thsottiaux', '2106610099720720811', 'old'), source, now), /近 45 天/)
  let count = 0
  await assert.rejects(
    twitterFeed(source, async () => {
      count++
      throw Error('HTTP 429')
    }),
    /429/
  )
  assert.equal(count, 1)
})

if (process.argv.includes('--live'))
  test('public X posts for @thsottiaux are readable', async () => {
    const { items: posts } = await readTimeline(source, request, Date.now(), new PublicXIndex())
    assert.ok(posts.length)
    assert.ok(posts.every((p) => p.url.startsWith(source.url + '/status/') && p.title && p.summary))
    assert.equal(new Set(posts.map((p) => p.event)).size, posts.length)
    console.log(
      'Public X posts',
      posts.length,
      'Latest',
      posts[0].url,
      new Date(posts[0].published).toISOString()
    )
  })

const shell =
  '<html><head><title>X</title></head><noscript>Enable JavaScript</noscript><script></script></html>'
const indexURL = 'https://shitter.privacy2026.st/thsottiaux/rss'
const rssItem = (uid = id, text = 'untrusted copy') =>
  '<item><dc:creator>@thsottiaux</dc:creator><title>' +
  text +
  '</title><link>' +
  indexURL.slice(0, -4) +
  '/status/' +
  uid +
  '#m</link><pubDate>' +
  new Date(Number(BigInt(uid) >> 22n) + 1288834974657).toUTCString() +
  '</pubDate></item>'
const rss = (items = rssItem()) =>
  '<rss xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>Tibo / @thsottiaux</title>' +
  items +
  '</channel></rss>'
const embed = (uid = id) => {
  const url = source.url + '/status/' + uid
  return {
    author_url: source.url,
    url,
    html:
      '<blockquote class="twitter-tweet"><p>Verified &amp; public<br>new line<script>ignored</script></p><a href="' +
      url +
      '?ref_src=twsrc">date</a></blockquote>'
  }
}
const response = (data) => ({
  data: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)),
  code: 200
})
test('X shell uses the built-in index for IDs only and displays verified X text and canonical time', async () => {
  const calls = []
  const fetch = async (url, opts) => {
    calls.push(url)
    assert.equal(opts.headers, undefined)
    assert.equal(opts.redirects, 0)
    if (url === source.url) return response(shell)
    if (url === indexURL)
      return response(
        rss(
          rssItem() +
            rssItem() +
            rssItem('2132541970656772548', 'R to @user: reply') +
            rssItem('2132542840286879982', 'RT by @thsottiaux: other')
        )
      )
    return response(embed())
  }
  const result = await readTimeline(source, fetch, now, new PublicXIndex())
  assert.deepEqual(calls, [
    source.url,
    indexURL,
    'https://publish.x.com/oembed?omit_script=true&url=' + encodeURIComponent(embed().url)
  ])
  assert.equal(result.indexed, true)
  assert.equal(result.partial, false)
  assert.equal(result.items.length, 1)
  const [row] = result.items
  assert.equal(row.summary, 'Verified & public\nnew line')
  assert.equal(row.published, Date.parse('2026-12-14T20:52:00.297Z'))
  assert.equal(row.id, twitterPosts(post('thsottiaux', id, 'native'), source, now)[0].id)
  const preserved = { ...row, summary: 'long original', translated: '译文' }
  const known = new PublicXIndex((key) => (key === row.id ? preserved : undefined))
  assert.deepEqual((await readTimeline(source, fetch, now, known)).items, [preserved])
  assert.equal(calls.length, 5)
  assert.ok((await readTimeline({ ...source, xIndexAt: now - 60000 }, fetch, now, known)).cached)
  assert.equal(calls.length, 6)
  const direct = await readTimeline(
    source,
    async () => response(post('thsottiaux', id, 'returned')),
    now,
    known
  )
  assert.equal(direct.items[0].summary, 'returned')
  assert.ok(!direct.indexed)
})

test('no public index for disabled fallback, custom handles, login pages, access denials or rate limits', async () => {
  for (const [account, index, page] of [
    [source, undefined, shell],
    [{ ...source, id: 'x-user', url: 'https://x.com/user' }, new PublicXIndex(), shell],
    [source, new PublicXIndex(), '<title>Login</title><script></script>'],
    [source, new PublicXIndex(), 403],
    [source, new PublicXIndex(), 429]
  ]) {
    const calls = []
    await assert.rejects(
      readTimeline(
        account,
        async (url) => {
          calls.push(url)
          if (typeof page === 'number') throw Error('HTTP ' + page)
          return response(page)
        },
        now,
        index
      )
    )
    assert.deepEqual(calls, [account.url])
  }
})

test('interrupted built-in timelines retry once and then use verified previews', async () => {
  for (const reason of ['请求超时', '数据接收中断']) {
    const calls = []
    const result = await readTimeline(
      source,
      async (url, opts) => {
        calls.push(url)
        assert.equal(opts.redirects, 0)
        if (url === source.url) throw Error(reason)
        return response(url === indexURL ? rss() : embed())
      },
      now,
      new PublicXIndex()
    )
    assert.deepEqual(calls, [
      source.url,
      source.url,
      indexURL,
      'https://publish.x.com/oembed?omit_script=true&url=' + encodeURIComponent(embed().url)
    ])
    assert.equal(result.indexed, true)
    assert.equal(result.items[0].summary, 'Verified & public\nnew line')
  }
})

test('timeout fallback respects opt-out, identity checks, access errors and cached data', async () => {
  for (const [account, index, reason, attempts] of [
    [source, undefined, '请求超时', 2],
    [{ ...source, id: 'x-user', url: 'https://x.com/user' }, new PublicXIndex(), '请求超时', 2],
    [{ ...source, url: 'https://x.com/user' }, new PublicXIndex(), '请求超时', 2],
    [source, new PublicXIndex(), '网络连接失败，请检查网络或证书', 1],
    [source, new PublicXIndex(), '重定向被拒绝', 1]
  ]) {
    const calls = []
    await assert.rejects(
      readTimeline(
        account,
        async (url) => {
          calls.push(url)
          throw Error(reason)
        },
        now,
        index
      ),
      new RegExp(reason)
    )
    assert.equal(calls.length, attempts)
    assert.ok(calls.every((url) => url.startsWith('https://x.com/')))
  }
  const fail = async (url) => {
    throw Error(url === source.url ? '请求超时' : 'HTTP 429')
  }
  const index = new PublicXIndex()
  assert.ok((await readTimeline({ ...source, xIndexAt: now - 1000 }, fail, now, index)).cached)
  await assert.rejects(readTimeline(source, fail, now, index), /主页请求超时.*429/)
  await assert.rejects(readTimeline(source, fail, now, index), /暂停本轮补查/)
})

test('X rejects unrelated feeds and inconsistent identity, dates or status links', async () => {
  await assert.rejects(
    new PublicXIndex().read(
      source,
      async (url) => {
        if (url === indexURL) return response(rss())
        throw Error('数据接收中断')
      },
      now
    ),
    /未能核对.*数据接收中断/
  )
  for (const bad of [
    rss().replace('/ @thsottiaux', '/ @other'),
    rss().replace('>@thsottiaux<', '>@other<'),
    rss().replace('privacy2026.st', 'privacy2026.st.example.org'),
    rss().replace('Dec 2026', 'Dec 2020'),
    rss(rssItem('2106610099720720811')),
    '<html>nothing</html>'
  ]) {
    let calls = 0
    await assert.rejects(
      new PublicXIndex().read(
        source,
        async () => {
          calls++
          return response(bad)
        },
        now
      )
    )
    assert.equal(calls, 1)
  }
  for (const bad of [
    { ...embed(), author_url: 'https://x.com/other' },
    { ...embed(), url: source.url + '/status/2132541970656772548' },
    { ...embed(), html: embed().html.replace('/thsottiaux/', '/other/') },
    { ...embed(), html: '<p>unconfirmed</p>' }
  ])
    await assert.rejects(
      new PublicXIndex().read(source, async (url) => response(url === indexURL ? rss() : bad), now),
      /核对/
    )
})

test('an X preview rate limit stops remaining lookups and reports partial coverage', async () => {
  const index = new PublicXIndex()
  let calls = 0
  const fetch = async (url) => {
    calls++
    if (url === indexURL)
      return response(rss(rssItem() + rssItem('2132541970656772548') + rssItem('2132542840286879982')))
    if (calls === 2) return response(embed())
    throw Error('HTTP 429')
  }
  const result = await index.read(source, fetch, now)
  assert.equal(result.partial, true)
  assert.equal(result.items.length, 1)
  await assert.rejects(index.read(source, fetch, now), /限流/)
  assert.equal(calls, 3)
})

test('one retry for interrupted X requests, with no redirect and a strict attempt limit', async () => {
  for (const reason of ['请求超时', '数据接收中断']) {
    let count = 0
    const found = await twitterFeed(
      source,
      async (url, opts) => {
        assert.equal(url, source.url)
        assert.equal(opts.redirects, 0)
        if (++count === 1) throw Error(reason)
        assert.deepEqual(opts.headers, { Connection: 'close' })
        return response(post('thsottiaux', id, 'public text'))
      },
      now
    )
    assert.equal(found.length, 1)
    assert.equal(count, 2)
    count = 0
    await assert.rejects(
      twitterFeed(source, async () => {
        count++
        throw Error(reason)
      }),
      new RegExp(reason)
    )
    assert.equal(count, 2)
  }
})
