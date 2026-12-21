/**
 * Host half of dsh-english-assist.
 *
 * Registers the `/en` session command. The Client half calls it through the
 * `commands.execute` Remote (the documented UI → Host path) and a person can
 * type `/en <text>` in the composer. The handler wraps `ctx.translator`
 * (`@deepseek-ai/dsh-experimental-translator`): it detects the direction when
 * none is given, splits over-long input on paragraph boundaries, translates
 * each chunk in order, and answers with plain text or a JSON envelope
 * (`--json`) that the Client half renders.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { CommandDefinition, CommandInvocation, CommandResult } from '@deepseek-ai/dsh-commands'
import type Translator from '@deepseek-ai/dsh-experimental-translator'

/** Loader entry name; keep it equal to the row id in cordis.patch.yml. */
export const name = 'dsh-english-assist'

/** The command registry is required; the translator is checked in `apply`. */
export const inject = ['commands']

/** Command name the Client half executes and the Chat command row is keyed by. */
export const COMMAND_NAME = 'en'

/** Destination when the text reads as Chinese. */
const TARGET_FOR_CHINESE = 'en'
/** Destination when the text does not read as Chinese. */
const TARGET_FOR_OTHER = 'zh'

/** Line flags the handler understands; everything after them is the text. */
export interface ParsedArguments {
  readonly text: string
  /** Explicit destination tag; `undefined` lets the handler detect it. */
  readonly to: string | undefined
  /** Suppress the Chat command row (the Client half renders its own result). */
  readonly quiet: boolean
  /** Answer with a JSON envelope instead of plain text. */
  readonly json: boolean
}

/** Answered to the caller in `--json` mode. */
export interface Envelope {
  readonly ok: boolean
  readonly text?: string
  /** Translation split on blank lines, when the provider kept the structure. */
  readonly paragraphs?: readonly string[]
  readonly from?: string
  readonly to: string
  readonly provider?: string
  readonly error?: string
  readonly code?: string
}

/** Input the handler refused before any provider call. */
class UsageError extends Error {}

function decodeBase64Url(value: string): string {
  if (value === '') return ''
  if (!/^[A-Za-z0-9_-]+$/u.test(value)) {
    throw new UsageError('--b64 expects base64url (A-Z a-z 0-9 - _)')
  }
  const decoded = Buffer.from(value, 'base64url').toString('utf8')
  if (decoded.includes('\uFFFD')) {
    throw new UsageError('--b64 input is not valid UTF-8')
  }
  return decoded
}

/**
 * Parse the text after the command name.
 *
 * Flags come first, each separated by whitespace: `--to <tag>`, `--quiet`,
 * `--json`, and `--b64` (the remaining text is base64url of UTF-8, which
 * keeps a text that itself starts with `--` or carries any whitespace
 * intact). An unknown `--` token ends the flags and stays part of the text.
 */
export function parseArguments(rawInput: string): ParsedArguments {
  let rest = rawInput
  let to: string | undefined
  let quiet = false
  let json = false
  let b64 = false
  for (;;) {
    const trimmed = rest.trimStart()
    if (!trimmed.startsWith('--')) {
      rest = trimmed
      break
    }
    const end = trimmed.search(/\s/u)
    const flag = end === -1 ? trimmed : trimmed.slice(0, end)
    if (flag === '--to') {
      const after = end === -1 ? '' : trimmed.slice(end).trimStart()
      const langEnd = after.search(/\s/u)
      const tag = langEnd === -1 ? after : after.slice(0, langEnd)
      if (tag === '') throw new UsageError('--to needs a language tag, for example --to en')
      to = tag.toLowerCase()
      rest = langEnd === -1 ? '' : after.slice(langEnd)
      continue
    }
    if (flag !== '--quiet' && flag !== '--json' && flag !== '--b64') {
      rest = trimmed
      break
    }
    if (flag === '--quiet') quiet = true
    else if (flag === '--json') json = true
    else b64 = true
    rest = end === -1 ? '' : trimmed.slice(end)
  }
  const body = rest.trim()
  return { text: b64 ? decodeBase64Url(body) : body, to, quiet, json }
}

/**
 * Pick the destination from the text's script: Chinese → English, anything
 * else → Chinese. Mixed text counts as Chinese once a tenth of its letters
 * are Han characters, so a Chinese sentence with an English word or two
 * still translates to English.
 */
export function detectTargetLanguage(text: string): string {
  let han = 0
  let other = 0
  for (const char of text) {
    if (/\p{Script=Han}/u.test(char)) han += 1
    else if (/\p{L}/u.test(char)) other += 1
  }
  return han > 0 && han / (han + other) >= 0.1 ? TARGET_FOR_CHINESE : TARGET_FOR_OTHER
}

/** Provider-sized pieces of one text and the separator to append after each piece but the last. */
export interface Chunks {
  readonly pieces: readonly string[]
  /** `pieces.length - 1` separators: a blank line between paragraphs, nothing inside one. */
  readonly joins: readonly string[]
}

/**
 * Split a text longer than `limit` UTF-16 code units at paragraph
 * boundaries; a single paragraph that still exceeds the limit is cut at its
 * last line break or space past the middle, else hard-cut.
 */
export function splitIntoChunks(text: string, limit: number): Chunks {
  if (text.length <= limit) return { pieces: [text], joins: [] }
  const pieces: string[] = []
  const joins: string[] = []
  const paragraphs = text.split(/\n{2,}/u)
  let current = ''
  const flush = (): void => {
    if (current === '') return
    pieces.push(current)
    joins.push('\n\n')
    current = ''
  }
  for (const paragraph of paragraphs) {
    if (current !== '' && current.length + 2 + paragraph.length <= limit) {
      current += '\n\n' + paragraph
      continue
    }
    flush()
    let remaining = paragraph
    while (remaining.length > limit) {
      const window = remaining.slice(0, limit)
      const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf(' '))
      const at = cut > limit / 2 ? cut + 1 : limit
      pieces.push(remaining.slice(0, at))
      joins.push('')
      remaining = remaining.slice(at)
    }
    current = remaining
  }
  if (current !== '') pieces.push(current)
  return { pieces, joins: joins.slice(0, pieces.length - 1) }
}

function paragraphList(text: string): readonly string[] {
  return text.split(/\n{2,}/u).map(paragraph => paragraph.trim()).filter(paragraph => paragraph !== '')
}

function failure(error: unknown): { message: string; code: string | undefined } {
  if (error instanceof TranslationFailure) return { message: error.message, code: error.code }
  if (error instanceof UsageError) return { message: error.message, code: 'EN_USAGE' }
  if (error instanceof Error) return { message: error.message, code: undefined }
  return { message: String(error), code: undefined }
}

/** Shape of `TranslationError` without a runtime import of the translator package. */
class TranslationFailure extends Error {
  constructor(message: string, readonly code: string | undefined) {
    super(message)
  }
}

function asTranslationFailure(error: unknown): Error {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return new TranslationFailure(error.message, error.code)
  }
  return error instanceof Error ? error : new Error(String(error))
}

function success(envelope: Envelope, json: boolean): CommandResult {
  if (json) return { kind: 'success', text: JSON.stringify(envelope) }
  return { kind: 'success', text: envelope.text ?? '' }
}

function errorResult(message: string, code: string | undefined, to: string, json: boolean): CommandResult {
  if (json) return { kind: 'error', text: JSON.stringify({ ok: false, error: message, code, to } satisfies Envelope) }
  return { kind: 'error', text: message }
}

/** Translate one text through the translator, chunking over-long input. */
async function translateText(
  translator: Translator,
  text: string,
  to: string,
  sessionId: CommandInvocation['agent']['id'],
  signal: AbortSignal,
): Promise<Envelope> {
  const { pieces, joins } = splitIntoChunks(text, Math.max(2, translator.maxTextChars))
  let provider: string | undefined
  let from: string | undefined
  let translated = ''
  for (const [index, piece] of pieces.entries()) {
    const spec = translator.resolve({ text: piece, targetLanguage: to, sessionId })
    provider ??= spec.provider
    from ??= spec.sourceLanguage
    translated += await translator.translate(spec, signal)
    if (index < joins.length) translated += joins[index] ?? ''
  }
  return { ok: true, text: translated, paragraphs: paragraphList(translated), from, to, provider }
}

/** Build the `/en` definition around one translator instance. */
export function commandDefinition(translator: Translator): CommandDefinition {
  return {
    name: COMMAND_NAME,
    description: 'Translate text: Chinese → English, or English → Chinese when no --to is given. Flags: --to <tag> --json --quiet --b64.',
    input: { hint: '要翻译的文字 / text to translate' },
    async handler(invocation: CommandInvocation): Promise<CommandResult> {
      let args: ParsedArguments
      try {
        args = parseArguments(invocation.rawInput)
      } catch (error) {
        return errorResult(failure(error).message, 'EN_USAGE', TARGET_FOR_OTHER, false)
      }
      const json = args.json
      const to = args.to ?? detectTargetLanguage(args.text)
      if (args.text.trim() === '') {
        return errorResult('Usage: /en [--to <tag>] [--json] [--quiet] [--b64] <text>', 'EN_USAGE', to, json)
      }
      try {
        return success(await translateText(translator, args.text, to, invocation.agent.id, invocation.signal), json)
      } catch (error) {
        const { message, code } = failure(asTranslationFailure(error))
        return errorResult(code === undefined ? `Translation failed: ${message}` : `${code}: ${message}`, code, to, json)
      }
    },
  }
}

export function apply(ctx: Context) {
  // The translator is the whole feature: fail the row loudly instead of
  // registering a command that can only answer "unavailable".
  const translator = ctx.get('translator')
  if (translator === undefined) {
    throw new Error('dsh-english-assist: ctx.translator is unavailable; mount @deepseek-ai/dsh-experimental-translator')
  }
  ctx.effect(() => ctx.commands.register(commandDefinition(translator)))
}
