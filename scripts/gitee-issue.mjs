#!/usr/bin/env node
// Gitee issues through OpenAPI v5 — never the browser.
//
//   node scripts/gitee-issue.mjs create  --repo owner/repo --title "标题" --body "正文" [--labels bug]
//   node scripts/gitee-issue.mjs comment --repo owner/repo --number I9ABCD --body "回复"
//   node scripts/gitee-issue.mjs check   --repo owner/repo --number I9ABCD
//
// Token: $GITEE_TOKEN or `refs: GITEE_TOKEN` in ~/.dsh/.credentials.yaml.
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const API = 'https://gitee.com/api/v5'

function token() {
  const env = String(process.env.GITEE_TOKEN || '').trim()
  if (env) return env
  try {
    const p = join(homedir(), '.dsh', '.credentials.yaml')
    if (existsSync(p)) {
      const m = /^\s*GITEE_TOKEN:\s*(\S+)\s*$/m.exec(readFileSync(p, 'utf8'))
      if (m) return m[1].replace(/^["']|["']$/g, '')
    }
  } catch { /* fall through */ }
  return ''
}

function parse(argv) {
  const cmd = argv[0] || 'help'
  const opts = {}
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) continue
    const k = a.slice(2)
    const v = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'
    opts[k] = v
  }
  return { cmd, opts }
}

function splitRepo(ref) {
  const s = String(ref || '').trim().replace(/^gitee:/i, '')
  const m = /^([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)$/.exec(s)
  if (!m) throw new Error('--repo must be owner/repo')
  return { owner: m[1], name: m[2] }
}

function need(opts, name) {
  const v = String(opts[name] || '').trim()
  if (!v) throw new Error('--' + name + ' is required')
  return v
}

async function call(method, path, form) {
  const tk = token()
  if (!tk) throw new Error('no Gitee token: set GITEE_TOKEN or refs: GITEE_TOKEN in ~/.dsh/.credentials.yaml')
  const body = new URLSearchParams({ access_token: tk, ...(form || {}) })
  const res = await fetch(API + path, method === 'GET' ? undefined : { method, headers: { 'content-type': 'application/x-www-form-urlencoded' }, body })
  const text = await res.text()
  let data
  try { data = JSON.parse(text) } catch { data = null }
  if (!res.ok) throw new Error('Gitee API ' + res.status + ': ' + ((data && (data.message || data.error)) || text.slice(0, 200)))
  return data
}

const { cmd, opts } = parse(process.argv.slice(2))
if (cmd === 'help' || !['create', 'comment', 'check'].includes(cmd)) {
  console.log('usage: gitee-issue.mjs create|comment|check --repo owner/repo [--number N] [--title T] [--body B] [--labels a,b]')
  process.exit(cmd === 'help' ? 0 : 1)
}
try {
  const { owner, name } = splitRepo(need(opts, 'repo'))
  if (cmd === 'create') {
    const out = await call('POST', `/repos/${owner}/issues`, {
      repo: name, title: need(opts, 'title'), body: String(opts.body || ''), ...(opts.labels ? { labels: opts.labels } : {}),
    })
    if (!out || !(out.number || out.id)) throw new Error('Gitee returned no issue number — treat as NOT created')
    console.log(JSON.stringify({ ok: true, number: out.number, url: out.html_url || out.url, title: out.title }))
  } else if (cmd === 'comment') {
    const number = need(opts, 'number')
    const out = await call('POST', `/repos/${owner}/${name}/issues/${encodeURIComponent(number)}/comments`, { body: need(opts, 'body') })
    console.log(JSON.stringify({ ok: true, id: out && out.id, url: out && out.html_url }))
  } else {
    const number = need(opts, 'number')
    const out = await call('GET', `/repos/${owner}/${name}/issues/${encodeURIComponent(number)}`)
    console.log(JSON.stringify({ ok: Boolean(out && (out.number || out.id)), number: out && out.number, state: out && out.state, title: out && out.title, url: out && out.html_url }))
  }
} catch (err) {
  console.error(String((err && err.message) || err))
  process.exit(1)
}
