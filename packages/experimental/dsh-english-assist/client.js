/* global window, document, btoa, TextEncoder, navigator, AbortController, setTimeout */
/**
 * Browser half of dsh-english-assist.
 *
 * The Web module loader runs this factory; `req` is the browser module table,
 * which supplies React. The plugin registers composer and Chat slots and one
 * command-row renderer. Every translation goes through the Host `/en`
 * command (`ctx.remote.commands.execute`), so the browser never talks to a
 * translation provider itself.
 *
 * One preview per Session lives in a module-level store: the latest
 * translation renders in the dock above the composer, whichever entry asked
 * for it (the composer button, the selection pill, or a message action).
 */
window.__ModuleLoader__.load({
  id: 'dsh-english-assist',
  factory(req) {
    const React = req('react')
    const { createElement: h, useEffect, useState } = React

    /** Locale namespace registered on the Client locale service. */
    const NS = 'englishAssist'
    /** Host command name; also the Chat command-row key this plugin renders. */
    const COMMAND = 'en'

    const zh = {
      'draft.button': '把草稿译成英文',
      'selection.action': '翻译',
      'assistant.action': '译文',
      'user.action': '英文版',
      'preview.title.draft': '草稿译文',
      'preview.title.selection': '划词译文',
      'preview.title.user': '这条消息的英文版',
      'preview.title.assistant': '译文',
      'preview.busy': '翻译中…',
      'preview.failed': '翻译失败：',
      'preview.copy': '复制译文',
      'preview.copied': '已复制',
      'preview.replace': '替换草稿',
      'preview.insert': '插入到光标处',
      'preview.explain': '让 AI 讲解',
      'preview.close': '关闭',
      'preview.retry': '重试',
      'explain.prompt': '请逐句讲解上面这段英文用到的语法点和地道表达，再给我两种可以替换的说法。',
      'command.title': '翻译',
    }
    const en = {
      'draft.button': 'Translate the draft to English',
      'selection.action': 'Translate',
      'assistant.action': 'Translation',
      'user.action': 'In English',
      'preview.title.draft': 'Draft translation',
      'preview.title.selection': 'Selection translation',
      'preview.title.user': 'Your message in English',
      'preview.title.assistant': 'Translation',
      'preview.busy': 'Translating…',
      'preview.failed': 'Translation failed: ',
      'preview.copy': 'Copy translation',
      'preview.copied': 'Copied',
      'preview.replace': 'Replace draft',
      'preview.insert': 'Insert at caret',
      'preview.explain': 'Ask the AI to explain',
      'preview.close': 'Close',
      'preview.retry': 'Retry',
      'explain.prompt': 'Explain the grammar and idiomatic expressions in the English above, sentence by sentence, and offer two alternative ways to say it.',
      'command.title': 'Translation',
    }

    // ---------- store: one preview per Session ----------

    function createStore() {
      const previews = new Map()
      const listeners = new Set()
      const emit = () => {
        for (const listener of listeners) listener()
      }
      return {
        get: sessionId => previews.get(sessionId),
        set(sessionId, preview) {
          previews.set(sessionId, preview)
          emit()
        },
        clear(sessionId) {
          const previous = previews.get(sessionId)
          if (previous) previous.abort.abort()
          if (previews.delete(sessionId)) emit()
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => {
            listeners.delete(listener)
          }
        },
      }
    }

    const store = createStore()
    /** Services resolved in `apply`; components read them through these bindings. */
    let remote = null
    let locale = null
    let t = key => key

    /** Re-render on locale changes and answer the current translator. */
    function useLocale() {
      const [, setTick] = useState(0)
      useEffect(() => locale.subscribe(() => setTick(value => value + 1)), [])
      return t
    }

    /** Subscribe to one Session's preview; identity-stable until the next request. */
    function usePreview(sessionId) {
      const subscribe = React.useCallback(listener => store.subscribe(listener), [])
      const getSnapshot = React.useCallback(() => store.get(sessionId), [sessionId])
      return React.useSyncExternalStore(subscribe, getSnapshot)
    }

    // ---------- helpers ----------

    /** base64url of the UTF-8 bytes, so any text survives the command line intact. */
    function base64Url(text) {
      const bytes = new TextEncoder().encode(text)
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/u, '')
    }

    function splitParagraphs(text) {
      return text.split(/\n{2,}/u).map(paragraph => paragraph.trim()).filter(paragraph => paragraph !== '')
    }

    /** Pair source and translation paragraphs when the provider kept the structure. */
    function alignParagraphs(source, translation) {
      const from = splitParagraphs(source)
      const to = splitParagraphs(translation)
      if (from.length < 2 || from.length !== to.length) return null
      return from.map((paragraph, index) => ({ source: paragraph, translation: to[index] }))
    }

    /** Markdown blockquote lines; the composer keeps them as quotes when sent. */
    function quoteLines(text) {
      return text.split('\n').map(line => `> ${line}`).join('\n')
    }

    function messageText(node) {
      if (!node) return ''
      if (node.kind === 'assistant') {
        return node.blocks.filter(block => block.kind === 'text').map(block => block.text).join('\n\n')
      }
      if (node.kind === 'user') {
        return node.content.filter(block => block.type === 'text').map(block => block.text).join('\n\n')
      }
      return ''
    }

    function findMessage(snapshot, messageId) {
      const direct = snapshot.legacy.nodes.find(node => node.messageId === messageId)
      if (direct) return direct
      for (const view of snapshot.nodes.values()) {
        const data = view.data
        if (data && data.messageId === messageId) return data
        if (data && data.finalNode && data.finalNode.messageId === messageId) return data.finalNode
      }
      return undefined
    }

    function abortReason(error) {
      return error instanceof Error ? error.message : String(error)
    }

    // ---------- translation request ----------

    /** Run the Host `/en` command for one text and return its JSON envelope. */
    async function requestTranslation(sessionId, { text, to, signal }) {
      const flags = ['--quiet', '--json', '--b64']
      if (to) flags.push('--to', to)
      const line = `/${COMMAND} ${flags.join(' ')} ${base64Url(text)}`
      const result = await remote.commands.execute(sessionId, line, [], signal)
      if (!result.ok) throw new Error(result.error?.message ?? 'command.execute failed')
      const execution = result.value
      if (!execution) throw new Error(`/${COMMAND} did not resolve`)
      let envelope
      try {
        envelope = JSON.parse(execution.result.text ?? '')
      } catch {
        envelope = undefined
      }
      if (!envelope || typeof envelope !== 'object') throw new Error(execution.result.text ?? 'translation failed')
      if (execution.result.kind === 'error' || envelope.ok !== true) throw new Error(envelope.error ?? 'translation failed')
      return envelope
    }

    /** Start one translation for a Session, replacing its previous preview. */
    async function start({ sessionId, mode, text, to, messageId }) {
      const previous = store.get(sessionId)
      if (previous) previous.abort.abort()
      const abort = new AbortController()
      const id = (previous ? previous.id : 0) + 1
      const base = { id, mode, source: text, to, messageId }
      store.set(sessionId, { ...base, status: 'pending', abort })
      try {
        const envelope = await requestTranslation(sessionId, { text, to, signal: abort.signal })
        if (abort.signal.aborted) return
        store.set(sessionId, { ...base, status: 'done', result: envelope, abort })
      } catch (error) {
        if (abort.signal.aborted) return
        store.set(sessionId, { ...base, status: 'error', error: abortReason(error), abort })
      }
    }

    // ---------- components ----------

    /** Two speech bubbles: an "A" and a CJK-like glyph, the translate mark. */
    function Glyph({ size = 16 }) {
      return h(
        'svg',
        {
          viewBox: '0 0 16 16', width: size, height: size, fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
        },
        h('path', { d: 'M2.5 2h6a1 1 0 0 1 1 1v3.5a1 1 0 0 1-1 1H6l-2 1.8V7.5H2.5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z' }),
        h('path', { d: 'M4.2 5.8 5.5 3l1.3 2.8M4.6 5h1.8' }),
        h('path', { d: 'M10 6.5h3.5a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H12v2l-2.5-2H8' }),
        h('path', { d: 'M11 9h2.5M12.25 9v3M11 12h2.5' }),
      )
    }

    function ActionButton({ className = '', label, title, disabled, onClick, children }) {
      return h(
        'button',
        { type: 'button', className: `ea-action ${className}`, title, disabled, onClick },
        children ?? label,
      )
    }

    function CopyButton({ text, label, copiedLabel }) {
      const [copied, setCopied] = useState(false)
      const onClick = async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          setCopied(false)
        }
      }
      return h(ActionButton, { label: copied ? copiedLabel : label, onClick })
    }

    /** Composer control: translate the current draft to English. */
    function TranslateButton({ sessionId, useInput }) {
      const translate = useLocale()
      const draft = useInput(state => state.draft)
      const phase = useInput(state => state.phase)
      const preview = usePreview(sessionId)
      const busy = preview !== undefined && preview.status === 'pending' && preview.mode === 'draft'
      const disabled = busy || phase !== 'plain' || draft.trim() === ''
      const onClick = () => {
        if (disabled) return
        void start({ sessionId, mode: 'draft', text: draft.trim(), to: 'en' })
      }
      return h(
        'button',
        {
          type: 'button', className: 'ea-btn ea-btn--composer', disabled, onClick,
          title: translate('draft.button'), 'aria-label': translate('draft.button'),
          'data-action-ongoing': busy ? '' : undefined,
        },
        h(Glyph, null),
      )
    }

    /** The latest translation of one Session, rendered above the composer. */
    function PreviewDock({ sessionId, inputActions, useInput }) {
      const translate = useLocale()
      const draft = useInput(state => state.draft)
      const preview = usePreview(sessionId)
      if (preview === undefined) return null
      const result = preview.status === 'done' ? preview.result : undefined
      const translation = result?.text ?? ''
      const pairs = preview.mode === 'assistant' && result ? alignParagraphs(preview.source, translation) : null
      const english = result?.to === 'en' ? translation : preview.source
      const close = () => store.clear(sessionId)
      const retry = () => void start({ sessionId, mode: preview.mode, text: preview.source, to: preview.to, messageId: preview.messageId })
      const replaceDraft = () => {
        if (translation !== '') inputActions.setDraft(translation)
      }
      const insertAtCaret = () => {
        if (translation === '') return
        const span = inputActions.captureInsertion()
        inputActions.insertText(translation, span)
      }
      const explain = () => {
        const quoted = `${quoteLines(english)}\n\n${translate('explain.prompt')}`
        if (preview.mode === 'draft' || draft.trim() === '') {
          inputActions.setDraft(quoted)
          return
        }
        const span = inputActions.captureInsertion()
        inputActions.insertText(quoted, span)
      }
      let body
      if (preview.status === 'pending') {
        body = h('p', { className: 'ea-preview__note' }, translate('preview.busy'))
      } else if (preview.status === 'error') {
        body = h('p', { className: 'ea-preview__error' }, `${translate('preview.failed')}${preview.error}`)
      } else if (pairs) {
        body = h(
          'div',
          { className: 'ea-pairs' },
          pairs.map((pair, index) => h(
            'div',
            { key: index, className: 'ea-pair' },
            h('p', { className: 'ea-pair__source' }, pair.source),
            h('p', { className: 'ea-pair__translation' }, pair.translation),
          )),
        )
      } else {
        body = h('p', { className: 'ea-preview__text' }, translation)
      }
      return h(
        'section',
        { className: 'ea-preview', 'aria-label': translate(`preview.title.${preview.mode}`) },
        h(
          'header',
          { className: 'ea-preview__head' },
          h('span', { className: 'ea-preview__title' }, h(Glyph, { size: 14 }), translate(`preview.title.${preview.mode}`)),
          preview.status === 'pending' ? h('span', { className: 'ea-preview__status' }, translate('preview.busy')) : null,
          h(
            'button',
            { type: 'button', className: 'ea-btn ea-btn--ghost', title: translate('preview.close'), 'aria-label': translate('preview.close'), onClick: close },
            '×',
          ),
        ),
        pairs ? null : h('p', { className: 'ea-preview__source', title: preview.source }, preview.source),
        h('div', { className: 'ea-preview__body' }, body),
        h(
          'footer',
          { className: 'ea-preview__actions' },
          preview.status === 'error' ? h(ActionButton, { className: 'ea-action--primary', label: translate('preview.retry'), onClick: retry }) : null,
          result ? h(CopyButton, { text: translation, label: translate('preview.copy'), copiedLabel: translate('preview.copied') }) : null,
          result && preview.mode === 'draft' ? h(ActionButton, { className: 'ea-action--primary', label: translate('preview.replace'), onClick: replaceDraft }) : null,
          result && preview.mode === 'draft' ? h(ActionButton, { label: translate('preview.insert'), onClick: insertAtCaret }) : null,
          result && preview.mode === 'user' ? h(ActionButton, { className: 'ea-action--primary', label: translate('preview.replace'), onClick: replaceDraft }) : null,
          result && english.trim() !== '' ? h(ActionButton, { label: translate('preview.explain'), onClick: explain }) : null,
        ),
      )
    }

    /** Secondary action inside the selection pill: translate the selected text. */
    function SelectionAction({ readText, clearSelection, dismiss, sessionId }) {
      const translate = useLocale()
      const onClick = () => {
        const text = readText()
        if (text === null || text.trim() === '') return
        clearSelection()
        dismiss()
        void start({ sessionId, mode: 'selection', text: text.trim() })
      }
      return h(
        'button',
        { type: 'button', className: 'ea-pill', title: translate('selection.action'), onClick },
        h(Glyph, { size: 13 }),
        translate('selection.action'),
      )
    }

    /** Message action: translate one durable message by id. */
    function MessageAction({ messageId, sessionId, useChat, mode }) {
      const translate = useLocale()
      const node = useChat(snapshot => findMessage(snapshot, messageId))
      const text = messageText(node)
      const preview = usePreview(sessionId)
      if (text === '') return null
      const busy = preview !== undefined && preview.status === 'pending' && preview.messageId === messageId
      const label = translate(mode === 'assistant' ? 'assistant.action' : 'user.action')
      const onClick = () => void start({ sessionId, mode, text, to: mode === 'user' ? 'en' : undefined, messageId })
      return h(
        'button',
        { type: 'button', className: 'ea-btn ea-btn--row', title: label, 'aria-label': label, 'data-action-ongoing': busy ? '' : undefined, onClick },
        h(Glyph, null),
      )
    }

    function AssistantAction(props) {
      return h(MessageAction, { ...props, mode: 'assistant' })
    }

    function UserAction(props) {
      return h(MessageAction, { ...props, mode: 'user' })
    }

    /** Chat row for a typed `/en`; Client-triggered (`--quiet`) runs render nothing. */
    function CommandView({ node }) {
      const translate = useLocale()
      const args = node.args ?? ''
      if (args.trimStart().startsWith('--quiet')) return null
      return h(
        'div',
        { className: 'ea-command' },
        h(
          'span',
          { className: 'ea-command__head' },
          h(Glyph, { size: 14 }),
          translate('command.title'),
          h('span', { className: 'ea-command__args', title: args.trim() }, args.trim()),
        ),
        node.outcome === null
          ? h('span', { className: 'ea-command__note' }, translate('preview.busy'))
          : h('p', { className: `ea-command__text${node.outcome.kind === 'error' ? ' ea-command__text--error' : ''}` }, node.outcome.text ?? ''),
      )
    }

    const CSS = `
.ea-btn { display: inline-flex; align-items: center; justify-content: center; border: 0; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; padding: 0; border-radius: 8px; }
.ea-btn:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-layer-2); }
.ea-btn:disabled { opacity: 0.45; cursor: default; background: transparent; }
.ea-btn--composer, .ea-btn--row { width: 28px; height: 28px; }
.ea-btn--ghost { width: 22px; height: 22px; margin-left: auto; font-size: 16px; line-height: 1; }
.ea-pill { display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent; color: inherit; font: inherit; cursor: pointer; padding: 0 6px; }
.ea-preview { display: flex; flex-direction: column; gap: 6px; margin: 0 0 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.55; }
.ea-preview__head { display: flex; align-items: center; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.ea-preview__title { display: inline-flex; align-items: center; gap: 4px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.ea-preview__status { margin-left: auto; }
.ea-preview__source { margin: 0; color: var(--dsw-alias-label-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ea-preview__body { max-height: min(40vh, 360px); overflow: auto; }
.ea-preview__note { margin: 0; color: var(--dsw-alias-label-secondary); }
.ea-preview__text { margin: 0; white-space: pre-wrap; word-break: break-word; }
.ea-preview__error { margin: 0; color: var(--dsw-alias-state-error-primary); }
.ea-pairs { display: flex; flex-direction: column; gap: 8px; }
.ea-pair__source { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: pre-wrap; word-break: break-word; }
.ea-pair__translation { margin: 2px 0 0; white-space: pre-wrap; word-break: break-word; }
.ea-preview__actions { display: flex; flex-wrap: wrap; gap: 6px; }
.ea-action { border: 1px solid var(--dsw-alias-border-l1); background: transparent; color: var(--dsw-alias-label-primary); border-radius: 8px; padding: 3px 10px; font: inherit; font-size: 12px; cursor: pointer; }
.ea-action:hover { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); }
.ea-action--primary { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.ea-command { display: flex; flex-direction: column; gap: 4px; padding: 8px 12px; border-left: 2px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); font-size: 12px; }
.ea-command__head { display: inline-flex; align-items: center; gap: 6px; }
.ea-command__args { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 60%; }
.ea-command__note { color: var(--dsw-alias-label-secondary); }
.ea-command__text { margin: 0; white-space: pre-wrap; word-break: break-word; color: var(--dsw-alias-label-primary); }
.ea-command__text--error { color: var(--dsw-alias-state-error-primary); }
`

    return {
      inject: ['slots', 'remote', 'remote.commands', 'locale'],
      apply(ctx) {
        try {
          remote = ctx.remote
          locale = ctx.locale
          ctx.effect(() => locale.register(NS, 'zh', zh))
          ctx.effect(() => locale.register(NS, 'en', en))
          t = locale.bind(NS)
          ctx.effect(() => {
            const element = document.createElement('style')
            element.setAttribute('data-dsh-plugin', 'dsh-english-assist')
            element.textContent = CSS
            document.head.appendChild(element)
            return () => element.remove()
          })
          const register = (slot, options, component) =>
            ctx.slots.inject(slot, () => ctx.slots.register({ name: slot, ...options }, component))
          register('conversation.input.right', { id: 'english-assist.translate', order: 5 }, TranslateButton)
          register('conversation.input.dock', { id: 'english-assist.preview', order: 30 }, PreviewDock)
          register('conversation.chat.selection-actions', { id: 'english-assist.selection', order: 10 }, SelectionAction)
          register('conversation.chat.assistant-actions', { id: 'english-assist.assistant', order: 30 }, AssistantAction)
          register('conversation.chat.user-actions', { id: 'english-assist.user', order: 10 }, UserAction)
          register('conversation.chat.commandview', { key: COMMAND }, CommandView)
        } catch (error) {
          window.console.error('[dsh-english-assist] client half failed to activate', error)
          throw error
        }
      },
    }
  },
})
