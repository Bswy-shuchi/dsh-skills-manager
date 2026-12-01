/**
 * Pure helpers for the skills panel: SKILL.md frontmatter edits, source
 * classification and the small fallbacks the Host routes share with their
 * tests. Nothing here touches the filesystem or a Cordis context.
 */

/** Kebab-case skill names, the identifier the registry addresses. */
export const SKILL_NAME_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * Sources whose SKILL.md this panel may rewrite. Project roots and packaged
 * skills are read-only here: their files belong to a repository or a bundle,
 * not to the user's own skill folder.
 */
export const EDITABLE_SOURCES = new Set(['user-agents', 'user-dsh', 'custom'])

const USER_SOURCES = new Set(['user-agents', 'user-dsh', 'custom'])
const PROJECT_SOURCES = new Set(['project-dsh', 'project-agents'])

/**
 * Runtime skills may omit `source` (older registrations do), so every reader
 * needs a string fallback instead of calling string methods on undefined.
 * @param {unknown} source - value reported by the registry.
 * @returns {string} a non-empty source label.
 */
export function sourceLabel(source) {
  return typeof source === 'string' && source.length > 0 ? source : 'runtime'
}

/**
 * Group one skill summary under the page's source sections.
 * @param {{ source?: unknown, provider?: unknown }} skill - summary or row.
 * @returns {'user' | 'project' | 'plugin' | 'builtin'} group id.
 */
export function groupOf(skill) {
  const source = sourceLabel(skill.source)
  if (PROJECT_SOURCES.has(source)) return 'project'
  if (USER_SOURCES.has(source)) return 'user'
  if (source === 'bundled') return 'builtin'
  if (source === 'runtime') return 'plugin'
  const provider = typeof skill.provider === 'string' ? skill.provider : ''
  return provider !== '' && provider !== 'filesystem' ? 'plugin' : 'builtin'
}

/**
 * Locale key of the short badge shown on a card.
 * @param {unknown} source - value reported by the registry.
 * @returns {string} locale key under the panel namespace.
 */
export function sourceBadgeKey(source) {
  switch (sourceLabel(source)) {
    case 'user-agents': return 'srcUserAgents'
    case 'user-dsh': return 'srcUserDsh'
    case 'custom': return 'srcCustom'
    case 'project-dsh':
    case 'project-agents': return 'srcProject'
    case 'bundled': return 'srcBundled'
    default: return 'srcRuntime'
  }
}

const FRONTMATTER_RE = /^---(\r?\n)([\s\S]*?)\r?\n---(\r?\n?)([\s\S]*)$/

/**
 * Split a Markdown file into its leading `---` block and the rest.
 * @param {string} text - complete file contents.
 * @returns {{ data: string, body: string, openEol: string, closeEol: string, eol: string } | null}
 *   null when the file has no frontmatter.
 */
export function splitFrontmatter(text) {
  const match = FRONTMATTER_RE.exec(text)
  if (match === null) return null
  const [, openEol, data, closeEol, body] = match
  return { data, body, openEol, closeEol, eol: openEol === '\r\n' ? '\r\n' : '\n' }
}

const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Insert, rewrite or drop one top-level frontmatter key while leaving every
 * other line untouched (line endings follow the file's own first line).
 * @param {string} text - complete SKILL.md contents.
 * @param {string} key - exact frontmatter key.
 * @param {string} offValue - value that means "this surface is off".
 * @param {boolean} disabled - true writes `key: offValue`, false removes the key.
 * @returns {string | null} the new text, the original text when already
 *   consistent, or null when the file has no frontmatter.
 */
export function setFlag(text, key, offValue, disabled) {
  const fm = splitFrontmatter(text)
  if (fm === null) return null
  const lineRe = new RegExp(`^[\\t ]*${escapeRe(key)}[\\t ]*:.*$`)
  const lines = fm.data.split(/\r?\n/)
  const index = lines.findIndex((line) => lineRe.test(line))
  if (disabled && index >= 0) lines[index] = `${key}: ${offValue}`
  else if (disabled) lines.push(`${key}: ${offValue}`)
  else if (index >= 0) lines.splice(index, 1)
  const data = lines.join(fm.eol)
  if (data === fm.data) return text
  return `---${fm.openEol}${data}${fm.eol}---${fm.closeEol}${fm.body}`
}

/**
 * Apply the invocation switches the panel exposes.
 *
 * The local provider reads `disable-model-invocation` and `user-invocable`
 * from the frontmatter, so the file is the enforcement point on this release;
 * a runtime shadow registered in the global layer loses to the same name in
 * the preset's layer.
 *
 * @param {string} text - complete SKILL.md contents.
 * @param {{ modelInvocable?: boolean, userInvocable?: boolean }} next - fields
 *   to set; omitted fields stay untouched.
 * @returns {string | null} new text, the original text when nothing changes,
 *   or null when the file has no frontmatter.
 */
export function setInvocationFlags(text, next) {
  let out = text
  if (typeof next.modelInvocable === 'boolean') {
    const model = setFlag(out, 'disable-model-invocation', 'true', next.modelInvocable === false)
    if (model === null) return null
    out = model
  }
  if (typeof next.userInvocable === 'boolean') {
    const user = setFlag(out, 'user-invocable', 'false', next.userInvocable === false)
    if (user === null) return null
    out = user
  }
  return out
}
