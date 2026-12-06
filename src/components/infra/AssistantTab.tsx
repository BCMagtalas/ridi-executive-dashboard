import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowUp, Check, CircleAlert, KeyRound, Square } from 'lucide-react'
import { Button, Select } from '../ui'
import { cx } from '../../lib/cx'
import type { Dashboard } from '../../lib/state'
import type { Impact, Project } from '../../lib/projects'
import { Anthropic, MODELS, ask, loadKey, saveKey, type ModelId } from '../../lib/assistant'
import { EMPTY_CHAT, type Chat, type Turn } from '../../lib/chat'


/** Inline **bold** inside a line of the reply */
function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <b key={i}>{part.slice(2, -2)}</b> : part))
}

/** The reply as paragraphs and bulleted lists; the prompt asks for nothing richer */
function Reply({ text }: { text: string }) {
  const blocks: ReactNode[] = []
  let list: string[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) blocks.push(<p key={blocks.length}>{inline(para.join(' '))}</p>)
    if (list.length)
      blocks.push(
        <ul key={blocks.length} className="list-disc space-y-0.5 pl-4 marker:text-muted">
          {list.map((l, i) => (
            <li key={i}>{inline(l)}</li>
          ))}
        </ul>,
      )
    para = []
    list = []
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    const bullet = line.match(/^[-*•]\s+(.*)/)
    if (!line) flush()
    else if (bullet) {
      if (para.length) flush()
      list.push(bullet[1])
    } else {
      if (list.length) flush()
      para.push(line.replace(/^#+\s*/, ''))
    }
  }
  flush()
  return <div className="space-y-2 text-[13px] leading-[20px] text-ink-2 [&_b]:font-[550] [&_b]:text-ink">{blocks}</div>
}

function describeError(e: unknown) {
  if (e instanceof Anthropic.AuthenticationError) return 'Anthropic did not accept this key. Check it in the Claude Console, then enter it again.'
  if (e instanceof Anthropic.PermissionDeniedError) return 'This key is not allowed to use that model. Try another model, or check the key’s workspace in the Claude Console.'
  if (e instanceof Anthropic.RateLimitError) return 'Your Anthropic account hit its rate or spending limit. Wait a minute, or raise the limit in the Claude Console.'
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach Anthropic’s API. Check the connection and try again.'
  if (e instanceof Anthropic.InternalServerError) return 'Anthropic’s API is busy or had an error. Try again in a moment.'
  if (e instanceof Anthropic.APIError) return `Anthropic returned an error (${e.status ?? 'no status'}): ${e.message}`
  return e instanceof Error ? e.message : String(e)
}

/** Ask Claude about the figures, with the user's own Anthropic API key */
export function AssistantTab({
  d,
  chat,
  setChat,
  pipeline,
  impacts,
  setRegion,
  fly,
}: {
  d: Dashboard
  chat: Chat
  setChat: (f: (c: Chat) => Chat) => void
  pipeline: Project[]
  impacts: Map<string, Impact | null>
  setRegion: (code: string) => void
  fly: (lon: number, lat: number, zoom: number) => void
}) {
  const [key, setKey] = useState(loadKey)
  const [draftKey, setDraftKey] = useState('')
  const [model, setModel] = useState<ModelId>('claude-opus-5-5')
  const [q, setQ] = useState('')
  const abort = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const running = chat.turns.at(-1)?.status === 'running'
  const code = d.selected.code

  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.turns])

  const send = async (question: string) => {
    question = question.trim()
    if (!question || running) return
    setQ('')
    const ctrl = new AbortController()
    abort.current = ctrl
    const update = (patch: Partial<Turn>) =>
      setChat((c) => ({ ...c, turns: c.turns.map((t, i) => (i === c.turns.length - 1 ? { ...t, ...patch } : t)) }))
    setChat((c) => ({ ...c, turns: [...c.turns, { question, steps: [], status: 'running' }] }))
    try {
      const res = await ask({
        apiKey: key,
        model,
        history: chat.history,
        question,
        signal: ctrl.signal,
        onStep: (steps) => update({ steps }),
        ctx: { year: d.year, set: d.set, selected: code, setCodes: d.rows.map((r) => r.code), pipeline, impacts, selectRegion: setRegion, flyTo: fly },
      })
      setChat((c) => ({ history: res.history, turns: c.turns }))
      update({ status: res.stop === 'refusal' ? 'refusal' : res.stop === 'max_tokens' || res.stop === 'turn_limit' ? 'cut' : 'done' })
    } catch (e) {
      if (e instanceof Anthropic.APIUserAbortError || ctrl.signal.aborted) update({ status: 'stopped' })
      else {
        update({ status: 'error', error: describeError(e) })
        if (e instanceof Anthropic.AuthenticationError) {
          saveKey('')
          setKey('')
        }
      }
    }
  }

  if (!key)
    return (
      <div className="-mx-1 min-h-0 flex-1 space-y-3 overflow-y-auto px-1 text-[13px] leading-5 text-ink-2">
        <p>
          Ask Claude about this dashboard: where the gaps are, how a region compares, what growth will demand, or a short brief on your pipeline. It answers from the same figures the
          other tabs compute and can move the map to what it describes.
        </p>
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault()
            const k = draftKey.trim()
            if (!k) return
            saveKey(k)
            setKey(k)
            setDraftKey('')
          }}
        >
          <label className="block">
            <span className="mb-1 block text-[12px] text-muted">Anthropic API key</span>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={draftKey}
              onChange={(e) => setDraftKey(e.target.value)}
              placeholder="sk-ant-…"
              className="h-8 w-full rounded-lg bg-card px-2.5 font-mono text-[12.5px] text-ink shadow-card outline-none placeholder:text-muted focus-visible:ring-2 focus-visible:ring-accent/40"
            />
          </label>
          <Button type="submit" variant="primary" disabled={!draftKey.trim()}>
            <KeyRound size={14} strokeWidth={1.75} aria-hidden /> Use this key
          </Button>
        </form>
        <ul className="list-disc space-y-1 pl-4 text-[12px] leading-[18px] text-muted marker:text-line">
          <li>
            Get a key in the{' '}
            <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-accent hover:underline">
              Claude Console
            </a>
            . Questions are billed to that account at Anthropic’s API rates; Sonnet and Haiku cost less than Opus.
          </li>
          <li>The key stays in this browser’s storage and goes only to Anthropic’s API. This site has no server; nothing is sent to us.</li>
          <li>Your questions, and the figures the assistant looks up, are sent to Anthropic to answer them.</li>
          <li>If Opus or Sonnet declines a question, Anthropic may answer it with a fallback model instead.</li>
          <li>Use a key with a spending limit, and not on a shared computer.</li>
        </ul>
      </div>
    )

  const suggestions = [
    `Where is hospital access weakest in ${code}, and where would three new hospitals help most?`,
    `How does ${code} compare with the country on infrastructure per person?`,
    `What will ${code} need by 2035 as its population grows?`,
    ...(pipeline.length ? ['Write a short brief on the projects in my pipeline.'] : []),
  ]

  return (
    <>
      <div ref={scroller} className="-mx-1 min-h-0 flex-1 space-y-4 overflow-y-auto px-1" aria-live="polite">
        {chat.turns.length === 0 && (
          <div className="space-y-2">
            <p className="text-[13px] leading-5 text-ink-2">Ask about any region, facility or project. For example:</p>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => send(s)}
                className="block w-full rounded-lg bg-raised px-2.5 py-1.5 text-left text-[12.5px] leading-[18px] text-ink-2 transition-colors hover:bg-line hover:text-ink"
              >
                {s}
              </button>
            ))}
          </div>
        )}
        {chat.turns.map((t, i) => (
          <div key={i} className="space-y-2">
            <p className="ml-6 rounded-lg bg-raised px-2.5 py-1.5 text-[13px] leading-5 text-ink">{t.question}</p>
            {t.steps.map((s, j) =>
              s.kind === 'tool' ? (
                <p key={j} className={cx('flex items-center gap-1.5 text-[11.5px]', s.error ? 'text-[var(--color-warn,#b45309)]' : 'text-muted')}>
                  {s.error ? <CircleAlert size={12} strokeWidth={1.75} aria-hidden /> : <Check size={12} strokeWidth={1.75} aria-hidden />}
                  {s.note}
                </p>
              ) : (
                <Reply key={j} text={s.text} />
              ),
            )}
            {t.status === 'running' && t.steps.length === 0 && <p className="animate-pulse text-[12px] text-muted">Thinking…</p>}
            {t.status === 'stopped' && <p className="text-[12px] text-muted">Stopped.</p>}
            {t.status === 'cut' && <p className="text-[12px] text-muted">The answer was cut short. Ask it to continue, or narrow the question.</p>}
            {t.status === 'refusal' && <p className="text-[12px] text-muted">Claude declined to answer this one. Try rephrasing the question.</p>}
            {t.status === 'error' && (
              <p className="flex gap-1.5 text-[12px] leading-[18px] text-ink-2">
                <CircleAlert size={13} strokeWidth={1.75} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                {t.error}
              </p>
            )}
          </div>
        ))}
      </div>
      <form
        className="flex items-end gap-1.5 rounded-lg bg-card p-1 shadow-card focus-within:ring-2 focus-within:ring-accent/30"
        onSubmit={(e) => {
          e.preventDefault()
          send(q)
        }}
      >
        <textarea
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send(q)
            }
          }}
          rows={2}
          placeholder={`Ask about ${code}, a facility or your pipeline`}
          aria-label="Question for the assistant"
          className="min-h-0 flex-1 resize-none bg-transparent px-1.5 py-1 text-[13px] leading-5 text-ink outline-none placeholder:text-muted"
        />
        {running ? (
          <button type="button" onClick={() => abort.current?.abort()} aria-label="Stop" title="Stop" className="grid size-7 shrink-0 place-items-center rounded-md bg-ink text-white">
            <Square size={11} fill="currentColor" aria-hidden />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!q.trim()}
            aria-label="Send"
            title="Send (Enter)"
            className="grid size-7 shrink-0 place-items-center rounded-md bg-accent text-white transition-opacity disabled:opacity-35"
          >
            <ArrowUp size={14} strokeWidth={2} aria-hidden />
          </button>
        )}
      </form>
      <div className="flex items-center gap-2 text-[11.5px] text-muted">
        <Select label="Model" value={model} onChange={(v) => setModel(v as ModelId)} options={MODELS.map((m) => ({ value: m.id, label: m.label }))} className="min-w-0 flex-1" />
        {chat.turns.length > 0 && (
          <button type="button" disabled={running} onClick={() => setChat(() => EMPTY_CHAT)} className="hover:text-ink disabled:opacity-40">
            New chat
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            abort.current?.abort()
            saveKey('')
            setKey('')
          }}
          title="Remove the key from this browser"
          className="hover:text-ink"
        >
          Forget key
        </button>
      </div>
    </>
  )
}
