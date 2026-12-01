/**
 * Skills panel, Host half.
 *
 * Serves one small JSON API under `/skill-panel/api` for the browser page the
 * Client half renders behind the sidebar's `skill-panel` row:
 *
 *   GET  /skill-panel/api/skills   list every skill the current composition sees
 *   GET  /skill-panel/api/skill    load one skill body for the detail drawer
 *   POST /skill-panel/api/toggle   switch model / user invocation in SKILL.md
 *
 * Catalog reads reuse the resolution order the shipped Session catalog uses:
 * a live Agent's own scope, else the default preset's standing scope (released
 * after the read), else the global layer. Switching lives in the file: the
 * local provider reads `disable-model-invocation` and `user-invocable` from the
 * frontmatter, while a runtime shadow registered in the global layer loses to
 * the same name in the preset's layer on this release.
 *
 * Every request passes Connection's Host/Origin and browser-authentication
 * checks first; an unreadable answer is a rejection, never an open route.
 */

import { readFile, rename, stat, writeFile } from 'node:fs/promises'
import {
  EDITABLE_SOURCES,
  SKILL_NAME_RE,
  groupOf,
  setInvocationFlags,
  sourceBadgeKey,
  sourceLabel,
} from './lib/frontmatter.js'

/** Route prefix owned by this plugin. */
const PREFIX = '/skill-panel/api'

/** Refuse to rewrite a SKILL.md above this size. */
const MAX_SKILL_BYTES = 512 * 1024

/** Refuse a toggle request body above this size. */
const MAX_BODY_BYTES = 8 * 1024

/** Characters of a skill body returned to the detail drawer. */
const PREVIEW_CHARS = 8000

/** Deadline for one catalog read, so a stuck provider cannot pin a request. */
const READ_TIMEOUT_MS = 15000

/**
 * Write a JSON response with the headers a management read needs.
 * @param {import('node:http').ServerResponse} res - response to own.
 * @param {number} status - HTTP status.
 * @param {unknown} payload - JSON-serializable body.
 * @param {boolean} [body] - false writes headers only.
 */
function sendJson(res, status, payload, body = true) {
  if (res.writableEnded === true) return
  const text = body ? JSON.stringify(payload) : ''
  try {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': String(Buffer.byteLength(text)),
    })
    res.end(text)
  } catch {
    // The browser may have closed the request; nothing left to answer.
    try {
      res.destroy()
    } catch {
      // Already torn down.
    }
  }
}

/**
 * Read a bounded JSON request body.
 * @param {import('node:http').IncomingMessage} req - request to read.
 * @returns {Promise<string>} the decoded body.
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        // Answer 413 from the handler; keep draining so the response can be
        // written before the socket closes.
        reject(Object.assign(new Error('request body too large'), { status: 413 }))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

/**
 * Read one skill summary into the row shape the page renders.
 * @param {object} summary - registry summary.
 * @returns {object} row sent to the browser.
 */
function toRow(summary) {
  const source = sourceLabel(summary.source)
  const provider = typeof summary.provider === 'string' && summary.provider.length > 0 ? summary.provider : 'runtime'
  const path = typeof summary.path === 'string' && summary.path.length > 0 ? summary.path : null
  const modelInvocable = summary.invocation === undefined ? true : summary.invocation.modelInvocable !== false
  const userInvocable = summary.invocation === undefined ? true : summary.invocation.userInvocable !== false
  return {
    name: summary.name,
    description: summary.description,
    whenToUse: typeof summary.whenToUse === 'string' ? summary.whenToUse : null,
    source,
    badge: sourceBadgeKey(source),
    provider,
    group: groupOf({ source, provider }),
    path,
    modelInvocable,
    userInvocable,
    editable: path !== null && EDITABLE_SOURCES.has(source),
  }
}

/**
 * Mount the routes once the services they need are available.
 * @param {object} ctx - plugin context.
 */
export function apply(ctx) {
  ctx.inject(['skills', 'webServer', 'connection'], (scoped) => {
    /** Files currently being rewritten, so two clicks cannot interleave. */
    const writing = new Set()

    /**
     * Apply Connection's trust checks to one route request.
     * @param {import('node:http').IncomingMessage} req - incoming request.
     * @returns {boolean} whether the request may be served.
     */
    const admitted = (req) => {
      try {
        const connection = scoped.connection
        if (connection === undefined || typeof connection.requestRejection !== 'function') return false
        return connection.requestRejection(req) === undefined
      } catch {
        return false
      }
    }

    /**
     * Workspace directory the project roots are resolved from.
     * @param {URLSearchParams} params - request query.
     * @returns {string | undefined} absolute directory when known.
     */
    const resolveCwd = (params) => {
      const explicit = params.get('cwd')
      if (typeof explicit === 'string' && explicit.length > 0) return explicit
      const workingDirectory = scoped.get('workingDirectory')
      if (workingDirectory !== undefined && typeof workingDirectory.defaultDirectory === 'string') return workingDirectory.defaultDirectory
      const registry = scoped.get('workspaceRegistry')
      if (registry !== undefined && typeof registry.list === 'function') {
        try {
          const first = registry.list()[0]
          if (first !== undefined && typeof first.path === 'string') return first.path
        } catch {
          // A workspace registry that cannot list is not a request failure.
        }
      }
      return undefined
    }

    /**
     * Resolve the registry instance and viewing scope for one catalog read.
     * @param {URLSearchParams} params - request query.
     * @returns {Promise<{ registry: object, scope: unknown, cwd: string | undefined, mode: string, release: () => Promise<void> }>}
     *   the view plus its lease release.
     */
    const resolveView = async (params) => {
      const cwd = resolveCwd(params)
      const presets = scoped.get('agentPresets')
      const agents = scoped.get('agents')
      const sessionId = params.get('sessionId')
      let live
      if (typeof sessionId === 'string' && sessionId.length > 0 && agents !== undefined && typeof agents.get === 'function') {
        try {
          live = agents.get(sessionId) ?? undefined
        } catch {
          live = undefined
        }
      }
      if (live !== undefined) {
        let scopedSkills
        try {
          scopedSkills = presets !== undefined && typeof presets.serviceFor === 'function' ? presets.serviceFor(live, 'skills') : undefined
        } catch {
          scopedSkills = undefined
        }
        const registry = scopedSkills !== undefined && typeof scopedSkills.list === 'function' ? scopedSkills : scoped.skills
        return { registry, scope: live, cwd, mode: 'session', release: async () => {} }
      }
      if (presets !== undefined && typeof presets.acquireScope === 'function') {
        try {
          const lease = await presets.acquireScope()
          if (lease !== undefined && lease.key !== undefined) {
            return {
              registry: scoped.skills,
              scope: lease.key,
              cwd,
              mode: 'preset',
              release: async () => {
                try {
                  await lease[Symbol.asyncDispose]?.()
                } catch {
                  // A lease that refuses release must not fail the response.
                }
              },
            }
          }
        } catch {
          // Unknown or unavailable presets fall through to the global layer.
        }
      }
      return { registry: scoped.skills, scope: undefined, cwd, mode: 'global', release: async () => {} }
    }

    /**
     * Lookup options for one resolved view.
     * @param {{ scope: unknown, cwd: string | undefined }} view - resolved view.
     * @param {AbortSignal} [signal] - read deadline.
     * @returns {object} options accepted by `ctx.skills.list` / `snapshot` / `get`.
     */
    const optionsOf = (view, signal) => ({
      ...(view.scope !== undefined ? { scope: view.scope } : {}),
      ...(view.cwd !== undefined ? { cwd: view.cwd } : {}),
      ...(signal === undefined ? {} : { signal }),
    })

    /**
     * Read the catalog once, preferring `snapshot()` for its completeness flag.
     * @param {object} registry - skills registry (host or preset-scoped).
     * @param {object} options - lookup options.
     * @returns {Promise<{ skills: object[], complete: boolean }>} catalog observation.
     */
    const observe = async (registry, options) => {
      if (typeof registry.snapshot === 'function') {
        const snapshot = await registry.snapshot(options)
        return { skills: snapshot.skills ?? [], complete: snapshot.complete !== false }
      }
      const skills = await registry.list(options)
      return { skills, complete: true }
    }

    /**
     * Handle one API request.
     * @param {import('node:http').IncomingMessage} req - incoming request.
     * @param {import('node:http').ServerResponse} res - response to own.
     */
    const handler = async (req, res) => {
      if (!admitted(req)) {
        sendJson(res, 403, { code: 'forbidden', error: 'forbidden' })
        return
      }
      let url
      try {
        url = new URL(req.url ?? '/', 'http://dsh.internal')
      } catch {
        sendJson(res, 400, { code: 'bad-request', error: 'malformed request url' })
        return
      }
      const pathname = url.pathname
      const params = url.searchParams
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), READ_TIMEOUT_MS)
      timer.unref?.()
      try {
        if (pathname === `${PREFIX}/skills` && req.method === 'GET') {
          const view = await resolveView(params)
          try {
            const observation = await observe(view.registry, optionsOf(view, controller.signal))
            const rows = observation.skills.map(toRow).sort((a, b) => a.name.localeCompare(b.name))
            sendJson(res, 200, {
              ok: true,
              cwd: view.cwd ?? null,
              view: view.mode,
              complete: observation.complete,
              generatedAt: Date.now(),
              skills: rows,
            })
          } finally {
            await view.release()
          }
          return
        }

        if (pathname === `${PREFIX}/skill` && req.method === 'GET') {
          const name = params.get('name') ?? ''
          if (!SKILL_NAME_RE.test(name)) {
            sendJson(res, 400, { code: 'bad-request', error: 'skill name must be kebab-case' })
            return
          }
          const view = await resolveView(params)
          try {
            const definition = await view.registry.get(name, optionsOf(view, controller.signal))
            if (definition === undefined) {
              sendJson(res, 404, { code: 'not-found', error: `no skill named ${name}` })
              return
            }
            const content = typeof definition.content === 'string' ? definition.content : ''
            const truncated = content.length > PREVIEW_CHARS
            sendJson(res, 200, {
              ok: true,
              skill: toRow(definition),
              content: truncated ? content.slice(0, PREVIEW_CHARS) : content,
              truncated,
            })
          } finally {
            await view.release()
          }
          return
        }

        if (pathname === `${PREFIX}/toggle` && req.method === 'POST') {
          let payload
          try {
            const text = await readBody(req)
            payload = JSON.parse(text)
          } catch (error) {
            const status = typeof error?.status === 'number' ? error.status : 400
            sendJson(res, status, { code: 'bad-request', error: `request body must be JSON: ${String(error?.message ?? error)}` })
            return
          }
          const name = typeof payload?.name === 'string' ? payload.name : ''
          if (!SKILL_NAME_RE.test(name)) {
            sendJson(res, 400, { code: 'bad-request', error: 'skill name must be kebab-case' })
            return
          }
          const next = {
            ...(typeof payload?.modelInvocable === 'boolean' ? { modelInvocable: payload.modelInvocable } : {}),
            ...(typeof payload?.userInvocable === 'boolean' ? { userInvocable: payload.userInvocable } : {}),
          }
          if (next.modelInvocable === undefined && next.userInvocable === undefined) {
            sendJson(res, 400, { code: 'bad-request', error: 'nothing to change' })
            return
          }
          const view = await resolveView(params)
          try {
            const options = optionsOf(view, undefined)
            const list = await view.registry.list(options)
            const summary = list.find((skill) => skill.name === name)
            if (summary === undefined) {
              sendJson(res, 404, { code: 'not-found', error: `no skill named ${name}` })
              return
            }
            const source = sourceLabel(summary.source)
            const file = typeof summary.path === 'string' && summary.path.length > 0 ? summary.path : null
            if (file === null || !EDITABLE_SOURCES.has(source)) {
              sendJson(res, 409, {
                code: 'not-editable',
                error: `skills from ${source} are read-only here`,
              })
              return
            }
            if (writing.has(file)) {
              sendJson(res, 409, { code: 'busy', error: 'this skill is being written already' })
              return
            }
            writing.add(file)
            let changed = false
            try {
              const info = await stat(file)
              if (!info.isFile()) {
                sendJson(res, 409, { code: 'not-editable', error: 'the skill path is not a file' })
                return
              }
              if (info.size > MAX_SKILL_BYTES) {
                sendJson(res, 422, { code: 'too-large', error: 'SKILL.md is too large to rewrite' })
                return
              }
              const text = await readFile(file, 'utf8')
              const nextText = setInvocationFlags(text, next)
              if (nextText === null) {
                sendJson(res, 422, { code: 'no-frontmatter', error: 'SKILL.md has no frontmatter block' })
                return
              }
              if (nextText !== text) {
                const temporary = `${file}.tmp.${process.pid}.${Date.now()}`
                await writeFile(temporary, nextText, 'utf8')
                await rename(temporary, file)
                changed = true
              }
            } catch (error) {
              sendJson(res, 500, { code: 'write-failed', error: `could not update SKILL.md: ${String(error?.message ?? error)}` })
              return
            } finally {
              writing.delete(file)
            }
            const expected = {
              modelInvocable: next.modelInvocable === undefined ? summary.invocation?.modelInvocable !== false : next.modelInvocable,
              userInvocable: next.userInvocable === undefined ? summary.invocation?.userInvocable !== false : next.userInvocable,
            }
            sendJson(res, 200, { ok: true, name, changed, ...expected })
          } finally {
            await view.release()
          }
          return
        }

        sendJson(res, 404, { code: 'not-found', error: `no route for ${req.method ?? 'GET'} ${pathname}` })
      } catch (error) {
        if (controller.signal.aborted) {
          sendJson(res, 504, { code: 'timeout', error: 'reading skills timed out' })
          return
        }
        scoped.logger?.warn?.(`skill-panel: request failed: ${String(error?.stack ?? error)}`)
        sendJson(res, 500, { code: 'internal', error: String(error?.message ?? error) })
      } finally {
        clearTimeout(timer)
      }
    }

    return scoped.webServer.register({ kind: 'prefix', path: PREFIX, handler })
  })
}
