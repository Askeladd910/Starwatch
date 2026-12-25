// Audit the bytes Git will actually store. Never echo secret values or whole lines.
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { isUtf8 } from 'node:buffer'
import {
  ensureRoot,
  requireHooks,
  checkHookContent,
  hooks,
  file,
  root,
  git,
  gitBytes,
  nul,
  shaPattern,
  ensureRegular
} from './git-local.mjs'

const approvedRoots = new Set([
  '.github/workflows/windows-portable.yml',
  '.gitattributes',
  '.gitignore',
  '.prettierrc.json',
  'package.json',
  'package-lock.json',
  'tsconfig.json',
  'Cargo.toml',
  'Cargo.lock',
  'engine/Cargo.toml',
  'src-tauri/Cargo.toml',
  'src-tauri/tauri.conf.json',
  'src-tauri/build.rs',
  'README.md',
  'LICENSE',
  'CHANGELOG.md',
  'docs/使用说明.txt',
  '版本管理.cmd'
])
// Retired paths may occur in older commits. Their contents still get the full scan.
const historicalFiles = new Set([
  'PRIVACY.md',
  '使用说明.txt',
  '版本管理教程.md',
  'electron-builder.yml',
  'scripts/shortcut.cjs',
  'src/main/local-process.ts',
  'src/main/local-worker.ts'
])
const imageIndex = 'docs/reviewed-images.json'
const paths = [
  /^scripts\/installer\/(?:Setup\.cs|Wizard\.xaml|Installer\.nsi|Check\.cs|setup\.manifest)$/,
  /^scripts\/support\/(?:database|http|cli-host)\.ts$/,
  /^engine\/(?:src|tests|examples)\/[\w-]+\.rs$/,
  /^src-tauri\/src\/[\w-]+\.rs$/,
  /^\.githooks\/(?:pre-commit|commit-msg|pre-push)$/,
  /^src\/(?:domain|ui|shared|rules)\/(?:[\w-]+\/)*[\w.-]+\.(?:ts|tsx|css)$/,
  /^src\/ui\/index\.html$/,
  /^src\/domain\/(?:github-picks|project-seed|discovery-seed|potential-seed)\.json$/,
  /^scripts\/(?:[\w-]+\/)*[\w.-]+\.(?:cjs|mjs)$/,
  /^assets\/(?:mark\.svg|starwatch\.png|orbit\.png|blue\.png|gold\.png|wave\.png|生成记录\.md|project-notes\.json|seed\.json|translation-model\/hashes\.json)$/,
  /^assets\/legal\/[\w.-]+\.txt$/,
  /^docs\/(?:[\w-]+\/)*[\w\u3400-\u9fff.-]+\.md$/,
  /^docs\/(?:reviewed-images\.json|images\/(?:overview|projects|reading|usage|typography|setup)\.png)$/
]
const confidentialName =
  /(?:^|[/.\\_-])(?:env|auth|access[._-]?tokens?|private[._-]?key|secrets?|passwords?|credentials?|cookies?|backups?|history|sessions?|profiles?|webhooks?|id_rsa|sqlite\d?|log|dump|local|appdata|tidea[iI]news)(?:$|[\\/._-])/i
const detectors = [
  ['非公开密钥', /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/],
  ['GitHub 或 GitLab 凭据', /\b(?:gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[\w]{16,}|glpat-[\w-]{14,})/i],
  [
    '模型或云服务凭据',
    /\b(?:sk-(?:proj-|admin-|ant-)?[\w-]{14,}|hf_[A-Za-z0-9]{16,}|AIza[\w-]{32,}|(?:AKIA|ASIA)[A-Z0-9]{16}|xox[baprs]-[\w-]{16,}|npm_[a-zA-Z0-9]{20,})/
  ],
  ['Server酱 SendKey', /\b(?:SCT\d{5,}[A-Za-z0-9_-]{3,}|sctp\d+t[A-Za-z0-9_-]{8,})/i],
  [
    '消息推送密钥',
    /(?:qyapi\.weixin\.qq\.com\/cgi-bin\/webhook\/send\?key=|sctapi\.ftqq\.com\/|hooks\.slack\.com\/services\/|discord(?:app)?\.com\/api\/webhooks\/)[A-Za-z0-9_/-]{5,}/i
  ],
  [
    '授权值',
    /\b(?:Bearer|Basic)\s+[A-Za-z0-9+./=_~-]{9,}|\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/i
  ],
  [
    '链接中的凭据',
    /https?:\/\/[^/:@\s"'<>]+:[^/@\s"'<>]+@|[?&](?:api_?key|key|token|access_token|refresh_token|sig|signature|x-amz-signature|password)=[A-Za-z0-9_./+%=\x7e-]{6,}/i
  ],
  [
    '疑似硬编码密钥',
    /(?:^|[^\w])(?:[\w]*[_-])?(?:api[_-]?key|apikey|_authToken|authToken|client[_-]?secret|access[_-]?token|refresh[_-]?token|password|passwd|sendkey|webhook|secret|token|private[_-]?key|authorization)["']?\s*[:=]\s*(?:["'\x60][A-Za-z0-9_.+/%@:~!#=?&*,^-]{8,}["'\x60]|[A-Za-z0-9._+/-]{12,}\s*(?:$|#))/im
  ],
  [
    '用户目录',
    /(?:[A-Za-z]:[\\/]+(?:Users|Documents and Settings)[\\/]+[^\\/\s"']+|\/(?:Users|home)\/[^/\s"']+\/)/i
  ],
  [
    '本机应用数据',
    /(?:^|[\\/])(?:\.codex-attachments|AppData[\\/]+(?:Roaming|Local)[\\/]+TideAiNews)[\\/]+/i
  ],
  [
    '私人联系信息',
    /\b[\w.%+-]+@(?:gmail\.com|qq\.com|163\.com|126\.com|outlook\.com|hotmail\.com|icloud\.com|proton\.me)\b/i
  ]
]
const maxBytes = 4 * 1024 * 1024
const seen = new Set(),
  hashByBlob = new Map(),
  results = new Set()
const fail = (s) => results.add(s)
function reason(text) {
  return detectors.find(([, pattern]) => pattern.test(text))?.[0]
}
function inspectText(text, label, name = '') {
  for (const [kind, re] of detectors) {
    // Keep upstream copyright attribution verbatim. Only this exact published notice
    // is exempt from the contact rule. Every other detector still applies.
    if (
      kind === '私人联系信息' &&
      name === 'assets/legal/onnxruntime-notices.txt' &&
      createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex') ===
        '8c06e8cff286a4a117b3b246a4c7da68428a144af757823db50e3d6520941ec6'
    )
      continue
    // GPL section 2 resembles an HTTP auth header. Match only the unmodified license.
    if (
      kind === '授权值' &&
      name === 'LICENSE' &&
      createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex') ===
        '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986'
    )
      continue
    const hit = re.exec(text)
    if (hit)
      fail(label + ' 第 ' + (1 + (text.slice(0, hit.index).match(/\n/g)?.length || 0)) + ' 行 · ' + kind)
  }
}
function approved(name, historical) {
  if (name.includes('..') || name.includes('\ufffd') || /[\x00-\x1f\x7f]/.test(name) || reason(name))
    return false
  if (historicalFiles.has(name)) return historical
  if (historical) {
    if (name.startsWith('src/main/')) name = 'src/domain/' + name.slice('src/main/'.length)
  }
  return (
    approvedRoots.has(name) ||
    (paths.some((p) => p.test(name)) &&
      (!confidentialName.test(name) ||
        ['scripts/git-local.mjs', 'src/domain/local-language.ts'].includes(name)))
  )
}
function location(label, name) {
  if (reason(name) || /[\x00-\x1f\x7f]/.test(name)) return label + ' · 路径已隐藏'
  return label + ' · ' + name.slice(0, 125)
}
function validateFile(name, mode, label, historical) {
  if (!approved(name, historical)) {
    fail(location(label, name) + ' · 未列入源码清单或文件名敏感')
    return false
  }
  if (!['100644', '100755'].includes(mode)) {
    fail(location(label, name) + ' · 不允许链接、子模块或冲突文件')
    return false
  }
  if (name.startsWith('.githooks/') && mode !== '100755') {
    fail(location(label, name) + ' · 请在 Git 中标记为可执行')
    return false
  }
  return true
}

function batch(ids) {
  const bodies = new Map()
  if (!ids.length) return bodies
  if (ids.some((i) => !shaPattern.test(i))) throw Error('Git 对象编号无效。')
  const bytes = gitBytes(['cat-file', '--batch'], ids.join('\n') + '\n')
  let cursor = 0
  for (const id of ids) {
    const end = bytes.indexOf(10, cursor)
    const [oid, type, n] = bytes.toString('ascii', cursor, end).split(' ')
    const size = Number(n)
    if (end === -1 || oid !== id || !Number.isSafeInteger(size) || size < 0 || end + size + 1 >= bytes.length)
      throw Error('Git 对象缺失或损坏。')
    bodies.set(id, { type, data: bytes.subarray(end + 1, end + size + 1) })
    cursor = end + size + 2
  }
  return bodies
}
function auditTree(entries, label, scope = 'index') {
  const local = scope === 'worktree'
  if (entries.length) {
    for (const p of [
      '.gitignore',
      'scripts/git-local.mjs',
      'scripts/privacy.mjs',
      ...hooks.map((h) => '.githooks/' + h)
    ]) {
      if (!entries.some((e) => e.name === p)) fail(label + ' · 保护文件缺失 ' + p)
    }
  }
  const images = []
  let manifest = {}
  const todo = []
  for (const e of entries) {
    if (!validateFile(e.name, e.mode, label, scope === 'history')) continue
    if (e.name.endsWith('.png')) images.push(e)
    if (local || e.name === imageIndex || !seen.has(e.name + '\0' + e.id)) todo.push(e)
  }
  const objects = local ? null : batch([...new Set(todo.map((e) => e.id))])
  for (const { name, id } of todo) {
    const at = location(label, name)
    let bytes
    if (local) {
      try {
        const full = file(name)
        ensureRegular(root, full)
        if (fs.statSync(full).size > maxBytes) {
          fail(at + ' · 文件超过 4 MiB')
          continue
        }
        bytes = fs.readFileSync(full)
      } catch {
        fail(at + ' · 无法安全读取文件')
        continue
      }
    } else {
      const obj = objects.get(id)
      if (obj?.type !== 'blob') throw Error('Git 文件类型异常。')
      bytes = obj.data
    }
    if (bytes.length > maxBytes) {
      fail(at + ' · 文件超过 4 MiB')
      continue
    }
    if (!local) seen.add(name + '\0' + id)
    if (name.endsWith('.png')) {
      hashByBlob.set(id, createHash('sha256').update(bytes).digest('hex'))
      continue
    }
    if (bytes.includes(0) || !isUtf8(bytes)) {
      fail(at + ' · 未审核的二进制内容或非 UTF-8 编码')
      continue
    }
    const body = bytes.toString('utf8')
    if (name.startsWith('.githooks/') && !checkHookContent(name.slice(10), body))
      fail(at + ' · 隐私检查钩子内容异常')
    inspectText(body, at, name)
    if (name === imageIndex) {
      try {
        manifest = JSON.parse(body)
      } catch {
        fail(at + ' · 图片清单格式有误')
      }
    }
  }
  for (const { id, name } of images) {
    const hash = hashByBlob.get(id)
    if (!hash || manifest?.[name] !== hash)
      fail(location(label, name) + ' · 图片未经确认或已更改，请先人工检查')
  }
}

function staged() {
  const entries = nul(['ls-files', '--stage', '-z']).map((s) => {
    const i = s.indexOf('\t')
    const [mode, id, stage] = s.slice(0, i).split(' ')
    if (i < 0 || stage !== '0' || !shaPattern.test(id)) throw Error('暂存区有冲突或不完整的文件，请先处理。')
    return { mode, id, name: s.slice(i + 1) }
  })
  auditTree(entries, '暂存区')
  return entries.length
}
function worktree() {
  const names = nul(['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
  const entries = names
    .filter((name) => fs.existsSync(file(name)))
    .map((name) => ({ name, id: 'local/' + name, mode: name.startsWith('.githooks/') ? '100755' : '100644' }))
  auditTree(entries, '工作目录', 'worktree')
  return entries.length
}

function identity(input, label) {
  const match = /<([^<>]+)>/.exec(input)
  if (
    !match ||
    !/^(?:tide-news@users\.invalid|(?:[0-9]+\+)?[\w-]+@users\.noreply\.github\.com)$/i.test(match[1])
  )
    fail(label + ' · 请改用本项目的占位邮箱或 GitHub 提供的 noreply 地址')
  inspectText(input, label)
}
function activeIdentity() {
  for (const who of ['AUTHOR', 'COMMITTER']) identity(git(['var', 'GIT_' + who + '_IDENT']), 'Git 提交身份')
  inspectText(git(['symbolic-ref', '--quiet', '--short', 'HEAD'], undefined, [0, 1]), '当前分支')
}
function history(push) {
  const roots = new Set()
  if (push) {
    for (const line of fs.readFileSync(0, 'utf8').split(/\r?\n/).filter(Boolean)) {
      const [src, id, dst] = line.split(' ')
      if (!shaPattern.test(id) || !dst) throw Error('无法读取要推送的引用。')
      if (/^0+$/.test(id)) continue
      if (!/^refs\/(?:heads|tags)\//.test(dst)) throw Error('只支持检查分支和版本标签。')
      inspectText(src + ' ' + dst, '待推送引用')
      roots.add(id)
    }
  } else {
    for (const ref of git(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/tags'])
      .split('\n')
      .filter(Boolean)) {
      const [oid, name] = ref.split(' ')
      inspectText(name, '本地分支或标签名')
      roots.add(oid)
    }
    const head = git(['rev-parse', '--verify', '--quiet', 'HEAD'], undefined, [0, 1])
    if (head) roots.add(head)
  }
  if (!roots.size) return 0
  if (git(['rev-parse', '--is-shallow-repository']) === 'true')
    throw Error('浅克隆缺少早期历史，无法完成历史检查。')
  // Inspect annotated tags including tagger identity and messages, not just commits.
  const commits = new Set()
  for (let oid of roots) {
    for (let depth = 0; ; depth++) {
      if (depth > 10) throw Error('标签嵌套过深。')
      const { type, data } = batch([oid]).get(oid)
      if (type === 'commit') {
        commits.add(oid)
        break
      }
      if (type !== 'tag') throw Error('仓库只接受指向提交的标签。')
      const raw = data.toString('utf8')
      const where = '标签 ' + oid.slice(0, 9)
      inspectText(raw, where)
      identity(/^tagger (.+)$/m.exec(raw)?.[1] || '', where)
      oid = /^object (\w+)/.exec(raw)?.[1] || ''
    }
  }
  const ids = git(['rev-list', '--stdin'], [...commits].join('\n') + '\n')
    .split('\n')
    .filter(Boolean)
  const metadata = batch(ids),
    trees = new Set()
  for (const id of ids) {
    const body = metadata.get(id).data.toString('utf8')
    const where = '提交 ' + id.slice(0, 9)
    inspectText(body, where)
    for (const k of ['author', 'committer'])
      identity(new RegExp('^' + k + ' (.+)$', 'm').exec(body)?.[1] || '', where)
    const tree = body.split('\n', 1)[0].split(' ')[1]
    if (!shaPattern.test(tree)) throw Error('提交内容有误。')
    if (trees.has(tree)) continue
    trees.add(tree)
    const files = nul(['ls-tree', '-r', '-z', tree]).map((x) => {
      const i = x.indexOf('\t')
      const [mode, , oid] = x.slice(0, i).split(' ')
      return { name: x.slice(i + 1), mode, id: oid }
    })
    auditTree(files, where, 'history')
  }
  return ids.length
}

try {
  ensureRoot()
  const [mode = '--all', arg] = process.argv.slice(2)
  const stats = []
  if (!['--all', '--working', '--staged', '--history', '--message', '--push'].includes(mode))
    throw Error('未知检查参数。')
  if (mode === '--message') {
    if (!arg) throw Error('缺少提交说明文件。')
    inspectText(fs.readFileSync(arg === '-' ? 0 : path.resolve(arg), 'utf8'), '提交说明')
    activeIdentity()
  } else {
    if (mode === '--all') requireHooks()
    if (['--staged', '--working', '--all'].includes(mode)) activeIdentity()
    if (['--staged', '--all'].includes(mode)) stats.push('暂存区 ' + staged() + ' 个文件')
    if (['--working', '--all'].includes(mode)) stats.push('工作目录 ' + worktree() + ' 个文件')
    if (['--history', '--all', '--push'].includes(mode))
      stats.push('历史 ' + history(mode === '--push') + ' 个提交')
  }
  if (results.size) {
    for (const s of [...results].slice(0, 16)) console.error('  ' + s)
    console.error('隐私检查拦截了 ' + results.size + ' 项。请按 docs/PRIVACY.md 处理后重试。')
    process.exitCode = 1
  } else if (stats.length) console.log('隐私检查通过 · ' + stats.join(' · '))
} catch (err) {
  const details =
    err?.code || !(err instanceof Error) ? '检查未完成，请确认 Git、Node.js 和文件权限。' : err.message
  console.error('隐私检查停止。' + details)
  process.exitCode = 1
}
