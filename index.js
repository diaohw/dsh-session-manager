/**
 * dsh-session-manager — 会话管理工作台（Host 半）
 *
 * 为「工作区 / 会话管理」页面提供同源 JSON API。读取通过 DSH 的公开服务完成；
 * 离线会话的标题改写直接追加规范的 session/title 事件；移动与删除只处理
 * 未在运行的会话，并在会话存储根目录之外的同一卷暂存区完成原子替换/回收。
 */
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'
import Schema from '@deepseek-ai/schemastery'

const MODULE = '[dsh-session-manager]'
const PREFIX = '/session-manager/api'
const MAX_BODY_BYTES = 64 * 1024
const CORDIS_EFFECT = Symbol.for('cordis.effect')

export const Config = Schema.object({
  showSidebarEntry: Schema.boolean()
    .default(true)
    .description('在左侧导航栏显示「会话管理」入口')
    .volatile(),
  showDeleteSession: Schema.boolean()
    .default(true)
    .description('在会话右键菜单中显示「删除会话」')
    .volatile(),
})

class ApiError extends Error {
  constructor(status, code, detail) {
    super(detail || code)
    this.status = status
    this.code = code
    this.detail = detail || undefined
  }
}

function fail(status, code, detail) {
  throw new ApiError(status, code, detail)
}

function safeMessage(error) {
  if (!error) return 'unknown error'
  if (typeof error === 'string') return error
  return error.message || String(error)
}

/**
 * Return the main directory of a workspace across DSH versions.
 *
 * DSH 0.4 moved the directory from the workspace record to the workspace's
 * default environment, so `workspace.path` no longer exists there. Older
 * registries (and the test doubles) still expose the path directly.
 */
function workspaceDirectory(registry, workspace) {
  if (!workspace || typeof workspace !== 'object') return undefined
  const environmentId = workspace.defaultEnvironmentId
  const environments = registry?.environments
  if (typeof environmentId === 'string' && environments) {
    if (typeof environments.mainDirectory === 'function') {
      try {
        const directory = environments.mainDirectory(environmentId)
        if (typeof directory === 'string' && directory.length > 0) return directory
      } catch { /* fall through to the other accessors */ }
    }
    if (typeof environments.get === 'function') {
      try {
        const environment = environments.get(environmentId)
        const resource = Array.isArray(environment?.resources)
          ? environment.resources.find(item => item?.kind === 'dir' && typeof item?.path === 'string' && item.path.length > 0)
          : undefined
        if (resource) return resource.path
      } catch { /* fall through to the legacy workspace path */ }
    }
  }
  if (typeof workspace.path === 'string' && workspace.path.length > 0) return workspace.path
  return undefined
}

const RENAME_RETRY_CODES = new Set(['EPERM', 'EACCES', 'EBUSY'])

function delay(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Windows can keep a directory briefly locked after a loaded session is
 * released (open log handle, antivirus scan, indexer, ...). Explorer-style
 * rename with a short exponential backoff makes the pending move succeed in
 * that common window instead of surfacing a raw EPERM as internal-error.
 */
async function renameWithRetry(from, to, attempts = 8) {
  for (let attempt = 0; ; attempt++) {
    try {
      await fsp.rename(from, to)
      return
    } catch (error) {
      if (attempt >= attempts - 1 || !error || !RENAME_RETRY_CODES.has(error.code)) throw error
      await delay(Math.min(150 * (attempt + 1), 1000))
    }
  }
}

function sendJson(res, status, value) {
  if (res.headersSent || res.writableEnded) return
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
  })
  res.end(body)
}

async function readJson(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) fail(413, 'payload-too-large')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (value === null || typeof value !== 'object' || Array.isArray(value)) fail(400, 'invalid-json')
    return value
  } catch (error) {
    if (error instanceof ApiError) throw error
    fail(400, 'invalid-json')
  }
}

function cleanDisplayText(input) {
  return String(input)
    .replace(/\u001B\][\s\S]*?(?:\u0007|\u001B\\|$)/gu, '')
    .replace(/\u001B\[[0-?]*[ -/]*[@-~]/gu, '')
    .replace(/\u001B[@-_]/gu, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/gu, '')
}

function truncateUtf8(input, maxBytes) {
  if (Buffer.byteLength(input, 'utf8') <= maxBytes) return input
  let bytes = 0
  let output = ''
  for (const char of input) {
    const size = Buffer.byteLength(char, 'utf8')
    if (bytes + size > maxBytes) break
    bytes += size
    output += char
  }
  return output
}

function normalizeTitle(raw, maxBytes) {
  const cleaned = cleanDisplayText(raw)
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF]/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
  return truncateUtf8(cleaned, maxBytes).trimEnd()
}

function requireTitle(raw, maxBytes) {
  if (typeof raw !== 'string' || raw.length > 4096) fail(400, 'invalid-title')
  const title = normalizeTitle(raw, maxBytes)
  if (!title) fail(400, 'empty-title')
  return title
}

function requireString(value, field, max = 512) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) fail(400, `invalid-${field}`)
  return value
}

function projectKey(cwd) {
  let slug = ''
  for (const ch of cwd) {
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!slug.endsWith('-')) slug += '-'
    } else if (/^[A-Za-z0-9._-]$/.test(ch) && ch !== '~') {
      slug += ch
    } else {
      slug += '~' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')
    }
  }
  slug = slug.replace(/^-+/, '').slice(0, 251)
  return `--${slug || 'root'}--`
}

function encodeSegment(raw) {
  if (raw === '.') return '~002E'
  if (raw === '..') return '~002E~002E'
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (ch === '~') out += '~007E'
    else if (/^[A-Za-z0-9._-]$/.test(ch)) out += ch
    else out += '~' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')
  }
  return out
}

function isInside(parent, child) {
  const rel = path.relative(parent, child)
  return rel === '' || (!!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel))
}

function expandHome(raw) {
  if (raw === '~') return os.homedir()
  if (raw.startsWith('~/') || raw.startsWith('~\\')) return path.join(os.homedir(), raw.slice(2))
  return raw
}

function normalizeWorkspacePath(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 2048) fail(400, 'invalid-path')
  return path.resolve(expandHome(raw.trim()))
}

function getMaxTitleBytes(ctx) {
  try {
    const value = Number(ctx.sessionTitle?.config?.maxTitleBytes)
    if (Number.isInteger(value) && value > 0) return Math.min(value, 2048)
  } catch { /* use the public default budget below */ }
  return 256
}

function sessionsRoot(ctx) {
  const root = ctx.sessionPersistence?.root
  if (typeof root !== 'string' || !root) throw new Error('session persistence root is unavailable')
  return path.resolve(root)
}

function isSessionRunning(ctx, id) {
  try {
    return ctx.agents?.get(id)?.status === 'running'
  } catch {
    return false
  }
}

function isListedSession(snapshot) {
  const header = snapshot?.header
  if (!header || header.origin === 'subagent') return false
  // Memory summarizers launch headless sessions without an agent preset. They
  // are background helpers, not user conversations, so keep them out of the
  // manager's session list and counts.
  return typeof header.agentPreset === 'string' && header.agentPreset.length > 0
}

function hasLoadedSession(ctx, id) {
  try {
    return Boolean(ctx.sessions?.get?.(id) || ctx.agents?.get?.(id))
  } catch {
    return false
  }
}

/**
 * A stopped agent stays in the in-memory session/agent stores. Its lifecycle
 * disposer is the only complete way to unload it. The API session controller
 * does not expose that disposer, so find its labelled Cordis effect among the
 * running fibers before moving or deleting the session's files.
 */
function findLifecycleDisposers(ctx, id) {
  const disposers = []
  const registry = ctx.registry ?? ctx.root?.registry
  if (!registry || typeof registry.values !== 'function') return disposers
  const label = `agentLoop.lifecycle(${id})`
  try {
    for (const runtime of registry.values()) {
      for (const fiber of runtime?.fibers ?? []) {
        for (const dispose of fiber?._disposables ?? []) {
          if (typeof dispose === 'function' && dispose[CORDIS_EFFECT]?.label === label) {
            disposers.push(dispose)
          }
        }
      }
    }
  } catch (error) {
    console.error(MODULE, 'could not inspect agent lifecycle effects:', safeMessage(error))
  }
  return disposers
}

async function releaseLoadedSession(ctx, id) {
  if (!hasLoadedSession(ctx, id)) return
  const disposers = findLifecycleDisposers(ctx, id)
  if (disposers.length === 0) fail(409, 'session-unload-unavailable')
  for (const dispose of disposers) {
    try {
      await dispose()
    } catch (error) {
      fail(409, 'session-unload-failed', safeMessage(error))
    }
  }
  if (hasLoadedSession(ctx, id)) fail(409, 'session-unload-unavailable')
}

async function getSnapshot(ctx, id) {
  let snapshot
  try {
    snapshot = await ctx.sessionPersistence.stat(id)
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'NOT_FOUND') fail(404, 'session-not-found')
    throw error
  }
  if (!snapshot) fail(404, 'session-not-found')
  return snapshot
}

function sessionLocation(ctx, snapshot) {
  const location = snapshot?.location
  if (!location || typeof location.path !== 'string') throw new Error('session log location is unavailable')
  return path.resolve(location.path)
}

const reconciliationRuns = new WeakMap()

/**
 * Repair workspace membership after an interrupted move. A session whose
 * header cwd still points at a registered workspace normally belongs to that
 * workspace, but a failed file move can leave its id out of every durable
 * sessionIds list. Re-attaching repairs that state through the workspace
 * service instead of rewriting workspace.json behind its back.
 */
function reconcileOrphanedSessions(ctx, snapshots) {
  const previous = reconciliationRuns.get(ctx)
  if (previous) return previous
  const run = (async () => {
    const registry = ctx.workspaceRegistry
    const workspaces = registry.list()
    const claimed = new Set()
    for (const workspace of workspaces) {
      for (const id of workspace.sessionIds) claimed.add(id)
    }
    const resolved = []
    for (const workspace of workspaces) {
      const directory = workspaceDirectory(registry, workspace)
      const realPath = typeof directory === 'string' ? await fsp.realpath(directory).catch(() => null) : null
      resolved.push({ workspace, realPath })
    }
    let repaired = 0
    for (const snapshot of snapshots) {
      const header = snapshot.header
      if (claimed.has(header.id) || !header.cwd) continue
      const realCwd = await fsp.realpath(header.cwd).catch(() => null)
      if (!realCwd) continue
      const target = resolved.find(item => item.realPath && item.realPath.toLowerCase() === realCwd.toLowerCase())?.workspace
      if (!target) continue
      try {
        await target.attachSession(header.id)
        claimed.add(header.id)
        repaired++
      } catch (error) {
        console.error(MODULE, 'could not restore workspace membership for', header.id, safeMessage(error))
      }
    }
    if (repaired > 0) console.log(MODULE, `restored ${repaired} orphaned session membership(s)`)
    return repaired
  })()
  const tracked = run.finally(() => {
    if (reconciliationRuns.get(ctx) === tracked) reconciliationRuns.delete(ctx)
  })
  reconciliationRuns.set(ctx, tracked)
  return tracked
}

const helperArchiveInFlight = new WeakMap()

function isBackgroundHelperHeader(header) {
  return Boolean(
    header &&
    typeof header.id === 'string' &&
    header.origin !== 'subagent' &&
    header.origin !== 'side' &&
    !(typeof header.agentPreset === 'string' && header.agentPreset.length > 0)
  )
}

/**
 * Memory summarizers launch headless sessions without an agent preset. They
 * share the session store with real conversations but never belong to a
 * workspace, so the built-in sidebar shows them in its "未分组" group.
 * Archive those helper sessions so that group disappears. Archiving only
 * hides a session from grouping surfaces (and is reversible); no log is removed.
 */
function archiveHelperSessions(ctx, snapshots) {
  return (async () => {
    const registry = ctx.workspaceRegistry
    let inFlight = helperArchiveInFlight.get(ctx)
    if (!inFlight) {
      inFlight = new Set()
      helperArchiveInFlight.set(ctx, inFlight)
    }
    const archived = new Set(registry.archivedSessionIds)
    let count = 0
    for (const snapshot of snapshots) {
      const header = snapshot?.header
      if (!isBackgroundHelperHeader(header)) continue
      if (archived.has(header.id) || inFlight.has(header.id)) continue
      inFlight.add(header.id)
      try {
        await registry.archiveSession(header.id)
        archived.add(header.id)
        count++
      } catch (error) {
        console.error(MODULE, 'could not archive helper session', header.id, safeMessage(error))
      } finally {
        inFlight.delete(header.id)
      }
    }
    if (count > 0) console.log(MODULE, `archived ${count} background helper session(s)`)
    return count
  })()
}

async function readOverview(ctx) {
  const registry = ctx.workspaceRegistry
  const allSnapshots = await ctx.sessionPersistence.list()
  await archiveHelperSessions(ctx, allSnapshots)
  // 子任务和后台记忆整理会话不属于用户会话，不列入管理工作台。
  const snapshots = allSnapshots.filter(isListedSession)
  await reconcileOrphanedSessions(ctx, snapshots)
  const workspaces = registry.list().map(workspace => ({
    id: workspace.id,
    title: workspace.title,
    path: workspaceDirectory(registry, workspace),
    createdAt: workspace.createdAt ?? null,
    updatedAt: workspace.updatedAt ?? null,
    sessionIds: [...workspace.sessionIds],
  }))
  const archived = new Set(registry.archivedSessionIds)
  const pinned = new Set(registry.pinnedSessionIds)
  const owners = new Map()
  for (const workspace of workspaces) {
    for (const id of workspace.sessionIds) {
      if (!owners.has(id)) owners.set(id, workspace.id)
    }
  }

  const ids = snapshots.map(snapshot => snapshot.header.id)
  const titles = new Map()
  if (ids.length > 0 && ctx.sessionQuery?.readTitleSnapshots) {
    try {
      const results = await ctx.sessionQuery.readTitleSnapshots(ids)
      for (const result of results) {
        if (result.status === 'fulfilled' && result.value?.title?.title) {
          titles.set(result.sessionId, result.value.title.title)
        }
      }
    } catch (error) {
      console.error(MODULE, 'title projection failed:', safeMessage(error))
    }
  }

  const sessions = await Promise.all(snapshots.map(async snapshot => {
    const header = snapshot.header
    let updatedAt = header.createdAt ?? null
    let sizeBytes = snapshot.sizeBytes ?? null
    let mtime = null
    try {
      const location = sessionLocation(ctx, snapshot)
      const stat = await fsp.stat(location)
      mtime = stat.mtimeMs
      sizeBytes = stat.size
    } catch { /* identity and title are still usable */ }
    if (mtime !== null) updatedAt = Math.round(mtime)
    return {
      id: header.id,
      title: titles.get(header.id) ?? '',
      createdAt: header.createdAt ?? null,
      updatedAt,
      cwd: header.cwd ?? null,
      workspaceId: owners.get(header.id) ?? null,
      archived: archived.has(header.id),
      pinned: pinned.has(header.id),
      running: isSessionRunning(ctx, header.id),
      eventCount: snapshot.eventCount ?? null,
      sizeBytes,
    }
  }))

  return { workspaces, sessions }
}

async function renameSession(ctx, body) {
  const id = requireString(body.sessionId, 'sessionId')
  const maxTitleBytes = getMaxTitleBytes(ctx)
  const title = requireTitle(body.title, maxTitleBytes)
  await getSnapshot(ctx, id)
  const live = ctx.sessions.get(id)
  if (live) {
    try {
      ctx.sessionTitle.rename(live, title)
      if (typeof ctx.sessionPersistence.flush === 'function') await ctx.sessionPersistence.flush()
      else if (typeof ctx.sessions.flush === 'function') await ctx.sessions.flush(live)
    } catch (error) {
      fail(409, 'session-live', safeMessage(error))
    }
    return { id, title }
  }

  let handle
  try {
    handle = await ctx.sessionPersistence.open(id, 'write')
    const read = await handle.read()
    const events = Array.isArray(read) ? read : read.events
    const nextSeq = events.length === 0 ? 0 : events[events.length - 1].seq + 1
    await handle.append([{
      type: 'session/title',
      seq: nextSeq,
      time: Date.now(),
      data: { title, messageSeqs: [], source: { kind: 'user' } },
    }])
    await handle.flush()
    return { id, title }
  } catch (error) {
    if (error instanceof ApiError) throw error
    if (isSessionRunning(ctx, id)) fail(409, 'session-live', safeMessage(error))
    throw error
  } finally {
    if (handle) {
      try { await handle.close() } catch (error) { console.error(MODULE, 'close session handle:', safeMessage(error)) }
    }
  }
}

function rewriteHeaderCwd(decoded, id, targetCwd) {
  const newline = decoded.indexOf(0x0A)
  if (newline < 0) throw new Error('session log has no header line')
  let header
  try {
    header = JSON.parse(decoded.subarray(0, newline).toString('utf8'))
  } catch {
    throw new Error('session log header is not valid JSON')
  }
  if (!header || header.type !== 'session' || header.id !== id || header.version !== 4) {
    throw new Error('unexpected session log header')
  }
  const nextHeader = { ...header, cwd: targetCwd }
  return Buffer.concat([
    Buffer.from(JSON.stringify(nextHeader), 'utf8'),
    decoded.subarray(newline),
  ])
}

const ZSTD_MAGIC = 0xFD2FB528

/**
 * Locate the complete Zstandard frames in a session log. DSH writes a
 * concatenated-frame container: the first frame is the v4 header and each
 * later frame is an independently decompressible batch of JSONL events. A
 * whole-file decompress/recompress would merge everything into one frame,
 * and the persistence reader explicitly requires the first frame to contain
 * exactly the header line.
 */
function scanZstdFrames(buffer) {
  const frames = []
  let offset = 0
  while (offset < buffer.length) {
    const start = offset
    if (buffer.length - offset < 4) throw new Error(`corrupt Zstandard session log: truncated frame header at byte ${start}`)
    if (buffer.readUInt32LE(offset) !== ZSTD_MAGIC) throw new Error(`corrupt Zstandard session log: invalid frame magic at byte ${offset}`)
    offset += 4
    if (offset === buffer.length) throw new Error(`corrupt Zstandard session log: truncated frame header at byte ${start}`)
    const descriptor = buffer.readUInt8(offset)
    offset += 1
    if ((descriptor & 0x18) !== 0) throw new Error(`corrupt Zstandard session log: reserved frame-header bit at byte ${offset - 1}`)
    const contentSizeFlag = descriptor >>> 6
    const singleSegment = (descriptor & 0x20) !== 0
    const checksum = (descriptor & 0x04) !== 0
    const dictionaryFlag = descriptor & 0x03
    const dictionaryBytes = dictionaryFlag === 3 ? 4 : dictionaryFlag
    const contentSizeBytes = contentSizeFlag === 0
      ? (singleSegment ? 1 : 0)
      : 1 << contentSizeFlag
    const remainingHeaderBytes = (singleSegment ? 0 : 1) + dictionaryBytes + contentSizeBytes
    if (buffer.length - offset < remainingHeaderBytes) throw new Error(`corrupt Zstandard session log: truncated frame header at byte ${start}`)
    offset += remainingHeaderBytes
    for (;;) {
      if (buffer.length - offset < 3) throw new Error(`corrupt Zstandard session log: truncated block header at byte ${offset}`)
      const blockHeader = buffer.readUIntLE(offset, 3)
      offset += 3
      const lastBlock = (blockHeader & 1) !== 0
      const blockType = (blockHeader >>> 1) & 0x03
      const blockSize = blockHeader >>> 3
      if (blockType === 0x03) throw new Error(`corrupt Zstandard session log: reserved block type at byte ${offset - 3}`)
      const payloadBytes = blockType === 0x01 ? 1 : blockSize
      if (buffer.length - offset < payloadBytes) throw new Error(`corrupt Zstandard session log: truncated block payload at byte ${offset}`)
      offset += payloadBytes
      if (lastBlock) break
    }
    if (checksum) {
      if (buffer.length - offset < 4) throw new Error(`corrupt Zstandard session log: truncated frame checksum at byte ${offset}`)
      offset += 4
    }
    frames.push({ start, end: offset })
  }
  return frames
}

async function rewriteStagedSession(staging, snapshot, id, targetCwd) {
  const original = sessionLocation({ sessionPersistence: {} }, snapshot)
  const file = path.join(staging, path.basename(original))
  if (file.toLowerCase().endsWith('.zstd')) {
    const bytes = await fsp.readFile(file)
    const frames = scanZstdFrames(bytes)
    if (frames.length === 0) throw new Error('session log has no Zstandard frames')
    const first = frames[0]
    const decoded = zstdDecompressSync(bytes.subarray(first.start, first.end))
    const rewritten = rewriteHeaderCwd(decoded, id, targetCwd)
    const compressed = zstdCompressSync(rewritten, { params: { [constants.ZSTD_c_checksumFlag]: 1 } })
    await fsp.writeFile(file, Buffer.concat([compressed, bytes.subarray(first.end)]))
  } else {
    const decoded = await fsp.readFile(file)
    const rewritten = rewriteHeaderCwd(decoded, id, targetCwd)
    await fsp.writeFile(file, rewritten)
  }
}

function parseSessionLogText(text) {
  const lines = text.split('\n').filter(line => line.length > 0)
  if (lines.length === 0) throw new Error('session log is empty')
  let header
  let events
  try {
    header = JSON.parse(lines[0])
    events = lines.slice(1).map(line => JSON.parse(line))
  } catch {
    throw new Error('session log is not valid JSONL')
  }
  return { header, headerLine: lines[0], events }
}

function messageContentText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const part of content) {
    if (typeof part === 'string') parts.push(part)
    else if (part && typeof part === 'object') {
      if (typeof part.text === 'string') parts.push(part.text)
      else if (part.type === 'image') parts.push('［图片］')
    }
  }
  return parts.join(' ')
}

function buildSessionTurns(events) {
  const turns = []
  let current = null
  for (const event of events) {
    if (event?.type === 'turn/start' && Number.isInteger(event.data?.turn)) {
      current = {
        turn: event.data.turn,
        prompt: '',
        messageIds: [],
        startSeq: event.seq,
        endSeq: null,
        startedAt: Number.isFinite(event.time) ? event.time : null,
        reason: null,
      }
      turns.push(current)
      continue
    }
    if (current && event?.type === 'user/message' && event.data?.source?.kind === 'user' && !current.prompt) {
      const text = cleanDisplayText(messageContentText(event.data.content)).replace(/\s+/gu, ' ').trim()
      current.prompt = truncateUtf8(text, 240) || '（仅包含图片或附件）'
      continue
    }
    if (current && event?.type === 'assistant/message') {
      const messageId = event.data?.message?.id
      if (typeof messageId === 'string' && messageId !== '' && !current.messageIds.includes(messageId)) {
        current.messageIds.push(messageId)
      }
      continue
    }
    if (current && event?.type === 'turn/end' && event.data?.turn === current.turn) {
      current.endSeq = event.seq
      current.reason = typeof event.data?.reason?.kind === 'string' ? event.data.reason.kind : null
      current = null
    }
  }
  return turns
}

function removeTurnRange(events, startSeq, endSeq) {
  const deleted = new Set()
  for (const event of events) {
    if (event.seq >= startSeq && event.seq <= endSeq) deleted.add(event.seq)
  }
  const has = value => typeof value === 'number' && !deleted.has(value)

  let kept = events.filter(event => !deleted.has(event.seq))
  for (;;) {
    const seqSet = new Set(kept.map(event => event.seq))
    let dropped = 0
    const next = []
    for (const event of kept) {
      const copy = JSON.parse(JSON.stringify(event))
      let ok = true
      if (copy.type === 'image/offload' && Array.isArray(copy.data?.targets)) {
        copy.data.targets = copy.data.targets.filter(target => has(target.seq) && seqSet.has(target.seq))
        ok = copy.data.targets.length > 0
      } else if (copy.type === 'session/title' && Array.isArray(copy.data?.messageSeqs)) {
        const originalLength = copy.data.messageSeqs.length
        copy.data.messageSeqs = copy.data.messageSeqs.filter(seq => has(seq) && seqSet.has(seq))
        ok = copy.data.messageSeqs.length > 0 || originalLength === 0
      } else if (copy.type === 'developer/message' && typeof copy.data?.headerSeq === 'number') {
        ok = has(copy.data.headerSeq) && seqSet.has(copy.data.headerSeq)
      } else if (Array.isArray(copy.sourceEventSeqs)) {
        ok = copy.sourceEventSeqs.every(seq => has(seq) && seqSet.has(seq))
      }
      if (ok) next.push(copy)
      else dropped++
    }
    kept = next
    if (dropped === 0) break
  }

  const remap = new Map()
  kept.forEach((event, index) => remap.set(event.seq, index))
  // Deleting a whole turn leaves the surviving turns' numbers non-contiguous.
  // DSH requires turn numbers to be dense and start at 1, so renumber turns in
  // the order they survive and apply that mapping to every event coordinate.
  const turnRemap = new Map()
  let nextTurn = 0
  for (const event of kept) {
    if (event?.type === 'turn/start' && Number.isInteger(event.data?.turn) && !turnRemap.has(event.data.turn)) {
      nextTurn++
      turnRemap.set(event.data.turn, nextTurn)
    }
  }
  return kept.map(event => {
    const copy = JSON.parse(JSON.stringify(event))
    const walk = value => {
      if (Array.isArray(value)) {
        for (let index = 0; index < value.length; index++) value[index] = walk(value[index])
      } else if (value && typeof value === 'object') {
        for (const key of Object.keys(value)) {
          if (/seqs?$/i.test(key)) {
            if (typeof value[key] === 'number') value[key] = remap.get(value[key])
            else if (Array.isArray(value[key])) value[key] = value[key].map(item => typeof item === 'number' ? remap.get(item) : item)
            else value[key] = walk(value[key])
          } else if (key === 'shadowedRange' && value[key] && typeof value[key] === 'object') {
            const range = value[key]
            if (typeof range.start === 'number') range.start = remap.get(range.start)
            if (typeof range.end === 'number') range.end = remap.get(range.end)
          } else {
            value[key] = walk(value[key])
          }
        }
      }
      return value
    }
    walk(copy)
    copy.seq = remap.get(event.seq)
    if (copy.data && typeof copy.data === 'object' && Number.isInteger(copy.data.turn)) {
      const mappedTurn = turnRemap.get(copy.data.turn)
      if (mappedTurn !== undefined) copy.data.turn = mappedTurn
    }
    return copy
  })
}

let sessionValidationModules

async function loadSessionValidationModules() {
  if (sessionValidationModules) return sessionValidationModules
  const roots = []
  if (process.env.DSH_INSTALL_DIR) roots.push(path.resolve(process.env.DSH_INSTALL_DIR, '..'))
  if (process.resourcesPath) roots.push(path.join(process.resourcesPath, 'app.asar', 'dsh', 'node_modules', '@deepseek-ai'))
  roots.push(path.join(path.dirname(process.execPath), 'resources', 'app.asar', 'dsh', 'node_modules', '@deepseek-ai'))
  const failures = []
  for (const root of [...new Set(roots)]) {
    try {
      const store = await import(pathToFileURL(path.join(root, 'dsh-session-store', 'lib', 'index.js')).href)
      const projections = await import(pathToFileURL(path.join(root, 'dsh-session-format-catalog', 'lib', 'types', 'message-projections.js')).href)
      const format = await import(pathToFileURL(path.join(root, 'dsh-session-format-v3-to-v4', 'lib', 'index.js')).href)
      const sessionTypes = await import(pathToFileURL(path.join(root, 'dsh-session', 'lib', 'index.js')).href)
      if (typeof store.validateSessionLog !== 'function'
        || !projections.currentSessionMessageProjections
        || typeof format.assertReleasedV4Relationships !== 'function'
        || !(sessionTypes.KNOWN_SESSION_EVENT_TYPES instanceof Set)) {
        throw new Error('validation exports are missing')
      }
      sessionValidationModules = {
        validateSessionLog: store.validateSessionLog,
        currentSessionMessageProjections: projections.currentSessionMessageProjections,
        assertReleasedV4Relationships: format.assertReleasedV4Relationships,
        knownSessionEventTypes: sessionTypes.KNOWN_SESSION_EVENT_TYPES,
      }
      return sessionValidationModules
    } catch (error) {
      failures.push(safeMessage(error))
    }
  }
  throw new Error('无法加载会话日志校验器：' + failures.join(' | '))
}

async function readSessionLogFile(file) {
  const bytes = await fsp.readFile(file)
  const zstd = file.toLowerCase().endsWith('.zstd')
  let text
  try {
    text = (zstd ? zstdDecompressSync(bytes) : bytes).toString('utf8')
  } catch (error) {
    throw new Error('会话日志无法解压：' + safeMessage(error))
  }
  return { bytes, zstd, ...parseSessionLogText(text) }
}

function serializeSessionEvents(events) {
  return events.map(event => JSON.stringify(event)).join('\n') + (events.length ? '\n' : '')
}

async function writeReplacedSessionLog(file, replacement) {
  const temp = file + '.session-manager-edit-' + randomUUID()
  const backup = file + '.session-manager-backup-' + randomUUID()
  await fsp.writeFile(temp, replacement)
  let moved = false
  try {
    await renameWithRetry(file, backup)
    moved = true
    await renameWithRetry(temp, file)
  } catch (error) {
    if (moved) {
      try { await renameWithRetry(backup, file) } catch (restoreError) { console.error(MODULE, 'could not restore session log after failed edit:', safeMessage(restoreError)) }
    }
    await fsp.rm(temp, { force: true }).catch(() => {})
    throw error
  }
  await fsp.rm(backup, { force: true, maxRetries: 3, retryDelay: 120 }).catch(error => {
    console.error(MODULE, 'session log was edited but its backup could not be removed:', safeMessage(error))
  })
}

async function listSessionTurns(ctx, body) {
  const id = requireString(body.sessionId, 'sessionId')
  await ctx.sessionPersistence.flush?.()
  const snapshot = await getSnapshot(ctx, id)
  const file = sessionLocation(ctx, snapshot)
  const log = await readSessionLogFile(file)
  return { sessionId: id, running: isSessionRunning(ctx, id), turns: buildSessionTurns(log.events), eventCount: log.events.length }
}

function findEditableMessageTarget(events, messageId) {
  const eventIndex = events.findIndex(event => event?.type === 'user/message' && event.data?.id === messageId)
  if (eventIndex < 0) fail(404, 'message-not-found')
  const event = events[eventIndex]
  if (event.data?.source?.kind !== 'user') {
    fail(409, 'message-not-editable', '只有你发送的消息可以编辑重发。')
  }
  let text = null
  if (typeof event.data.content === 'string') {
    text = event.data.content
  } else if (
    Array.isArray(event.data.content)
    && event.data.content.every(part => part && part.type === 'text' && typeof part.text === 'string')
  ) {
    text = event.data.content.map(part => part.text).join('')
  }
  if (text === null) {
    fail(409, 'message-contains-attachments', '这条消息包含图片或附件，暂不支持编辑重发。')
  }

  const turns = buildSessionTurns(events)
  let turnIndex = -1
  for (let index = 0; index < turns.length; index++) {
    const candidate = turns[index]
    const endSeq = candidate.endSeq === null ? Infinity : candidate.endSeq
    if (event.seq >= candidate.startSeq && event.seq <= endSeq) {
      turnIndex = index
      break
    }
  }
  if (turnIndex < 0) fail(409, 'message-not-in-turn', '这条消息不在可编辑的问答轮次中。')
  const range = turns[turnIndex]
  // Removing a turn removes everything from turn/start to turn/end. Refuse a
  // user message that shares its turn with an earlier prompt instead of
  // silently deleting that earlier prompt too.
  const hasEarlierUserMessage = events.some(item =>
    item?.type === 'user/message'
    && item.data?.source?.kind === 'user'
    && item.seq >= range.startSeq
    && item.seq < event.seq)
  if (hasEarlierUserMessage) {
    fail(409, 'message-not-turn-start', '这条消息和更早的提问属于同一轮，暂不支持单独编辑重发。')
  }
  return { text, range, affectedTurns: turns.length - turnIndex }
}

async function previewSessionMessageEdit(ctx, body) {
  const id = requireString(body.sessionId, 'sessionId')
  const messageId = requireString(body.messageId, 'messageId')
  await ctx.sessionPersistence.flush?.()
  const snapshot = await getSnapshot(ctx, id)
  const file = sessionLocation(ctx, snapshot)
  const log = await readSessionLogFile(file)
  const target = findEditableMessageTarget(log.events, messageId)
  return {
    sessionId: id,
    messageId,
    turn: target.range.turn,
    text: target.text,
    affectedTurns: target.affectedTurns,
    running: isSessionRunning(ctx, id),
  }
}

async function deleteSessionTurn(ctx, body) {
  const id = requireString(body.sessionId, 'sessionId')
  const messageId = body.messageId === undefined ? null : requireString(body.messageId, 'messageId')
  const turn = messageId === null ? Number(body.turn) : null
  if (messageId === null && (!Number.isInteger(turn) || turn < 1)) fail(400, 'invalid-turn')
  if (isSessionRunning(ctx, id)) fail(409, 'session-live')
  await ctx.sessionPersistence.flush?.()
  const snapshot = await getSnapshot(ctx, id)
  const file = sessionLocation(ctx, snapshot)
  const log = await readSessionLogFile(file)

  let range = null
  let editText = null
  let affectedTurns = 0
  if (messageId !== null) {
    const target = findEditableMessageTarget(log.events, messageId)
    range = target.range
    editText = target.text
    affectedTurns = target.affectedTurns
  } else {
    for (const item of buildSessionTurns(log.events)) {
      if (item.turn === turn) { range = item; break }
    }
    if (!range) fail(404, 'turn-not-found')
  }
  if (!Number.isInteger(log.events[range.startSeq]?.seq) || log.events[range.startSeq].type !== 'turn/start') {
    throw new Error('会话日志中的轮次边界与序号不一致')
  }
  // Deleting a whole turn removes only that one turn. Editing and resending
  // a user message is a branch truncation: the edited prompt becomes the new
  // tail of the conversation, so everything from its turn through the end of
  // the log (including every later turn) must be removed.
  const lastSeq = log.events.length ? log.events[log.events.length - 1].seq : range.startSeq
  const endSeq = messageId !== null || range.endSeq === null ? lastSeq : range.endSeq
  const nextEvents = removeTurnRange(log.events, range.startSeq, endSeq)
  if (nextEvents.length === log.events.length) fail(409, 'turn-delete-noop')

  const modules = await loadSessionValidationModules()
  let inheritedEventCount = 0
  try {
    const data = await ctx.sessionData.open(id, { mode: 'read' })
    if (Number.isInteger(data.inheritedEventCount)) inheritedEventCount = data.inheritedEventCount
  } catch { /* validation below will report an unusable log */ }
  try {
    modules.validateSessionLog(log.header, nextEvents, inheritedEventCount, 'detached', modules.currentSessionMessageProjections)
    modules.assertReleasedV4Relationships({
      header: log.header,
      events: nextEvents,
      inheritedEventCount,
    }, modules.knownSessionEventTypes)
  } catch (error) {
    fail(409, 'turn-delete-invalid', safeMessage(error))
  }

  let replacement
  if (log.zstd) {
    const frames = scanZstdFrames(log.bytes)
    if (frames.length === 0) throw new Error('session log has no Zstandard frames')
    const first = frames[0]
    const firstText = zstdDecompressSync(log.bytes.subarray(first.start, first.end)).toString('utf8').trimEnd()
    if (firstText !== log.headerLine) throw new Error('session log header frame does not match its header line')
    const body = Buffer.from(serializeSessionEvents(nextEvents), 'utf8')
    const compressed = zstdCompressSync(body, { params: { [constants.ZSTD_c_checksumFlag]: 1 } })
    replacement = Buffer.concat([log.bytes.subarray(0, first.end), compressed])
  } else {
    replacement = Buffer.from(log.headerLine + '\n' + serializeSessionEvents(nextEvents), 'utf8')
  }

  await releaseLoadedSession(ctx, id)
  await writeReplacedSessionLog(file, replacement)
  try { await restoreProjectionCacheForMovedSession(ctx, id) } catch (error) {
    console.error(MODULE, 'deleted a turn but could not rebuild its projection cache:', safeMessage(error))
  }
  try {
    if (typeof ctx.sessionQuery?.invalidate === 'function') await ctx.sessionQuery.invalidate(id)
  } catch { /* optional cache hint */ }
  return {
    id,
    turn: range.turn,
    ...(messageId !== null ? { messageId, text: editText, affectedTurns } : {}),
    removedEvents: log.events.length - nextEvents.length,
    eventCount: nextEvents.length,
  }
}

/**
 * Session projections such as the title are cached under a checkpoint identity
 * that includes the header cwd. Moving a session rewrites that cwd, so the old
 * checkpoint no longer applies and a cold sidebar row falls back to "未命名".
 * Rebuild the cache from the moved log and bind it to the new lifecycle. This
 * is best-effort: the session is already safely moved at this point.
 */
async function restoreProjectionCacheForMovedSession(ctx, id) {
  const sessionProjections = ctx.sessionProjections ?? ctx.get?.('sessionProjections')
  const sessionProjectionCache = ctx.sessionProjectionCache ?? ctx.get?.('sessionProjectionCache')
  const sessionData = ctx.sessionData ?? ctx.get?.('sessionData')
  if (!sessionProjections || !sessionProjectionCache || !sessionData) {
    console.error(MODULE, 'projection services are unavailable; sidebar projections may need to be rebuilt after the move')
    return false
  }
  const data = await sessionData.open(id, { mode: 'read' })
  // Fold every registered unit from the moved log so the checkpoint carries a
  // fresh title (and any other summary hints) rather than the old cwd's cache.
  sessionProjections.getProjections(data)
  const snapshot = data.getStates()
  const rows = {}
  for (const [key, meta] of Object.entries(snapshot.meta)) {
    if (meta.stateVersion === undefined) continue
    rows[key] = { ver: meta.stateVersion, seq: meta.seq, val: structuredClone(snapshot.states[key]) }
  }
  const header = data.header
  const identity = {
    formatVersion: header.version,
    createdAt: header.createdAt,
    ...(header.cwd === undefined ? {} : { cwd: header.cwd }),
    isSeeded: header.isSeeded,
    inheritedEventCount: data.inheritedEventCount,
  }
  await sessionProjectionCache.put(id, identity, rows)
  return true
}

async function detachFromAll(ctx, id) {
  const owners = []
  const all = ctx.workspaceRegistry.list()
  for (const workspace of all) {
    if (workspace.sessionIds.includes(id)) owners.push(workspace)
  }
  // `sessionIds` is a filtered projection. After the log moved or was removed,
  // a stale header cache can hide the id even though its durable record still
  // names it. detachSession is an idempotent mutation, so clear every owner.
  for (const workspace of all) {
    await workspace.detachSession(id)
  }
  return owners
}

/**
 * WorkspaceRegistry keeps its header index across calls, and has no public
 * invalidate/refresh operation. After this plugin changes the log location or
 * its header cwd, drop the affected entries so the next entity operation
 * re-indexes the fresh persistence listing instead of validating stale data.
 */
function invalidateSessionHeaderCache(registry, id) {
  let cleared = 0
  for (const key of ['headers', 'sessionPaths', 'missingSessionPaths', 'invalidSessionPaths']) {
    const index = registry?.[key]
    if (index && typeof index.delete === 'function') {
      index.delete(id)
      cleared++
    }
  }
  if (cleared === 0) {
    console.error(MODULE, 'workspace header cache fields were not recognized; refresh the app after moving/deleting a session')
  }
}

async function moveSession(ctx, body) {
  const id = requireString(body.sessionId, 'sessionId')
  const workspaceId = requireString(body.workspaceId, 'workspaceId')
  const target = ctx.workspaceRegistry.get(workspaceId)
  if (!target) fail(404, 'workspace-not-found')
  if (isSessionRunning(ctx, id)) fail(409, 'session-live')
  if (target.sessionIds.includes(id)) fail(409, 'same-workspace')

  const targetDirectory = workspaceDirectory(ctx.workspaceRegistry, target)
  if (typeof targetDirectory !== 'string' || targetDirectory.length === 0) fail(409, 'workspace-path-missing', target.id)
  let targetStat
  try {
    targetStat = await fsp.stat(targetDirectory)
  } catch {
    fail(409, 'workspace-path-missing', targetDirectory)
  }
  if (!targetStat.isDirectory()) fail(409, 'workspace-path-missing', targetDirectory)
  const targetPath = await fsp.realpath(targetDirectory)

  await ctx.sessionPersistence.flush?.()
  const snapshot = await getSnapshot(ctx, id)
  const idHeader = snapshot.header
  if (!idHeader.cwd) fail(409, 'session-without-workspace')
  if (await fsp.realpath(idHeader.cwd).catch(() => null) === targetPath) {
    fail(409, 'same-workspace')
  }

  const root = sessionsRoot(ctx)
  const oldDir = path.dirname(sessionLocation(ctx, snapshot))
  if (!isInside(root, oldDir) || path.basename(oldDir) !== encodeSegment(id)) {
    throw new Error('session log directory does not match its expected location')
  }
  const newDir = path.join(root, projectKey(targetPath), encodeSegment(id))
  let newDirExists = true
  try { await fsp.lstat(newDir); newDirExists = true } catch { newDirExists = false }
  if (newDirExists) fail(409, 'session-path-conflict')

  const scratchRoot = path.dirname(root)
  const staging = path.join(scratchRoot, `.session-manager-stage-${randomUUID()}`)
  const trash = path.join(scratchRoot, `.session-manager-trash-${randomUUID()}`)
  let copied = false
  let installed = false
  let oldMoved = false
  let membershipsChanged = false
  const oldOwners = ctx.workspaceRegistry.list().filter(workspace => workspace.sessionIds.includes(id))
  const wasArchived = ctx.workspaceRegistry.archivedSessionIds.includes(id)

  try {
    await releaseLoadedSession(ctx, id)
    await fsp.mkdir(path.dirname(staging), { recursive: true })
    await fsp.cp(oldDir, staging, { recursive: true, errorOnExist: true, force: false })
    copied = true
    await rewriteStagedSession(staging, snapshot, id, targetPath)
    await fsp.mkdir(path.dirname(newDir), { recursive: true })
    let conflict = false
    try { await fsp.lstat(newDir); conflict = true } catch { /* free */ }
    if (conflict) fail(409, 'session-path-conflict')
    await renameWithRetry(staging, newDir)
    installed = true

    try {
      await renameWithRetry(oldDir, trash)
    } catch (error) {
      if (error && RENAME_RETRY_CODES.has(error.code)) fail(409, 'session-busy', safeMessage(error))
      throw error
    }
    oldMoved = true
    invalidateSessionHeaderCache(ctx.workspaceRegistry, id)
    membershipsChanged = true
    await detachFromAll(ctx, id)
    await target.attachSession(id)
    try {
      const repopulated = await restoreProjectionCacheForMovedSession(ctx, id)
      if (!repopulated) {
        console.warn(MODULE, 'moved session but its projection cache could not be rebuilt; the sidebar title may refresh after reopening the app')
      }
    } catch (cacheError) {
      console.error(MODULE, 'moved session but could not rebuild its projection cache:', safeMessage(cacheError))
    }
  } catch (error) {
    console.error(MODULE, 'move failed; attempting rollback:', safeMessage(error))
    try { if (membershipsChanged) await detachFromAll(ctx, id) } catch (rollbackError) { console.error(MODULE, 'rollback detach:', safeMessage(rollbackError)) }
    if (installed) await fsp.rm(newDir, { recursive: true, force: true }).catch(() => {})
    if (oldMoved) await renameWithRetry(trash, oldDir).catch(async () => { await renameWithRetry(trash, trash + '-recovery').catch(() => {}) })
    // Only touch workspace membership and its header index when this attempt
    // actually got as far as changing membership. Invalidating the cache when
    // no membership changed makes a subsequent attach skip validation (the
    // old record still names the id), after which candidateMatches() prunes
    // the id and silently loses the session's previous workspace.
    if (membershipsChanged) {
      invalidateSessionHeaderCache(ctx.workspaceRegistry, id)
      for (const workspace of oldOwners) {
        try { await workspace.attachSession(id) } catch (rollbackError) { console.error(MODULE, 'rollback attach:', safeMessage(rollbackError)) }
      }
      if (wasArchived && !ctx.workspaceRegistry.archivedSessionIds.includes(id)) {
        try { await ctx.workspaceRegistry.archiveSession(id) } catch (rollbackError) { console.error(MODULE, 'rollback archive:', safeMessage(rollbackError)) }
      }
    }
    if (copied && !installed) await fsp.rm(staging, { recursive: true, force: true }).catch(() => {})
    throw error
  }

  try {
    await fsp.rm(trash, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 })
  } catch (error) {
    console.error(MODULE, 'moved session but could not clean up old copy:', safeMessage(error))
  }
  return { id, workspaceId }
}

async function deleteSession(ctx, body) {
  const id = requireString(body.sessionId, 'sessionId')
  if (isSessionRunning(ctx, id)) fail(409, 'session-live')
  await ctx.sessionPersistence.flush?.()
  const snapshot = await getSnapshot(ctx, id)
  const root = sessionsRoot(ctx)
  const oldDir = path.dirname(sessionLocation(ctx, snapshot))
  if (!isInside(root, oldDir) || path.basename(oldDir) !== encodeSegment(id)) {
    throw new Error('session log directory does not match its expected location')
  }
  const trash = path.join(path.dirname(root), `.session-manager-trash-${randomUUID()}`)
  await releaseLoadedSession(ctx, id)
  try {
    await renameWithRetry(oldDir, trash)
  } catch (error) {
    if (error && RENAME_RETRY_CODES.has(error.code)) fail(409, 'session-busy', safeMessage(error))
    throw error
  }
  try {
    await detachFromAll(ctx, id)
  } catch (error) {
    console.error(MODULE, 'session removed from disk but workspace bookkeeping failed:', safeMessage(error))
  }
  try { await ctx.workspaceRegistry.unarchiveSession(id) } catch (error) { console.error(MODULE, 'unarchive after delete:', safeMessage(error)) }
  invalidateSessionHeaderCache(ctx.workspaceRegistry, id)
  try {
    await fsp.rm(trash, { recursive: true, force: true, maxRetries: 4, retryDelay: 180 })
  } catch (error) {
    console.error(MODULE, 'deleted session could not be removed from trash:', safeMessage(error))
  }
  try {
    if (typeof ctx.emit === 'function') ctx.emit('api-session/removed', id)
  } catch { /* event is best-effort */ }
  return { id }
}

async function createWorkspace(ctx, body) {
  const raw = requireString(body.path, 'path', 2048)
  const wanted = normalizeWorkspacePath(raw)
  const root = sessionsRoot(ctx)
  if (isInside(root, wanted)) fail(400, 'path-not-allowed')

  const canonicalCheck = await fsp.realpath(wanted).catch(() => null)
  const candidates = new Set([path.normalize(wanted), wanted].map(p => p.toLowerCase()))
  if (canonicalCheck) candidates.add(canonicalCheck.toLowerCase())
  for (const workspace of ctx.workspaceRegistry.list()) {
    const directory = workspaceDirectory(ctx.workspaceRegistry, workspace)
    if (typeof directory === 'string' && candidates.has(path.normalize(directory).toLowerCase())) fail(409, 'workspace-exists', workspace.title)
  }

  let title
  if (body.title !== undefined && body.title !== null && body.title !== '') {
    title = requireTitle(body.title, 80)
  }
  if (!canonicalCheck) fail(409, 'path-not-found')
  try {
    const stat = await fsp.stat(canonicalCheck)
    if (!stat.isDirectory()) fail(409, 'path-not-directory')
  } catch (error) {
    if (error instanceof ApiError) throw error
    fail(409, 'workspace-create-failed', safeMessage(error))
  }
  const real = await fsp.realpath(wanted)
  let workspace
  try {
    workspace = await ctx.workspaceRegistry.create(real, title)
  } catch (error) {
    fail(409, 'workspace-create-failed', safeMessage(error))
  }
  if (title && workspace.title !== title) {
    try { await workspace.setTitle?.(title) } catch {}
  }
  return { id: workspace?.id ?? null }
}

async function renameWorkspace(ctx, body) {
  const id = requireString(body.workspaceId, 'workspaceId')
  const workspace = ctx.workspaceRegistry.get(id)
  if (!workspace) fail(404, 'workspace-not-found')
  const title = requireTitle(body.title, 80)
  await workspace.setTitle(title)
  return { id, title }
}

async function deleteWorkspace(ctx, body) {
  const id = requireString(body.workspaceId, 'workspaceId')
  const workspace = ctx.workspaceRegistry.get(id)
  if (!workspace) fail(404, 'workspace-not-found')
  await ctx.workspaceRegistry.delete(id)
  return { id }
}

function wrap(handler) {
  return async (req, res) => {
    try {
      const value = await handler(req, res)
      sendJson(res, 200, { ok: true, ...(value ?? {}) })
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 500
      const code = error instanceof ApiError ? error.code : 'internal-error'
      if (status >= 500) {
        console.error(MODULE, error?.stack || error)
      }
      sendJson(res, status, { ok: false, code, message: safeMessage(error), detail: error?.detail })
    }
  }
}

export default {
  name: 'dsh-session-manager',
  Config,
  inject: ['webServer', 'sessionPersistence', 'workspaceRegistry', 'sessions', 'agents', 'sessionTitle', 'sessionQuery', 'sessionData', 'sessionProjections', 'sessionProjectionCache'],
  apply(ctx) {
    let disposed = false
    const routes = [
      {
        path: `${PREFIX}/overview`,
        handler: wrap(async (req) => {
          if (req.method !== 'GET') fail(405, 'method-not-allowed')
          return readOverview(ctx)
        }),
      },
      {
        path: `${PREFIX}/session/rename`,
        handler: wrap(async req => renameSession(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/session/move`,
        handler: wrap(async req => moveSession(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/session/delete`,
        handler: wrap(async req => deleteSession(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/session/turns`,
        handler: wrap(async req => listSessionTurns(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/session/turn/delete`,
        handler: wrap(async req => deleteSessionTurn(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/session/message/edit-preview`,
        handler: wrap(async req => previewSessionMessageEdit(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/session/message/edit`,
        handler: wrap(async req => deleteSessionTurn(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/workspace/create`,
        handler: wrap(async req => createWorkspace(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/workspace/rename`,
        handler: wrap(async req => renameWorkspace(ctx, await readJson(req))),
      },
      {
        path: `${PREFIX}/workspace/delete`,
        handler: wrap(async req => deleteWorkspace(ctx, await readJson(req))),
      },
    ]
    for (const route of routes) {
      ctx.effect(() => ctx.webServer.register({ kind: 'exact', path: route.path, handler: route.handler }))
    }

    // Do not wait for the workbench to be opened: a background helper must
    // disappear as soon as it is created, and helpers left over from before
    // this plugin loaded must be swept once at startup.
    if (typeof ctx.on === 'function') {
      ctx.on('session/created', session => {
        const header = session?.header
        if (!isBackgroundHelperHeader(header)) return
        queueMicrotask(() => {
          if (disposed) return
          archiveHelperSessions(ctx, [{ header }]).catch(error => {
            console.error(MODULE, 'could not archive created helper session', header.id, safeMessage(error))
          })
        })
      })
    }
    ctx.effect(() => {
      queueMicrotask(() => {
        if (disposed) return
        Promise.resolve()
          .then(() => ctx.sessionPersistence.list())
          .then(snapshots => disposed ? 0 : archiveHelperSessions(ctx, snapshots))
          .catch(error => {
            console.error(MODULE, 'startup helper-session cleanup failed:', safeMessage(error))
          })
      })
      return () => { disposed = true }
    })
    console.error(MODULE, 'host ready at', PREFIX)
  },
}
