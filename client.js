/**
 * dsh-session-manager — 会话管理工作台（Client 半）
 *
 * 通过 DSH client 的标准 slots 入口注册左侧导航图标与主面板：
 *   - sidebar.panellist  -> 导航图标
 *   - main               -> key 为 'session-manager' 的工作台
 * 所有数据与操作通过同源 /session-manager/api/* 与 Host 半通讯。
 */
window.__ModuleLoader__.load({
  id: '@diaohw/dsh-session-manager',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useMemo, useRef, useCallback } = React

    const PANEL_ID = 'session-manager'
    const API_ROOT = '/session-manager/api'
    const MAX_TITLE_LENGTH = 120
    const MAX_WORKSPACE_TITLE_LENGTH = 80

    const ICON_PATHS = {
      folder: [
        'M3.5 7.5A2.5 2.5 0 0 1 6 5h3.7l2 2.2H18a2.5 2.5 0 0 1 2.5 2.5v7.8A2.5 2.5 0 0 1 18 20H6a2.5 2.5 0 0 1-2.5-2.5z',
      ],
      chats: [
        'M7.5 15.5H4l-1.8 2.2v-9A2.9 2.9 0 0 1 5.1 5.8h6.1a2.9 2.9 0 0 1 2.9 2.9v3.9a2.9 2.9 0 0 1-2.9 2.9z',
        'M10.8 12.4h6.1a2.9 2.9 0 0 1 2.9 2.9v6.4L18 19.4h-4.5a2.9 2.9 0 0 1-2.7-2.9z',
      ],
      chat: [
        'M20.5 11.5a8.2 8.2 0 0 1-8.4 8.1H7l-4.2 1.8 1.3-4.3A8.2 8.2 0 1 1 20.5 11.5z',
        'M8 10.5h8M8 14h5',
      ],
      plus: ['M12 5v14M5 12h14'],
      search: ['M20 20l-4.2-4.2', 'M17.6 11.2a6.4 6.4 0 1 1-12.8 0 6.4 6.4 0 0 1 12.8 0z'],
      refresh: [
        'M20 12a8 8 0 0 1-14.3 5M4 12a8 8 0 0 1 14.3-5',
        'M18.5 3.5v4.2h-4.2M5.5 20.5v-4.2h4.2',
      ],
      edit: [
        'M4 20l4.1-.9L19 8.2a2 2 0 0 0-2.8-2.8L5.3 16.3z',
        'M14.5 7l2.8 2.8',
      ],
      trash: [
        'M4.5 7h15M9.5 7V4.8h5V7M7 7l.8 12.2h8.4L17 7M10 11v5M14 11v5',
      ],
      move: [
        'M3.5 8A2.5 2.5 0 0 1 6 5.5h3.5l2 2H18A2.5 2.5 0 0 1 20.5 10v7A2.5 2.5 0 0 1 18 19.5H6A2.5 2.5 0 0 1 3.5 17z',
        'M9 13h7M13 9.8l3.2 3.2-3.2 3.2',
      ],
      close: ['M6 6l12 12M18 6L6 18'],
      alert: ['M12 3.7 22 20H2z', 'M12 9v5.1M12 17.3h.01'],
      info: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M12 11v6M12 7.5h.01'],
      clock: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z', 'M12 7.5v5l3 1.8'],
      pin: ['M9 4h6l-1 5 3 2v2H7v-2l3-2z', 'M12 13v7'],
      archive: [
        'M4 8.5h16v10.7A1.8 1.8 0 0 1 18.2 21H5.8A1.8 1.8 0 0 1 4 19.2z',
        'M3 4h18v4.5H3zM9.5 12.5h5',
      ],
      activity: ['M3 12h4l2.2-6 5.3 12 2.3-6H21'],
      check: ['M5 12.5l4.5 4.5L19.5 6.7'],
      copy: ['M9 9h10v10H9z', 'M5 15V5h10'],
      inbox: [
        'M4 5h16v14H4z',
        'M4 13h4.5l1.6 2.5h3.8l1.6-2.5H20',
      ],
      layers: ['M12 3.5 3 8.5l9 5 9-5z', 'M3 12.5l9 5 9-5M3 16.5l9 5 9-5'],
      sparkles: [
        'M12 3l1.3 4.2L17.5 9l-4.2 1.8L12 15l-1.3-4.2L6.5 9l4.2-1.8z',
        'M19 15l.7 2 2.1.8-2.1.8L19 21l-.7-2.4-2.1-.8 2.1-.8zM5 4l.6 1.6L7.2 6.2l-1.6.6L5 8.5l-.6-1.7L2.8 6.2l1.6-.6z',
      ],
      arrowRight: ['M4 12h15M13 6l6 6-6 6'],
      chevronRight: ['M9 5l7 7-7 7'],
    }

    function Icon({ name, size = 18, strokeWidth = 1.75 }) {
      const paths = ICON_PATHS[name] || []
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
          className: 'sm-icon',
        },
        paths.map((d, index) => h('path', { key: index, d })),
      )
    }

    function RailIcon({ size = 22, active = false }) {
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          'aria-hidden': 'true',
          className: active ? 'sm-rail-icon is-active' : 'sm-rail-icon',
        },
        h('path', {
          d: 'M4.2 7.6A2.6 2.6 0 0 1 6.8 5h3.6l2.1 2.3h4.8a2.6 2.6 0 0 1 2.6 2.6v7.5a2.6 2.6 0 0 1-2.6 2.6H6.8a2.6 2.6 0 0 1-2.6-2.6z',
          stroke: 'currentColor',
          strokeWidth: 1.65,
          strokeLinejoin: 'round',
        }),
        h('path', {
          d: 'M8.2 12h7.6M8.2 15.3h4.6',
          stroke: 'currentColor',
          strokeWidth: 1.65,
          strokeLinecap: 'round',
        }),
        h('circle', {
          cx: 17.3,
          cy: 17.6,
          r: 2.25,
          fill: active ? 'currentColor' : 'none',
          stroke: 'currentColor',
          strokeWidth: 1.65,
        }),
      )
    }

    const ERROR_TEXT = {
      'session-not-found': '该会话不存在，可能已经被删除或移动。请刷新列表后再试。',
      'workspace-not-found': '该工作区已不存在，请刷新后再试。',
      'session-live': '该会话正在运行。请先停止当前轮次，再进行移动或删除。',
      'session-unload-unavailable': '未能释放这个已停止的会话，请刷新页面后再试。',
      'session-unload-failed': detail => `无法释放这个已停止的会话${detail ? `：${detail}` : ''}，请刷新页面后再试。`,
      'session-busy': '会话文件暂时被占用，请稍等片刻后再试一次。',
      'same-workspace': '会话已经在这个工作区中了。',
      'workspace-path-missing': '目标工作区的目录不存在或无法访问，请确认目录仍然存在。',
      'workspace-exists': detail => `已有相同目录的工作区${detail ? `「${detail}」` : ''}，直接使用它即可。`,
      'workspace-create-failed': detail => `无法使用该目录${detail ? `：${detail}` : '，请检查路径和权限。'}`,
      'path-not-found': '选择的目录不存在，请重新选择。',
      'path-not-directory': '这个路径不是文件夹，请重新选择一个目录。',
      'path-not-allowed': '不能将会话存储目录登记为工作区。',
      'invalid-path': '请输入有效的目录路径。',
      'invalid-title': '标题格式无效，请换一个标题。',
      'empty-title': '标题不能为空，请输入至少一个可见字符。',
      'session-path-conflict': '目标工作区中已经存在这个会话的目录，请刷新后重试。',
      'payload-too-large': '输入内容过长，请缩短后重试。',
      'invalid-json': '请求格式无效，请重试。',
      'internal-error': '操作没有完成，请稍后重试。',
    }

    function errorText(code, detail, fallback) {
      const entry = ERROR_TEXT[code]
      if (typeof entry === 'function') return entry(detail || '')
      if (typeof entry === 'string') return entry
      if (fallback) return String(fallback)
      if (detail) return String(detail)
      return '操作没有完成，请稍后重试。'
    }

    async function apiRequest(method, suffix, payload) {
      const options = { method, cache: 'no-store', credentials: 'same-origin' }
      if (payload !== undefined) {
        options.headers = { 'content-type': 'application/json' }
        options.body = JSON.stringify(payload)
      }
      let response
      try {
        response = await fetch(API_ROOT + suffix, options)
      } catch (error) {
        throw new Error('无法连接会话管理服务，请确认插件已启用并刷新页面。')
      }
      let data = null
      try {
        data = await response.json()
      } catch (error) {
        data = null
      }
      if (!response.ok || !data || data.ok !== true) {
        throw new Error(errorText(data && data.code, data && data.detail, data && data.message))
      }
      return data
    }

    function fullTime(ts) {
      if (!Number.isFinite(ts)) return '未知时间'
      try {
        return new Intl.DateTimeFormat('zh-CN', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
        }).format(new Date(ts))
      } catch (error) {
        return new Date(ts).toLocaleString()
      }
    }

    function relativeTime(ts) {
      if (!Number.isFinite(ts)) return '未知时间'
      const diff = Date.now() - ts
      if (diff < 0) return '刚刚'
      if (diff < 60 * 1000) return '刚刚'
      if (diff < 60 * 60 * 1000) return Math.floor(diff / 60000) + ' 分钟前'
      if (diff < 24 * 60 * 60 * 1000) return Math.floor(diff / 3600000) + ' 小时前'
      if (diff < 7 * 24 * 60 * 60 * 1000) return Math.floor(diff / 86400000) + ' 天前'
      const date = new Date(ts)
      const now = new Date()
      if (date.getFullYear() === now.getFullYear()) {
        return date.getMonth() + 1 + '月' + date.getDate() + '日'
      }
      return date.getFullYear() + '年' + (date.getMonth() + 1) + '月' + date.getDate() + '日'
    }

    function formatBytes(value) {
      if (!Number.isFinite(value) || value < 0) return ''
      if (value < 1024) return value + ' B'
      if (value < 1024 * 1024) return (value / 1024).toFixed(value < 10240 ? 1 : 0) + ' KB'
      return (value / 1024 / 1024).toFixed(1) + ' MB'
    }

    function shortId(id) {
      const text = String(id || '').replace(/^session[-_:]/i, '')
      return '#' + (text.length > 12 ? text.slice(0, 12) + '…' : text)
    }

    function pathTail(p) {
      if (!p) return ''
      const normalized = String(p).replace(/\\/g, '/')
      if (normalized.length <= 34) return normalized
      const pieces = normalized.split('/').filter(Boolean)
      return '…/' + pieces.slice(-2).join('/')
    }

    function clearButtonStyle() {
      return {
        font: 'inherit',
        color: 'inherit',
        background: 'none',
        border: 0,
        padding: 0,
        margin: 0,
        cursor: 'pointer',
      }
    }

    function Modal({ title, description, icon, tone, onClose, children, wide }) {
      useEffect(() => {
        function onKeyDown(event) {
          if (event.key === 'Escape') {
            event.stopPropagation()
            onClose()
          }
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [onClose])
      return h(
        'div',
        {
          className: 'sm-overlay',
          onMouseDown(event) {
            if (event.target === event.currentTarget) onClose()
          },
        },
        h(
          'section',
          {
            className: 'sm-modal' + (wide ? ' sm-modal-wide' : ''),
            role: 'dialog',
            'aria-modal': 'true',
            'aria-label': title,
          },
          h(
            'button',
            {
              type: 'button',
              className: 'sm-modal-close',
              'aria-label': '关闭对话框',
              onClick: onClose,
            },
            h(Icon, { name: 'close', size: 18 }),
          ),
          h(
            'div',
            { className: 'sm-modal-head' },
            icon
              ? h(
                  'span',
                  { className: 'sm-modal-badge ' + (tone || 'blue') },
                  h(Icon, { name: icon, size: 24 }),
                )
              : null,
            h(
              'div',
              { className: 'sm-modal-heading' },
              h('h2', { className: 'sm-modal-title' }, title),
              description ? h('p', { className: 'sm-modal-desc' }, description) : null,
            ),
          ),
          children,
        ),
      )
    }

    function Button({ variant, icon, children, className, ...rest }) {
      return h(
        'button',
        {
          type: 'button',
          className: 'sm-btn' + (variant ? ' sm-btn-' + variant : '') + (className ? ' ' + className : ''),
          ...rest,
        },
        icon ? h(Icon, { name: icon, size: 16 }) : null,
        children ? h('span', null, children) : null,
      )
    }

    function RenameSessionDialog({ session, onClose, onSubmit }) {
      const [value, setValue] = useState(session.title || '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const inputRef = useRef(null)

      useEffect(() => {
        const timer = window.setTimeout(() => {
          if (inputRef.current) {
            inputRef.current.focus()
            inputRef.current.select()
          }
        }, 40)
        return () => window.clearTimeout(timer)
      }, [])

      async function submit(event) {
        event.preventDefault()
        if (busy) return
        if (!value.trim()) {
          setError('请输入会话名称。')
          inputRef.current && inputRef.current.focus()
          return
        }
        setError('')
        setBusy(true)
        try {
          await onSubmit(value)
          onClose()
        } catch (err) {
          setError(err && err.message ? err.message : '保存失败，请重试。')
        } finally {
          setBusy(false)
        }
      }

      return h(
        Modal,
        {
          title: '编辑会话名称',
          description: '设置一个清晰的标题，方便以后快速找到这段对话。',
          icon: 'edit',
          tone: 'blue',
          onClose: busy ? () => {} : onClose,
        },
        h(
          'form',
          { onSubmit: submit, className: 'sm-form' },
          h(
            'label',
            { className: 'sm-field' },
            h('span', { className: 'sm-field-label' }, '会话名称'),
            h('input', {
              ref: inputRef,
              className: 'sm-input',
              value,
              onChange: event => setValue(event.target.value),
              placeholder: '例如：上线计划评审',
              maxLength: MAX_TITLE_LENGTH,
              autoComplete: 'off',
              disabled: busy,
              'aria-label': '会话名称',
            }),
            h(
              'span',
              { className: 'sm-field-foot' },
              h('span', null, '保存后会固定为你设置的标题，不再自动生成。'),
              h('span', { className: 'sm-counter' }, value.length + ' / ' + MAX_TITLE_LENGTH),
            ),
          ),
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busy }, '取消'),
            h(
              Button,
              { variant: 'primary', type: 'submit', disabled: busy || !value.trim() },
              busy ? '保存中…' : '保存名称',
            ),
          ),
        ),
      )
    }

    function RenameWorkspaceDialog({ workspace, onClose, onSubmit }) {
      const [value, setValue] = useState(workspace.title || '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const inputRef = useRef(null)

      useEffect(() => {
        const timer = window.setTimeout(() => {
          if (inputRef.current) {
            inputRef.current.focus()
            inputRef.current.select()
          }
        }, 40)
        return () => window.clearTimeout(timer)
      }, [])

      async function submit(event) {
        event.preventDefault()
        if (busy) return
        if (!value.trim()) {
          setError('请输入工作区名称。')
          return
        }
        setError('')
        setBusy(true)
        try {
          await onSubmit(value)
          onClose()
        } catch (err) {
          setError(err && err.message ? err.message : '保存失败，请重试。')
        } finally {
          setBusy(false)
        }
      }

      return h(
        Modal,
        {
          title: '编辑工作区名称',
          description: '只修改显示名称，不会移动或重命名磁盘上的目录。',
          icon: 'folder',
          tone: 'violet',
          onClose: busy ? () => {} : onClose,
        },
        h(
          'form',
          { onSubmit: submit, className: 'sm-form' },
          h(
            'div',
            { className: 'sm-path-box', title: workspace.path },
            h(Icon, { name: 'folder', size: 15 }),
            h('span', null, workspace.path),
          ),
          h(
            'label',
            { className: 'sm-field' },
            h('span', { className: 'sm-field-label' }, '工作区名称'),
            h('input', {
              ref: inputRef,
              className: 'sm-input',
              value,
              onChange: event => setValue(event.target.value),
              placeholder: '例如：产品设计',
              maxLength: MAX_WORKSPACE_TITLE_LENGTH,
              autoComplete: 'off',
              disabled: busy,
              'aria-label': '工作区名称',
            }),
            h(
              'span',
              { className: 'sm-field-foot' },
              h('span', null, '名称用于工作区列表和会话归属提示。'),
              h('span', { className: 'sm-counter' }, value.length + ' / ' + MAX_WORKSPACE_TITLE_LENGTH),
            ),
          ),
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busy }, '取消'),
            h(
              Button,
              { variant: 'primary', type: 'submit', disabled: busy || !value.trim() },
              busy ? '保存中…' : '保存名称',
            ),
          ),
        ),
      )
    }

    function CreateWorkspaceDialog({ onClose, onSubmit, initialPath, pickDirectory }) {
      const [pathValue, setPathValue] = useState(initialPath || '')
      const [titleValue, setTitleValue] = useState('')
      const [busy, setBusy] = useState(false)
      const [choosing, setChoosing] = useState(false)
      const [error, setError] = useState('')
      const pickButtonRef = useRef(null)

      useEffect(() => {
        const timer = window.setTimeout(() => {
          if (pickButtonRef.current) pickButtonRef.current.focus()
        }, 40)
        return () => window.clearTimeout(timer)
      }, [])

      async function chooseDirectory() {
        if (busy || choosing) return
        if (typeof pickDirectory !== 'function') {
          setError('当前环境不支持选择目录，请刷新页面后再试。')
          return
        }
        setError('')
        setChoosing(true)
        try {
          const selected = await pickDirectory()
          if (typeof selected === 'string' && selected.trim()) {
            setPathValue(selected.trim())
            setError('')
          }
        } catch (err) {
          setError(err && err.message ? err.message : '无法打开目录选择器，请重试。')
        } finally {
          setChoosing(false)
        }
      }

      async function submit(event) {
        event.preventDefault()
        if (busy || choosing) return
        if (!pathValue.trim()) {
          setError('请先选择一个工作区目录。')
          pickButtonRef.current && pickButtonRef.current.focus()
          return
        }
        setError('')
        setBusy(true)
        try {
          await onSubmit(pathValue.trim(), titleValue.trim())
          onClose()
        } catch (err) {
          setError(err && err.message ? err.message : '创建失败，请重试。')
        } finally {
          setBusy(false)
        }
      }

      return h(
        Modal,
        {
          title: '新建工作区',
          description: '把一个项目目录登记为工作区，之后就可以把会话移动到这里。',
          icon: 'plus',
          tone: 'green',
          onClose: busy ? () => {} : onClose,
          wide: true,
        },
        h(
          'form',
          { onSubmit: submit, className: 'sm-form' },
          h(
            'label',
            { className: 'sm-field' },
            h('span', { className: 'sm-field-label' }, '工作区目录'),
            h(
              'div',
              { className: 'sm-dir-picker' },
              h(
                'div',
                {
                  className: 'sm-dir-value' + (pathValue ? ' has-value' : ''),
                  title: pathValue || undefined,
                  'aria-label': '已选择的工作区目录路径',
                },
                h(Icon, { name: 'folder', size: 17 }),
                h('span', null, pathValue || '尚未选择目录'),
              ),
              h(
                'button',
                {
                  ref: pickButtonRef,
                  type: 'button',
                  className: 'sm-btn sm-btn-soft sm-dir-pick-btn',
                  onClick: chooseDirectory,
                  disabled: busy || choosing,
                  'aria-label': '选择工作区目录',
                },
                h(Icon, { name: 'folder', size: 15 }),
                choosing ? '正在选择…' : pathValue ? '更换目录' : '选择目录',
              ),
            ),
            h(
              'span',
              { className: 'sm-field-foot' },
              h('span', null, '请选择一个已经存在的项目目录；不会修改或删除其中的文件。'),
            ),
          ),
          h(
            'label',
            { className: 'sm-field' },
            h('span', { className: 'sm-field-label' }, '显示名称（可选）'),
            h('input', {
              className: 'sm-input',
              value: titleValue,
              onChange: event => setTitleValue(event.target.value),
              placeholder: '留空时使用目录名',
              maxLength: MAX_WORKSPACE_TITLE_LENGTH,
              autoComplete: 'off',
              disabled: busy,
              'aria-label': '工作区显示名称',
            }),
          ),
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busy }, '取消'),
            h(
              Button,
              { variant: 'primary', type: 'submit', icon: 'plus', disabled: busy || choosing || !pathValue.trim() },
              busy ? '创建中…' : '创建工作区',
            ),
          ),
        ),
      )
    }

    function MoveSessionDialog({ session, workspaces, onClose, onSubmit, onCreateWorkspace }) {
      const currentId = session.workspaceId
      const candidates = workspaces.filter(workspace => workspace.id !== currentId)
      const [selected, setSelected] = useState(candidates.length === 1 ? candidates[0].id : '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const current = workspaces.find(workspace => workspace.id === currentId)

      async function submit(event) {
        event.preventDefault()
        if (busy) return
        if (!selected) {
          setError('请选择一个目标工作区。')
          return
        }
        setError('')
        setBusy(true)
        try {
          await onSubmit(selected)
          onClose()
        } catch (err) {
          setError(err && err.message ? err.message : '移动失败，请重试。')
        } finally {
          setBusy(false)
        }
      }

      return h(
        Modal,
        {
          title: '移动会话',
          description: '把会话归到另一个工作区。会话内容与标题都会保留。',
          icon: 'move',
          tone: 'blue',
          onClose: busy ? () => {} : onClose,
          wide: true,
        },
        h(
          'form',
          { onSubmit: submit, className: 'sm-form' },
          h(
            'div',
            { className: 'sm-moving-session' },
            h('span', { className: 'sm-moving-glyph' }, h(Icon, { name: 'chat', size: 19 })),
            h(
              'div',
              { className: 'sm-moving-copy' },
              h('strong', null, session.title || '未命名会话'),
              h('span', null, '当前：' + (current ? current.title : '未归属工作区')),
            ),
          ),
          h('div', { className: 'sm-field-label' }, '选择目标工作区'),
          candidates.length === 0
            ? h(
                'div',
                { className: 'sm-move-empty' },
                h(Icon, { name: 'layers', size: 28 }),
                h('strong', null, '还没有可以移入的工作区'),
                h('p', null, '先创建另一个工作区，再把这段对话归过去。'),
                h(
                  Button,
                  { variant: 'soft', icon: 'plus', onClick: onCreateWorkspace, disabled: busy },
                  '先新建一个工作区',
                ),
              )
            : h(
                'div',
                { className: 'sm-radio-list', role: 'radiogroup', 'aria-label': '目标工作区' },
                candidates.map(workspace =>
                  h(
                    'label',
                    {
                      key: workspace.id,
                      className: 'sm-radio-card' + (selected === workspace.id ? ' is-selected' : ''),
                    },
                    h('input', {
                      type: 'radio',
                      name: 'session-manager-move-target',
                      value: workspace.id,
                      checked: selected === workspace.id,
                      onChange: () => {
                        setSelected(workspace.id)
                        setError('')
                      },
                      disabled: busy,
                    }),
                    h('span', { className: 'sm-radio-icon' }, h(Icon, { name: 'folder', size: 19 })),
                    h(
                      'span',
                      { className: 'sm-radio-copy' },
                      h('strong', null, workspace.title || '未命名工作区'),
                      h('span', { title: workspace.path }, workspace.path),
                    ),
                    h('span', { className: 'sm-radio-check' }, h(Icon, { name: 'check', size: 15 })),
                  ),
                ),
              ),
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(
              Button,
              { variant: 'ghost', onClick: onClose, disabled: busy },
              '取消',
            ),
            candidates.length > 0
              ? h(
                  Button,
                  { variant: 'primary', type: 'submit', icon: 'move', disabled: busy || !selected },
                  busy ? '移动中…' : '移动到此处',
                )
              : null,
          ),
        ),
      )
    }

    function DeleteSessionDialog({ session, workspace, onClose, onConfirm }) {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')

      async function confirm() {
        if (busy || session.running) return
        setError('')
        setBusy(true)
        try {
          await onConfirm()
          onClose()
        } catch (err) {
          setError(err && err.message ? err.message : '删除失败，请重试。')
        } finally {
          setBusy(false)
        }
      }

      return h(
        Modal,
        {
          title: '永久删除这个会话？',
          icon: 'trash',
          tone: 'danger',
          onClose: busy ? () => {} : onClose,
        },
        h(
          'div',
          { className: 'sm-danger-body' },
          h(
            'div',
            { className: 'sm-delete-target' },
            h('span', { className: 'sm-delete-glyph' }, h(Icon, { name: 'chat', size: 20 })),
            h(
              'div',
              null,
              h('strong', null, session.title || '未命名会话'),
              h(
                'span',
                null,
                (workspace ? workspace.title : '未归属工作区') +
                  ' · ' +
                  relativeTime(session.updatedAt) +
                  (session.sizeBytes ? ' · ' + formatBytes(session.sizeBytes) : ''),
              ),
            ),
          ),
          h(
            'div',
            { className: 'sm-warning-box' },
            h(Icon, { name: 'alert', size: 19 }),
            h(
              'p',
              null,
              '此操作会永久删除该会话的本地记录（包含对话历史与数据文件），无法撤销。',
            ),
          ),
          session.running
            ? h(
                'p',
                { className: 'sm-form-error', role: 'alert' },
                h(Icon, { name: 'info', size: 15 }),
                '这个会话正在运行。请先停止当前轮次，然后刷新列表后再删除。',
              )
            : null,
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busy }, '取消'),
            h(
              Button,
              {
                variant: 'danger',
                icon: 'trash',
                onClick: confirm,
                disabled: busy || session.running,
              },
              busy ? '正在删除…' : '永久删除',
            ),
          ),
        ),
      )
    }

    function SessionTurnsDialog({ session, anchorMessageId, onClose, onChanged, onDeleted }) {
      const [turns, setTurns] = useState([])
      const [running, setRunning] = useState(Boolean(session.running))
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busyTurn, setBusyTurn] = useState(null)
      const [confirmTurn, setConfirmTurn] = useState(null)
      const confirmRowRef = useRef(null)

      async function loadTurns() {
        setLoading(true)
        setError('')
        try {
          const result = await apiRequest('POST', '/session/turns', { sessionId: session.id })
          const loadedTurns = Array.isArray(result.turns) ? result.turns : []
          setTurns(loadedTurns)
          setRunning(Boolean(result.running))
          if (anchorMessageId) {
            const anchor = loadedTurns.find(item =>
              Array.isArray(item.messageIds) && item.messageIds.includes(anchorMessageId),
            )
            if (anchor) setConfirmTurn(anchor.turn)
          }
        } catch (err) {
          setError(err && err.message ? err.message : '读取问答失败，请重试。')
        } finally {
          setLoading(false)
        }
      }

      useEffect(() => {
        loadTurns()
      }, [session.id])

      useEffect(() => {
        if (confirmTurn !== null && confirmRowRef.current && typeof confirmRowRef.current.scrollIntoView === 'function') {
          confirmRowRef.current.scrollIntoView({ block: 'nearest' })
        }
      }, [confirmTurn])

      async function removeTurn(item) {
        if (busyTurn !== null) return
        setError('')
        setBusyTurn(item.turn)
        try {
          await apiRequest('POST', '/session/turn/delete', { sessionId: session.id, turn: item.turn })
          setConfirmTurn(null)
          await loadTurns()
          if (onChanged) await onChanged()
          if (onDeleted) onDeleted(item.turn)
        } catch (err) {
          setError(err && err.message ? err.message : '删除问答失败，请重试。')
        } finally {
          setBusyTurn(null)
        }
      }

      const disabled = busyTurn !== null || running

      return h(
        Modal,
        {
          title: '删除问答',
          description: '选择一轮问答，将它的问题与回复从这段会话中一起删除。',
          icon: 'chat',
          tone: 'danger',
          wide: true,
          onClose: busyTurn !== null ? () => {} : onClose,
        },
        h(
          'div',
          { className: 'sm-danger-body' },
          h(
            'div',
            { className: 'sm-delete-target' },
            h('span', { className: 'sm-delete-glyph' }, h(Icon, { name: 'chat', size: 20 })),
            h(
              'div',
              null,
              h('strong', null, session.title || '未命名会话'),
              h('span', null, loading ? '正在读取会话记录…' : turns.length + ' 轮问答'),
            ),
          ),
          h(
            'div',
            { className: 'sm-warning-box' },
            h(Icon, { name: 'alert', size: 19 }),
            h(
              'p',
              null,
              '删除后会永久移除该轮提问及回复，且无法撤销。会话中的其他问答会保留。',
            ),
          ),
          running
            ? h(
                'p',
                { className: 'sm-form-error', role: 'alert' },
                h(Icon, { name: 'info', size: 15 }),
                '这个会话正在运行。请先停止当前轮次，再回来删除问答。',
              )
            : null,
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          loading
            ? h('p', { className: 'sm-field-label' }, '正在读取问答…')
            : turns.length === 0
              ? h('p', { className: 'sm-field-label' }, '这个会话中没有可删除的问答。')
              : h(
                  'div',
                  {
                    role: 'list',
                    style: {
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      maxHeight: '46vh',
                      overflowY: 'auto',
                    },
                  },
                  turns.map(item =>
                    h(
                      'div',
                      {
                        key: item.turn,
                        ref: confirmTurn === item.turn ? confirmRowRef : null,
                        role: 'listitem',
                        style: {
                          display: 'flex',
                          alignItems: 'center',
                          gap: '10px',
                          padding: '9px 10px',
                          border: '1px solid var(--sm-border, rgba(128,128,128,.28))',
                          borderRadius: '10px',
                        },
                      },
                      h(
                        'span',
                        { style: { flex: '0 0 auto', fontSize: '12px', opacity: 0.7 } },
                        '第 ' + item.turn + ' 轮',
                      ),
                      h(
                        'div',
                        { style: { flex: '1', minWidth: 0 } },
                        h(
                          'div',
                          {
                            title: item.prompt || '',
                            style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                          },
                          item.prompt || '（无文本提问）',
                        ),
                        h(
                          'div',
                          { style: { fontSize: '12px', opacity: 0.65 } },
                          item.endSeq === null ? '未完成' : '已完成',
                        ),
                      ),
                      confirmTurn === item.turn
                        ? h(
                            'div',
                            { style: { display: 'flex', gap: '6px', flex: '0 0 auto' } },
                            h(
                              Button,
                              { variant: 'ghost', disabled, onClick: () => setConfirmTurn(null) },
                              '取消',
                            ),
                            h(
                              Button,
                              {
                                variant: 'danger',
                                icon: 'trash',
                                disabled,
                                onClick: () => removeTurn(item),
                              },
                              busyTurn === item.turn ? '删除中…' : '确认删除',
                            ),
                          )
                        : h(
                            Button,
                            {
                              variant: 'danger',
                              icon: 'trash',
                              disabled,
                              onClick: () => setConfirmTurn(item.turn),
                            },
                            '删除',
                          ),
                    ),
                  ),
                ),
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busyTurn !== null }, '关闭'),
          ),
        ),
      )
    }

    function DeleteTurnConfirmDialog({ session, anchorMessageId, anchorTurn, onClose, onChanged, onDeleted }) {
      const [turnInfo, setTurnInfo] = useState(null)
      const [running, setRunning] = useState(Boolean(session.running))
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)

      useEffect(() => {
        let cancelled = false
        setLoading(true)
        setError('')
        setTurnInfo(null)
        apiRequest('POST', '/session/turns', { sessionId: session.id })
          .then(result => {
            if (cancelled) return
            const loadedTurns = Array.isArray(result.turns) ? result.turns : []
            let target = null
            if (Number.isInteger(anchorTurn)) {
              target = loadedTurns.find(item => item.turn === anchorTurn) || null
            } else if (anchorMessageId) {
              target = loadedTurns.find(item =>
                Array.isArray(item.messageIds) && item.messageIds.includes(anchorMessageId),
              ) || null
            }
            setRunning(Boolean(result.running))
            setTurnInfo(target)
            if (!target) setError('没有找到这条回复对应的问答。')
          })
          .catch(err => {
            if (!cancelled) setError(err && err.message ? err.message : '读取问答失败，请重试。')
          })
          .finally(() => {
            if (!cancelled) setLoading(false)
          })
        return () => {
          cancelled = true
        }
      }, [session.id, anchorMessageId, anchorTurn])

      async function confirm() {
        if (busy || loading || running || !turnInfo) return
        setError('')
        setBusy(true)
        try {
          await apiRequest('POST', '/session/turn/delete', { sessionId: session.id, turn: turnInfo.turn })
        } catch (err) {
          setError(err && err.message ? err.message : '删除问答失败，请重试。')
          setBusy(false)
          return
        }
        if (onDeleted) onDeleted(turnInfo.turn)
        try {
          if (onChanged) await onChanged()
        } catch (err) {
          console.warn('[dsh-session-manager] refresh after deleting a turn failed', err)
        }
        setBusy(false)
        if (onClose) onClose()
      }

      const disabled = busy || loading || running || !turnInfo

      return h(
        Modal,
        {
          title: '确认删除这轮问答？',
          description: '只会删除这一轮的提问和完整回复，会话中的其他问答会保留。',
          icon: 'trash',
          tone: 'danger',
          onClose: busy ? () => {} : onClose,
        },
        h(
          'div',
          { className: 'sm-danger-body' },
          h(
            'div',
            { className: 'sm-delete-target' },
            h('span', { className: 'sm-delete-glyph' }, h(Icon, { name: 'chat', size: 20 })),
            h(
              'div',
              null,
              h('strong', null, session.title || '未命名会话'),
              h(
                'span',
                null,
                loading
                  ? '正在定位这一轮问答…'
                  : turnInfo
                    ? '第 ' + turnInfo.turn + ' 轮问答'
                    : '未找到对应问答',
              ),
            ),
          ),
          turnInfo
            ? h(
                'p',
                { className: 'sm-turn-confirm-prompt', title: turnInfo.prompt || '' },
                turnInfo.prompt || '（无文本提问）',
              )
            : null,
          h(
            'div',
            { className: 'sm-warning-box' },
            h(Icon, { name: 'alert', size: 19 }),
            h('p', null, '删除后会永久移除这一轮的提问及回复，且无法撤销。'),
          ),
          running
            ? h(
                'p',
                { className: 'sm-form-error', role: 'alert' },
                h(Icon, { name: 'info', size: 15 }),
                '这个会话正在运行。请先停止当前轮次，再回来删除问答。',
              )
            : null,
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busy }, '取消'),
            h(
              Button,
              { variant: 'danger', icon: 'trash', onClick: confirm, disabled },
              busy ? '正在删除…' : '确认删除',
            ),
          ),
        ),
      )
    }

    function EditMessageResendDialog({ session, messageId, onClose, onEdited }) {
      const [info, setInfo] = useState(null)
      const [running, setRunning] = useState(Boolean(session.running))
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [busy, setBusy] = useState(false)

      useEffect(() => {
        let cancelled = false
        setLoading(true)
        setError('')
        setInfo(null)
        apiRequest('POST', '/session/message/edit-preview', { sessionId: session.id, messageId })
          .then(result => {
            if (cancelled) return
            setInfo(result)
            setRunning(Boolean(result.running))
          })
          .catch(err => {
            if (!cancelled) setError(err && err.message ? err.message : '读取原消息失败，请重试。')
          })
          .finally(() => {
            if (!cancelled) setLoading(false)
          })
        return () => {
          cancelled = true
        }
      }, [session.id, messageId])

      async function confirm() {
        if (busy || loading || running || !info) return
        setError('')
        setBusy(true)
        let result
        try {
          result = await apiRequest('POST', '/session/message/edit', { sessionId: session.id, messageId })
        } catch (err) {
          setError(err && err.message ? err.message : '编辑重发失败，请重试。')
          setBusy(false)
          return
        }
        try {
          if (onEdited) await onEdited(result)
        } catch (err) {
          setError('原消息已删除，但回填输入框失败：' + (err && err.message ? err.message : '请手动重新输入上方原文。'))
          setBusy(false)
          return
        }
        setBusy(false)
        if (onClose) onClose()
      }

      const disabled = busy || loading || running || !info
      const affectedTurns = info && Number.isFinite(info.affectedTurns) ? info.affectedTurns : 0

      return h(
        Modal,
        {
          title: '编辑并重新发送这条消息？',
          description: '会从这条消息开始截断当前对话分支，并把原始内容填回输入框。',
          icon: 'edit',
          tone: 'danger',
          onClose: busy ? () => {} : onClose,
        },
        h(
          'div',
          { className: 'sm-danger-body' },
          h(
            'div',
            { className: 'sm-delete-target' },
            h('span', { className: 'sm-delete-glyph' }, h(Icon, { name: 'chat', size: 20 })),
            h(
              'div',
              null,
              h('strong', null, session.title || '未命名会话'),
              h(
                'span',
                null,
                loading
                  ? '正在读取原消息…'
                  : info
                    ? '第 ' + info.turn + ' 轮 · 将移除本消息及其后共 ' + affectedTurns + ' 轮问答'
                    : '未找到可编辑的消息',
              ),
            ),
          ),
          info
            ? h(
                'div',
                { className: 'sm-edit-preview' },
                h('span', { className: 'sm-edit-preview-label' }, '原始消息内容'),
                h('p', { className: 'sm-edit-preview-text' }, info.text || '（空消息）'),
              )
            : null,
          info
            ? h(
                'div',
                { className: 'sm-warning-box' },
                h(Icon, { name: 'alert', size: 19 }),
                h(
                  'p',
                  null,
                  '本消息及其之后的 ' + affectedTurns + ' 轮问答会被永久删除，且无法撤销。原始内容会填回输入框，并替换输入框里已有的草稿文字。',
                ),
              )
            : null,
          running
            ? h(
                'p',
                { className: 'sm-form-error', role: 'alert' },
                h(Icon, { name: 'info', size: 15 }),
                '这个会话正在运行。请先停止当前轮次，再回来编辑重发。',
              )
            : null,
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busy }, '取消'),
            h(
              Button,
              { variant: 'danger', icon: 'edit', onClick: confirm, disabled },
              busy ? '正在处理…' : '删除并回填原文',
            ),
          ),
        ),
      )
    }

    function DeleteWorkspaceDialog({ workspace, sessionCount, onClose, onConfirm }) {
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')

      async function confirm() {
        if (busy) return
        setError('')
        setBusy(true)
        try {
          await onConfirm()
          onClose()
        } catch (err) {
          setError(err && err.message ? err.message : '移除失败，请重试。')
        } finally {
          setBusy(false)
        }
      }

      return h(
        Modal,
        {
          title: '移除这个工作区？',
          description: '工作区将从列表中移除，但它关联的会话会继续保留。',
          icon: 'folder',
          tone: 'danger',
          onClose: busy ? () => {} : onClose,
        },
        h(
          'div',
          { className: 'sm-danger-body' },
          h(
            'div',
            { className: 'sm-delete-target' },
            h('span', { className: 'sm-delete-glyph sm-delete-glyph-amber' }, h(Icon, { name: 'folder', size: 20 })),
            h(
              'div',
              null,
              h('strong', null, workspace.title || '未命名工作区'),
              h('span', { title: workspace.path }, workspace.path),
            ),
          ),
          h(
            'div',
            { className: 'sm-safe-box' },
            h(Icon, { name: 'info', size: 19 }),
            h(
              'div',
              null,
              h('strong', null, '不会删除磁盘文件'),
              h(
                'p',
                null,
                '项目目录和其中的文件不受影响。' +
                  (sessionCount > 0
                    ? `这里有 ${sessionCount} 个会话，移除后会转入「未归属会话」，仍可在「全部会话」中管理。`
                    : '这里暂时没有会话。'),
              ),
            ),
          ),
          error ? h('p', { className: 'sm-form-error', role: 'alert' }, h(Icon, { name: 'alert', size: 15 }), error) : null,
          h(
            'div',
            { className: 'sm-form-actions' },
            h(Button, { variant: 'ghost', onClick: onClose, disabled: busy }, '取消'),
            h(
              Button,
              {
                variant: 'danger',
                icon: 'trash',
                onClick: confirm,
                disabled: busy,
              },
              busy ? '正在移除…' : '移除工作区',
            ),
          ),
        ),
      )
    }

    function EmptyIllustration({ kind }) {
      return h(
        'div',
        { className: 'sm-empty-art', 'aria-hidden': 'true' },
        h(
          'svg',
          { width: 88, height: 88, viewBox: '0 0 88 88', fill: 'none' },
          h('circle', { cx: 44, cy: 44, r: 40, fill: 'currentColor', opacity: 0.06 }),
          kind === 'search'
            ? h(
                'g',
                { stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', fill: 'none', opacity: 0.5 },
                h('circle', { cx: 41, cy: 41, r: 17 }),
                h('path', { d: 'm54 54 13 13' }),
              )
            : h(
                'g',
                { stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', fill: 'none', opacity: 0.5 },
                h('path', { d: 'M25 33a6 6 0 0 1 6-6h10l5 5h11a6 6 0 0 1 6 6v19a6 6 0 0 1-6 6H31a6 6 0 0 1-6-6z' }),
                h('path', { d: 'M37 48h14M37 55h8' }),
              ),
        ),
      )
    }

    function ContextMenu({ menu, onClose, onAction, showDeleteSession = true }) {
      const ref = useRef(null)
      const [position, setPosition] = useState({ left: menu.x, top: menu.y })

      useEffect(() => {
        const el = ref.current
        if (!el) return
        const rect = el.getBoundingClientRect()
        const margin = 8
        setPosition({
          left: Math.max(margin, Math.min(menu.x, window.innerWidth - rect.width - margin)),
          top: Math.max(margin, Math.min(menu.y, window.innerHeight - rect.height - margin)),
        })
        const first = el.querySelector('button')
        if (first) first.focus()
      }, [menu])

      useEffect(() => {
        function onPointerDown(event) {
          if (ref.current && !ref.current.contains(event.target)) onClose()
        }
        function onKeyDown(event) {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }
        window.addEventListener('pointerdown', onPointerDown, true)
        window.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('resize', onClose)
        window.addEventListener('blur', onClose)
        return () => {
          window.removeEventListener('pointerdown', onPointerDown, true)
          window.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('resize', onClose)
          window.removeEventListener('blur', onClose)
        }
      }, [onClose])

      const isSession = menu.kind === 'session'
      const item = menu.item || {}
      const title = item.title || (isSession ? '未命名会话' : '未命名工作区')
      const entries = isSession
          ? [
            { id: 'move', icon: 'move', label: '移动会话…' },
            { id: 'rename', icon: 'edit', label: '编辑名称' },
            { id: 'turns', icon: 'chat', label: '删除问答…' },
            ...(showDeleteSession ? [{ id: 'delete', icon: 'trash', label: '删除会话', danger: true }] : []),
          ]
        : [
            { id: 'rename', icon: 'edit', label: '编辑名称' },
            { id: 'delete', icon: 'trash', label: '移除工作区', danger: true },
          ]

      return h(
        'div',
        {
          ref,
          className: 'sm-context-menu',
          role: 'menu',
          'aria-label': isSession ? '会话操作菜单' : '工作区操作菜单',
          style: { left: position.left, top: position.top },
          onContextMenu: event => event.preventDefault(),
        },
        h(
          'div',
          { className: 'sm-context-head' },
          h('span', null, isSession ? '会话操作' : '工作区操作'),
          h('strong', { title }, title),
        ),
        h(
          'div',
          { className: 'sm-context-items' },
          entries.map(entry =>
            h(
              'button',
              {
                key: entry.id,
                type: 'button',
                role: 'menuitem',
                className: 'sm-context-item' + (entry.danger ? ' is-danger' : ''),
                onClick: () => onAction(entry.id),
              },
              h(Icon, { name: entry.icon, size: 16 }),
              h('span', null, entry.label),
            ),
          ),
        ),
      )
    }

    const sessionActionListeners = new Set()
    let sessionActionView = null
    let pendingAfterWorkspaceCreate = null

    function setSessionActionView(view) {
      sessionActionView = view
      for (const listener of sessionActionListeners) listener()
    }

    function notifySessionActionError(ctx, err, fallback) {
      const message = err && err.message ? err.message : fallback
      try {
        if (ctx.contextMenus && typeof ctx.contextMenus.notify === 'function') {
          ctx.contextMenus.notify(message, false)
        }
      } catch (notifyError) {
        console.warn('[dsh-session-manager] notify failed', notifyError)
      }
    }

    async function readOverviewForAction() {
      const result = await apiRequest('GET', '/overview')
      return {
        workspaces: Array.isArray(result.workspaces) ? result.workspaces : [],
        sessions: Array.isArray(result.sessions) ? result.sessions : [],
      }
    }

    // Our host routes mutate the same workspace entities as the built-in
    // sidebar. The sidebar's ClientWorkspaceModel normally receives upserts via
    // its follow stream, but that update can trail the move response; the moved
    // session then looks missing from its target workspace until the stream
    // catches up. Feed the authoritative overview rows straight into that
    // model so the sidebar updates in the same turn as our success toast.
    function syncOfficialWorkspaces(ctx, workspaces) {
      try {
        const source = ctx.workspaces && ctx.workspaces.list
        if (!source || typeof source.upsertView !== 'function' || typeof source.getSnapshot !== 'function') return
        const seen = new Set()
        for (const workspace of Array.isArray(workspaces) ? workspaces : []) {
          if (!workspace || typeof workspace.id !== 'string' || typeof workspace.path !== 'string') continue
          source.upsertView({
            workspaceId: workspace.id,
            path: workspace.path,
            title: workspace.title || '',
            sessionIds: Array.isArray(workspace.sessionIds) ? workspace.sessionIds.slice() : [],
            createdAt: workspace.createdAt || new Date(0).toISOString(),
            updatedAt: workspace.updatedAt || new Date(0).toISOString(),
          })
          seen.add(workspace.id)
        }
        const snapshot = source.getSnapshot()
        const items = snapshot && Array.isArray(snapshot.items) ? snapshot.items : []
        for (const item of items) {
          if (
            item && typeof item.workspaceId === 'string' && !seen.has(item.workspaceId) &&
            typeof source.removeView === 'function'
          ) {
            source.removeView(item.workspaceId)
          }
        }
      } catch (err) {
        console.warn('[dsh-session-manager] sync official workspace list failed', err)
      }
    }

    async function refreshAfterSessionAction(ctx) {
      try {
        if (ctx.sessions && typeof ctx.sessions.refresh === 'function') await ctx.sessions.refresh()
      } catch (err) {
        console.warn('[dsh-session-manager] refresh official session list failed', err)
      }
      try {
        const overview = await readOverviewForAction()
        syncOfficialWorkspaces(ctx, overview.workspaces)
      } catch (err) {
        console.warn('[dsh-session-manager] sync official workspace list failed', err)
      }
      try {
        window.dispatchEvent(new CustomEvent('dsh-session-manager:changed'))
      } catch (err) {
        console.warn('[dsh-session-manager] dispatch refresh failed', err)
      }
    }

    function editableUserText(content) {
      if (typeof content === 'string') return content
      if (!Array.isArray(content) || content.length === 0) return null
      if (!content.every(block => block && block.type === 'text' && typeof block.text === 'string')) return null
      return content.map(block => block.text).join('')
    }

    function compactDraftPreview(text) {
      const oneLine = String(text || '').replace(/\s+/g, ' ').trim()
      if (!oneLine) return '（空消息）'
      return oneLine.length > 56 ? oneLine.slice(0, 55) + '…' : oneLine
    }

    function resolveSessionInput(ctx, sessionId) {
      const sessions = ctx && ctx.sessions
      if (!sessions || typeof sessions.scope !== 'function') {
        throw new Error('当前会话尚未就绪，无法访问输入框。')
      }
      const actx = sessions.scope(sessionId)
      if (!actx) throw new Error('当前会话未打开或已切换，无法访问输入框。')
      let conversation
      try {
        if (typeof actx.get === 'function') conversation = actx.get('conversation')
      } catch (err) {
        console.warn('[dsh-session-manager] resolve conversation service failed', err)
      }
      if (!conversation) conversation = ctx && ctx.conversation
      if (!conversation || !conversation.input || typeof conversation.input.for !== 'function') {
        throw new Error('聊天输入服务不可用，请刷新页面后重试。')
      }
      const input = conversation.input.for(actx)
      if (!input || typeof input.setDraft !== 'function') {
        throw new Error('聊天输入框不可用，请刷新页面后重试。')
      }
      return { actx, conversation, input }
    }

    function writeComposerDraft(ctx, sessionId, text) {
      const { input } = resolveSessionInput(ctx, sessionId)
      let snapshot
      try {
        snapshot = input.state && typeof input.state.getSnapshot === 'function' ? input.state.getSnapshot() : undefined
      } catch (err) {
        snapshot = undefined
      }
      const attachmentCount = snapshot && Array.isArray(snapshot.attachmentIds) ? snapshot.attachmentIds.length : 0
      input.setDraft(text)
      try {
        if (typeof input.focus === 'function') input.focus()
      } catch (err) {
        console.warn('[dsh-session-manager] focus composer failed', err)
      }
      try {
        if (typeof input.notify === 'function') {
          input.notify(
            'info',
            attachmentCount > 0
              ? '已将原文填回输入框；输入框原有的附件仍保留，请确认后再发送。'
              : '已将原文填回输入框，编辑后可重新发送。',
          )
        }
      } catch (err) {
        console.warn('[dsh-session-manager] composer notification failed', err)
      }
    }

    async function requeueMessageToDraft(ctx, sessionId, itemId, content) {
      const text = editableUserText(content)
      if (text === null) throw new Error('这条待发送消息包含图片或附件，暂不支持编辑重发。')
      const { conversation } = resolveSessionInput(ctx, sessionId)
      if (typeof conversation.updateQueue !== 'function') {
        throw new Error('当前会话暂不支持修改待发送队列，请刷新页面后重试。')
      }
      await conversation.updateQueue(itemId, { kind: 'remove' })
      writeComposerDraft(ctx, sessionId, text)
      return { text }
    }

    function sessionForAction(overview, sessionId, displayTitle) {
      const found = overview.sessions.find(session => session.id === sessionId)
      return found || {
        id: sessionId,
        title: displayTitle || '未命名会话',
        workspaceId: null,
        running: false,
        archived: false,
        updatedAt: Date.now(),
        sizeBytes: 0,
      }
    }

    function requestMoveSessionAction(ctx, target) {
      void (async () => {
        try {
          const overview = await readOverviewForAction()
          setSessionActionView({
            kind: 'move',
            session: sessionForAction(overview, target.sessionId, target.displayTitle),
            workspaces: overview.workspaces,
          })
        } catch (err) {
          notifySessionActionError(ctx, err, '加载工作区列表失败，请稍后重试。')
        }
      })()
    }

    function requestDeleteSessionAction(ctx, target) {
      void (async () => {
        try {
          const overview = await readOverviewForAction()
          setSessionActionView({
            kind: 'delete',
            session: sessionForAction(overview, target.sessionId, target.displayTitle),
            workspaces: overview.workspaces,
          })
        } catch (err) {
          notifySessionActionError(ctx, err, '加载会话信息失败，请稍后重试。')
        }
      })()
    }

    function requestDeleteTurnAction(ctx, sessionId, messageId) {
      void (async () => {
        try {
          const overview = await readOverviewForAction()
          setSessionActionView({
            kind: 'turn-delete',
            session: sessionForAction(overview, sessionId, '未命名会话'),
            anchorMessageId: messageId,
          })
        } catch (err) {
          notifySessionActionError(ctx, err, '加载会话信息失败，请稍后重试。')
        }
      })()
    }

    function requestDeleteTurnForTurnAction(ctx, sessionId, turnNumber) {
      void (async () => {
        try {
          const overview = await readOverviewForAction()
          setSessionActionView({
            kind: 'turn-delete',
            session: sessionForAction(overview, sessionId, '未命名会话'),
            anchorTurn: turnNumber,
          })
        } catch (err) {
          notifySessionActionError(ctx, err, '加载会话信息失败，请稍后重试。')
        }
      })()
    }

    function requestEditMessageAction(ctx, sessionId, messageId) {
      void (async () => {
        try {
          const overview = await readOverviewForAction()
          setSessionActionView({
            kind: 'message-edit',
            session: sessionForAction(overview, sessionId, '未命名会话'),
            messageId,
          })
        } catch (err) {
          notifySessionActionError(ctx, err, '加载会话信息失败，请稍后重试。')
        }
      })()
    }

    function UserMessageEditResendAction({ messageId, sessionId, managerCtx }) {
      return h(
        'button',
        {
          type: 'button',
          className: 'sm-turn-delete sm-edit-resend',
          'aria-label': '编辑重发这条消息',
          title: '删除这条消息及其后的回复，并把原文填回输入框',
          onClick: () => requestEditMessageAction(managerCtx, sessionId, messageId),
        },
        h(Icon, { name: 'edit', size: 13 }),
        h('span', null, '编辑重发'),
      )
    }

    function AssistantTurnDeleteAction({ messageId, sessionId, managerCtx }) {
      return h(
        'button',
        {
          type: 'button',
          className: 'sm-turn-delete',
          'aria-label': '删除问答',
          title: '删除该回复所属的整轮问答',
          onClick: () => requestDeleteTurnAction(managerCtx, sessionId, messageId),
        },
        h(Icon, { name: 'trash', size: 13 }),
        h('span', null, '删除问答'),
      )
    }

    function StoppedTurnDeleteAction({ turn, sessionId, managerCtx }) {
      const kind = turn && turn.end && turn.end.data && turn.end.data.reason && turn.end.data.reason.kind
      if (!kind || kind === 'completed') return null
      return h(
        'div',
        { className: 'sm-stopped-turn-delete' },
        h(
          'button',
          {
            type: 'button',
            className: 'sm-turn-delete',
            'aria-label': '删除本轮问答',
            title: '删除这一轮未完成的问答',
            onClick: () => requestDeleteTurnForTurnAction(managerCtx, sessionId, turn.turn),
          },
          h(Icon, { name: 'trash', size: 13 }),
          h('span', null, '删除本轮问答'),
        ),
      )
    }

    function QueuedMessageEditResendActions({ sessionId, useProjection, useSession, editResendQueue }) {
      const inbox = useProjection('inbox')
      const pendingSubmissions = useSession(session => session.pendingSubmissions)
      const rows = useMemo(() => {
        const list = inbox && Array.isArray(inbox['next-turn']) ? inbox['next-turn'] : []
        const pendingRequestIds = (Array.isArray(pendingSubmissions) ? pendingSubmissions : [])
          .filter(item => item && item.placement === 'transcript' && typeof item.requestId === 'string')
          .map(item => item.requestId)
        if (!pendingRequestIds.length) return list
        const alreadyInChat = new Set(pendingRequestIds)
        return list.filter(row => !(
          row && row.source && row.source.kind === 'user'
          && typeof row.source.rpcId === 'string'
          && alreadyInChat.has(row.source.rpcId)
        ))
      }, [inbox, pendingSubmissions])
      const [busyId, setBusyId] = useState(null)
      const [error, setError] = useState('')

      if (!rows.length && !error) return null

      function moveToComposer(row) {
        if (busyId !== null || !row || row.id === undefined || typeof editResendQueue !== 'function') return
        const text = editableUserText(row.content)
        if (text === null) return
        setBusyId(row.id)
        setError('')
        Promise.resolve(editResendQueue(row.id, row.content))
          .catch(err => {
            setError(err && err.message ? err.message : '移出待发送消息失败，请重试。')
          })
          .finally(() => {
            setBusyId(null)
          })
      }

      return h(
        'div',
        { className: 'sm-queue-resend-actions', role: 'group', 'aria-label': '待发送消息的编辑重发操作' },
        rows.length > 0
          ? h(
              'div',
              { className: 'sm-queue-resend-head' },
              h(Icon, { name: 'edit', size: 12 }),
              h('span', null, '待发送消息'),
            )
          : null,
        rows.map(row => {
          const text = editableUserText(row.content)
          const editable = text !== null
          const summary = editable ? compactDraftPreview(text) : '含图片或附件的消息'
          const busy = busyId !== null && busyId === row.id
          const title = editable
            ? '将这条待发送消息移出队列，把原文填回输入框后再编辑发送'
            : '这条待发送消息包含图片或附件，暂不支持编辑重发'
          return h(
            'div',
            { className: 'sm-queue-resend-row', key: row.id },
            h('span', { className: 'sm-queue-resend-preview', title: editable ? (text || '（空消息）') : summary }, summary),
            h(
              'button',
              {
                type: 'button',
                className: 'sm-turn-delete sm-edit-resend',
                'aria-label': editable
                  ? '编辑重发待发送消息：' + summary
                  : '这条待发送消息包含图片或附件，暂不支持编辑重发',
                title,
                disabled: busyId !== null || !editable,
                onClick: () => moveToComposer(row),
              },
              h(Icon, { name: 'edit', size: 13 }),
              h('span', null, busy ? '正在移出…' : '编辑重发'),
            ),
          )
        }),
        error ? h('p', { className: 'sm-queue-resend-error', role: 'alert' }, error) : null,
      )
    }

    function SessionActionsLayer({ ctx }) {
      const [, setVersion] = useState(0)

      useEffect(() => {
        const listener = () => setVersion(value => value + 1)
        sessionActionListeners.add(listener)
        return () => {
          sessionActionListeners.delete(listener)
        }
      }, [])

      const view = sessionActionView
      if (!view) return null

      if (view.kind === 'move') {
        const session = view.session
        const workspaces = view.workspaces
        return h(MoveSessionDialog, {
          session,
          workspaces,
          onClose: () => setSessionActionView(null),
          onSubmit: async workspaceId => {
            const target = workspaces.find(workspace => workspace.id === workspaceId)
            await apiRequest('POST', '/session/move', { sessionId: session.id, workspaceId })
            await refreshAfterSessionAction(ctx)
            try {
              ctx.contextMenus.notify('已移动到「' + (target ? target.title : '目标工作区') + '」', true)
            } catch (err) {
              console.warn('[dsh-session-manager] notify failed', err)
            }
          },
          onCreateWorkspace: () => {
            pendingAfterWorkspaceCreate = null
            setSessionActionView({ kind: 'create-workspace', session, workspaces })
          },
        })
      }

      if (view.kind === 'create-workspace') {
        return h(CreateWorkspaceDialog, {
          pickDirectory: ctx.uiWorkspace && typeof ctx.uiWorkspace.pickDirectory === 'function'
            ? () => ctx.uiWorkspace.pickDirectory()
            : undefined,
          onClose: () => {
            const next = pendingAfterWorkspaceCreate
            pendingAfterWorkspaceCreate = null
            setSessionActionView(next || { kind: 'move', session: view.session, workspaces: view.workspaces })
          },
          onSubmit: async (pathValue, titleValue) => {
            const payload = { path: pathValue }
            if (titleValue) payload.title = titleValue
            await apiRequest('POST', '/workspace/create', payload)
            const overview = await readOverviewForAction()
            syncOfficialWorkspaces(ctx, overview.workspaces)
            pendingAfterWorkspaceCreate = {
              kind: 'move',
              session: sessionForAction(overview, view.session.id, view.session.title),
              workspaces: overview.workspaces,
            }
            window.dispatchEvent(new CustomEvent('dsh-session-manager:changed'))
          },
        })
      }

      if (view.kind === 'delete') {
        const session = view.session
        const workspace = view.workspaces.find(workspace => workspace.id === session.workspaceId)
        return h(DeleteSessionDialog, {
          session,
          workspace,
          onClose: () => setSessionActionView(null),
          onConfirm: async () => {
            await apiRequest('POST', '/session/delete', { sessionId: session.id })
            await refreshAfterSessionAction(ctx)
            try {
              ctx.contextMenus.notify('会话已永久删除', true)
            } catch (err) {
              console.warn('[dsh-session-manager] notify failed', err)
            }
          },
        })
      }

      if (view.kind === 'turn-delete') {
        const session = view.session
        return h(DeleteTurnConfirmDialog, {
          session,
          anchorMessageId: view.anchorMessageId,
          anchorTurn: view.anchorTurn,
          onClose: () => setSessionActionView(null),
          onChanged: async () => {
            await refreshAfterSessionAction(ctx)
            try {
              const binding = ctx.sessions && typeof ctx.sessions.binding === 'function'
                ? ctx.sessions.binding(session.id)
                : undefined
              const face = binding && binding.session
              if (face && typeof face.resync === 'function') await face.resync()
            } catch (err) {
              console.warn('[dsh-session-manager] resync current conversation failed', err)
            }
          },
          onDeleted: turn => {
            try {
              ctx.contextMenus.notify('已删除第 ' + turn + ' 轮问答', true)
            } catch (err) {
              console.warn('[dsh-session-manager] notify failed', err)
            }
          },
        })
      }

      if (view.kind === 'message-edit') {
        const session = view.session
        return h(EditMessageResendDialog, {
          session,
          messageId: view.messageId,
          onClose: () => setSessionActionView(null),
          onEdited: async result => {
            await refreshAfterSessionAction(ctx)
            try {
              const binding = ctx.sessions && typeof ctx.sessions.binding === 'function'
                ? ctx.sessions.binding(session.id)
                : undefined
              const face = binding && binding.session
              if (face && typeof face.resync === 'function') await face.resync()
            } catch (err) {
              console.warn('[dsh-session-manager] resync current conversation failed', err)
            }
            if (!result || typeof result.text !== 'string') {
              throw new Error('服务未返回原始消息内容。')
            }
            writeComposerDraft(ctx, session.id, result.text)
            try {
              ctx.contextMenus.notify('已删除原消息及其后的回复，原文已填回输入框', true)
            } catch (err) {
              console.warn('[dsh-session-manager] notify failed', err)
            }
          },
        })
      }

      return null
    }

    function ManagerPage({ ctx, onClose, showDeleteSession }) {
      const [data, setData] = useState(null)
      const [loading, setLoading] = useState(true)
      const [refreshing, setRefreshing] = useState(false)
      const [error, setError] = useState('')
      const [workspaceFilter, setWorkspaceFilter] = useState('all')
      const [statusFilter, setStatusFilter] = useState('active')
      const [query, setQuery] = useState('')
      const [dialog, setDialog] = useState(null)
      const [contextMenu, setContextMenu] = useState(null)
      const [toast, setToast] = useState(null)
      const loadSeq = useRef(0)
      const toastTimer = useRef(null)
      const toastSeq = useRef(0)

      const showToast = useCallback((text, kind = 'success') => {
        const serial = ++toastSeq.current
        setToast({ text, kind, serial })
        if (toastTimer.current) window.clearTimeout(toastTimer.current)
        toastTimer.current = window.setTimeout(() => {
          if (toastSeq.current === serial) setToast(null)
        }, 4200)
      }, [])

      const closeContextMenu = useCallback(() => setContextMenu(null), [])

      useEffect(() => {
        return () => {
          if (toastTimer.current) window.clearTimeout(toastTimer.current)
        }
      }, [])

      const loadOverview = useCallback(async (silent = false) => {
        const serial = ++loadSeq.current
        if (silent) setRefreshing(true)
        else setLoading(true)
        try {
          const result = await apiRequest('GET', '/overview')
          if (serial !== loadSeq.current) return
          setData({
            workspaces: Array.isArray(result.workspaces) ? result.workspaces : [],
            sessions: Array.isArray(result.sessions) ? result.sessions : [],
          })
          syncOfficialWorkspaces(ctx, result.workspaces)
          setError('')
        } catch (err) {
          if (serial !== loadSeq.current) return
          setError(err && err.message ? err.message : '加载失败，请重试。')
        } finally {
          if (serial === loadSeq.current) {
            setLoading(false)
            setRefreshing(false)
          }
        }
      }, [])

      useEffect(() => {
        loadOverview()
      }, [loadOverview])

      useEffect(() => {
        const onExternalChange = () => {
          loadOverview(true)
        }
        window.addEventListener('dsh-session-manager:changed', onExternalChange)
        return () => window.removeEventListener('dsh-session-manager:changed', onExternalChange)
      }, [loadOverview])

      async function refreshOfficialLists() {
        try {
          const service = ctx.sessions
          if (service && typeof service.refresh === 'function') await service.refresh()
        } catch (err) {
          console.warn('[dsh-session-manager] refresh official session list failed', err)
        }
      }

      async function afterChange() {
        await refreshOfficialLists()
        await loadOverview(true)
      }

      const workspaces = data ? data.workspaces : []
      const sessions = data ? data.sessions : []

      useEffect(() => {
        if (!data) return
        if (
          workspaceFilter !== 'all' &&
          workspaceFilter !== 'unassigned' &&
          !data.workspaces.some(workspace => workspace.id === workspaceFilter)
        ) {
          setWorkspaceFilter('all')
        }
      }, [data, workspaceFilter])

      const workspaceById = useMemo(() => {
        const map = new Map()
        for (const workspace of workspaces) map.set(workspace.id, workspace)
        return map
      }, [workspaces])

      const workspaceCounts = useMemo(() => {
        const counts = new Map()
        for (const session of sessions) {
          if (session.workspaceId) counts.set(session.workspaceId, (counts.get(session.workspaceId) || 0) + 1)
        }
        return counts
      }, [sessions])

      const unassignedCount = sessions.filter(session => !session.workspaceId).length
      const liveCount = sessions.filter(session => session.running).length
      const archivedCount = sessions.filter(session => session.archived).length
      const selectedWorkspace = workspaceFilter !== 'all' && workspaceFilter !== 'unassigned'
        ? workspaceById.get(workspaceFilter)
        : null

      const scopeSessions = sessions.filter(session => {
        if (workspaceFilter === 'all') return true
        if (workspaceFilter === 'unassigned') return !session.workspaceId
        return session.workspaceId === workspaceFilter
      })
      const statusCounts = {
        all: scopeSessions.length,
        active: scopeSessions.filter(session => !session.archived).length,
        archived: scopeSessions.filter(session => session.archived).length,
      }
      const normalizedQuery = query.trim().toLowerCase()
      const visibleSessions = scopeSessions
        .filter(session => {
          if (statusFilter === 'active') return !session.archived
          if (statusFilter === 'archived') return session.archived
          return true
        })
        .filter(session => {
          if (!normalizedQuery) return true
          const owner = workspaceById.get(session.workspaceId)
          const haystack = [session.title || '未命名会话', session.id, session.cwd || '', owner ? owner.title : '']
            .join(' ')
            .toLowerCase()
          return haystack.includes(normalizedQuery)
        })
        .sort((a, b) => {
          if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1
          if (Boolean(b.running) !== Boolean(a.running)) return b.running ? 1 : -1
          return (b.updatedAt || 0) - (a.updatedAt || 0)
        })

      const filterTitle = workspaceFilter === 'all'
        ? '全部会话'
        : workspaceFilter === 'unassigned'
          ? '未归属会话'
          : selectedWorkspace
            ? selectedWorkspace.title
            : '工作区'
      const filterSubtitle = workspaceFilter === 'all'
        ? '跨工作区查看所有对话，直接编辑、移动或清理。'
        : workspaceFilter === 'unassigned'
          ? '这些会话还没有被归入工作区，你可以把它们移动到合适的位置。'
          : selectedWorkspace
            ? selectedWorkspace.path
            : ''

      function clearFilters() {
        setQuery('')
        setStatusFilter('active')
      }

      async function submitSessionRename(session, title) {
        await apiRequest('POST', '/session/rename', { sessionId: session.id, title })
        await afterChange()
        showToast('会话名称已更新')
      }

      async function submitWorkspaceRename(workspace, title) {
        await apiRequest('POST', '/workspace/rename', { workspaceId: workspace.id, title })
        await afterChange()
        showToast('工作区名称已更新')
      }

      async function submitWorkspaceCreate(pathValue, title) {
        const result = await apiRequest('POST', '/workspace/create', {
          path: pathValue,
          ...(title ? { title } : {}),
        })
        if (result.id) setWorkspaceFilter(result.id)
        await afterChange()
        showToast('工作区已创建')
      }

      async function submitSessionMove(session, workspaceId) {
        const target = workspaceById.get(workspaceId)
        await apiRequest('POST', '/session/move', { sessionId: session.id, workspaceId })
        await afterChange()
        showToast('已移动到「' + (target ? target.title : '目标工作区') + '」')
      }

      async function confirmSessionDelete(session) {
        await apiRequest('POST', '/session/delete', { sessionId: session.id })
        await afterChange()
        showToast('会话已永久删除')
      }

      async function confirmWorkspaceDelete(workspace) {
        await apiRequest('POST', '/workspace/delete', { workspaceId: workspace.id })
        if (workspaceFilter === workspace.id) setWorkspaceFilter('all')
        await afterChange()
        showToast('工作区已移除，磁盘文件与会话记录均已保留')
      }

      function openMoveDialog(session) {
        setDialog({ type: 'move-session', session })
      }

      function openDeleteSession(session) {
        if (session.running) {
          setDialog({ type: 'delete-session', session })
          return
        }
        setDialog({ type: 'delete-session', session })
      }

      function handleQuickCreateFromMove() {
        setDialog({ type: 'create-workspace' })
      }

      function openSessionContextMenu(event, session) {
        event.preventDefault()
        event.stopPropagation()
        setContextMenu({ kind: 'session', item: session, x: event.clientX, y: event.clientY })
      }

      function openWorkspaceContextMenu(event, workspace) {
        event.preventDefault()
        event.stopPropagation()
        setContextMenu({ kind: 'workspace', item: workspace, x: event.clientX, y: event.clientY })
      }

      function handleContextAction(action) {
        const menu = contextMenu
        setContextMenu(null)
        if (!menu) return
        const item = menu.item
        if (menu.kind === 'session') {
          if (action === 'move') openMoveDialog(item)
          else if (action === 'rename') setDialog({ type: 'rename-session', session: item })
          else if (action === 'turns') setDialog({ type: 'session-turns', session: item })
          else if (action === 'delete') openDeleteSession(item)
        } else {
          if (action === 'rename') setDialog({ type: 'rename-workspace', workspace: item })
          else if (action === 'delete') setDialog({ type: 'delete-workspace', workspace: item })
        }
      }

      const rootClass = 'sm-app'

      return h(
        'div',
        { className: rootClass },
        h(
          'div',
          { className: 'sm-shell' },
          h(
            'header',
            { className: 'sm-header' },
            h(
              'div',
              { className: 'sm-title-wrap' },
              h(
                'span',
                { className: 'sm-title-mark', 'aria-hidden': 'true' },
                h(Icon, { name: 'layers', size: 25 }),
              ),
              h(
                'div',
                null,
                h('div', { className: 'sm-eyebrow' }, 'SESSION MANAGER'),
                h('h1', { className: 'sm-title' }, '会话管理'),
                h('p', { className: 'sm-subtitle' }, '理清工作区，让每一段对话都归位。'),
              ),
            ),
            h(
              'div',
              { className: 'sm-header-actions' },
              h(
                'button',
                {
                  type: 'button',
                  className: 'sm-btn sm-btn-soft sm-refresh-btn',
                  onClick: () => loadOverview(true),
                  disabled: loading || refreshing,
                  title: '重新读取工作区与会话',
                },
                h(Icon, { name: 'refresh', size: 16 }),
                h('span', null, refreshing ? '同步中…' : '刷新'),
              ),
              onClose
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'sm-icon-btn sm-close-panel',
                      onClick: onClose,
                      title: '关闭会话管理面板',
                      'aria-label': '关闭会话管理面板',
                    },
                    h(Icon, { name: 'close', size: 19 }),
                  )
                : null,
            ),
          ),
          error && data
            ? h(
                'div',
                { className: 'sm-banner', role: 'alert' },
                h(Icon, { name: 'alert', size: 17 }),
                h('span', null, '刷新失败：' + error),
                h(
                  'button',
                  { type: 'button', className: 'sm-link-btn', onClick: () => loadOverview(true) },
                  '重试',
                ),
              )
            : null,
          !data && loading
            ? h(
                'div',
                { className: 'sm-loading', role: 'status' },
                h('div', { className: 'sm-spinner sm-spinner-lg' }),
                h('strong', null, '正在整理你的会话…'),
                h('span', null, '读取工作区、会话和标题信息'),
              )
            : !data && error
              ? h(
                  'div',
                  { className: 'sm-fatal', role: 'alert' },
                  h('span', { className: 'sm-fatal-icon' }, h(Icon, { name: 'alert', size: 28 })),
                  h('h2', null, '暂时读不到会话数据'),
                  h('p', null, error),
                  h(
                    Button,
                    { variant: 'primary', icon: 'refresh', onClick: () => loadOverview() },
                    '重新加载',
                  ),
                )
              : h(
                  React.Fragment,
                  null,
                  h(
                    'section',
                    { className: 'sm-stats', 'aria-label': '总览' },
                    [
                      {
                        key: 'workspaces',
                        label: '工作区',
                        value: workspaces.length,
                        hint: '已登记的项目目录',
                        icon: 'folder',
                        tone: 'violet',
                      },
                      {
                        key: 'sessions',
                        label: '会话总数',
                        value: sessions.length,
                        hint: liveCount > 0 ? liveCount + ' 个正在运行' : '当前没有运行中的会话',
                        icon: 'chats',
                        tone: 'blue',
                      },
                      {
                        key: 'unassigned',
                        label: '未归属会话',
                        value: unassignedCount,
                        hint: unassignedCount > 0 ? '可以把它们移入工作区' : '所有会话都有归属',
                        icon: 'inbox',
                        tone: 'amber',
                      },
                      {
                        key: 'archived',
                        label: '已归档',
                        value: archivedCount,
                        hint: '归档不会删除记录',
                        icon: 'archive',
                        tone: 'green',
                      },
                    ].map(stat =>
                      h(
                        'div',
                        { key: stat.key, className: 'sm-stat', 'data-tone': stat.tone },
                        h('span', { className: 'sm-stat-icon' }, h(Icon, { name: stat.icon, size: 21 })),
                        h(
                          'div',
                          { className: 'sm-stat-copy' },
                          h('span', { className: 'sm-stat-label' }, stat.label),
                          h('strong', { className: 'sm-stat-value' }, stat.value),
                          h('span', { className: 'sm-stat-hint' }, stat.hint),
                        ),
                      ),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'sm-board' },
                    h(
                      'aside',
                      { className: 'sm-side', 'aria-label': '工作区导航' },
                      h(
                        'div',
                        { className: 'sm-side-head' },
                        h(
                          'div',
                          null,
                          h('div', { className: 'sm-side-overline' }, 'WORKSPACES'),
                          h('h2', { className: 'sm-side-title' }, '工作区'),
                        ),
                        h(
                          'button',
                          {
                            type: 'button',
                            className: 'sm-side-add',
                            onClick: () => setDialog({ type: 'create-workspace' }),
                            title: '新建工作区',
                          },
                          h(Icon, { name: 'plus', size: 16 }),
                          h('span', null, '新建'),
                        ),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'sm-scope' + (workspaceFilter === 'all' ? ' is-active' : ''),
                          onClick: () => setWorkspaceFilter('all'),
                        },
                        h('span', { className: 'sm-scope-icon' }, h(Icon, { name: 'chats', size: 19 })),
                        h(
                          'span',
                          { className: 'sm-scope-copy' },
                          h('strong', null, '全部会话'),
                          h('span', null, '查看所有对话'),
                        ),
                        h('span', { className: 'sm-scope-count' }, sessions.length),
                      ),
                      h(
                        'div',
                        { className: 'sm-side-divider' },
                        h('span', null, '我的工作区'),
                        h('span', { className: 'sm-side-divider-line' }),
                        h('span', null, workspaces.length),
                      ),
                      h(
                        'div',
                        { className: 'sm-ws-list' },
                        workspaces.length === 0
                          ? h(
                              'div',
                              { className: 'sm-side-empty' },
                              h(Icon, { name: 'layers', size: 27 }),
                              h('strong', null, '还没有工作区'),
                              h('span', null, '登记一个项目目录，就可以按目录归置会话。'),
                              h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'sm-side-empty-btn',
                                  onClick: () => setDialog({ type: 'create-workspace' }),
                                },
                                h(Icon, { name: 'plus', size: 15 }),
                                '创建第一个工作区',
                              ),
                            )
                          : workspaces.map(workspace => {
                              const active = workspaceFilter === workspace.id
                              const count = workspaceCounts.get(workspace.id) || 0
                              return h(
                                'div',
                                {
                                  key: workspace.id,
                                  className: 'sm-ws' + (active ? ' is-active' : ''),
                                  onContextMenu: event => openWorkspaceContextMenu(event, workspace),
                                },
                                h(
                                  'button',
                                  {
                                    type: 'button',
                                    className: 'sm-ws-main',
                                    onClick: () => setWorkspaceFilter(workspace.id),
                                    'aria-current': active ? 'true' : undefined,
                                    title: workspace.path,
                                  },
                                  h('span', { className: 'sm-ws-icon' }, h(Icon, { name: 'folder', size: 20 })),
                                  h(
                                    'span',
                                    { className: 'sm-ws-copy' },
                                    h('strong', null, workspace.title || '未命名工作区'),
                                    h('span', null, pathTail(workspace.path)),
                                  ),
                                  h('span', { className: 'sm-ws-count' }, count),
                                ),
                                h(
                                  'span',
                                  { className: 'sm-ws-actions' },
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'sm-ws-action',
                                      title: '编辑工作区名称',
                                      'aria-label': '编辑工作区「' + (workspace.title || '未命名工作区') + '」',
                                      onClick: () => setDialog({ type: 'rename-workspace', workspace }),
                                    },
                                    h(Icon, { name: 'edit', size: 15 }),
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'sm-ws-action sm-ws-action-danger',
                                      title: '移除工作区',
                                      'aria-label': '移除工作区「' + (workspace.title || '未命名工作区') + '」',
                                      onClick: () => setDialog({ type: 'delete-workspace', workspace }),
                                    },
                                    h(Icon, { name: 'trash', size: 15 }),
                                  ),
                                ),
                              )
                            }),
                      ),
                      unassignedCount > 0
                        ? h(
                            'button',
                            {
                              type: 'button',
                              className:
                                'sm-scope sm-scope-unassigned' +
                                (workspaceFilter === 'unassigned' ? ' is-active' : ''),
                              onClick: () => setWorkspaceFilter('unassigned'),
                            },
                            h('span', { className: 'sm-scope-icon' }, h(Icon, { name: 'inbox', size: 19 })),
                            h(
                              'span',
                              { className: 'sm-scope-copy' },
                              h('strong', null, '未归属会话'),
                              h('span', null, '等待放入工作区'),
                            ),
                            h('span', { className: 'sm-scope-count' }, unassignedCount),
                          )
                        : null,
                      h(
                        'div',
                        { className: 'sm-side-foot' },
                        h(Icon, { name: 'info', size: 14 }),
                        h('span', null, '正在运行的会话无法移动或删除'),
                      ),
                    ),
                    h(
                      'main',
                      { className: 'sm-main' },
                      h(
                        'div',
                        { className: 'sm-main-head' },
                        h(
                          'div',
                          { className: 'sm-main-title-wrap' },
                          h('div', { className: 'sm-main-overline' }, 'CONVERSATIONS'),
                          h(
                            'div',
                            { className: 'sm-main-title-row' },
                            h('h2', { className: 'sm-main-title' }, filterTitle),
                            h('span', { className: 'sm-main-count' }, visibleSessions.length),
                          ),
                          h('p', { className: 'sm-main-subtitle', title: selectedWorkspace ? selectedWorkspace.path : undefined }, filterSubtitle),
                        ),
                        h(
                          'div',
                          { className: 'sm-search-box' },
                          h(Icon, { name: 'search', size: 17 }),
                          h('input', {
                            type: 'search',
                            value: query,
                            onChange: event => setQuery(event.target.value),
                            placeholder: '搜索标题、编号或路径',
                            'aria-label': '搜索会话',
                            autoComplete: 'off',
                            spellCheck: false,
                          }),
                          query
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'sm-search-clear',
                                  onClick: () => setQuery(''),
                                  'aria-label': '清空搜索',
                                },
                                h(Icon, { name: 'close', size: 14 }),
                              )
                            : null,
                        ),
                      ),
                      h(
                        'div',
                        { className: 'sm-tabs-row' },
                        h(
                          'div',
                          { className: 'sm-tabs', role: 'tablist', 'aria-label': '会话状态筛选' },
                          [
                            ['all', '全部', statusCounts.all],
                            ['active', '进行中', statusCounts.active],
                            ['archived', '已归档', statusCounts.archived],
                          ].map(([key, label, count]) =>
                            h(
                              'button',
                              {
                                key,
                                type: 'button',
                                role: 'tab',
                                'aria-selected': statusFilter === key,
                                className: 'sm-tab' + (statusFilter === key ? ' is-active' : ''),
                                onClick: () => setStatusFilter(key),
                              },
                              label,
                              h('span', { className: 'sm-tab-count' }, count),
                            ),
                          ),
                        ),
                        h(
                          'div',
                          { className: 'sm-hint' },
                          h('span', { className: 'sm-live-sample' }),
                          h('span', null, '正在运行的会话需先停止后才能移动或删除'),
                        ),
                      ),
                      visibleSessions.length === 0
                        ? h(
                            'div',
                            { className: 'sm-empty' },
                            h(EmptyIllustration, { kind: normalizedQuery ? 'search' : 'folder' }),
                            h(
                              'h3',
                              null,
                              normalizedQuery
                                ? '没有找到匹配的会话'
                                : workspaceFilter === 'all' && statusFilter === 'all' && sessions.length === 0
                                  ? '还没有可管理的会话'
                                  : workspaceFilter !== 'all' && workspaceFilter !== 'unassigned' && statusCounts.all === 0
                                    ? '这个工作区还没有会话'
                                    : '这里暂时没有会话',
                            ),
                            h(
                              'p',
                              null,
                              normalizedQuery
                                ? '换一个关键词试试，或清空搜索条件查看全部会话。'
                                : workspaceFilter === 'all' && sessions.length === 0
                                  ? '开始一段对话后，它会自动出现在这里。'
                                  : workspaceFilter !== 'all' && workspaceFilter !== 'unassigned' && statusCounts.all === 0
                                    ? '去「全部会话」选择一个会话，点击「移动」把它带到这里。'
                                    : statusFilter === 'active' && statusCounts.archived > 0
                                      ? '这个范围内没有进行中的会话，可以切换到「已归档」查看。'
                                      : '调整筛选条件后再看看。',
                            ),
                            h(
                              'div',
                              { className: 'sm-empty-actions' },
                              query
                                ? h(Button, { variant: 'primary', icon: 'close', onClick: () => setQuery('') }, '清空搜索')
                                : null,
                              !query && statusFilter !== 'all'
                                ? h(Button, { variant: 'soft', onClick: () => setStatusFilter('all') }, '查看全部状态')
                                : null,
                              !query && workspaceFilter !== 'all' && statusCounts.all === 0
                                ? h(
                                    Button,
                                    { variant: 'primary', icon: 'chats', onClick: () => setWorkspaceFilter('all') },
                                    '查看全部会话',
                                  )
                                : null,
                              normalizedQuery && statusFilter !== 'all'
                                ? h(Button, { variant: 'ghost', onClick: clearFilters }, '重置筛选')
                                : null,
                            ),
                          )
                        : h(
                            'div',
                            { className: 'sm-session-list' },
                            visibleSessions.map((session, index) => {
                              const workspace = workspaceById.get(session.workspaceId)
                              const tone = ['blue', 'violet', 'teal', 'amber', 'rose'][index % 5]
                              return h(
                                'article',
                                {
                                  key: session.id,
                                  className: 'sm-session',
                                  onContextMenu: event => openSessionContextMenu(event, session),
                                },
                                h(
                                  'span',
                                  { className: 'sm-session-glyph', 'data-tone': tone },
                                  h(Icon, { name: 'chat', size: 20 }),
                                  session.running ? h('span', { className: 'sm-live-pin', title: '运行中' }) : null,
                                ),
                                h(
                                  'div',
                                  { className: 'sm-session-body' },
                                  h(
                                    'div',
                                    { className: 'sm-session-heading' },
                                    h(
                                      'h3',
                                      { className: 'sm-session-title', title: session.title || '未命名会话' },
                                      session.title || '未命名会话',
                                    ),
                                    session.running
                                      ? h(
                                          'span',
                                          { className: 'sm-badge sm-badge-live' },
                                          h('span', { className: 'sm-live-sample' }),
                                          '运行中',
                                        )
                                      : null,
                                    session.pinned
                                      ? h('span', { className: 'sm-badge sm-badge-pin' }, h(Icon, { name: 'pin', size: 12 }), '已置顶')
                                      : null,
                                    session.archived
                                      ? h('span', { className: 'sm-badge sm-badge-archive' }, h(Icon, { name: 'archive', size: 12 }), '已归档')
                                      : null,
                                  ),
                                  h(
                                    'div',
                                    { className: 'sm-session-meta' },
                                    h(
                                      'span',
                                      { className: 'sm-meta-item sm-meta-workspace' },
                                      h(Icon, { name: 'folder', size: 13 }),
                                      h('span', null, workspace ? workspace.title : '未归属工作区'),
                                    ),
                                    h(
                                      'span',
                                      { className: 'sm-meta-item', title: fullTime(session.updatedAt) },
                                      h(Icon, { name: 'clock', size: 13 }),
                                      h('span', null, relativeTime(session.updatedAt)),
                                    ),
                                    Number.isFinite(session.eventCount)
                                      ? h('span', { className: 'sm-meta-item sm-meta-extra' }, session.eventCount + ' 条记录')
                                      : null,
                                    session.sizeBytes
                                      ? h('span', { className: 'sm-meta-item sm-meta-extra' }, formatBytes(session.sizeBytes))
                                      : null,
                                    h(
                                      'span',
                                      { className: 'sm-session-code', title: session.id },
                                      shortId(session.id),
                                    ),
                                  ),
                                ),
                                h(
                                  'div',
                                  { className: 'sm-session-actions' },
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'sm-session-action',
                                      onClick: () => openMoveDialog(session),
                                      'aria-label': '移动会话「' + (session.title || '未命名会话') + '」',
                                      title: '移动会话',
                                    },
                                    h(Icon, { name: 'move', size: 15 }),
                                    h('span', null, '移动'),
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'sm-session-action',
                                      onClick: () => setDialog({ type: 'session-turns', session }),
                                      'aria-label': '删除问答「' + (session.title || '未命名会话') + '」',
                                      title: '删除问答',
                                    },
                                    h(Icon, { name: 'chat', size: 15 }),
                                    h('span', null, '问答'),
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'sm-session-action',
                                      onClick: () => setDialog({ type: 'rename-session', session }),
                                      'aria-label': '编辑会话名称「' + (session.title || '未命名会话') + '」',
                                      title: '编辑会话名称',
                                    },
                                    h(Icon, { name: 'edit', size: 15 }),
                                    h('span', null, '编辑'),
                                  ),
                                  h(
                                    'button',
                                    {
                                      type: 'button',
                                      className: 'sm-session-action sm-session-action-danger',
                                      onClick: () => openDeleteSession(session),
                                      'aria-label': '删除会话「' + (session.title || '未命名会话') + '」',
                                      title: session.running ? '正在运行的会话需先停止再删除' : '删除会话',
                                    },
                                    h(Icon, { name: 'trash', size: 15 }),
                                  ),
                                ),
                              )
                            }),
                          ),
                    ),
                  ),
                ),
        ),
        dialog && dialog.type === 'rename-session'
          ? h(RenameSessionDialog, {
              session: dialog.session,
              onClose: () => setDialog(null),
              onSubmit: title => submitSessionRename(dialog.session, title),
            })
          : null,
        dialog && dialog.type === 'rename-workspace'
          ? h(RenameWorkspaceDialog, {
              workspace: dialog.workspace,
              onClose: () => setDialog(null),
              onSubmit: title => submitWorkspaceRename(dialog.workspace, title),
            })
          : null,
        dialog && dialog.type === 'create-workspace'
          ? h(CreateWorkspaceDialog, {
              onClose: () => setDialog(null),
              onSubmit: submitWorkspaceCreate,
              pickDirectory: () => ctx.uiWorkspace.pickDirectory(),
            })
          : null,
        dialog && dialog.type === 'move-session'
          ? h(MoveSessionDialog, {
              session: dialog.session,
              workspaces,
              onClose: () => setDialog(null),
              onSubmit: workspaceId => submitSessionMove(dialog.session, workspaceId),
              onCreateWorkspace: handleQuickCreateFromMove,
            })
          : null,
        dialog && dialog.type === 'session-turns'
          ? h(SessionTurnsDialog, {
              session: dialog.session,
              onClose: () => setDialog(null),
              onChanged: afterChange,
              onDeleted: turn => showToast('已删除第 ' + turn + ' 轮问答'),
            })
          : null,
        dialog && dialog.type === 'delete-session'
          ? h(DeleteSessionDialog, {
              session: dialog.session,
              workspace: dialog.session.workspaceId ? workspaceById.get(dialog.session.workspaceId) : null,
              onClose: () => setDialog(null),
              onConfirm: () => confirmSessionDelete(dialog.session),
            })
          : null,
        dialog && dialog.type === 'delete-workspace'
          ? h(DeleteWorkspaceDialog, {
              workspace: dialog.workspace,
              sessionCount: workspaceCounts.get(dialog.workspace.id) || 0,
              onClose: () => setDialog(null),
              onConfirm: () => confirmWorkspaceDelete(dialog.workspace),
            })
          : null,
        toast
          ? h(
              'div',
              {
                key: toast.serial,
                className: 'sm-toast' + (toast.kind === 'error' ? ' sm-toast-error' : ''),
                role: 'status',
                'aria-live': 'polite',
              },
              h(Icon, { name: toast.kind === 'error' ? 'alert' : 'check', size: 17 }),
              h('span', null, toast.text),
            )
          : null,
        contextMenu
          ? h(ContextMenu, {
              menu: contextMenu,
              onClose: closeContextMenu,
              onAction: handleContextAction,
              showDeleteSession: showDeleteSession ? showDeleteSession() : true,
            })
          : null,
      )
    }

    const CSS = `
.sm-app {
  --sm-accent: var(--dsw-alias-state-business-primary, #4d63f6);
  --sm-text: var(--dsw-alias-label-primary, #171923);
  --sm-muted: var(--dsw-alias-label-secondary, #5f6678);
  --sm-faint: var(--dsw-alias-label-tertiary, #8a91a3);
  --sm-surface: var(--dsw-alias-bg-layer-1, #ffffff);
  --sm-surface-2: var(--dsw-alias-bg-layer-2, #f6f7fb);
  --sm-border: var(--dsw-alias-border-l2, rgba(15, 23, 42, .09));
  --sm-border-strong: var(--dsw-alias-border-l4, rgba(15, 23, 42, .16));
  --sm-danger: var(--dsw-alias-state-error-primary, #d73c45);
  --sm-success: #0d9f6d;
  position: relative;
  box-sizing: border-box;
  height: 100%;
  min-height: 0;
  overflow-y: auto;
  color: var(--sm-text);
  background:
    radial-gradient(1000px 520px at 104% -8%, color-mix(in srgb, #536dfe 14%, transparent), transparent 66%),
    radial-gradient(700px 420px at -8% 100%, color-mix(in srgb, #27b7a2 8%, transparent), transparent 70%),
    var(--dsw-alias-bg-base, #f6f7fb);
  font-family: inherit;
  font-size: 14px;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}
.sm-app *, .sm-app *::before, .sm-app *::after { box-sizing: border-box; }
.sm-app button, .sm-app input { font: inherit; }
.sm-app button { -webkit-tap-highlight-color: transparent; }
.sm-app button:focus-visible, .sm-app input:focus-visible {
  outline: 2px solid var(--sm-accent);
  outline-offset: 2px;
}
.sm-icon { flex: 0 0 auto; display: block; }
.sm-shell { max-width: 1320px; margin: 0 auto; padding: 30px 34px 52px; }
.sm-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
.sm-title-wrap { display: flex; align-items: flex-start; gap: 16px; min-width: 0; }
.sm-title-mark {
  display: inline-flex; align-items: center; justify-content: center;
  width: 50px; height: 50px; border-radius: 16px; flex: 0 0 50px;
  color: #fff; background: linear-gradient(145deg, #5d76ff, #354dde);
  box-shadow: 0 10px 24px rgba(69, 91, 230, .28);
}
.sm-eyebrow, .sm-main-overline, .sm-side-overline {
  color: var(--sm-accent); font-size: 10.5px; font-weight: 700;
  letter-spacing: .16em; line-height: 1.3;
}
.sm-title { margin: 4px 0 2px; font-size: 28px; line-height: 1.25; letter-spacing: -.02em; font-weight: 750; }
.sm-subtitle { margin: 0; color: var(--sm-muted); font-size: 14px; }
.sm-header-actions { display: flex; align-items: center; gap: 9px; flex: 0 0 auto; }
.sm-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 36px; height: 36px; border-radius: 11px; cursor: pointer;
  border: 1px solid var(--sm-border); background: var(--sm-surface); color: var(--sm-muted);
  transition: background .16s ease, color .16s ease, border-color .16s ease;
}
.sm-icon-btn:hover { background: var(--sm-surface-2); color: var(--sm-text); border-color: var(--sm-border-strong); }
.sm-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 7px;
  min-height: 36px; padding: 0 15px; border-radius: 11px; border: 1px solid transparent;
  font-size: 13px; font-weight: 600; line-height: 1; white-space: nowrap;
  cursor: pointer; transition: background .16s ease, color .16s ease, border-color .16s ease, opacity .16s ease, transform .12s ease;
}
.sm-btn:active:not(:disabled) { transform: translateY(1px); }
.sm-btn:disabled { opacity: .48; cursor: not-allowed; }
.sm-btn-primary { color: #fff; background: linear-gradient(180deg, #5b73fb, #4158ec); box-shadow: 0 6px 16px rgba(68, 90, 236, .24); }
.sm-btn-primary:hover:not(:disabled) { background: linear-gradient(180deg, #4b63f0, #3449d5); }
.sm-btn-ghost { background: transparent; color: var(--sm-muted); }
.sm-btn-ghost:hover:not(:disabled) { background: color-mix(in srgb, var(--sm-text) 7%, transparent); color: var(--sm-text); }
.sm-btn-soft { background: var(--sm-surface); border-color: var(--sm-border); color: var(--sm-text); box-shadow: 0 1px 2px rgba(15, 23, 42, .03); }
.sm-btn-soft:hover:not(:disabled) { background: var(--sm-surface-2); border-color: var(--sm-border-strong); }
.sm-btn-danger { color: #fff; background: var(--sm-danger); box-shadow: 0 6px 16px color-mix(in srgb, var(--sm-danger) 25%, transparent); }
.sm-btn-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--sm-danger) 88%, #000); }
.sm-banner {
  display: flex; align-items: center; gap: 9px; margin: 0 0 16px; padding: 10px 14px;
  border-radius: 12px; color: var(--sm-danger); border: 1px solid color-mix(in srgb, var(--sm-danger) 25%, transparent);
  background: color-mix(in srgb, var(--sm-danger) 7%, var(--sm-surface));
  font-size: 13px;
}
.sm-banner .sm-icon { flex: 0 0 auto; }
.sm-banner span { flex: 1; }
.sm-link-btn { border: 0; background: transparent; color: inherit; font-size: 13px; font-weight: 700; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.sm-loading, .sm-fatal {
  min-height: 430px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px;
  border: 1px solid var(--sm-border); border-radius: 24px; background: var(--sm-surface);
  text-align: center; padding: 40px 24px;
}
.sm-loading strong { font-size: 16px; margin-top: 4px; }
.sm-loading span:not(.sm-spinner) { color: var(--sm-muted); font-size: 13px; }
.sm-fatal-icon {
  display: inline-flex; width: 60px; height: 60px; align-items: center; justify-content: center;
  border-radius: 18px; color: var(--sm-danger); background: color-mix(in srgb, var(--sm-danger) 10%, transparent);
}
.sm-fatal h2 { margin: 7px 0 0; font-size: 19px; }
.sm-fatal p { margin: 0 0 10px; max-width: 520px; color: var(--sm-muted); }
.sm-spinner {
  width: 15px; height: 15px; display: inline-block; border-radius: 50%;
  border: 2px solid currentColor; border-right-color: transparent; animation: sm-spin .8s linear infinite;
}
.sm-spinner-lg { width: 30px; height: 30px; border-width: 2.5px; color: var(--sm-accent); }
@keyframes sm-spin { to { transform: rotate(360deg); } }
.sm-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-bottom: 18px; }
.sm-stat {
  --tone: #4d63f6;
  display: flex; align-items: flex-start; gap: 12px; min-width: 0; padding: 15px 16px;
  border: 1px solid var(--sm-border); border-radius: 18px;
  background: linear-gradient(135deg, color-mix(in srgb, var(--tone) 8%, var(--sm-surface)) 0%, var(--sm-surface) 68%);
  box-shadow: 0 6px 20px rgba(23, 28, 45, .025);
}
.sm-stat[data-tone="violet"] { --tone: #7857e8; }
.sm-stat[data-tone="blue"] { --tone: #4376ee; }
.sm-stat[data-tone="amber"] { --tone: #d58a26; }
.sm-stat[data-tone="green"] { --tone: #17a479; }
.sm-stat-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 38px; height: 38px; flex: 0 0 38px;
  color: var(--tone); border-radius: 12px; background: color-mix(in srgb, var(--tone) 13%, transparent);
}
.sm-stat-copy { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
.sm-stat-label { color: var(--sm-muted); font-size: 12px; line-height: 1.55; }
.sm-stat-value { font-size: 25px; font-weight: 750; line-height: 1.2; letter-spacing: -.02em; }
.sm-stat-hint { color: var(--sm-faint); font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sm-board { display: grid; grid-template-columns: minmax(268px, 322px) minmax(0, 1fr); gap: 18px; align-items: start; }
.sm-side {
  position: sticky; top: 12px; min-width: 0;
  border-radius: 24px; padding: 20px 14px 14px; color: #eef2ff;
  background:
    radial-gradient(130% 68% at 100% 0%, rgba(117, 144, 255, .65) 0%, transparent 58%),
    linear-gradient(155deg, #1a2553 0%, #1d3065 56%, #233c78 100%);
  box-shadow: 0 18px 38px rgba(24, 35, 82, .22);
}
.sm-side-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; padding: 0 5px 12px; }
.sm-side-overline { color: #aebfff; font-size: 10px; }
.sm-side-title { margin: 3px 0 0; font-size: 21px; line-height: 1.25; color: #fff; font-weight: 700; }
.sm-side-add {
  display: inline-flex; align-items: center; gap: 4px; height: 31px; padding: 0 10px; border-radius: 10px;
  border: 1px solid rgba(255, 255, 255, .19); background: rgba(255, 255, 255, .11); color: #fff;
  font-size: 12px; font-weight: 600; cursor: pointer; transition: background .16s ease;
}
.sm-side-add:hover { background: rgba(255, 255, 255, .2); }
.sm-scope {
  display: flex; align-items: center; gap: 10px; width: 100%; min-width: 0; padding: 10px 10px;
  border: 1px solid transparent; border-radius: 14px; text-align: left; color: inherit;
  background: transparent; cursor: pointer; transition: background .16s ease, border-color .16s ease;
}
.sm-scope:hover { background: rgba(255, 255, 255, .08); }
.sm-scope.is-active { background: rgba(255, 255, 255, .16); border-color: rgba(255, 255, 255, .15); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .08); }
.sm-scope-icon {
  display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: 0 0 34px;
  border-radius: 11px; background: rgba(255, 255, 255, .11); color: #d3ddff;
}
.sm-scope.is-active .sm-scope-icon { background: #eef2ff; color: #3c53d9; }
.sm-scope-copy { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.4; }
.sm-scope-copy strong { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-scope-copy span { color: #aebce8; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-scope.is-active .sm-scope-copy span { color: #d9e0ff; }
.sm-scope-count {
  display: inline-flex; min-width: 24px; justify-content: center; padding: 1px 7px; border-radius: 99px;
  color: #dce4ff; background: rgba(255, 255, 255, .1); font-size: 11px; line-height: 1.65; font-weight: 600;
}
.sm-scope.is-active .sm-scope-count { background: rgba(255, 255, 255, .18); color: #fff; }
.sm-side-divider { display: flex; align-items: center; gap: 8px; margin: 15px 7px 7px; color: #91a5d9; font-size: 10.5px; letter-spacing: .06em; white-space: nowrap; }
.sm-side-divider-line { height: 1px; flex: 1; background: rgba(255, 255, 255, .1); }
.sm-ws-list { display: flex; flex-direction: column; gap: 5px; max-height: min(46vh, 440px); overflow-y: auto; padding: 1px 0; scrollbar-width: thin; scrollbar-color: rgba(255,255,255,.24) transparent; }
.sm-ws { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 0; border: 1px solid transparent; border-radius: 14px; transition: background .16s ease, border-color .16s ease; }
.sm-ws:hover { background: rgba(255, 255, 255, .08); }
.sm-ws.is-active { background: rgba(255, 255, 255, .14); border-color: rgba(255, 255, 255, .14); }
.sm-ws-main {
  display: flex; align-items: center; gap: 10px; min-width: 0; width: 100%; padding: 8px 4px 8px 9px;
  border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer;
}
.sm-ws-icon { display: inline-flex; align-items: center; justify-content: center; width: 29px; height: 29px; flex: 0 0 29px; color: #ffd37a; border-radius: 9px; background: rgba(255, 255, 255, .09); }
.sm-ws.is-active .sm-ws-icon { background: rgba(255, 211, 122, .18); }
.sm-ws-copy { display: flex; flex-direction: column; min-width: 0; flex: 1; line-height: 1.4; }
.sm-ws-copy strong { font-size: 12.5px; font-weight: 600; color: #f7f8ff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-ws-copy span { color: #93a6d6; font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; text-align: left; }
.sm-ws-count { color: #aebce8; font-size: 11px; font-variant-numeric: tabular-nums; padding-right: 2px; }
.sm-ws-actions { display: inline-flex; gap: 1px; padding-right: 5px; opacity: .5; transition: opacity .16s ease; }
.sm-ws:hover .sm-ws-actions, .sm-ws:focus-within .sm-ws-actions { opacity: 1; }
.sm-ws-action { width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 7px; background: transparent; color: #bdcdff; cursor: pointer; }
.sm-ws-action:hover { background: rgba(255, 255, 255, .16); color: #fff; }
.sm-ws-action-danger:hover { background: rgba(255, 121, 127, .18); color: #ffb2b8; }
.sm-side-empty { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; margin: 5px 1px 2px; padding: 14px; border: 1px dashed rgba(255, 255, 255, .17); border-radius: 14px; color: #aebce8; font-size: 11.5px; }
.sm-side-empty strong { color: #f3f5ff; font-size: 13px; }
.sm-side-empty-btn { display: inline-flex; align-items: center; gap: 5px; margin-top: 5px; padding: 0; border: 0; background: transparent; color: #b8c7ff; cursor: pointer; font-size: 12px; font-weight: 600; }
.sm-side-empty-btn:hover { color: #fff; }
.sm-scope-unassigned { margin-top: 10px; border-top: 1px solid rgba(255, 255, 255, .08); border-radius: 0 0 14px 14px; padding-top: 11px; }
.sm-side-foot { display: flex; align-items: flex-start; gap: 6px; margin: 14px 7px 0; padding-top: 12px; border-top: 1px solid rgba(255, 255, 255, .09); color: #8fa3d7; font-size: 10.5px; line-height: 1.5; }
.sm-side-foot .sm-icon { margin-top: 1px; opacity: .85; }
.sm-main {
  min-width: 0; padding: 22px 22px 18px; border-radius: 24px;
  background: var(--sm-surface); border: 1px solid var(--sm-border);
  box-shadow: 0 10px 28px rgba(23, 28, 44, .035);
}
.sm-main-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; }
.sm-main-title-wrap { min-width: 0; flex: 1; }
.sm-main-overline { font-size: 10px; }
.sm-main-title-row { display: flex; align-items: center; gap: 9px; min-width: 0; margin-top: 3px; }
.sm-main-title { margin: 0; font-size: 21px; font-weight: 700; line-height: 1.35; letter-spacing: -.01em; overflow-wrap: anywhere; }
.sm-main-count { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; padding: 1px 7px; border-radius: 99px; color: var(--sm-accent); background: color-mix(in srgb, var(--sm-accent) 10%, transparent); font-size: 11px; font-weight: 700; line-height: 1.6; flex: 0 0 auto; }
.sm-main-subtitle { margin: 3px 0 0; color: var(--sm-muted); font-size: 12.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-search-box { display: flex; align-items: center; gap: 7px; flex: 0 1 252px; min-width: 170px; height: 36px; padding: 0 10px; border: 1px solid var(--sm-border); border-radius: 11px; background: var(--sm-surface-2); color: var(--sm-faint); transition: border-color .16s ease, box-shadow .16s ease; }
.sm-search-box:focus-within { border-color: color-mix(in srgb, var(--sm-accent) 50%, var(--sm-border)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--sm-accent) 10%, transparent); color: var(--sm-accent); }
.sm-search-box input { flex: 1; min-width: 0; width: 100%; border: 0; outline: 0; background: transparent; color: var(--sm-text); font-size: 12.5px; }
.sm-search-box input::placeholder { color: var(--sm-faint); }
.sm-search-box input::-webkit-search-cancel-button { display: none; }
.sm-search-clear { display: inline-flex; width: 22px; height: 22px; align-items: center; justify-content: center; border: 0; border-radius: 6px; background: transparent; color: var(--sm-faint); cursor: pointer; }
.sm-search-clear:hover { background: var(--sm-border); color: var(--sm-text); }
.sm-tabs-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; margin: 16px 0 12px; }
.sm-tabs { display: inline-flex; gap: 3px; padding: 3px; border-radius: 11px; background: var(--sm-surface-2); }
.sm-tab { display: inline-flex; align-items: center; gap: 5px; border: 0; border-radius: 8px; background: transparent; color: var(--sm-muted); padding: 5px 10px; cursor: pointer; font-size: 12px; font-weight: 600; line-height: 1.5; }
.sm-tab:hover { color: var(--sm-text); }
.sm-tab.is-active { background: var(--sm-surface); color: var(--sm-text); box-shadow: 0 1px 4px rgba(23, 28, 45, .1); }
.sm-tab-count { color: var(--sm-faint); font-size: 10.5px; font-weight: 500; font-variant-numeric: tabular-nums; }
.sm-tab.is-active .sm-tab-count { color: var(--sm-accent); }
.sm-hint { display: inline-flex; align-items: center; gap: 6px; color: var(--sm-faint); font-size: 11px; line-height: 1.5; }
.sm-live-sample { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--sm-success); box-shadow: 0 0 0 3px color-mix(in srgb, var(--sm-success) 15%, transparent); flex: 0 0 7px; }
.sm-session-list { display: flex; flex-direction: column; gap: 7px; }
.sm-session {
  display: flex; align-items: flex-start; gap: 12px; padding: 13px 12px 13px 13px; min-width: 0;
  border: 1px solid var(--sm-border); border-radius: 16px; background: var(--sm-surface);
  transition: background .16s ease, border-color .16s ease, box-shadow .16s ease;
}
.sm-session:hover { border-color: var(--sm-border-strong); background: color-mix(in srgb, var(--sm-surface-2) 62%, var(--sm-surface)); box-shadow: 0 6px 18px rgba(22, 29, 50, .045); }
.sm-session-glyph {
  --tile: #4d63f6; position: relative; display: inline-flex; align-items: center; justify-content: center;
  width: 40px; height: 40px; flex: 0 0 40px; border-radius: 13px; color: var(--tile);
  background: color-mix(in srgb, var(--tile) 11%, transparent);
}
.sm-session-glyph[data-tone="violet"] { --tile: #7b5ce5; }
.sm-session-glyph[data-tone="teal"] { --tile: #179c91; }
.sm-session-glyph[data-tone="amber"] { --tile: #c88522; }
.sm-session-glyph[data-tone="rose"] { --tile: #d35c7e; }
.sm-live-pin { position: absolute; right: -1px; bottom: -1px; width: 11px; height: 11px; border-radius: 50%; background: var(--sm-success); border: 2px solid var(--sm-surface); }
.sm-session-body { flex: 1; min-width: 0; }
.sm-session-heading { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.sm-session-title { margin: 0; max-width: 100%; font-size: 14px; font-weight: 650; line-height: 1.45; letter-spacing: -.005em; overflow-wrap: anywhere; }
.sm-badge { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; padding: 1px 7px; border-radius: 99px; font-size: 10.5px; line-height: 1.65; font-weight: 600; white-space: nowrap; }
.sm-badge-live { color: var(--sm-success); background: color-mix(in srgb, var(--sm-success) 10%, transparent); }
.sm-badge-live .sm-live-sample { width: 5px; height: 5px; flex-basis: 5px; box-shadow: none; }
.sm-badge-pin { color: #88601d; background: color-mix(in srgb, #d89531 13%, transparent); }
.sm-badge-archive { color: var(--sm-muted); background: var(--sm-surface-2); }
.sm-session-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 5px 11px; margin-top: 4px; color: var(--sm-muted); font-size: 11.5px; line-height: 1.5; }
.sm-meta-item { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
.sm-meta-item .sm-icon { color: var(--sm-faint); }
.sm-meta-workspace { max-width: 100%; color: var(--sm-text); font-weight: 500; }
.sm-meta-workspace span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-meta-extra { color: var(--sm-faint); }
.sm-session-code { color: var(--sm-faint); font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 10px; letter-spacing: -.02em; }
.sm-session-actions { display: inline-flex; align-items: center; gap: 3px; flex: 0 0 auto; padding-top: 1px; }
.sm-session-action { display: inline-flex; align-items: center; justify-content: center; gap: 4px; height: 30px; min-width: 30px; padding: 0 8px; border: 1px solid transparent; border-radius: 9px; background: transparent; color: var(--sm-muted); font-size: 11.5px; font-weight: 500; cursor: pointer; white-space: nowrap; }
.sm-session-action:hover { color: var(--sm-text); background: var(--sm-surface-2); border-color: var(--sm-border); }
.sm-session-action-danger:hover { color: var(--sm-danger); border-color: color-mix(in srgb, var(--sm-danger) 18%, transparent); background: color-mix(in srgb, var(--sm-danger) 7%, transparent); }
.sm-empty { display: flex; flex-direction: column; align-items: center; text-align: center; padding: 36px 20px 28px; min-height: 250px; }
.sm-empty-art { color: var(--sm-accent); margin-bottom: 5px; }
.sm-empty h3 { margin: 0 0 5px; font-size: 16px; font-weight: 650; }
.sm-empty p { margin: 0; max-width: 425px; color: var(--sm-muted); font-size: 12.5px; line-height: 1.7; }
.sm-empty-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 16px; }
    .sm-overlay, .sm-settings {
      --sm-accent: var(--dsw-alias-state-business-primary, #4d63f6);
      --sm-text: var(--dsw-alias-label-primary, #171923);
      --sm-muted: var(--dsw-alias-label-secondary, #5f6678);
      --sm-faint: var(--dsw-alias-label-tertiary, #8a91a3);
      --sm-surface: var(--dsw-alias-bg-layer-1, #ffffff);
      --sm-surface-2: var(--dsw-alias-bg-layer-2, #f6f7fb);
      --sm-border: var(--dsw-alias-border-l2, rgba(15, 23, 42, .09));
      --sm-border-strong: var(--dsw-alias-border-l4, rgba(15, 23, 42, .16));
      --sm-danger: var(--dsw-alias-state-error-primary, #d73c45);
      --sm-success: #0d9f6d;
    }
    .sm-overlay {
      position: fixed; inset: 0; z-index: 12000; display: flex; align-items: center; justify-content: center; padding: 20px;
      background: rgba(13, 18, 38, .46); backdrop-filter: blur(5px); animation: sm-fade .16s ease both;
      color: var(--sm-text); font-family: inherit; font-size: 14px; line-height: 1.5;
    }
@keyframes sm-fade { from { opacity: 0; } to { opacity: 1; } }
.sm-modal {
  position: relative; width: min(450px, 100%); max-height: calc(100vh - 40px); overflow-y: auto; padding: 26px 25px 22px;
  color: var(--sm-text); background: var(--sm-surface); border: 1px solid var(--sm-border); border-radius: 22px;
  box-shadow: 0 24px 70px rgba(10, 17, 38, .33); animation: sm-pop .18s ease both;
}
.sm-modal-wide { width: min(520px, 100%); }
@keyframes sm-pop { from { opacity: 0; transform: translateY(8px) scale(.985); } to { opacity: 1; transform: none; } }
.sm-modal-close { position: absolute; top: 15px; right: 15px; width: 30px; height: 30px; display: inline-flex; align-items: center; justify-content: center; border: 0; border-radius: 9px; background: transparent; color: var(--sm-faint); cursor: pointer; }
.sm-modal-close:hover { color: var(--sm-text); background: var(--sm-surface-2); }
.sm-modal-head { display: flex; align-items: flex-start; gap: 13px; padding-right: 24px; margin-bottom: 18px; }
.sm-modal-badge { display: inline-flex; align-items: center; justify-content: center; width: 43px; height: 43px; flex: 0 0 43px; border-radius: 14px; color: #536bfa; background: color-mix(in srgb, #536bfa 12%, transparent); }
.sm-modal-badge.violet { color: #7557e6; background: color-mix(in srgb, #7557e6 12%, transparent); }
.sm-modal-badge.green { color: #159b75; background: color-mix(in srgb, #159b75 12%, transparent); }
.sm-modal-badge.danger { color: var(--sm-danger); background: color-mix(in srgb, var(--sm-danger) 11%, transparent); }
.sm-modal-heading { min-width: 0; padding-top: 1px; }
.sm-modal-title { margin: 0; font-size: 19px; font-weight: 700; line-height: 1.4; letter-spacing: -.01em; }
.sm-modal-desc { margin: 4px 0 0; color: var(--sm-muted); font-size: 12.5px; line-height: 1.65; }
.sm-form { display: flex; flex-direction: column; gap: 15px; }
.sm-field { display: flex; flex-direction: column; gap: 6px; }
.sm-field-label { font-size: 12.5px; font-weight: 600; color: var(--sm-text); }
.sm-input { width: 100%; height: 40px; padding: 0 12px; color: var(--sm-text); background: var(--sm-surface-2); border: 1px solid var(--sm-border); border-radius: 11px; outline: 0; font-size: 13px !important; transition: border-color .16s ease, box-shadow .16s ease; }
.sm-input:hover:not(:disabled) { border-color: var(--sm-border-strong); }
.sm-input:focus { border-color: color-mix(in srgb, var(--sm-accent) 55%, var(--sm-border)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--sm-accent) 11%, transparent); background: var(--sm-surface); }
.sm-input::placeholder { color: var(--sm-faint); }
.sm-input-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px !important; }
.sm-field-foot { display: flex; justify-content: space-between; gap: 10px; color: var(--sm-faint); font-size: 11px; line-height: 1.55; }
.sm-dir-picker { display: flex; align-items: stretch; gap: 8px; }
.sm-dir-value { display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0; min-height: 40px; padding: 8px 11px; border: 1px solid var(--sm-border); border-radius: 11px; background: var(--sm-surface-2); color: var(--sm-faint); font-size: 12px; line-height: 1.45; }
.sm-dir-value span { min-width: 0; overflow-wrap: anywhere; }
.sm-dir-value.has-value { color: var(--sm-text); font-size: 11.5px; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.sm-dir-value .sm-icon { color: #c88a2c; }
.sm-dir-pick-btn { flex: 0 0 auto; min-height: 40px; }
.sm-counter { white-space: nowrap; font-variant-numeric: tabular-nums; }
.sm-path-box { display: flex; align-items: flex-start; gap: 7px; padding: 9px 11px; border-radius: 10px; background: var(--sm-surface-2); color: var(--sm-muted); font-size: 11.5px; line-height: 1.55; word-break: break-all; }
.sm-path-box .sm-icon { margin-top: 2px; flex: 0 0 auto; }
.sm-form-error { display: flex; align-items: flex-start; gap: 7px; margin: 0; padding: 9px 11px; border-radius: 10px; color: var(--sm-danger); background: color-mix(in srgb, var(--sm-danger) 8%, transparent); font-size: 12.5px; line-height: 1.6; }
.sm-form-error .sm-icon { margin-top: 2px; flex: 0 0 auto; }
.sm-form-actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 5px; }
.sm-edit-preview { display: flex; flex-direction: column; gap: 6px; padding: 11px 12px; border: 1px solid var(--sm-border); border-radius: 12px; background: var(--sm-surface-2); }
.sm-edit-preview-label { color: var(--sm-faint); font-size: 11px; font-weight: 600; letter-spacing: .02em; }
.sm-edit-preview-text { margin: 0; max-height: 180px; overflow: auto; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--sm-text); font-size: 12.5px; line-height: 1.65; }
.sm-moving-session { display: flex; align-items: center; gap: 10px; padding: 10px 11px; border-radius: 13px; background: var(--sm-surface-2); }
.sm-moving-glyph { display: inline-flex; align-items: center; justify-content: center; width: 33px; height: 33px; flex: 0 0 33px; color: #526bf5; border-radius: 10px; background: color-mix(in srgb, #526bf5 11%, transparent); }
.sm-moving-copy { display: flex; flex-direction: column; min-width: 0; line-height: 1.45; }
.sm-moving-copy strong { font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-moving-copy span { color: var(--sm-faint); font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-radio-list { display: flex; flex-direction: column; gap: 7px; max-height: 280px; overflow-y: auto; padding-right: 1px; }
.sm-radio-card { display: flex; align-items: center; gap: 9px; padding: 9px 11px; border: 1px solid var(--sm-border); border-radius: 13px; cursor: pointer; transition: border-color .16s ease, background .16s ease; }
.sm-radio-card:hover { border-color: var(--sm-border-strong); background: var(--sm-surface-2); }
.sm-radio-card.is-selected { border-color: color-mix(in srgb, var(--sm-accent) 55%, var(--sm-border)); background: color-mix(in srgb, var(--sm-accent) 6%, var(--sm-surface)); }
.sm-radio-card input { position: absolute; opacity: 0; pointer-events: none; }
.sm-radio-icon { display: inline-flex; align-items: center; justify-content: center; width: 31px; height: 31px; flex: 0 0 31px; border-radius: 9px; color: #c88a2c; background: color-mix(in srgb, #d3993e 11%, transparent); }
.sm-radio-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; line-height: 1.45; }
.sm-radio-copy strong { font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-radio-copy span { color: var(--sm-faint); font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-radio-check { display: inline-flex; align-items: center; justify-content: center; width: 19px; height: 19px; flex: 0 0 19px; border-radius: 50%; border: 1px solid var(--sm-border-strong); color: transparent; }
.sm-radio-card.is-selected .sm-radio-check { color: #fff; border-color: var(--sm-accent); background: var(--sm-accent); }
.sm-move-empty { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 20px 14px; border: 1px dashed var(--sm-border-strong); border-radius: 14px; text-align: center; color: var(--sm-faint); }
.sm-move-empty strong { color: var(--sm-text); font-size: 13px; }
.sm-move-empty p { margin: 0 0 7px; font-size: 12px; }
.sm-danger-body { display: flex; flex-direction: column; gap: 12px; }
.sm-delete-target { display: flex; align-items: flex-start; gap: 10px; padding: 11px 12px; border-radius: 13px; background: var(--sm-surface-2); }
.sm-delete-glyph { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; flex: 0 0 34px; color: #526bf5; border-radius: 10px; background: color-mix(in srgb, #526bf5 11%, transparent); }
.sm-delete-glyph-amber { color: #b9781e; background: color-mix(in srgb, #d09230 12%, transparent); }
.sm-delete-target > div { min-width: 0; display: flex; flex-direction: column; line-height: 1.5; }
.sm-delete-target strong { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }
.sm-delete-target span:not(.sm-delete-glyph) { color: var(--sm-muted); font-size: 11.5px; overflow-wrap: anywhere; }
.sm-warning-box, .sm-safe-box { display: flex; align-items: flex-start; gap: 9px; padding: 11px 12px; border-radius: 12px; font-size: 12px; line-height: 1.65; }
.sm-warning-box { color: var(--sm-danger); background: color-mix(in srgb, var(--sm-danger) 7%, transparent); border: 1px solid color-mix(in srgb, var(--sm-danger) 16%, transparent); }
.sm-warning-box p { margin: 0; }
.sm-warning-box .sm-icon, .sm-safe-box > .sm-icon { margin-top: 2px; flex: 0 0 auto; }
.sm-safe-box { color: var(--sm-muted); background: var(--sm-surface-2); border: 1px solid var(--sm-border); }
.sm-safe-box strong { display: block; color: var(--sm-text); font-size: 12.5px; font-weight: 600; }
.sm-safe-box p { margin: 1px 0 0; }
.sm-toast {
  position: fixed; left: 50%; bottom: 28px; z-index: 13000; transform: translateX(-50%);
  display: flex; align-items: center; gap: 8px; max-width: min(620px, calc(100vw - 32px));
  padding: 10px 15px; border-radius: 13px; color: #f4f7ff; background: #1e2850;
  box-shadow: 0 12px 32px rgba(11, 17, 36, .3); font-size: 12.5px; line-height: 1.5;
  animation: sm-toast-in .22s ease both;
}
.sm-toast .sm-icon { color: #70e0b6; }
.sm-toast-error { background: #4a1f2b; }
.sm-toast-error .sm-icon { color: #ffb1bc; }
@keyframes sm-toast-in { from { opacity: 0; transform: translate(-50%, 10px); } to { opacity: 1; transform: translate(-50%, 0); } }
.sm-context-menu { position: fixed; z-index: 12000; min-width: 216px; max-width: min(300px, calc(100vw - 16px)); padding: 6px; color: var(--sm-text); background: var(--sm-surface); border: 1px solid var(--sm-border-strong); border-radius: 14px; box-shadow: 0 18px 46px rgba(16, 24, 52, .25); animation: sm-context-in .12s ease both; }
.sm-context-head { display: flex; flex-direction: column; gap: 2px; padding: 7px 10px 8px; border-bottom: 1px solid var(--sm-border); }
.sm-context-head span { color: var(--sm-accent); font-size: 10px; font-weight: 700; letter-spacing: .08em; }
.sm-context-head strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 600; }
.sm-context-items { display: flex; flex-direction: column; gap: 2px; padding-top: 5px; }
.sm-context-item { display: flex; align-items: center; gap: 9px; width: 100%; min-height: 34px; padding: 0 10px; border: 0; border-radius: 9px; background: transparent; color: var(--sm-text); font-size: 12.5px; font-weight: 600; text-align: left; cursor: pointer; }
.sm-context-item:hover, .sm-context-item:focus-visible { background: var(--sm-surface-2); }
.sm-context-item.is-danger { color: var(--sm-danger); }
.sm-context-item.is-danger:hover, .sm-context-item.is-danger:focus-visible { background: color-mix(in srgb, var(--sm-danger) 9%, transparent); }
@keyframes sm-context-in { from { opacity: 0; transform: translateY(-3px) scale(.985); } to { opacity: 1; transform: translateY(0) scale(1); } }
.sm-rail-icon { display: block; }
    .sm-settings { display: flex; flex-direction: column; gap: 10px; max-width: 760px; color: var(--sm-text); }
.sm-settings-lead { margin: 0 0 3px; color: var(--sm-muted); font-size: 12.5px; line-height: 1.6; }
.sm-setting-row { display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 13px 15px; border: 1px solid var(--sm-border); border-radius: 14px; background: var(--sm-surface); }
.sm-setting-copy { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.sm-setting-copy strong { color: var(--sm-text); font-size: 13px; font-weight: 600; }
.sm-setting-copy span { color: var(--sm-muted); font-size: 11.5px; line-height: 1.55; }
.sm-switch { position: relative; display: inline-flex; flex: 0 0 42px; width: 42px; height: 24px; cursor: pointer; }
.sm-switch input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
.sm-switch-track { position: absolute; inset: 0; border-radius: 999px; background: var(--sm-border-strong); transition: background .15s ease; }
.sm-switch-track::after { content: ''; position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0, 0, 0, .2); transition: transform .15s ease; }
.sm-switch input:checked + .sm-switch-track { background: var(--sm-accent); }
.sm-switch input:checked + .sm-switch-track::after { transform: translateX(18px); }
.sm-switch input:focus-visible + .sm-switch-track { outline: 2px solid var(--sm-accent); outline-offset: 2px; }
.sm-switch input:disabled + .sm-switch-track { opacity: .5; cursor: not-allowed; }
.sm-settings-notice { margin: 0; color: var(--sm-muted); font-size: 11.5px; }
@media (max-width: 1120px) {
  .sm-shell { padding: 25px 22px 40px; }
  .sm-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sm-board { grid-template-columns: 270px minmax(0, 1fr); gap: 14px; }
  .sm-session-actions span { display: none; }
  .sm-session-action { padding: 0 7px; }
}
@media (max-width: 860px) {
  .sm-board { grid-template-columns: 1fr; }
  .sm-side { position: static; }
  .sm-ws-list { max-height: none; }
  .sm-main-head { flex-wrap: wrap; }
  .sm-search-box { flex: 1 1 220px; }
  .sm-hint { display: none; }
}
@media (max-width: 560px) {
  .sm-shell { padding: 18px 12px 34px; }
  .sm-header { margin-bottom: 18px; }
  .sm-title { font-size: 24px; }
  .sm-subtitle { font-size: 12.5px; }
  .sm-title-mark { width: 43px; height: 43px; flex-basis: 43px; border-radius: 14px; }
  .sm-stats { gap: 8px; }
  .sm-stat { padding: 12px; gap: 8px; border-radius: 15px; }
  .sm-stat-icon { width: 31px; height: 31px; flex-basis: 31px; border-radius: 10px; }
  .sm-stat-value { font-size: 21px; }
  .sm-stat-hint { display: none; }
  .sm-main { padding: 17px 13px 14px; border-radius: 19px; }
  .sm-session { flex-wrap: wrap; gap: 9px; }
  .sm-session-actions { width: 100%; justify-content: flex-end; padding-top: 0; }
  .sm-session-actions span { display: inline; }
  .sm-session-action { height: 29px; }
  .sm-dir-picker { flex-wrap: wrap; }
  .sm-dir-pick-btn { width: 100%; }
  .sm-session-heading { align-items: flex-start; }
  .sm-modal { padding: 23px 18px 18px; border-radius: 19px; }
  .sm-modal-head { gap: 10px; }
  .sm-modal-badge { width: 38px; height: 38px; flex-basis: 38px; border-radius: 12px; }
  .sm-title-wrap { gap: 11px; }
  .sm-header-actions { gap: 5px; }
  .sm-refresh-btn { padding: 0 10px; }
}
.sm-turn-delete {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex: 0 0 auto;
  padding: 3px 5px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  opacity: .78;
}
.sm-turn-delete:hover,
.sm-turn-delete:focus-visible { opacity: 1; background: color-mix(in srgb, currentColor 8%, transparent); }
.sm-turn-delete:disabled { opacity: .45; cursor: not-allowed; }
.sm-turn-delete:disabled:hover { background: transparent; }
.sm-queue-resend-actions {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 8px 0 6px;
  padding: 8px 10px;
  border: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  border-radius: 12px;
  color: inherit;
  font-size: 12px;
  line-height: 1.5;
}
.sm-queue-resend-head { display: flex; align-items: center; gap: 6px; opacity: .68; font-size: 11px; }
.sm-queue-resend-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.sm-queue-resend-preview { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; opacity: .88; }
.sm-queue-resend-row .sm-turn-delete { opacity: .9; }
.sm-queue-resend-error { margin: 0; color: var(--dsw-alias-state-error-primary, #d73c45); font-size: 12px; line-height: 1.5; }
@media (prefers-reduced-motion: reduce) {
  .sm-app *, .sm-app *::before, .sm-app *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; }
}
`

    function readConfigFlag(ref) {
      try {
        if (!ref || typeof ref.get !== 'function') return true
        return ref.get() !== false
      } catch {
        return true
      }
    }

    function SessionManagerSettings(props) {
      const form = props.configForm
      const [busy, setBusy] = useState(null)
      const [notice, setNotice] = useState('')
      const fallbackState = { status: 'unavailable', value: undefined, writable: false }
      const subscribe = useCallback(listener => {
        if (!form || typeof form.subscribe !== 'function') return () => {}
        return form.subscribe(listener)
      }, [form])
      const getSnapshot = useCallback(() => {
        if (!form || typeof form.getSnapshot !== 'function') return fallbackState
        return form.getSnapshot()
      }, [form])
      const state = React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
      if (props.view !== 'page' || !form) return null
      const value = state.value || {}
      const disabled = state.status !== 'ready' || state.writable !== true || busy !== null
      const toggle = (field, checked) => {
        if (disabled) return
        setBusy(field)
        setNotice('')
        Promise.resolve()
          .then(() => form.set(field, checked))
          .then(ok => {
            setBusy(null)
            setNotice(ok ? '已保存' : '保存失败：Host 未接受该设置。')
          })
          .catch(error => {
            setBusy(null)
            setNotice('保存失败：' + (error && error.message ? error.message : String(error)))
          })
      }
      const row = (field, title, desc) => h(
        'div',
        { className: 'sm-setting-row' },
        h('div', { className: 'sm-setting-copy' },
          h('strong', null, title),
          h('span', null, desc),
        ),
        h('label', { className: 'sm-switch' },
          h('input', {
            type: 'checkbox',
            role: 'switch',
            'aria-label': title,
            checked: value[field] !== false,
            disabled,
            onChange: event => toggle(field, event.target.checked),
          }),
          h('span', { className: 'sm-switch-track', 'aria-hidden': 'true' }),
        ),
      )
      return h(
        'div',
        { className: 'sm-settings' },
        h('p', { className: 'sm-settings-lead' },
          state.status === 'loading'
            ? '正在读取配置…'
            : state.status === 'unavailable'
              ? '配置尚未加载完成，暂时不可修改。'
              : '修改会立即保存并生效。',
        ),
        row(
          'showSidebarEntry',
          '显示「会话管理」侧栏入口',
          '关闭后，左侧导航栏不再显示「会话管理」入口，已有数据不受影响。',
        ),
        row(
          'showDeleteSession',
          '在会话右键菜单中显示「删除会话」',
          '关闭后，内置侧栏和会话管理工作台的会话右键菜单都不再显示删除操作。',
        ),
        notice ? h('p', { className: 'sm-settings-notice', role: 'status' }, notice) : null,
      )
    }

    function apply(ctx, config) {
      const slots = ctx.slots
      const layout = ctx.layout
      if (!slots || !layout) return

      const style = document.createElement('style')
      style.setAttribute('data-plugin', 'dsh-session-manager')
      style.textContent = CSS
      document.head.appendChild(style)
      ctx.effect(() => () => {
        if (style.parentNode) style.parentNode.removeChild(style)
      }, 'dsh-session-manager styles')

      let sidebarDisposer
      const applySidebarEntryVisibility = () => {
        const visible = readConfigFlag(config && config.showSidebarEntry)
        if (visible && !sidebarDisposer) {
          sidebarDisposer = ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 6,
              label: '会话管理',
            },
            props => h(RailIcon, props),
          )
        } else if (!visible && sidebarDisposer) {
          sidebarDisposer()
          sidebarDisposer = undefined
        }
      }
      ctx.effect(() => {
        applySidebarEntryVisibility()
        const ref = config && config.showSidebarEntry
        const unsubscribe = ref && typeof ref.subscribe === 'function'
          ? ref.subscribe(applySidebarEntryVisibility)
          : undefined
        return () => {
          if (unsubscribe) unsubscribe()
          if (sidebarDisposer) {
            sidebarDisposer()
            sidebarDisposer = undefined
          }
        }
      }, 'dsh-session-manager sidebar entry')

      ctx.slots.inject('main', () =>
        ctx.slots.register(
          {
            name: 'main',
            key: PANEL_ID,
          },
          () => h(ManagerPage, {
            ctx,
            onClose: () => layout.selectPanel && layout.selectPanel(null),
            showDeleteSession: () => readConfigFlag(config && config.showDeleteSession),
          }),
        ),
      )

      ctx.slots.inject('plugins.bundle.config', () =>
        ctx.slots.register(
          {
            name: 'plugins.bundle.config',
            key: '@diaohw/dsh-session-manager',
            inject: () => ({ configForm: ctx.configForms.get('dsh-session-manager') }),
          },
          SessionManagerSettings,
        ),
      )

      ctx.slots.inject('shell.overlay', () =>
        ctx.slots.register(
          {
            name: 'shell.overlay',
            id: PANEL_ID + '.session-actions',
          },
          () => h(SessionActionsLayer, { ctx }),
        ),
      )

      ctx.effect(() => ctx.contextMenus.register({
        id: 'session-manager.move',
        target: 'session',
        order: 500,
        resolve: target => [{
          id: 'move',
          label: '移动工作区',
          run: () => requestMoveSessionAction(ctx, target),
        }],
      }), 'dsh-session-manager move menu')

      ctx.effect(() => ctx.contextMenus.register({
        id: 'session-manager.delete',
        target: 'session',
        order: 510,
        resolve: target => readConfigFlag(config && config.showDeleteSession)
          ? [{
            id: 'delete',
            label: '删除会话',
            danger: true,
            run: () => requestDeleteSessionAction(ctx, target),
          }]
          : [],
      }), 'dsh-session-manager delete menu')

      ctx.slots.inject('conversation.chat.assistant-actions', () =>
        ctx.slots.register(
          {
            name: 'conversation.chat.assistant-actions',
            id: 'session-manager.delete-turn',
            order: 20,
          },
          props => h(AssistantTurnDeleteAction, Object.assign({}, props, { managerCtx: ctx })),
        ),
      )

      ctx.slots.inject('conversation.chat.turnTail', () =>
        ctx.slots.register(
          {
            name: 'conversation.chat.turnTail',
            id: 'session-manager.delete-stopped-turn',
            order: 50,
          },
          props => h(StoppedTurnDeleteAction, Object.assign({}, props, { managerCtx: ctx })),
        ),
      )

      ctx.slots.inject('conversation.chat.user-actions', () =>
        ctx.slots.register(
          {
            name: 'conversation.chat.user-actions',
            id: 'session-manager.edit-resend',
            order: 20,
          },
          props => h(UserMessageEditResendAction, Object.assign({}, props, { managerCtx: ctx })),
        ),
      )

      ctx.slots.inject('conversation.input.dock', () =>
        ctx.slots.register(
          {
            name: 'conversation.input.dock',
            id: 'session-manager.edit-resend-queue',
            order: 30,
            inject: sessionId => ({
              editResendQueue: (itemId, content) => requeueMessageToDraft(ctx, sessionId, itemId, content),
            }),
          },
          QueuedMessageEditResendActions,
        ),
      )
    }

    const moduleObject = { exports: {} }
    moduleObject.exports.apply = apply
    moduleObject.exports.inject = ['slots', 'layout', 'uiWorkspace', 'contextMenus', 'sessions', 'workspaces', 'configForms', 'conversation']
    return moduleObject.exports
  },
})
