import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Context } from '@deepseek-ai/cordis'
import type { CommandDefinition, CommandInvocation } from '@deepseek-ai/dsh-commands'
import type Translator from '@deepseek-ai/dsh-experimental-translator'
import { apply, commandDefinition, detectTargetLanguage, name, parseArguments, splitIntoChunks } from '../src/index.js'

/** Minimal translator stand-in: records every resolve/translate call and answers a per-call stub. */
function fakeTranslator(answer?: (text: string) => string | Promise<string>, maxTextChars = 4000) {
  const resolved: Array<{ text: string; targetLanguage: string; sessionId?: string }> = []
  const translator = {
    maxTextChars,
    resolve(request: { text: string; targetLanguage: string; sessionId?: string }) {
      resolved.push(request)
      return { ...request, provider: 'bing', sourceLanguage: 'auto' }
    },
    async translate(spec: { text: string; targetLanguage: string }) {
      return answer === undefined ? `[${spec.targetLanguage}] ${spec.text}` : answer(spec.text)
    },
  }
  return { translator: translator as unknown as Translator, resolved }
}

/** Minimal stand-in for a Cordis context: records effect disposers. */
function fakeContext(translator: Translator | undefined) {
  const disposers: Array<() => void> = []
  const definitions: CommandDefinition[] = []
  const ctx = {
    get: (key: string) => (key === 'translator' ? translator : undefined),
    effect(setup: () => () => void) {
      disposers.push(setup())
    },
    commands: {
      register(definition: CommandDefinition) {
        definitions.push(definition)
        return () => {
          definitions.splice(definitions.indexOf(definition), 1)
        }
      },
    },
  } as unknown as Context
  return {
    ctx,
    definitions,
    dispose() {
      for (const dispose of disposers) dispose()
    },
  }
}

function invoke(definition: CommandDefinition, rawInput: string, sessionId = 'session-1') {
  return definition.handler({
    commandId: 'cmd-1' as never,
    agent: { id: sessionId as never },
    rawInput,
    attachments: [],
    signal: new AbortController().signal,
  } as unknown as CommandInvocation)
}

test('exports the plugin name used by the loader row', () => {
  assert.equal(name, 'dsh-english-assist')
})

test('apply fails loudly without the translator service', () => {
  const { ctx } = fakeContext(undefined)
  assert.throws(() => apply(ctx), /ctx\.translator is unavailable/u)
})

test('apply registers /en and the effect disposer unregisters it', () => {
  const { translator } = fakeTranslator()
  const { ctx, definitions, dispose } = fakeContext(translator)
  apply(ctx)
  assert.equal(definitions.length, 1)
  assert.equal(definitions[0]?.name, 'en')
  assert.equal(definitions[0]?.input?.hint !== undefined, true)
  dispose()
  assert.equal(definitions.length, 0)
})

test('parseArguments keeps plain text and reads the flags', () => {
  assert.deepEqual(parseArguments(' hello world '), { text: 'hello world', to: undefined, quiet: false, json: false })
  assert.deepEqual(parseArguments('--quiet --json --to EN  你好'), { text: '你好', to: 'en', quiet: true, json: true })
  assert.equal(parseArguments(' --text starts with dashes').text, '--text starts with dashes')
  assert.equal(parseArguments('--b64 5L2g5aW9').text, '你好')
  assert.throws(() => parseArguments('--b64 ***'), /base64url/u)
  assert.throws(() => parseArguments('--to'), /--to needs/u)
})

test('detectTargetLanguage sends Chinese to English and the rest to Chinese', () => {
  assert.equal(detectTargetLanguage('帮我看看这段代码'), 'en')
  assert.equal(detectTargetLanguage('这个 bug 怎么修'), 'en')
  assert.equal(detectTargetLanguage('Fix this bug'), 'zh')
  assert.equal(detectTargetLanguage('2024-01-02'), 'zh')
  assert.equal(detectTargetLanguage(''), 'zh')
})

test('splitIntoChunks cuts at paragraphs and keeps hard cuts inside one', () => {
  assert.deepEqual(splitIntoChunks('short', 10), { pieces: ['short'], joins: [] })
  const paragraphs = `${'a'.repeat(8)}\n\n${'b'.repeat(8)}\n\n${'c'.repeat(8)}`
  assert.deepEqual(splitIntoChunks(paragraphs, 20), { pieces: ['aaaaaaaa\n\nbbbbbbbb', 'cccccccc'], joins: ['\n\n'] })
  const hard = splitIntoChunks('x'.repeat(25), 10)
  assert.deepEqual(hard.pieces, ['xxxxxxxxxx', 'xxxxxxxxxx', 'xxxxx'])
  assert.deepEqual(hard.joins, ['', ''])
  const words = splitIntoChunks('one two three four five', 12)
  assert.deepEqual(words.pieces, ['one two ', 'three four ', 'five'])
})

test('plain mode answers the translation text and detects the direction', async () => {
  const { translator, resolved } = fakeTranslator()
  const result = await invoke(commandDefinition(translator), ' 帮我看看这段代码 ')
  assert.deepEqual(result, { kind: 'success', text: '[en] 帮我看看这段代码' })
  assert.equal(resolved[0]?.targetLanguage, 'en')
  assert.equal(resolved[0]?.sessionId, 'session-1')
  const back = await invoke(commandDefinition(translator), 'Fix this bug')
  assert.deepEqual(back, { kind: 'success', text: '[zh] Fix this bug' })
})

test('--json answers an envelope with paragraphs, provider, and the resolved languages', async () => {
  const { translator } = fakeTranslator(text => `译:${text}`)
  const result = await invoke(commandDefinition(translator), '--json --to zh hello\n\nworld')
  assert.equal(result.kind, 'success')
  const envelope = JSON.parse((result as { text: string }).text) as Record<string, unknown>
  assert.equal(envelope.ok, true)
  assert.equal(envelope.text, '译:hello\n\nworld')
  assert.deepEqual(envelope.paragraphs, ['译:hello', 'world'])
  assert.equal(envelope.to, 'zh')
  assert.equal(envelope.from, 'auto')
  assert.equal(envelope.provider, 'bing')
})

test('the client path decodes base64url and stays quiet', async () => {
  const { translator } = fakeTranslator()
  const definition = commandDefinition(translator)
  const result = await invoke(definition, '--quiet --json --to en --b64 5L2g5aW9')
  const envelope = JSON.parse((result as { text: string }).text) as Record<string, unknown>
  assert.equal(envelope.text, '[en] 你好')
  assert.equal(envelope.quiet, undefined)
  assert.equal(parseArguments('--quiet --b64 5L2g5aW9').quiet, true)
})

test('long input is translated chunk by chunk and rejoined', async () => {
  const { translator, resolved } = fakeTranslator(undefined, 12)
  const definition = commandDefinition(translator)
  const result = await invoke(definition, '--json --to en aaaa\n\nbbbb\n\ncccc')
  const envelope = JSON.parse((result as { text: string }).text) as Record<string, unknown>
  assert.equal(envelope.text, '[en] aaaa\n\nbbbb\n\n[en] cccc')
  assert.deepEqual(resolved.map(request => request.text), ['aaaa\n\nbbbb', 'cccc'])
})

test('translator failures keep their code and usage errors explain themselves', async () => {
  const failing = {
    maxTextChars: 4000,
    resolve: (request: { text: string; targetLanguage: string }) => ({ ...request, provider: 'bing', sourceLanguage: 'auto' }),
    async translate() {
      throw Object.assign(new Error('edge endpoint unreachable'), { code: 'TRANSLATION_HTTP_ERROR' })
    },
  } as unknown as Translator
  const plain = await invoke(commandDefinition(failing), 'hello')
  assert.deepEqual(plain, { kind: 'error', text: 'TRANSLATION_HTTP_ERROR: edge endpoint unreachable' })
  const json = await invoke(commandDefinition(failing), '--json hello')
  assert.equal(json.kind, 'error')
  assert.deepEqual(JSON.parse((json as { text: string }).text), {
    ok: false,
    error: 'TRANSLATION_HTTP_ERROR: edge endpoint unreachable',
    code: 'TRANSLATION_HTTP_ERROR',
    to: 'zh',
  })
  const usage = await invoke(commandDefinition(failing), '   ')
  assert.equal(usage.kind, 'error')
  assert.match(usage.text, /Usage: \/en/u)
})
