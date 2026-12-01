import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'

const ROOT = join(tmpdir(), `dsh-skill-panel-${process.pid}`)
const USER_SKILL = join(ROOT, 'agents-skills', 'demo-skill', 'SKILL.md')
const PROJECT_SKILL = join(ROOT, 'project', '.agents', 'skills', 'repo-skill', 'SKILL.md')

function seed() {
  rmSync(ROOT, { recursive: true, force: true })
  mkdirSync(join(ROOT, 'agents-skills', 'demo-skill'), { recursive: true })
  mkdirSync(join(ROOT, 'project', '.agents', 'skills', 'repo-skill'), { recursive: true })
  writeFileSync(USER_SKILL, '---\nname: demo-skill\ndescription: A demo.\n---\n\n# Demo\n', 'utf8')
  writeFileSync(PROJECT_SKILL, '---\nname: repo-skill\ndescription: Inside the repo.\n---\n\n# Repo\n', 'utf8')
}

/** A registry with the two seeded skills and one runtime registration. */
function fakeRegistry() {
  const rows = [
    { name: 'demo-skill', description: 'A demo.', source: 'user-agents', provider: 'filesystem', path: USER_SKILL, invocation: { modelInvocable: true, userInvocable: true } },
    { name: 'repo-skill', description: 'Inside the repo.', source: 'project-agents', provider: 'filesystem', path: PROJECT_SKILL, invocation: { modelInvocable: true, userInvocable: true } },
    { name: 'runtime-skill', description: 'From a plugin.', source: 'runtime', provider: 'runtime', invocation: { modelInvocable: false, userInvocable: true } },
  ]
  return {
    async list() {
      return rows.map((row) => ({ ...row }))
    },
    async snapshot() {
      return { skills: rows.map((row) => ({ ...row })), complete: true }
    },
    async get(name) {
      const row = rows.find((entry) => entry.name === name)
      if (row === undefined) return undefined
      return { ...row, content: `# ${name}\n` }
    },
  }
}

function harness(options = {}) {
  const registry = fakeRegistry()
  const routes = []
  const services = {
    skills: registry,
    webServer: { register: (route) => { routes.push(route); return () => {} } },
    connection: { requestRejection: () => (options.reject === true ? 403 : undefined) },
    workingDirectory: { defaultDirectory: join(ROOT, 'project') },
    agentPresets: undefined,
    agents: undefined,
  }
  const scoped = {
    skills: registry,
    webServer: services.webServer,
    connection: services.connection,
    get: (name) => services[name],
    logger: { warn: () => {} },
  }
  apply({ inject: (deps, callback) => { callback(scoped) } })
  assert.equal(routes.length, 1)
  assert.equal(routes[0].kind, 'prefix')
  return routes[0].handler
}

function mockRequest(method, url, body) {
  const listeners = new Map()
  const req = {
    method,
    url,
    headers: { host: '127.0.0.1:58694', origin: 'http://127.0.0.1:58694' },
    on(event, callback) {
      const current = listeners.get(event) ?? []
      current.push(callback)
      listeners.set(event, current)
      return req
    },
    destroy() {},
  }
  queueMicrotask(() => {
    if (body !== undefined) for (const callback of listeners.get('data') ?? []) callback(Buffer.from(body))
    for (const callback of listeners.get('end') ?? []) callback()
  })
  return req
}

function mockResponse() {
  return {
    statusCode: 0,
    headers: null,
    body: '',
    writableEnded: false,
    writeHead(status, headers) {
      this.statusCode = status
      this.headers = headers
    },
    end(text) {
      this.body = text ?? ''
      this.writableEnded = true
    },
    destroy() {},
  }
}

async function call(handler, method, url, body) {
  const response = mockResponse()
  await handler(mockRequest(method, url, body), response)
  let json = null
  try {
    json = JSON.parse(response.body)
  } catch {
    json = null
  }
  return { status: response.statusCode, headers: response.headers, json }
}

test.before(() => seed())
test.after(() => rmSync(ROOT, { recursive: true, force: true }))

test('lists skills with group, badge and editable flags', async () => {
  const handler = harness()
  const reply = await call(handler, 'GET', '/skill-panel/api/skills')
  assert.equal(reply.status, 200)
  assert.equal(reply.headers['cache-control'], 'no-store')
  assert.equal(reply.json.complete, true)
  const byName = Object.fromEntries(reply.json.skills.map((row) => [row.name, row]))
  assert.equal(byName['demo-skill'].group, 'user')
  assert.equal(byName['demo-skill'].editable, true)
  assert.equal(byName['demo-skill'].badge, 'srcUserAgents')
  assert.equal(byName['repo-skill'].group, 'project')
  assert.equal(byName['repo-skill'].editable, false)
  assert.equal(byName['runtime-skill'].group, 'plugin')
  assert.equal(byName['runtime-skill'].modelInvocable, false)
  assert.equal(byName['runtime-skill'].badge, 'srcRuntime')
})

test('refuses every request the connection gate rejects', async () => {
  const handler = harness({ reject: true })
  const reply = await call(handler, 'GET', '/skill-panel/api/skills')
  assert.equal(reply.status, 403)
  assert.equal(reply.json.code, 'forbidden')
})

test('writes the disable flag into the user skill file', async () => {
  seed()
  const handler = harness()
  const reply = await call(handler, 'POST', '/skill-panel/api/toggle', JSON.stringify({ name: 'demo-skill', modelInvocable: false }))
  assert.equal(reply.status, 200)
  assert.equal(reply.json.ok, true)
  assert.equal(reply.json.modelInvocable, false)
  const text = readFileSync(USER_SKILL, 'utf8')
  assert.match(text, /^---\nname: demo-skill\ndescription: A demo\.\ndisable-model-invocation: true\n---\n/)
  assert.ok(text.includes('# Demo'))

  const enabled = await call(handler, 'POST', '/skill-panel/api/toggle', JSON.stringify({ name: 'demo-skill', modelInvocable: true }))
  assert.equal(enabled.status, 200)
  assert.equal(readFileSync(USER_SKILL, 'utf8'), '---\nname: demo-skill\ndescription: A demo.\n---\n\n# Demo\n')
})

test('rejects read-only sources, unknown skills and malformed names', async () => {
  const handler = harness()
  const project = await call(handler, 'POST', '/skill-panel/api/toggle', JSON.stringify({ name: 'repo-skill', modelInvocable: false }))
  assert.equal(project.status, 409)
  assert.equal(project.json.code, 'not-editable')

  const runtime = await call(handler, 'POST', '/skill-panel/api/toggle', JSON.stringify({ name: 'runtime-skill', modelInvocable: true }))
  assert.equal(runtime.status, 409)

  const unknown = await call(handler, 'POST', '/skill-panel/api/toggle', JSON.stringify({ name: 'nope-skill', modelInvocable: false }))
  assert.equal(unknown.status, 404)

  const malformed = await call(handler, 'POST', '/skill-panel/api/toggle', JSON.stringify({ name: 'Bad Name', modelInvocable: false }))
  assert.equal(malformed.status, 400)

  const empty = await call(handler, 'POST', '/skill-panel/api/toggle', JSON.stringify({ name: 'demo-skill' }))
  assert.equal(empty.status, 400)
  assert.equal(empty.json.code, 'bad-request')
})

test('serves one skill body and reports unknown routes', async () => {
  const handler = harness()
  const detail = await call(handler, 'GET', '/skill-panel/api/skill?name=demo-skill')
  assert.equal(detail.status, 200)
  assert.equal(detail.json.content, '# demo-skill\n')

  const missing = await call(handler, 'GET', '/skill-panel/api/skill?name=nope-skill')
  assert.equal(missing.status, 404)

  const badName = await call(handler, 'GET', '/skill-panel/api/skill?name=Not_Kebab')
  assert.equal(badName.status, 400)

  const nowhere = await call(handler, 'GET', '/skill-panel/api/nope')
  assert.equal(nowhere.status, 404)
})
