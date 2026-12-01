import assert from 'node:assert/strict'
import test from 'node:test'
import {
  SKILL_NAME_RE,
  groupOf,
  setFlag,
  setInvocationFlags,
  sourceBadgeKey,
  sourceLabel,
  splitFrontmatter,
} from '../lib/frontmatter.js'

const BASE = '---\nname: demo-skill\ndescription: A demo.\n---\n\n# Demo\n\nBody line.\n'

test('skill names stay kebab-case', () => {
  assert.equal(SKILL_NAME_RE.test('demo-skill'), true)
  assert.equal(SKILL_NAME_RE.test('Demo_Skill'), false)
})

test('runtime skills keep a string source and badge key', () => {
  assert.equal(sourceLabel(undefined), 'runtime')
  assert.equal(sourceLabel(''), 'runtime')
  assert.equal(sourceBadgeKey('user-agents'), 'srcUserAgents')
  assert.equal(sourceBadgeKey(undefined), 'srcRuntime')
})

test('groups split user, project, plugin and builtin', () => {
  assert.equal(groupOf({ source: 'user-agents', provider: 'filesystem' }), 'user')
  assert.equal(groupOf({ source: 'custom', provider: 'skill-manager' }), 'user')
  assert.equal(groupOf({ source: 'project-agents' }), 'project')
  assert.equal(groupOf({ source: 'bundled' }), 'builtin')
  assert.equal(groupOf({ source: 'runtime' }), 'plugin')
  assert.equal(groupOf({ source: undefined, provider: 'other' }), 'plugin')
  // An absent source means a runtime registration, whatever the provider says.
  assert.equal(groupOf({ source: undefined, provider: 'filesystem' }), 'plugin')
  assert.equal(groupOf({ source: 'unknown-origin', provider: 'filesystem' }), 'builtin')
})

test('frontmatter split keeps the body byte for byte', () => {
  const fm = splitFrontmatter(BASE)
  assert.ok(fm)
  assert.equal(fm.data, 'name: demo-skill\ndescription: A demo.')
  assert.equal(fm.body, '\n# Demo\n\nBody line.\n')
  assert.equal(splitFrontmatter('# no frontmatter\n'), null)
})

test('disable writes one key and enable removes it', () => {
  const disabled = setFlag(BASE, 'disable-model-invocation', 'true', true)
  assert.ok(disabled.startsWith('---\nname: demo-skill\ndescription: A demo.\ndisable-model-invocation: true\n---\n'))
  const enabled = setFlag(disabled, 'disable-model-invocation', 'true', false)
  assert.equal(enabled, BASE)
})

test('an existing key is rewritten in place, not duplicated', () => {
  const text = BASE.replace('description: A demo.\n', 'description: A demo.\ndisable-model-invocation: false\n')
  const disabled = setFlag(text, 'disable-model-invocation', 'true', true)
  assert.equal(disabled.includes('disable-model-invocation: false'), false)
  assert.equal((disabled.match(/disable-model-invocation:/g) ?? []).length, 1)
})

test('a no-op edit returns the original string', () => {
  const text = setFlag(BASE, 'disable-model-invocation', 'true', false)
  assert.equal(text, BASE)
})

test('CRLF files keep CRLF line endings', () => {
  const crlf = BASE.replace(/\n/g, '\r\n')
  const disabled = setFlag(crlf, 'disable-model-invocation', 'true', true)
  assert.ok(disabled.includes('\r\ndisable-model-invocation: true\r\n---\r\n'))
  assert.equal(setFlag(disabled, 'disable-model-invocation', 'true', false), crlf)
})

test('both invocation switches apply in one pass', () => {
  const text = setInvocationFlags(BASE, { modelInvocable: false, userInvocable: false })
  assert.ok(text.includes('disable-model-invocation: true'))
  assert.ok(text.includes('user-invocable: false'))
  const restored = setInvocationFlags(text, { modelInvocable: true, userInvocable: true })
  assert.equal(restored, BASE)
})

test('a file without frontmatter is refused, not rewritten', () => {
  assert.equal(setFlag('# plain\n', 'disable-model-invocation', 'true', true), null)
  assert.equal(setInvocationFlags('# plain\n', { modelInvocable: false }), null)
})
