/**
 * Skills panel, Client half.
 *
 * Registers the sidebar row (`skill-panel`) and the management page it opens in
 * the main column: everything DSH discovered, grouped by source, with each
 * skill's invocation state as a switch that is written back to its SKILL.md.
 *
 * Plain browser JavaScript: React comes from the module table, no JSX and no
 * build step. Styles are rendered by the page itself so unmounting removes
 * them, and every color is a theme token.
 */

window.__ModuleLoader__.load({
  id: '@bswy-shuchi/dsh-skills-manager',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useMemo, useRef, useState } = React

    /** Locale namespace owned by this package. */
    const NS = 'skillPanel'
    /** The `main` key and `sidebar.panellist` id this package registers. */
    const PANEL_ID = 'skill-panel'
    /** Cards per group before the "load more" row appears. */
    const PAGE_SIZE = 9
    /** Quiet catalog refresh while the page is visible. */
    const REFRESH_MS = 20000

    const GROUP_ORDER = ['user', 'project', 'plugin', 'builtin']
    const GROUP_LABEL = {
      user: 'groupUser',
      project: 'groupProject',
      plugin: 'groupPlugin',
      builtin: 'groupBuiltin',
    }

    const zh = {
      panel: '技能',
      title: '技能',
      intro: 'DSH 从本地目录、项目与已安装插件收集的技能。开关会写回 SKILL.md，只决定能否被调用，不会卸载来源。',
      search: '搜索技能',
      refresh: '刷新',
      loading: '正在读取技能…',
      empty: '还没有任何技能。把技能放到 ~/.agents/skills 或 ~/.dsh/skills 就会出现。',
      noMatch: '没有匹配的技能',
      retry: '重试',
      loadMore: '加载更多（剩 {n} 个）',
      groupUser: '用户自定义',
      groupProject: '项目',
      groupPlugin: '来自插件',
      groupBuiltin: '内置',
      srcUserAgents: '~/.agents/skills',
      srcUserDsh: '~/.dsh/skills',
      srcCustom: '自定义目录',
      srcProject: '项目目录',
      srcBundled: '随 DSH 内置',
      srcRuntime: '由插件注册',
      stateOn: '模型可调用',
      stateOff: '已禁用',
      locked: '由项目或插件提供，不可在此开关',
      lockedShort: '项目/插件提供，只读',
      toggleAria: '切换 {name} 的模型调用状态',
      detail: '技能详情',
      description: '描述',
      whenToUse: '何时使用',
      source: '来源',
      provider: '提供方',
      path: '文件路径',
      modelInvocable: '模型可调用',
      userInvocable: '用户可调用',
      body: '正文预览',
      truncated: '（已截断）',
      close: '关闭',
      copyPath: '复制路径',
      copied: '已复制',
      blockedByRuntime: '已写入技能文件，但仍有运行时覆盖生效；请到技能管理器里检查。',
      partial: '部分技能来源暂不可读，列表可能不完整。',
      toggleFailed: '切换失败：{error}',
      loadFailed: '读取技能失败：{error}',
      bodyFailed: '读取正文失败：{error}',
      cwdHint: '项目技能按 {cwd} 扫描',
    }

    const en = {
      panel: 'Skills',
      title: 'Skills',
      intro: 'Skills DSH collected from local folders, the project and installed plugins. A switch is written to SKILL.md and only changes whether the skill can be invoked; it never uninstalls a source.',
      search: 'Search skills',
      refresh: 'Refresh',
      loading: 'Reading skills…',
      empty: 'No skills yet. Put one under ~/.agents/skills or ~/.dsh/skills and it appears here.',
      noMatch: 'No matching skills',
      retry: 'Retry',
      loadMore: 'Load more ({n} left)',
      groupUser: 'Custom',
      groupProject: 'Project',
      groupPlugin: 'From plugins',
      groupBuiltin: 'Built in',
      srcUserAgents: '~/.agents/skills',
      srcUserDsh: '~/.dsh/skills',
      srcCustom: 'Custom directory',
      srcProject: 'Project directory',
      srcBundled: 'Ships with DSH',
      srcRuntime: 'Registered by a plugin',
      stateOn: 'Model-invocable',
      stateOff: 'Disabled',
      locked: 'Provided by the project or a plugin; switch it at the source instead',
      lockedShort: 'Read-only (project/plugin)',
      toggleAria: 'Toggle model invocation for {name}',
      detail: 'Skill details',
      description: 'Description',
      whenToUse: 'When to use',
      source: 'Source',
      provider: 'Provider',
      path: 'File',
      modelInvocable: 'Model-invocable',
      userInvocable: 'User-invocable',
      body: 'Instructions preview',
      truncated: ' (truncated)',
      close: 'Close',
      copyPath: 'Copy path',
      copied: 'Copied',
      blockedByRuntime: 'The skill file was updated, but a runtime override is still in effect; check the skills manager.',
      partial: 'Some skill sources could not be read; the list may be incomplete.',
      toggleFailed: 'Switch failed: {error}',
      loadFailed: 'Could not read skills: {error}',
      bodyFailed: 'Could not read instructions: {error}',
      cwdHint: 'Project skills are scanned from {cwd}',
    }

    const RING = 'outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));'
    const MONO = 'var(--ds-font-family-code,ui-monospace,SFMono-Regular,Consolas,monospace)'

    const CSS = [
      '.sp-root{height:100%;overflow-y:auto;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);box-sizing:border-box}',
      '.sp-col{max-width:960px;margin:0 auto;padding:28px clamp(24px,4vw,48px) 48px;box-sizing:border-box}',
      '.sp-head{display:flex;flex-wrap:wrap;align-items:flex-start;justify-content:space-between;gap:16px}',
      '.sp-heading{min-width:0;max-width:100%;order:1}',
      '.sp-title-row{display:flex;align-items:center;gap:8px;min-width:0}',
      '.sp-title{margin:0;font-size:20px;line-height:28px;font-weight:500}',
      '.sp-count{flex:none;padding:1px 7px;border-radius:9999px;background:var(--dsw-alias-bg-skeleton);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}',
      '.sp-intro{margin:4px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      '.sp-cwd{margin:2px 0 0;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
      '.sp-tools{display:flex;flex-wrap:wrap;align-items:center;justify-content:flex-end;gap:8px;order:2}',
      '.sp-search{position:relative;display:inline-flex;align-items:center}',
      '.sp-search-glyph{position:absolute;left:8px;display:inline-flex;color:var(--dsw-alias-label-tertiary);pointer-events:none}',
      '.sp-input{width:240px;height:28px;box-sizing:border-box;padding:0 10px 0 26px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:20px;outline:none}',
      '.sp-input::placeholder{color:var(--dsw-alias-label-tertiary)}',
      `.sp-input:focus-visible{border-color:var(--dsw-alias-brand-primary);${RING}outline-offset:1px}`,
      '.sp-btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:20px;cursor:pointer;transition:background 120ms ease}',
      '.sp-btn[disabled]{opacity:.5;cursor:default}',
      `.sp-btn:focus-visible{${RING}outline-offset:1px}`,
      '@media (hover:hover){.sp-btn:not([disabled]):hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.sp-btn:not([disabled]):active{background:var(--dsw-alias-interactive-bg-active)}',
      '.sp-groups{display:flex;flex-direction:column;gap:32px;margin-top:28px}',
      '.sp-group{display:flex;flex-direction:column;gap:8px;min-width:0}',
      '.sp-group-head{display:flex;align-items:baseline;gap:8px;font-size:13px;line-height:20px;font-weight:500;color:var(--dsw-alias-label-secondary)}',
      '.sp-group-count{font-size:11px;line-height:16px;font-weight:400;color:var(--dsw-alias-label-tertiary)}',
      '.sp-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:8px 12px}',
      '.sp-card{display:flex;align-items:flex-start;gap:10px;min-width:0;padding:12px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:8px;box-sizing:border-box;transition:background 120ms ease}',
      '@media (hover:hover){.sp-card:hover{background:var(--dsw-alias-interactive-bg-hover)}}',
      '.sp-card:active{background:var(--dsw-alias-interactive-bg-active)}',
      '.sp-tile{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:6px;background:var(--dsw-alias-bg-skeleton);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1;font-weight:600;text-transform:uppercase}',
      '.sp-main{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}',
      '.sp-name{align-self:flex-start;max-width:100%;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;font-size:14px;line-height:20px;font-weight:500;text-align:left;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      `.sp-name:focus-visible{${RING}outline-offset:2px;border-radius:4px}`,
      '@media (hover:hover){.sp-name:hover{text-decoration:underline;text-underline-offset:2px}}',
      '.sp-desc{margin:0;font-size:13px;line-height:18px;color:var(--dsw-alias-label-tertiary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}',
      '.sp-meta{display:flex;align-items:center;gap:6px;min-width:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}',
      '.sp-meta>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.sp-dot{flex:none;width:3px;height:3px;border-radius:50%;background:currentColor;opacity:.6}',
      '.sp-switch{position:relative;flex:none;width:36px;height:20px;margin:1px 0 0 auto;padding:0;border:0.5px solid var(--dsw-alias-border-l2);border-radius:9999px;background:var(--dsw-alias-bg-layer-2);cursor:pointer;transition:background 120ms ease,border-color 120ms ease}',
      '.sp-switch::after{content:"";position:absolute;top:50%;left:1.5px;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-switch-thumb);transform:translateY(-50%);transition:left 120ms ease;box-shadow:0 0 0 0.5px var(--dsw-alias-border-l2)}',
      '.sp-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary)}',
      '.sp-switch[aria-checked="true"]::after{left:18px}',
      `.sp-switch:focus-visible{${RING}outline-offset:2px}`,
      '.sp-switch[disabled]{opacity:.45;cursor:not-allowed}',
      '.sp-more{min-height:72px;padding:12px;border:0.5px dashed var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:20px;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:6px;transition:background 120ms ease}',
      '@media (hover:hover){.sp-more:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.sp-more:active{background:var(--dsw-alias-interactive-bg-active)}',
      `.sp-more:focus-visible{${RING}outline-offset:1px}`,
      '.sp-empty{margin:40px 0 0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary)}',
      '.sp-skeleton{height:64px;border-radius:8px;background:var(--dsw-alias-bg-skeleton);animation:sp-pulse 2000ms cubic-bezier(.36,0,.64,1) infinite}',
      '@keyframes sp-pulse{0%{opacity:1}40%{opacity:.6}80%,100%{opacity:1}}',
      '.sp-notice{margin-top:16px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}',
      '.sp-notice[data-kind="error"]{color:var(--dsw-alias-state-error-primary)}',
      '.sp-notice[data-kind="warn"]{color:var(--dsw-alias-state-warn-label)}',
      '.sp-scrim{position:fixed;inset:0;z-index:70;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1)}',
      '.sp-dialog{width:min(640px,100%);max-height:calc(100vh - 96px);overflow-y:auto;box-sizing:border-box;padding:20px;border:0.5px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 2px 2px var(--dsw-alias-bg-mask-2),0 12px 32px -12px var(--dsw-alias-bg-mask-1);outline:none}',
      '.sp-dialog-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}',
      '.sp-dialog-title{margin:0;font-size:16px;line-height:24px;font-weight:500;overflow-wrap:anywhere}',
      '.sp-dialog-close{flex:none;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:16px;line-height:1}',
      `.sp-dialog-close:focus-visible{${RING}outline-offset:1px}`,
      '@media (hover:hover){.sp-dialog-close:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}}',
      '.sp-fields{display:flex;flex-direction:column;gap:12px;margin:16px 0 0}',
      '.sp-field{display:flex;flex-direction:column;gap:2px}',
      '.sp-label{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.sp-value{font-size:13px;line-height:20px;overflow-wrap:anywhere}',
      `.sp-mono{font-family:${MONO};font-size:12px;line-height:18px}`,
      '.sp-rows{display:flex;flex-direction:column;margin:16px 0 0;border-top:0.5px solid var(--dsw-alias-border-l1)}',
      '.sp-row{display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:0.5px solid var(--dsw-alias-border-l1)}',
      '.sp-row-text{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.sp-row-label{font-size:13px;line-height:20px}',
      '.sp-row-hint{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary)}',
      '.sp-row .sp-switch{margin-left:auto;margin-top:0}',
      `.sp-preview{margin:16px 0 0;padding:12px;border:0.5px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-markdown-code-block);font-family:${MONO};font-size:12px;line-height:18px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:280px;overflow:auto;color:var(--dsw-alias-label-secondary)}`,
      '.sp-preview[data-empty]{color:var(--dsw-alias-label-tertiary)}',
      '@media (max-width:640px){.sp-input{width:180px}.sp-grid{grid-template-columns:1fr}}',
      '@media (pointer:coarse){.sp-input{font-size:16px}}',
      '@media (prefers-reduced-motion:reduce){.sp-card,.sp-btn,.sp-switch,.sp-switch::after,.sp-more{transition:none}.sp-skeleton{animation:none}}',
    ].join('\n')

    /**
     * Resolve an API path against the directory the app is served from, so a
     * reverse proxy that mounts DSH under a prefix keeps working.
     * @param {string} path - root-relative path.
     * @returns {string} absolute pathname.
     */
    function apiPath(path) {
      const relative = path.replace(/^\/+/, '')
      if (typeof document === 'undefined') return `/${relative}`
      const url = new URL(relative, document.baseURI)
      return `${url.pathname}${url.search}`
    }

    /**
     * Fetch JSON, surfacing the Host's `{ code, error }` failures as exceptions.
     * @param {string} path - API path.
     * @param {RequestInit} [init] - fetch options.
     * @returns {Promise<any>} decoded body.
     */
    async function requestJson(path, init) {
      const response = await fetch(path, {
        cache: 'no-store',
        credentials: 'same-origin',
        ...(init ?? {}),
        headers: { accept: 'application/json', ...((init && init.headers) ?? {}) },
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) {
        const error = new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`)
        error.code = payload && payload.code ? payload.code : undefined
        throw error
      }
      if (payload === null) throw new Error(`HTTP ${response.status}: response was not JSON`)
      return payload
    }

    /**
     * Sidebar glyph: a geometric "SK" wordmark (Linear-style monoline, path-only
     * so it stays crisp at 16px and needs no font). Geometry lives in DESIGN.md.
     */
    function SkillPanelIcon({ size = 16 }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 20 20',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 2,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
          style: { display: 'block' },
        },
        h('path', {
          d: 'M 8.30 4.60 C 7.55 3.35 6.50 2.90 5.40 2.90 C 3.55 2.90 2.45 4.05 2.45 5.65 C 2.45 7.15 3.55 7.95 5.40 8.60 C 7.50 9.35 8.60 10.25 8.60 11.95 C 8.60 13.75 7.15 15.70 5.15 15.70 C 3.85 15.70 2.75 15.10 2.15 14.20',
        }),
        h('path', { d: 'M 12.15 2.90 L 12.15 15.70' }),
        h('path', { d: 'M 12.15 9.30 L 18.05 2.90' }),
        h('path', { d: 'M 12.15 9.30 L 18.05 15.70' }),
      )
    }

    function SearchGlyph() {
      return h(
        'svg',
        { width: 12, height: 12, viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': 'true', focusable: 'false' },
        h('circle', { cx: 7, cy: 7, r: 4.3 }),
        h('path', { d: 'M10.3 10.3 13.4 13.4' }),
      )
    }

    /** One switch. Roles and keys follow the host control it replaces. */
    function Switch({ checked, disabled, label, title, onChange }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        'aria-checked': checked ? 'true' : 'false',
        'aria-label': label,
        className: 'sp-switch',
        disabled: Boolean(disabled),
        ...(title === undefined ? {} : { title }),
        onClick: (event) => {
          event.stopPropagation()
          if (!disabled) onChange(!checked)
        },
      })
    }

    function Card({ skill, t, busy, onToggle, onOpen }) {
      const initial = (skill.name || '?').slice(0, 1)
      return h(
        'div',
        { className: 'sp-card', 'data-skill': skill.name },
        h('span', { className: 'sp-tile', 'aria-hidden': 'true' }, initial),
        h(
          'div',
          { className: 'sp-main' },
          h(
            'button',
            { type: 'button', className: 'sp-name', title: skill.name, onClick: () => onOpen(skill.name) },
            skill.name,
          ),
          h('p', { className: 'sp-desc' }, skill.description),
          h(
            'div',
            { className: 'sp-meta' },
            h('span', null, t(skill.badge)),
            h('span', { className: 'sp-dot', 'aria-hidden': 'true' }),
            h('span', null, skill.editable ? (skill.modelInvocable ? t('stateOn') : t('stateOff')) : t('lockedShort')),
          ),
        ),
        h(Switch, {
          checked: skill.modelInvocable,
          disabled: !skill.editable || Boolean(busy),
          label: t('toggleAria', { name: skill.name }),
          title: skill.editable ? undefined : t('locked'),
          onChange: (next) => onToggle(skill, { modelInvocable: next }),
        }),
      )
    }

    function Field({ label, children }) {
      return h('div', { className: 'sp-field' }, h('span', { className: 'sp-label' }, label), children)
    }

    function DetailDialog({ skill, t, busy, onToggle, onClose }) {
      const [preview, setPreview] = useState({ status: 'loading', content: '', truncated: false, error: null })
      const [copied, setCopied] = useState(false)
      const panelRef = useRef(null)
      const closeRef = useRef(onClose)
      closeRef.current = onClose

      useEffect(() => {
        const controller = new AbortController()
        setPreview({ status: 'loading', content: '', truncated: false, error: null })
        requestJson(apiPath(`skill-panel/api/skill?name=${encodeURIComponent(skill.name)}`), { signal: controller.signal })
          .then((payload) => {
            if (controller.signal.aborted) return
            setPreview({
              status: 'ready',
              content: payload && typeof payload.content === 'string' ? payload.content : '',
              truncated: Boolean(payload && payload.truncated),
              error: null,
            })
          })
          .catch((error) => {
            if (controller.signal.aborted) return
            setPreview({ status: 'error', content: '', truncated: false, error: String((error && error.message) || error) })
          })
        return () => controller.abort()
      }, [skill.name])

      useEffect(() => {
        const previous = document.activeElement
        if (panelRef.current) panelRef.current.focus()
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            closeRef.current()
            return
          }
          if (event.key === 'Tab' && panelRef.current) {
            const focusable = panelRef.current.querySelectorAll(
              'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])',
            )
            if (focusable.length === 0) return
            const first = focusable[0]
            const last = focusable[focusable.length - 1]
            const active = document.activeElement
            if (event.shiftKey && (active === first || active === panelRef.current)) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && active === last) {
              event.preventDefault()
              first.focus()
            }
          }
        }
        document.addEventListener('keydown', onKey, true)
        return () => {
          document.removeEventListener('keydown', onKey, true)
          if (previous && typeof previous.focus === 'function') previous.focus()
        }
      }, [])

      const copyPath = () => {
        if (!skill.path) return
        const done = () => {
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        }
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(skill.path).then(done, () => {})
        }
      }

      return h(
        'div',
        {
          className: 'sp-scrim',
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) onClose()
          },
        },
        h(
          'div',
          {
            className: 'sp-dialog',
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': t('detail'),
            tabIndex: -1,
            ref: panelRef,
          },
          h(
            'div',
            { className: 'sp-dialog-head' },
            h('h2', { className: 'sp-dialog-title' }, skill.name),
            h(
              'button',
              { type: 'button', className: 'sp-dialog-close', 'aria-label': t('close'), onClick: onClose },
              '×',
            ),
          ),
          h(
            'div',
            { className: 'sp-fields' },
            h(Field, { label: t('description') }, h('span', { className: 'sp-value' }, skill.description)),
            skill.whenToUse
              ? h(Field, { label: t('whenToUse') }, h('span', { className: 'sp-value' }, skill.whenToUse))
              : null,
            h(
              'div',
              { style: { display: 'flex', flexWrap: 'wrap', gap: '12px 24px' } },
              h(Field, { label: t('source') }, h('span', { className: 'sp-value' }, t(skill.badge))),
              h(Field, { label: t('provider') }, h('span', { className: 'sp-value sp-mono' }, skill.provider)),
            ),
            skill.path
              ? h(
                  Field,
                  { label: t('path') },
                  h(
                    'span',
                    { className: 'sp-value sp-mono' },
                    skill.path,
                    h(
                      'button',
                      { type: 'button', className: 'sp-btn', style: { marginLeft: 8, height: 22 }, onClick: copyPath },
                      copied ? t('copied') : t('copyPath'),
                    ),
                  ),
                )
              : null,
          ),
          h(
            'div',
            { className: 'sp-rows' },
            h(
              'div',
              { className: 'sp-row' },
              h(
                'div',
                { className: 'sp-row-text' },
                h('span', { className: 'sp-row-label' }, t('modelInvocable')),
                skill.editable ? null : h('span', { className: 'sp-row-hint' }, t('locked')),
              ),
              h(Switch, {
                checked: skill.modelInvocable,
                disabled: !skill.editable || Boolean(busy),
                label: t('toggleAria', { name: skill.name }),
                title: skill.editable ? undefined : t('locked'),
                onChange: (next) => onToggle(skill, { modelInvocable: next }),
              }),
            ),
            h(
              'div',
              { className: 'sp-row' },
              h(
                'div',
                { className: 'sp-row-text' },
                h('span', { className: 'sp-row-label' }, t('userInvocable')),
                skill.editable ? null : h('span', { className: 'sp-row-hint' }, t('locked')),
              ),
              h(Switch, {
                checked: skill.userInvocable,
                disabled: !skill.editable || Boolean(busy),
                label: `${t('userInvocable')} · ${skill.name}`,
                title: skill.editable ? undefined : t('locked'),
                onChange: (next) => onToggle(skill, { userInvocable: next }),
              }),
            ),
          ),
          h(
            Field,
            { label: t('body') },
            preview.status === 'loading'
              ? h('p', { className: 'sp-empty', style: { marginTop: 8 } }, t('loading'))
              : preview.status === 'error'
                ? h('p', { className: 'sp-notice', 'data-kind': 'error', role: 'status' }, t('bodyFailed', { error: preview.error }))
                : h(
                    'pre',
                    { className: 'sp-preview', 'data-empty': preview.content.length === 0 ? 'true' : undefined },
                    preview.content.length === 0 ? '—' : preview.content + (preview.truncated ? t('truncated') : ''),
                  ),
          ),
        ),
      )
    }

    function SkillPanelPage({ t }) {
      const [state, setState] = useState({ status: 'loading', error: null, cwd: null, complete: true, skills: [], refreshing: false })
      const [query, setQuery] = useState('')
      const [limits, setLimits] = useState({})
      const [busy, setBusy] = useState({})
      const [notice, setNotice] = useState(null)
      const [detailName, setDetailName] = useState(null)
      const alive = useRef(true)
      const inFlight = useRef(null)

      const load = useCallback(async (options) => {
        const quiet = Boolean(options && options.quiet)
        if (inFlight.current) inFlight.current.abort()
        const controller = new AbortController()
        inFlight.current = controller
        if (!quiet) {
          setState((previous) => ({ ...previous, refreshing: true, error: null }))
        }
        try {
          const payload = await requestJson(apiPath('skill-panel/api/skills'), { signal: controller.signal })
          if (controller.signal.aborted || !alive.current) return null
          setState({
            status: 'ready',
            error: null,
            cwd: payload && payload.cwd ? payload.cwd : null,
            complete: !(payload && payload.complete === false),
            skills: payload && Array.isArray(payload.skills) ? payload.skills : [],
            refreshing: false,
          })
          return payload
        } catch (error) {
          if (controller.signal.aborted || !alive.current) return null
          const message = String((error && error.message) || error)
          setState((previous) => ({
            ...previous,
            status: previous.status === 'ready' ? 'ready' : 'error',
            error: message,
            refreshing: false,
          }))
          return null
        } finally {
          if (inFlight.current === controller) inFlight.current = null
        }
      }, [])

      useEffect(() => {
        alive.current = true
        void load()
        return () => {
          alive.current = false
          if (inFlight.current) inFlight.current.abort()
        }
      }, [load])

      useEffect(() => {
        const onVisible = () => {
          if (document.visibilityState === 'visible') void load({ quiet: true })
        }
        document.addEventListener('visibilitychange', onVisible)
        const timer = setInterval(() => {
          if (document.visibilityState === 'visible') void load({ quiet: true })
        }, REFRESH_MS)
        return () => {
          document.removeEventListener('visibilitychange', onVisible)
          clearInterval(timer)
        }
      }, [load])

      useEffect(() => {
        setLimits({})
      }, [query])

      useEffect(() => {
        if (detailName === null) return
        const exists = state.skills.some((skill) => skill.name === detailName)
        if (!exists && state.status === 'ready') setDetailName(null)
      }, [detailName, state.skills, state.status])

      const toggle = useCallback(
        async (skill, patch) => {
          setBusy((previous) => ({ ...previous, [skill.name]: true }))
          setNotice(null)
          setState((previous) => ({
            ...previous,
            skills: previous.skills.map((row) => (row.name === skill.name ? { ...row, ...patch } : row)),
          }))
          try {
            const payload = await requestJson(apiPath('skill-panel/api/toggle'), {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ name: skill.name, ...patch }),
            })
            setState((previous) => ({
              ...previous,
              skills: previous.skills.map((row) =>
                row.name === skill.name
                  ? {
                      ...row,
                      modelInvocable: !(payload && payload.modelInvocable === false),
                      userInvocable: !(payload && payload.userInvocable === false),
                    }
                  : row,
              ),
            }))
            // The write is done; the verification polls below must not keep the
            // control dimmed, or a successful flip looks disabled for two seconds.
            setBusy((previous) => {
              const next = { ...previous }
              delete next[skill.name]
              return next
            })
            const expectedModel = patch.modelInvocable === undefined ? skill.modelInvocable : patch.modelInvocable
            const expectedUser = patch.userInvocable === undefined ? skill.userInvocable : patch.userInvocable
            let row = null
            let matches = false
            for (let attempt = 0; attempt < 3 && !matches; attempt += 1) {
              await new Promise((resolve) => setTimeout(resolve, 700))
              const refreshed = await load({ quiet: true })
              row = refreshed && Array.isArray(refreshed.skills) ? refreshed.skills.find((entry) => entry.name === skill.name) || null : null
              matches = row !== null && row.modelInvocable === expectedModel && row.userInvocable === expectedUser
            }
            if (row !== null && !matches) {
              const blocked =
                (patch.modelInvocable === true && row.modelInvocable === false) ||
                (patch.userInvocable === true && row.userInvocable === false)
              if (blocked) setNotice({ kind: 'warn', text: t('blockedByRuntime') })
            }
          } catch (error) {
            setState((previous) => ({
              ...previous,
              skills: previous.skills.map((row) =>
                row.name === skill.name ? { ...row, modelInvocable: skill.modelInvocable, userInvocable: skill.userInvocable } : row,
              ),
            }))
            setNotice({ kind: 'error', text: t('toggleFailed', { error: String((error && error.message) || error) }) })
          } finally {
            setBusy((previous) => {
              const next = { ...previous }
              delete next[skill.name]
              return next
            })
          }
        },
        [load, t],
      )

      const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase()
        if (needle.length === 0) return state.skills
        return state.skills.filter((skill) => {
          const haystack = [skill.name, skill.description, skill.whenToUse || '', skill.path || '']
          return haystack.join('\n').toLowerCase().includes(needle)
        })
      }, [query, state.skills])

      const groups = useMemo(() => {
        const buckets = { user: [], project: [], plugin: [], builtin: [] }
        for (const skill of filtered) {
          const bucket = buckets[skill.group] || buckets.builtin
          bucket.push(skill)
        }
        return GROUP_ORDER.map((id) => ({ id, label: t(GROUP_LABEL[id]), skills: buckets[id] })).filter((group) => group.skills.length > 0)
      }, [filtered, t])

      const detailSkill = detailName === null ? null : state.skills.find((skill) => skill.name === detailName) || null

      const head = h(
        'header',
        { className: 'sp-head' },
        h(
          'div',
          { className: 'sp-heading' },
          h(
            'div',
            { className: 'sp-title-row' },
            h('h1', { className: 'sp-title' }, t('title')),
            state.status === 'ready' ? h('span', { className: 'sp-count' }, String(state.skills.length)) : null,
          ),
          h('p', { className: 'sp-intro' }, t('intro')),
          state.cwd ? h('p', { className: 'sp-cwd' }, t('cwdHint', { cwd: state.cwd })) : null,
        ),
        h(
          'div',
          { className: 'sp-tools' },
          h(
            'label',
            { className: 'sp-search' },
            h('span', { className: 'sp-search-glyph' }, h(SearchGlyph)),
            h('input', {
              className: 'sp-input',
              type: 'search',
              value: query,
              placeholder: t('search'),
              'aria-label': t('search'),
              onChange: (event) => setQuery(event.target.value),
            }),
          ),
          h(
            'button',
            { type: 'button', className: 'sp-btn', disabled: state.refreshing, onClick: () => void load() },
            t('refresh'),
          ),
        ),
      )

      const body = (() => {
        if (state.status === 'loading') {
          return h(
            'div',
            { className: 'sp-groups' },
            h('div', { className: 'sp-grid' }, [0, 1, 2, 3, 4, 5].map((index) => h('div', { key: index, className: 'sp-skeleton' }))),
          )
        }
        if (state.status === 'error') {
          return h(
            'div',
            { className: 'sp-notice', 'data-kind': 'error' },
            h('span', { role: 'status' }, t('loadFailed', { error: state.error })),
            h('button', { type: 'button', className: 'sp-btn', style: { marginLeft: 12 }, onClick: () => void load() }, t('retry')),
          )
        }
        if (groups.length === 0) {
          return h('p', { className: 'sp-empty' }, state.skills.length === 0 ? t('empty') : t('noMatch'))
        }
        return h(
          'div',
          { className: 'sp-groups' },
          state.error
            ? h('p', { className: 'sp-notice', 'data-kind': 'error', role: 'status' }, t('loadFailed', { error: state.error }))
            : null,
          state.complete ? null : h('p', { className: 'sp-notice', 'data-kind': 'warn', role: 'status' }, t('partial')),
          groups.map((group) => {
            const limit = limits[group.id] === undefined ? PAGE_SIZE : limits[group.id]
            const shown = group.skills.slice(0, limit)
            const remaining = group.skills.length - shown.length
            return h(
              'section',
              { className: 'sp-group', key: group.id },
              h(
                'div',
                { className: 'sp-group-head' },
                h('span', null, group.label),
                h('span', { className: 'sp-group-count' }, String(group.skills.length)),
              ),
              h(
                'div',
                { className: 'sp-grid' },
                shown.map((skill) =>
                  h(Card, {
                    key: skill.name,
                    skill,
                    t,
                    busy: Boolean(busy[skill.name]),
                    onToggle: toggle,
                    onOpen: (name) => setDetailName(name),
                  }),
                ),
                remaining > 0
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'sp-more',
                        onClick: () => setLimits((previous) => ({ ...previous, [group.id]: limit + PAGE_SIZE })),
                      },
                      t('loadMore', { n: remaining }),
                    )
                  : null,
              ),
            )
          }),
        )
      })()

      return h(
        'div',
        { className: 'sp-root' },
        h('style', null, CSS),
        h(
          'div',
          { className: 'sp-col' },
          head,
          body,
          notice ? h('div', { className: 'sp-notice', 'data-kind': notice.kind, role: 'status', 'aria-live': 'polite' }, notice.text) : null,
        ),
        detailSkill
          ? h(DetailDialog, {
              skill: detailSkill,
              t,
              busy: Boolean(busy[detailSkill.name]),
              onToggle: toggle,
              onClose: () => setDetailName(null),
            })
          : null,
      )
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, 'zh', zh), 'skill-panel: zh dictionary')
      ctx.effect(() => ctx.locale.register(NS, 'en', en), 'skill-panel: en dictionary')
      const t = ctx.locale.bind(NS)
      ctx.slots.inject('main', () =>
        ctx.slots.register({ name: 'main', key: PANEL_ID, locale: NS, registrant: 'skill-panel', inject: () => ({ t }) }, SkillPanelPage),
      )
      ctx.slots.inject('sidebar.panellist', () =>
        ctx.slots.register(
          { name: 'sidebar.panellist', id: PANEL_ID, order: 0.5, label: () => t('panel'), locale: NS, registrant: 'skill-panel' },
          SkillPanelIcon,
        ),
      )
    }

    return { inject: ['slots', 'locale'], apply }
  },
})
