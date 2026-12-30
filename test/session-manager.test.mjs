import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import { readFileSync } from 'node:fs'
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SOURCE = path.join(HERE, '..', 'index.js')
const TMP = path.join(HERE, 'test-runtime')
await fsp.rm(TMP, { recursive: true, force: true })
await fsp.mkdir(TMP, { recursive: true })

// Load the source as an ES module while exposing the otherwise-private helpers.
const instrumented = path.join(TMP, 'instrumented-host.mjs')
await fsp.writeFile(instrumented, readFileSync(SOURCE, 'utf8') + '\nexport { projectKey, encodeSegment, scanZstdFrames, moveSession, deleteSession, createWorkspace, renameWorkspace, readOverview, removeTurnRange, findEditableMessageTarget };\n')
const mod = await import(pathToFileURL(instrumented).href)
const { projectKey, encodeSegment, scanZstdFrames } = mod

const sessionsRoot = path.join(TMP, 'sessions')
const workRoot = path.join(TMP, 'work')
const wsA = path.join(workRoot, 'alpha')
const wsB = path.join(workRoot, 'beta')
await fsp.mkdir(sessionsRoot, { recursive: true })
await fsp.mkdir(wsA, { recursive: true })
await fsp.mkdir(wsB, { recursive: true })
const canonA = await fsp.realpath(wsA)
const canonB = await fsp.realpath(wsB)

function sessionFile(id, cwd, compressed) {
  return path.join(sessionsRoot, projectKey(cwd), encodeSegment(id), compressed ? 'session.v4.jsonl.zstd' : 'session.v4.jsonl')
}

function makeLines(id, cwd, title, extraHeader = {}) {
  return [
    JSON.stringify({ type: 'session', version: 4, id, createdAt: 1700000000000, cwd, isSeeded: false, delegationDepth: 0, agentPreset: 'standard', ...extraHeader }),
    JSON.stringify({ type: 'session/title', seq: 1, time: 1700000000001, data: { title, messageSeqs: [], source: { kind: 'user' } } }),
    JSON.stringify({ type: 'user/message', seq: 2, time: 1700000000002, data: {} }),
  ].join('\n') + '\n'
}

function makeLifecycleSession(id, cwd) {
  const header = { type: 'session', version: 4, id, createdAt: 1700000000000, cwd, isSeeded: false, delegationDepth: 0, agentPreset: 'standard' }
  const events = []
  let seq = 0
  let time = 1700000000000
  const push = (type, data, extra = {}) => events.push({ type, seq: seq++, time: time++, data, ...extra })
  for (const turn of [1, 2, 3]) {
    push('turn/start', { turn })
    push('step/start', { turn, step: 1 })
    push('user/message', { content: [{ type: 'text', text: `question ${turn}` }], source: { kind: 'user' }, role: 'user', id: `user-${id}-${turn}` }, { surfaceOp: 'append' })
    push('step/end', { turn, step: 1 })
    push('turn/end', { turn, reason: { kind: 'completed' } })
  }
  return { header, events }
}

async function createSession(id, cwd, compressed, title, extraHeader = {}) {
  const file = sessionFile(id, cwd, compressed)
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const lines = makeLines(id, cwd, title, extraHeader)
  await fsp.writeFile(file, compressed ? zstdCompressSync(Buffer.from(lines, 'utf8')) : lines)
  return file
}

function decodeFile(file) {
  let bytes = readFileSync(file)
  if (file.endsWith('.zstd')) bytes = zstdDecompressSync(bytes)
  const text = bytes.toString('utf8')
  return { text, lines: text.trimEnd().split('\n') }
}

async function scanSessions() {
  const out = []
  const buckets = await fsp.readdir(sessionsRoot, { withFileTypes: true }).catch(() => [])
  for (const bucket of buckets) {
    if (!bucket.isDirectory()) continue
    const bucketDir = path.join(sessionsRoot, bucket.name)
    for (const dir of await fsp.readdir(bucketDir, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      const dirPath = path.join(bucketDir, dir.name)
      for (const f of await fsp.readdir(dirPath, { withFileTypes: true })) {
        if (!f.isFile()) continue
        const file = path.join(dirPath, f.name)
        if (!f.name.includes('session.v4.jsonl')) continue
        const { lines } = decodeFile(file)
        const header = JSON.parse(lines[0])
        const stat = await fsp.stat(file)
        out.push({ header, location: { path: file }, sizeBytes: stat.size, eventCount: lines.length - 1 })
      }
    }
  }
  return out
}

const persistence = {
  root: sessionsRoot,
  async list() { return await scanSessions() },
  async stat(id) { return (await scanSessions()).find(s => s.header.id === id) },
  async flush() {},
  async open(id, mode) {
    const snap = (await scanSessions()).find(s => s.header.id === id)
    if (!snap) throw new Error('missing ' + id)
    let { lines } = decodeFile(snap.location.path)
    let events = lines.slice(1).map(line => JSON.parse(line))
    let dirty = false
    return {
      async read() { return { events: [...events] } },
      async append(more) { events.push(...more); dirty = true },
      async flush() {
        if (!dirty) return
        const text = [JSON.stringify(snap.header), ...events.map(e => JSON.stringify(e))].join('\n') + '\n'
        await fsp.writeFile(snap.location.path, snap.location.path.endsWith('.zstd') ? zstdCompressSync(Buffer.from(text)) : text)
        dirty = false
      },
      async close() {},
    }
  },
}

class FakeWorkspace {
  constructor(registry, record) { this.registry = registry; this.record = record }
  get id() { return this.record.id }
  get defaultEnvironmentId() { return this.record.defaultEnvironmentId }
  get title() { return this.record.title }
  get createdAt() { return this.record.createdAt }
  get updatedAt() { return this.record.updatedAt }
  get sessionIds() { return this.record.sessionIds.filter(id => this.registry.sessionPaths.get(id) === this.registry.workspacePath(this.record) || this.registry.missingSessionPaths.has(id)) }
  async setTitle(title) { this.record.title = title; this.record.updatedAt = new Date().toISOString() }
  async detachSession(id) { this.record.sessionIds = this.record.sessionIds.filter(x => x !== id) }
  async attachSession(id) {
    if (!this.record.sessionIds.includes(id)) {
      const header = await this.registry.readSessionHeader(id)
      const cwd = await fsp.realpath(header.cwd)
      const directory = this.registry.workspacePath(this.record)
      if (cwd !== directory) throw new Error(`cannot attach session '${id}' to workspace '${directory}': cwd resolves to '${cwd}'`)
      this.registry.sessionPaths.set(id, cwd)
    }
    if (!this.record.sessionIds.includes(id)) this.record.sessionIds.unshift(id)
  }
}

class FakeRegistry {
  constructor() {
    this.records = new Map()
    this.order = []
    this.entities = new Map()
    this.headers = new Map()
    this.sessionPaths = new Map()
    this.missingSessionPaths = new Set()
    this.invalidSessionPaths = new Map()
    this.archivedSessionIds = []
    this.pinnedSessionIds = []
    this.environmentRecords = new Map()
    this.environments = {
      mainDirectory: (id) => {
        const record = this.environmentRecords.get(id)
        if (!record) throw new Error('missing environment ' + id)
        const resource = record.resources.find(item => item.kind === 'dir')
        if (!resource) throw new Error('environment has no directory ' + id)
        return resource.path
      },
      get: (id) => {
        const record = this.environmentRecords.get(id)
        return record ? { id, createdAt: record.createdAt, updatedAt: record.updatedAt, resources: record.resources.map(item => ({ ...item })) } : undefined
      },
    }
  }
  workspacePath(record) { return this.environments.mainDirectory(record.defaultEnvironmentId) }
  async prime() {
    this.headers.clear(); this.sessionPaths.clear(); this.missingSessionPaths.clear(); this.invalidSessionPaths.clear()
    for (const snap of await persistence.list()) {
      this.headers.set(snap.header.id, snap.header)
      try { this.sessionPaths.set(snap.header.id, await fsp.realpath(snap.header.cwd)) } catch { this.missingSessionPaths.add(snap.header.id) }
    }
  }
  async readSessionHeader(id) {
    const live = ctx.sessions.get(id)
    if (live?.header) return live.header
    if (this.headers.has(id)) return this.headers.get(id)
    await this.prime()
    if (!this.headers.has(id)) throw new Error('missing session ' + id)
    return this.headers.get(id)
  }
  makeEntity(record) { const e = new FakeWorkspace(this, record); this.entities.set(record.id, e); return e }
  list() { return this.order.map(id => this.entities.get(id)) }
  get(id) { return this.entities.get(id) }
  async create(p, title) {
    const canon = await fsp.realpath(p)
    const existing = this.list().find(w => this.workspacePath(w.record) === canon)
    if (existing) return existing
    const id = randomUUID()
    const environmentId = randomUUID()
    const now = new Date().toISOString()
    const record = { id, defaultEnvironmentId: environmentId, title: title || path.basename(canon), createdAt: now, updatedAt: now, sessionIds: [] }
    this.environmentRecords.set(environmentId, { resources: [{ kind: 'dir', path: canon }], createdAt: now, updatedAt: now })
    this.records.set(id, record); this.order.unshift(id)
    return this.makeEntity(record)
  }
  async delete(id) {
    if (!this.entities.has(id)) return false
    this.order = this.order.filter(x => x !== id)
    this.entities.delete(id)
    const record = this.records.get(id)
    this.records.delete(id)
    if (record) this.environmentRecords.delete(record.defaultEnvironmentId)
    return true
  }
  async archiveSession(id) { if (!this.archivedSessionIds.includes(id)) this.archivedSessionIds.push(id) }
  async unarchiveSession(id) { this.archivedSessionIds = this.archivedSessionIds.filter(x => x !== id) }
}

const registry = new FakeRegistry()
const routes = new Map()
const removedEvents = []
const sessionCreatedListeners = []
let liveSessions = new Map()
let runningIds = new Set()
const titleBySession = new Map()
const lifecycleDisposers = []
const CORDIS_EFFECT = Symbol.for('cordis.effect')

function addLiveSession(id, cwd) {
  liveSessions.set(id, { id, header: { cwd } })
  const dispose = async () => {
    liveSessions.delete(id)
    const index = lifecycleDisposers.indexOf(dispose)
    if (index >= 0) lifecycleDisposers.splice(index, 1)
  }
  dispose[CORDIS_EFFECT] = { label: `agentLoop.lifecycle(${id})` }
  lifecycleDisposers.push(dispose)
}

const ctx = {
  effect(fn) { const dispose = fn(); if (typeof dispose === 'function') ctx._disposers.push(dispose) },
  _disposers: [],
  webServer: { register(route) { routes.set(route.path, route.handler); return () => {} } },
  sessionPersistence: persistence,
  workspaceRegistry: registry,
  registry: { values() { return [{ fibers: [{ _disposables: lifecycleDisposers }] }] } },
  sessions: { get(id) { return liveSessions.get(id) } },
  agents: { get(id) { return liveSessions.has(id) || runningIds.has(id) ? { status: runningIds.has(id) ? 'running' : 'idle' } : undefined } },
  sessionTitle: { config: { maxTitleBytes: 256 }, rename() { throw new Error('live rename not expected in this test') } },
  sessionQuery: {
    async readTitleSnapshots(ids) {
      const result = []
      for (const id of ids) {
        const snap = (await scanSessions()).find(s => s.header.id === id)
        if (!snap) { result.push({ status: 'rejected', sessionId: id, reason: new Error('missing') }); continue }
        const { lines } = decodeFile(snap.location.path)
        const title = titleBySession.get(id) || JSON.parse(lines[1]).data.title
        result.push({ status: 'fulfilled', sessionId: id, value: { title: { title } } })
      }
      return result
    },
  },
  emit(event, id) { if (event === 'api-session/removed') removedEvents.push(id) },
  on(event, listener) {
    if (event !== 'session/created') return () => {}
    sessionCreatedListeners.push(listener)
    return () => {
      const index = sessionCreatedListeners.indexOf(listener)
      if (index >= 0) sessionCreatedListeners.splice(index, 1)
    }
  },
}
const preexistingHelperId = 'session-memory-helper-preexisting-test'
await createSession(preexistingHelperId, canonA, false, 'note taker created before plugin load', { agentPreset: undefined })
mod.default.apply(ctx)

async function api(route, body, method = route === '/overview' ? 'GET' : 'POST') {
  const handler = routes.get('/session-manager/api' + route)
  assert.ok(handler, 'missing route ' + route)
  let status = 200; let responseBody = ''
  const req = {
    method,
    async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)) },
  }
  const res = {
    headersSent: false, writableEnded: false,
    writeHead(code) { status = code }, end(value) { responseBody = value; this.writableEnded = true },
  }
  await handler(req, res)
  return { status, body: JSON.parse(responseBody) }
}
const getOverview = async () => (await api('/overview')).body

let passed = 0
function check(name, fn) { return Promise.resolve(fn()).then(() => { passed++; console.log('PASS', name) }) }
async function waitFor(predicate, message) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await predicate()) return
    await new Promise(resolve => setTimeout(resolve, 10))
  }
  assert.fail(message)
}

await check('startup archives a helper created before the plugin loaded', async () => {
  await waitFor(
    () => registry.archivedSessionIds.includes(preexistingHelperId),
    'startup sweep did not archive the pre-existing helper'
  )
})

await check('workspace projectKey matches a real session bucket', () => {
  assert.equal(projectKey('C:\\Users\\42451\\Documents\\deepseek-harness\\default-workspace'), '--C-Users-42451-Documents-deepseek-harness-default-workspace--')
})

let alphaId, betaId
await check('create workspaces through API', async () => {
  const r = await api('/workspace/create', { path: wsA, title: 'Alpha' })
  assert.equal(r.status, 200); alphaId = r.body.id; assert.ok(alphaId)
  const r2 = await api('/workspace/create', { path: wsB, title: 'Beta' })
  assert.equal(r2.status, 200); betaId = r2.body.id
  assert.equal(registry.list().length, 2)
})

await check('workspace creation requires an existing directory and never creates one', async () => {
  const missing = path.join(TMP, 'this-directory-does-not-exist')
  const n = await api('/workspace/create', { path: missing, title: 'Missing' })
  assert.equal(n.status, 409); assert.equal(n.body.code, 'path-not-found')
  await assert.rejects(fsp.stat(missing))
  const file = path.join(TMP, 'not-a-directory.txt')
  await fsp.writeFile(file, 'plain file')
  const f = await api('/workspace/create', { path: file, title: 'File' })
  assert.equal(f.status, 409); assert.equal(f.body.code, 'path-not-directory')
})

await check('overview resolves workspace paths through the default environment', async () => {
  const o = await getOverview()
  assert.equal(o.workspaces.find(w => w.id === alphaId).path, canonA)
  assert.equal(o.workspaces.find(w => w.id === betaId).path, canonB)
})

const id1 = 'session-move-zstd-test'
const id2 = 'session-move-plain-test'
const id3 = 'session-rollback-test'
const childId = 'session-subagent-child-test'
const helperId = 'session-memory-helper-test'
const ordinaryLiveId = 'session-ordinary-created-live-test'
const liveHelperId = 'session-memory-helper-created-live-test'
const file1 = await createSession(id1, canonA, true, 'zstd session')
const file2 = await createSession(id2, canonB, false, 'plain session')
await createSession(childId, canonA, false, 'child task', { parentSession: id1, origin: 'subagent', delegationDepth: 1 })
await createSession(helperId, canonA, false, 'note taker prompt', { agentPreset: undefined })
await createSession(ordinaryLiveId, canonA, false, 'ordinary live session')
await registry.prime()
await registry.get(alphaId).attachSession(id1)
await registry.get(betaId).attachSession(id2)
await registry.archiveSession(id1)
titleBySession.set(id1, 'zstd session')

await check('overview hides subagent child and memory-helper sessions', async () => {
  const all = await persistence.list()
  assert.equal(all.find(snapshot => snapshot.header.id === childId).header.origin, 'subagent')
  assert.equal(all.find(snapshot => snapshot.header.id === helperId).header.agentPreset, undefined)
  const o = await getOverview()
  assert.equal(o.sessions.some(session => session.id === childId), false)
  assert.equal(o.sessions.some(session => session.id === helperId), false)
  assert.equal(o.sessions.some(session => session.id === id1), true)
  // Headless memory-summary sessions have no agent preset and no workspace.
  // They used to clutter the sidebar's "未分组" group; archiving hides them
  // without deleting anything.
  assert.equal(registry.archivedSessionIds.includes(helperId), true)
  assert.equal(registry.archivedSessionIds.includes(childId), false)
})

await check('session/created archives only a new headless helper without waiting for overview', async () => {
  assert.ok(sessionCreatedListeners.length > 0, 'plugin did not register a session/created listener')
  await createSession(liveHelperId, canonA, false, 'note taker created live', { agentPreset: undefined })
  await registry.prime()
  const snapshots = await persistence.list()
  const ordinary = snapshots.find(snapshot => snapshot.header.id === ordinaryLiveId)
  const helper = snapshots.find(snapshot => snapshot.header.id === liveHelperId)
  const child = snapshots.find(snapshot => snapshot.header.id === childId)
  assert.ok(ordinary && helper && child)
  assert.equal(registry.archivedSessionIds.includes(liveHelperId), false)
  for (const listener of sessionCreatedListeners) {
    assert.equal(listener({ header: ordinary.header }), undefined)
    assert.equal(listener({ header: child.header }), undefined)
    // Two creation announcements racing must still archive only once.
    assert.equal(listener({ header: helper.header }), undefined)
    assert.equal(listener({ header: helper.header }), undefined)
  }
  await waitFor(
    () => registry.archivedSessionIds.includes(liveHelperId),
    'session/created did not archive the new helper'
  )
  assert.equal(registry.archivedSessionIds.includes(ordinaryLiveId), false)
  assert.equal(registry.archivedSessionIds.includes(childId), false)
})

await check('move zstd session A→B, rewrite header, preserve archive, invalidate stale cache', async () => {
  const r = await api('/session/move', { sessionId: id1, workspaceId: betaId })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const newFile = sessionFile(id1, canonB, true)
  assert.equal(path.dirname(path.dirname(newFile)).toLowerCase(), path.join(sessionsRoot, projectKey(canonB)).toLowerCase())
  await assert.rejects(fsp.stat(file1))
  const decoded = decodeFile(newFile)
  assert.equal(JSON.parse(decoded.lines[0]).cwd, canonB)
  assert.equal(decoded.lines.length, 3)
  assert.equal(decoded.lines[2].includes('user/message'), true)
  assert.equal(registry.get(alphaId).sessionIds.includes(id1), false)
  assert.equal(registry.get(betaId).sessionIds.includes(id1), true)
  assert.equal(registry.archivedSessionIds.includes(id1), true)
  const o = await getOverview()
  assert.equal(o.sessions.find(s => s.id === id1).workspaceId, betaId)
  assert.equal(o.sessions.find(s => s.id === id1).archived, true)
})

await check('move uncompressed session B→A and reject stale same-workspace move', async () => {
  const r = await api('/session/move', { sessionId: id2, workspaceId: alphaId })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(decodeFile(sessionFile(id2, canonA, false)).lines[0].includes(JSON.stringify(canonA).slice(1, -1)), true)
  assert.equal(registry.get(betaId).sessionIds.includes(id2), false)
  assert.equal(registry.get(alphaId).sessionIds.includes(id2), true)
  const again = await api('/session/move', { sessionId: id2, workspaceId: alphaId })
  assert.equal(again.status, 409); assert.equal(again.body.code, 'same-workspace')
})

await check('cold rename appends a canonical session/title event', async () => {
  const r = await api('/session/rename', { sessionId: id2, title: '  新标题  ' })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const decoded = decodeFile(sessionFile(id2, canonA, false))
  const last = JSON.parse(decoded.lines.at(-1))
  assert.equal(last.type, 'session/title'); assert.equal(last.data.title, '新标题')
  assert.equal(last.seq, 3); assert.deepEqual(last.data.source, { kind: 'user' })
  titleBySession.set(id2, '新标题')
  const o = await getOverview()
  assert.equal(o.sessions.find(s => s.id === id2).title, '新标题')
})

await check('running session rejects move and delete; loaded idle session may move', async () => {
  addLiveSession(id2, canonA)
  runningIds = new Set([id2])
  const m = await api('/session/move', { sessionId: id2, workspaceId: betaId })
  assert.equal(m.status, 409); assert.equal(m.body.code, 'session-live')
  const d = await api('/session/delete', { sessionId: id2 })
  assert.equal(d.status, 409); assert.equal(d.body.code, 'session-live')
  runningIds = new Set()
  assert.equal((await getOverview()).sessions.find(s => s.id === id2).running, false)
  const allowed = await api('/session/move', { sessionId: id2, workspaceId: betaId })
  assert.equal(allowed.status, 200, JSON.stringify(allowed.body))
  assert.equal(registry.get(alphaId).sessionIds.includes(id2), false)
  assert.equal(registry.get(betaId).sessionIds.includes(id2), true)
  const back = await api('/session/move', { sessionId: id2, workspaceId: alphaId })
  assert.equal(back.status, 200, JSON.stringify(back.body))
  assert.equal(registry.get(alphaId).sessionIds.includes(id2), true)
  assert.equal(registry.get(betaId).sessionIds.includes(id2), false)
  assert.equal(liveSessions.has(id2), false)
  assert.equal(lifecycleDisposers.length, 0)
})

await check('move rejects a target workspace whose directory is missing', async () => {
  const wsC = path.join(workRoot, 'gamma')
  await fsp.mkdir(wsC, { recursive: true })
  const created = await registry.create(wsC, 'Gamma')
  await fsp.rmdir(wsC)
  try {
    const r = await api('/session/move', { sessionId: id2, workspaceId: created.id })
    assert.equal(r.status, 409)
    assert.equal(r.body.code, 'workspace-path-missing')
  } finally {
    await registry.delete(created.id)
  }
})

await check('delete removes log, attachment, archive entry, and emits removal', async () => {
  const r = await api('/session/delete', { sessionId: id1 })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  await assert.rejects(fsp.stat(sessionFile(id1, canonB, true)))
  assert.equal(registry.get(betaId).sessionIds.includes(id1), false)
  assert.equal(registry.archivedSessionIds.includes(id1), false)
  const o = await getOverview()
  assert.equal(o.sessions.some(s => s.id === id1), false)
  assert.ok(removedEvents.includes(id1))
})

await check('failed move rolls back file, cwd, and old workspace membership', async () => {
  const file3 = await createSession(id3, canonA, true, 'rollback session')
  await registry.prime()
  await registry.get(alphaId).attachSession(id3)
  const target = registry.get(betaId)
  const original = target.attachSession
  target.attachSession = async () => { throw new Error('injected attach failure') }
  const r = await api('/session/move', { sessionId: id3, workspaceId: betaId })
  target.attachSession = original
  assert.equal(r.status, 500)
  assert.equal(JSON.parse(decodeFile(file3).lines[0]).cwd, canonA)
  await assert.rejects(fsp.stat(sessionFile(id3, canonB, true)))
  assert.equal(registry.get(alphaId).sessionIds.includes(id3), true)
  assert.equal(registry.get(betaId).sessionIds.includes(id3), false)
  const o = await getOverview()
  assert.equal(o.sessions.find(s => s.id === id3).workspaceId, alphaId)
})

await check('zstd move preserves the DSH header-frame/event-frame layout', async () => {
  const id = 'session-multiframe-zstd-test'
  const file = sessionFile(id, canonA, true)
  const lines = makeLines(id, canonA, 'multi frame session').trimEnd().split('\n').map(line => JSON.parse(line))
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const original = Buffer.concat([
    zstdCompressSync(Buffer.from(JSON.stringify(lines[0]) + '\n')),
    ...lines.slice(1).map(line => zstdCompressSync(Buffer.from(JSON.stringify(line) + '\n'))),
  ])
  await fsp.writeFile(file, original)
  await registry.prime()
  await registry.get(alphaId).attachSession(id)
  const before = scanZstdFrames(original)
  assert.equal(before.length, 3)
  const r = await api('/session/move', { sessionId: id, workspaceId: betaId })
  assert.equal(r.status, 200, JSON.stringify(r.body))
  const moved = await fsp.readFile(sessionFile(id, canonB, true))
  const after = scanZstdFrames(moved)
  assert.equal(after.length, before.length)
  const headerFrame = zstdDecompressSync(moved.subarray(after[0].start, after[0].end)).toString('utf8')
  assert.equal(headerFrame.trimEnd().split('\n').length, 1, 'the first frame must contain only the header line')
  assert.equal(JSON.parse(headerFrame).cwd, canonB)
  for (let i = 1; i < before.length; i++) {
    assert.equal(moved.subarray(after[i].start, after[i].end).equals(original.subarray(before[i].start, before[i].end)), true)
  }
  await api('/session/delete', { sessionId: id })
})

await check('transient Windows rename lock is retried instead of failing the move', async () => {
  const id = 'session-rename-retry-test'
  const file = sessionFile(id, canonA, true)
  await createSession(id, canonA, true, 'retry session')
  await registry.prime()
  await registry.get(alphaId).attachSession(id)
  const realRename = fsp.rename
  let failures = 2
  fsp.rename = async (from, to) => {
    if (failures > 0 && path.dirname(file) === from && to.includes('.session-manager-trash-')) {
      failures--
      const error = new Error('simulated transient locking violation')
      error.code = 'EPERM'
      throw error
    }
    return realRename(from, to)
  }
  let r
  try { r = await api('/session/move', { sessionId: id, workspaceId: betaId }) } finally { fsp.rename = realRename }
  assert.equal(r.status, 200, JSON.stringify(r.body))
  assert.equal(failures, 0)
  assert.equal(registry.get(betaId).sessionIds.includes(id), true)
  await api('/session/delete', { sessionId: id })
})

await check('failure before detach keeps the previous workspace membership', async () => {
  const id = 'session-pre-detach-rollback-test'
  await createSession(id, canonA, true, 'pre detach rollback session')
  await registry.prime()
  await registry.get(alphaId).attachSession(id)
  const realRename = fsp.rename
  let injected = false
  fsp.rename = async (from, to) => {
    if (!injected && from.includes('.session-manager-stage-') && to === path.dirname(sessionFile(id, canonB, true))) {
      injected = true
      const error = new Error('simulated install failure')
      error.code = 'EIO'
      throw error
    }
    return realRename(from, to)
  }
  let r
  try { r = await api('/session/move', { sessionId: id, workspaceId: betaId }) } finally { fsp.rename = realRename }
  assert.equal(injected, true)
  assert.equal(r.status, 500)
  assert.equal(JSON.parse(decodeFile(sessionFile(id, canonA, true)).lines[0]).cwd, canonA)
  assert.equal(registry.get(alphaId).sessionIds.includes(id), true)
  assert.equal(registry.get(betaId).sessionIds.includes(id), false)
  const o = await getOverview()
  assert.equal(o.sessions.find(s => s.id === id).workspaceId, alphaId)
})

await check('overview reconciles an orphaned session back to the workspace matching its cwd', async () => {
  const id = 'session-orphan-reconcile-test'
  await createSession(id, canonA, false, 'orphan session')
  await registry.prime()
  assert.equal(registry.get(alphaId).sessionIds.includes(id), false)
  const o = await getOverview()
  assert.equal(o.sessions.find(s => s.id === id).workspaceId, alphaId)
  assert.equal(registry.get(alphaId).sessionIds.includes(id), true)
  await api('/session/delete', { sessionId: id })
})

await check('removeTurnRange renumbers surviving turns and every turn coordinate', () => {
  const { events } = makeLifecycleSession('session-pure', canonA)
  const starts = events.filter(e => e.type === 'turn/start').map(e => e.seq)
  const endSeq = events.find(e => e.type === 'turn/end' && e.data.turn === 2).seq
  const next = mod.removeTurnRange(events, starts[1], endSeq)
  assert.deepEqual(next.map(e => e.seq), next.map((_, i) => i))
  assert.deepEqual(next.filter(e => e.type === 'turn/start').map(e => e.data.turn), [1, 2])
  assert.deepEqual(next.filter(e => e.type === 'turn/end').map(e => e.data.turn), [1, 2])
  assert.deepEqual(next.filter(e => e.type === 'step/start').map(e => e.data.turn), [1, 2])
  assert.deepEqual(next.filter(e => e.type === 'step/end').map(e => e.data.turn), [1, 2])
  assert.deepEqual(next.filter(e => e.type === 'user/message').map(e => e.data.content[0].text), ['question 1', 'question 3'])
})

await check('findEditableMessageTarget returns the complete original text and rejects unsupported messages', () => {
  const id = 'session-edit-target'
  const { events } = makeLifecycleSession(id, canonA)
  const target = mod.findEditableMessageTarget(events, `user-${id}-2`)
  assert.equal(target.text, 'question 2')
  assert.equal(target.range.turn, 2)
  assert.equal(target.affectedTurns, 2)

  const multiBlock = structuredClone(events)
  multiBlock.find(e => e.type === 'user/message' && e.data.id === `user-${id}-2`).data.content = [
    { type: 'text', text: 'first line\n' },
    { type: 'text', text: 'second line' },
  ]
  assert.equal(mod.findEditableMessageTarget(multiBlock, `user-${id}-2`).text, 'first line\nsecond line')

  const attachment = structuredClone(events)
  attachment.find(e => e.type === 'user/message' && e.data.id === `user-${id}-2`).data.content = [
    { type: 'text', text: 'look' },
    { type: 'image', data: {} },
  ]
  assert.throws(
    () => mod.findEditableMessageTarget(attachment, `user-${id}-2`),
    err => err.status === 409 && err.code === 'message-contains-attachments',
  )

  const assistantSourced = structuredClone(events)
  assistantSourced.find(e => e.type === 'user/message' && e.data.id === `user-${id}-2`).data.source = { kind: 'assistant' }
  assert.throws(
    () => mod.findEditableMessageTarget(assistantSourced, `user-${id}-2`),
    err => err.status === 409 && err.code === 'message-not-editable',
  )
  assert.throws(
    () => mod.findEditableMessageTarget(events, 'missing-message'),
    err => err.status === 404 && err.code === 'message-not-found',
  )

  const duplicatePrompt = structuredClone(events)
  const secondPrompt = duplicatePrompt.find(e => e.type === 'user/message' && e.data.id === `user-${id}-2`)
  const originalSeq = secondPrompt.seq
  const earlierPrompt = structuredClone(secondPrompt)
  earlierPrompt.data.id = 'earlier-prompt-in-same-turn'
  earlierPrompt.seq = originalSeq - 0.5
  earlierPrompt.data.content = [{ type: 'text', text: 'earlier prompt typed as another user message' }]
  secondPrompt.seq = originalSeq + 0.5
  duplicatePrompt.splice(duplicatePrompt.indexOf(secondPrompt), 0, earlierPrompt)
  assert.throws(
    () => mod.findEditableMessageTarget(duplicatePrompt, `user-${id}-2`),
    err => err.status === 409 && err.code === 'message-not-turn-start',
  )
})

await check('message edit preview returns full prompt, affected turns, and live-session state', async () => {
  const id = 'session-message-edit-preview-test'
  const file = sessionFile(id, canonA, false)
  const { header, events } = makeLifecycleSession(id, canonA)
  await fsp.mkdir(path.dirname(file), { recursive: true })
  await fsp.writeFile(file, [JSON.stringify(header), ...events.map(e => JSON.stringify(e))].join('\n') + '\n')
  await registry.prime()
  await registry.get(alphaId).attachSession(id)
  const messageId = `user-${id}-2`
  const preview = await api('/session/message/edit-preview', { sessionId: id, messageId })
  assert.equal(preview.status, 200, JSON.stringify(preview.body))
  assert.equal(preview.body.ok, true)
  assert.equal(preview.body.sessionId, id)
  assert.equal(preview.body.messageId, messageId)
  assert.equal(preview.body.turn, 2)
  assert.equal(preview.body.text, 'question 2')
  assert.equal(preview.body.affectedTurns, 2)
  assert.equal(preview.body.running, false)

  runningIds = new Set([id])
  try {
    const livePreview = await api('/session/message/edit-preview', { sessionId: id, messageId })
    assert.equal(livePreview.status, 200, JSON.stringify(livePreview.body))
    assert.equal(livePreview.body.running, true)
    const blocked = await api('/session/message/edit', { sessionId: id, messageId })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.body.code, 'session-live')
  } finally {
    runningIds = new Set()
  }
  await api('/session/delete', { sessionId: id })
})

await check('edit-resend actions register on user messages and pending input without debug code', () => {
  const root = path.join(HERE, '..')
  const client = readFileSync(path.join(root, 'client.js'), 'utf8')
  assert.doesNotThrow(() => new Function(client))
  assert.match(client, /name:\s*'conversation\.chat\.user-actions'[\s\S]{0,120}?id:\s*'session-manager\.edit-resend'/)
  assert.match(client, /name:\s*'conversation\.input\.dock'[\s\S]{0,120}?id:\s*'session-manager\.edit-resend-queue'/)
  assert.match(client, /conversation\.updateQueue\(itemId,\s*\{\s*kind:\s*'remove'\s*\}\)/)
  assert.match(client, /input\.setDraft\(text\)/)
  assert.match(client, /moduleObject\.exports\.inject = \[[^\]]*'conversation'[^\]]*\]/)
  assert.match(client, /'aria-label': '编辑重发这条消息',\s*title: '编辑'/)
  assert.doesNotMatch(client, /h\('span', null, (?:busy[^\n]*?)?'编辑重发'\)/)
  assert.doesNotMatch(client, /会话管理调试已加载|会话管理·调试/)
})

const lifecycleValidatorAvailable = Boolean(process.versions.electron)
if (lifecycleValidatorAvailable) {
  await check('delete turn route writes a log accepted by the installed DSH format validator', async () => {
    const id = 'session-turn-delete-route-test'
    const file = sessionFile(id, canonA, false)
    const { header, events } = makeLifecycleSession(id, canonA)
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, [JSON.stringify(header), ...events.map(e => JSON.stringify(e))].join('\n') + '\n')
    await registry.prime()
    await registry.get(alphaId).attachSession(id)
    const r = await api('/session/turn/delete', { sessionId: id, turn: 2 })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    const after = decodeFile(file).lines.slice(1).map(line => JSON.parse(line))
    assert.deepEqual(after.filter(e => e.type === 'turn/start').map(e => e.data.turn), [1, 2])
    assert.deepEqual(after.filter(e => e.type === 'turn/end').map(e => e.data.turn), [1, 2])
    assert.deepEqual(after.filter(e => e.type === 'user/message').map(e => e.data.content[0].text), ['question 1', 'question 3'])
    for (const [index, event] of after.entries()) assert.equal(event.seq, index)
    await api('/session/delete', { sessionId: id })
  })

  await check('message edit route truncates the branch, returns the original prompt, and writes a validator-accepted log', async () => {
    const id = 'session-message-edit-route-test'
    const file = sessionFile(id, canonA, false)
    const { header, events } = makeLifecycleSession(id, canonA)
    await fsp.mkdir(path.dirname(file), { recursive: true })
    await fsp.writeFile(file, [JSON.stringify(header), ...events.map(e => JSON.stringify(e))].join('\n') + '\n')
    await registry.prime()
    await registry.get(alphaId).attachSession(id)
    const r = await api('/session/message/edit', { sessionId: id, messageId: `user-${id}-2` })
    assert.equal(r.status, 200, JSON.stringify(r.body))
    assert.equal(r.body.turn, 2)
    assert.equal(r.body.text, 'question 2')
    assert.equal(r.body.affectedTurns, 2)
    assert.equal(r.body.messageId, `user-${id}-2`)
    const after = decodeFile(file).lines.slice(1).map(line => JSON.parse(line))
    assert.deepEqual(after.filter(e => e.type === 'turn/start').map(e => e.data.turn), [1])
    assert.deepEqual(after.filter(e => e.type === 'turn/end').map(e => e.data.turn), [1])
    assert.deepEqual(after.filter(e => e.type === 'user/message').map(e => e.data.content[0].text), ['question 1'])
    for (const [index, event] of after.entries()) assert.equal(event.seq, index)
    await api('/session/delete', { sessionId: id })
  })
} else {
  console.log('SKIP delete turn route check requires the installed DSH validator (run under Electron Node)')
}

await check('workspace rename and unregister-only delete', async () => {
  const r = await api('/workspace/rename', { workspaceId: betaId, title: 'Beta 2' })
  assert.equal(r.status, 200); assert.equal(registry.get(betaId).title, 'Beta 2')
  const d = await api('/workspace/delete', { workspaceId: betaId })
  assert.equal(d.status, 200); assert.equal(registry.get(betaId), undefined)
  assert.ok((await fsp.stat(wsB)).isDirectory())
  const o = await getOverview(); assert.equal(o.workspaces.some(w => w.id === betaId), false)
})

await check('settings form is registered under the scoped package name and its config namespace', () => {
  const root = path.join(HERE, '..')
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  const client = readFileSync(path.join(root, 'client.js'), 'utf8')
  const slotKey = client.match(/name:\s*'plugins\.bundle\.config'[\s\S]{0,160}?key:\s*'([^']+)'/)?.[1]
  assert.equal(slotKey, pkg.name)
  assert.equal(pkg.name, '@diaohw/dsh-session-manager')
  const namespace = client.match(/configForms\.get\('([^']+)'\)/)?.[1]
  assert.equal(namespace, 'dsh-session-manager')
  assert.match(client, /const form = props\.configForm/)
})

await check('browser bundle registers itself under the published package name', () => {
  const root = path.join(HERE, '..')
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  const client = readFileSync(path.join(root, 'client.js'), 'utf8')
  const moduleId = client.match(/window\.__ModuleLoader__\.load\(\{\s*id:\s*'([^']+)'/)?.[1]
  assert.equal(moduleId, pkg.name)
})

await check('settings panel defines its theme tokens outside the overlay', () => {
  const root = path.join(HERE, '..')
  const client = readFileSync(path.join(root, 'client.js'), 'utf8')
  const tokenHost = client.match(/\.sm-overlay,\s*\.sm-settings\s*\{([\s\S]*?)\}/)?.[1] ?? ''
  for (const token of ['accent', 'text', 'muted', 'faint', 'surface', 'surface-2', 'border', 'border-strong', 'danger']) {
    assert.match(tokenHost, new RegExp(`--sm-${token}:`))
  }
})

for (const dispose of ctx._disposers) dispose()
await fsp.rm(TMP, { recursive: true, force: true })
console.log(`\nALL ${passed} CHECKS PASSED`)
