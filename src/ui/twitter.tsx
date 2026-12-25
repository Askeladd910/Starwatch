import { useState } from 'react'
import { Button, Input, Modal, Select, Switch } from './controls'
import { ArrowUpRight, AtSign, RefreshCw, UserPlus, Zap } from 'lucide-react'
import { officialX, xIndex, isExpertX, isCompanyX } from '../shared/official'
import { ago, dateKey, matches, type Source } from '../shared/model'
import { SourceIcon, useDesk } from './common'

export function AddTwitter() {
  const { run, sync, reload } = useDesk()
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  async function add() {
    if (!url.trim() || busy || sync) return
    setBusy(true)
    const ok = await run(
      () => window.tide.source('add', { group: 'twitter', url: url.trim() }),
      '已在巡星 Starwatch 关注该账号'
    )
    if (ok) {
      setOpen(false)
      setUrl('')
      await reload()
    }
    setBusy(false)
  }
  return (
    <>
      <Button variant="default" icon={<UserPlus size={16} />} disabled={!!sync} onClick={() => setOpen(true)}>
        添加关注
      </Button>
      <Modal
        open={open}

        title="关注 X 账号"
        width={440}
        okText="添加关注"
        cancelText="取消"
        onOk={() => void add()}
        onCancel={() => {
          if (!busy) setOpen(false)
        }}
        confirmLoading={busy}
        okButtonProps={{ disabled: !!sync || !url.trim() }}
        mask={{ closable: !busy }}
      >
        <div className="v-fields">
          <label>
            用户名或主页链接
            <Input
              value={url}
              maxLength={160}
              disabled={busy}
              placeholder="@用户名 或 https://x.com/用户名"
              onChange={(e) => setUrl(e.target.value)}
              onPressEnter={(e) => {
                if (!e.nativeEvent.isComposing) void add()
              }}
            />
          </label>
          <small>仅在巡星 Starwatch 订阅公开帖文，不会操作你的 X 账号。首次同步不推送旧帖。</small>
        </div>
      </Modal>
    </>
  )
}

function ReplyOptions() {
  const { data, update, now, sync, refresh } = useDesk()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const configured = data.secrets.x
  const save = async (token: string) => {
    setBusy(true)
    try {
      if (await update({}, { x: token })) {
        setOpen(false)
        setValue('')
        if (token && !sync) refresh()
      }
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="reply-options">
      <button className="link" onClick={() => setOpen(true)}>
        重要回复 · {configured ? '已接入 X API' : '公开讨论'}
      </button>
      <small>
        {data.xReport
          ? ago(data.xReport.time, now) + ' · ' + data.xReport.text
          : '公开帖只展示部分讨论，可能漏掉本人在其他帖子下的回复。'}
      </small>
      <Modal
        open={open}
        title="重要回复与公开索引"
        width={480}
        cancelText="取消"
        okText="保存并查询"
        confirmLoading={busy}
        okButtonProps={{ disabled: !value.trim() || !!sync }}
        onOk={() => void save(value)}
        onCancel={() => {
          if (!busy) {
            setValue('')
            setOpen(false)
          }
        }}
      >
        <div className="v-fields">
          <div className="split">
            <strong>内置账号使用备用索引</strong>
            <Switch
              aria-label="内置账号使用备用索引"
              checked={data.prefs.xPublicIndex}
              disabled={busy || !!sync}
              onChange={async (xPublicIndex) => {
                setBusy(true)
                try {
                  await update({ xPublicIndex })
                } finally {
                  setBusy(false)
                }
              }}
            />
          </div>
          <small>
            开关即时生效。X 主页仅返回加载页，或超时、中断重试后仍失败时，向 shitter.privacy2026.st
            查询内置账号的公开帖文编号，再从 X 读取预览。每次最多 5 条，索引缓存 40
            分钟。手动添加的账号不使用此服务。
          </small>
          <small>
            X 同步在启动时读取 Windows 手动代理设置。更改代理后，请按 Ctrl + Q 完全退出再打开巡星。
          </small>
          <p>公开讨论会随同步检查近期帖文。本人答复单独列出，其他人的有用评论附在原帖下。</p>
          <label>
            补充查询 · X API Bearer Token（可选）
            <Input
              type="password"
              autoComplete="off"
              maxLength={1035}
              value={value}
              placeholder={configured ? '令牌已加密保存，输入可更换' : '输入 X 开发者应用的令牌'}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <small>
            仅向 api.x.com 查询已启用账号本人的公开回复。首次查近 24 小时，随后随同步增量查询，通常间隔至少 30
            分钟。X 可能按用量收费，需有近期搜索权限。令牌由 Windows 加密保存。
          </small>
          {configured && (
            <Button disabled={busy || !!sync} onClick={() => void save('')}>
              移除令牌，仅同步公开讨论
            </Button>
          )}
        </div>
      </Modal>
    </div>
  )
}
export function TwitterPanel({
  sources,
  selected,
  choose
}: {
  sources: Source[]
  selected?: Source
  choose: (id: string) => void
}) {
  const { now, prefs, refresh, sync, run, go, data } = useDesk()
  const failures = sources.filter((s) => s.error)
  const handle = selected
    ? '@' + (xIndex.get(selected.id)?.handle || new URL(selected.url).pathname.split('/')[1])
    : ''
  const many = sources.length > 9
  const posts = data.entries.filter(
    (s) => sources.some((x) => x.id === s.source) && !s.readAt && !matches(s, prefs.blocked)
  )
  const unread = new Map<string, number>()
  for (const row of posts) unread.set(row.source, (unread.get(row.source) || 0) + 1)
  const priority = selected ? !!officialX(selected.id) : sources.some((s) => officialX(s.id))
  const label = (s: Source) => xIndex.get(s.id)?.name || s.name
  const success = selected ? selected.lastSuccess : Math.max(0, ...sources.map((s) => s.lastSuccess || 0))
  const reasons = [...new Set(failures.map((s) => s.error))]
  const error = selected
    ? selected.error
    : failures.length
      ? failures.length + ' 个账号同步失败 · ' + (reasons.length === 1 ? reasons[0] : '选择账号查看原因')
      : ''
  const indexed = selected ? [selected] : sources
  const viaIndex = indexed.filter((s) => s.xIndexAt && !s.error)
  const partial = viaIndex.some((s) => s.xPartial)
  const status = success ? ago(success, now) + '同步' : sync ? '正在同步' : '等待同步'
  const alerts = prefs.breaking && Object.values(prefs.channels).some(Boolean)
  const sent = data.deliveries.filter(
    (d) => d.ok && d.type === 'breaking' && !d.priority && dateKey(d.time) === dateKey(now)
  ).length
  const reminder = !alerts
    ? '重要快讯未开启'
    : !prefs.interval
      ? '当前仅手动同步'
      : priority
        ? '四个重点产品的官方 X 新帖优先，其他账号共用普通额度' + (prefs.quiet ? '，遵守免打扰时段' : '')
        : prefs.singleAlert && sent >= prefs.maxAlerts
          ? '今日普通快讯已达上限，新帖仍会同步'
          : '新帖与普通快讯共用每日 ' + prefs.maxAlerts + ' 条限额'
  return (
    <>
      <section className="twitter-panel">
        <div className="twitter-account">
          <SourceIcon id="x-profile" name="X" size={32} />
          <div className="twitter-name">
            <div className="actions">
              {many ? (
                <Select
                  value={selected?.id || ''}
                  onChange={choose}
                  showSearch
                  variant="borderless"
                  aria-label="筛选 X 账号"
                  options={[
                    { label: '全部账号', value: '' },
                    ...sources.map((s) => ({
                      label: s.name + (isCompanyX(s.id) ? ' · 官方' : isExpertX(s.id) ? ' · 核心人物' : ''),
                      value: s.id
                    }))
                  ]}
                />
              ) : (
                <strong>{selected ? label(selected) : '全部账号'}</strong>
              )}
              {selected &&
                (!many
                  ? !label(selected).toLowerCase().includes(handle.toLowerCase())
                  : !selected.name.toLowerCase().includes(handle.toLowerCase())) && <span>{handle}</span>}
            </div>
            <p role="status">
              {error ? (
                <span className="twitter-error" title={error}>
                  {error}
                  {success ? ' · 上次成功于' + ago(success, now) : ''}
                </span>
              ) : (
                <>
                  <span className={success ? 'ok-dot' : undefined} /> {status}
                  {!!viaIndex.length && (
                    <span title="备用索引只提供编号，帖文预览由 X 返回。可在重要回复中关闭。">
                      {' · '}
                      {selected ? '' : viaIndex.length + ' 个账号用'}公开索引{partial ? '（部分可读）' : ''}
                    </span>
                  )}
                </>
              )}
            </p>
          </div>
        </div>
        <div className="x-tools">
          {selected && (
            <Button
              icon={<ArrowUpRight size={14} />}
              onClick={() => void run(() => window.tide.profile(selected.id))}
            >
              查看主页
            </Button>
          )}
          <Button loading={!!sync} icon={<RefreshCw size={15} />} onClick={refresh}>
            {sync ? '正在同步' : '刷新帖文'}
          </Button>
        </div>
        {!many && sources.length > 1 && (
          <div className="x-accounts" role="group" aria-label="筛选 X 账号">
            <button aria-pressed={!selected} onClick={() => choose('')}>
              <span>全部</span>
              <small>{posts.length || '–'}</small>
            </button>
            {sources.map((s) => (
              <button
                key={s.id}
                aria-pressed={selected?.id === s.id}
                title={s.name + (officialX(s.id) ? ' · 官方账号，最高提醒优先级' : '')}
                onClick={() => choose(s.id)}
              >
                <span className="truncate">{label(s)}</span>
                {officialX(s.id) && <Zap size={13} fill="currentColor" aria-hidden="true" />}
                <small title="未读">{unread.get(s.id) || '–'}</small>
                {!!s.error && <i className="x-issue" title={s.error} />}
              </button>
            ))}
          </div>
        )}
        <ReplyOptions />
        <div className="twitter-index">
          <AtSign size={14} />
          <span>{reminder}。首次同步不提醒，公开主页可能有延迟或漏帖。</span>
          <button className="link" onClick={() => go('settings', 'notify')}>
            推送设置
          </button>
        </div>
      </section>
    </>
  )
}
