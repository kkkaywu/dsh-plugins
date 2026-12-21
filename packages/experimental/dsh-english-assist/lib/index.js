/** Loader entry name; keep it equal to the row id in cordis.patch.yml. */
export const name = 'dsh-english-assist';
/** The command registry is required; the translator is checked in `apply`. */
export const inject = ['commands'];
/** Command name the Client half executes and the Chat command row is keyed by. */
export const COMMAND_NAME = 'en';
/** Destination when the text reads as Chinese. */
const TARGET_FOR_CHINESE = 'en';
/** Destination when the text does not read as Chinese. */
const TARGET_FOR_OTHER = 'zh';
/** Input the handler refused before any provider call. */
class UsageError extends Error {
}
function decodeBase64Url(value) {
    if (value === '')
        return '';
    if (!/^[A-Za-z0-9_-]+$/u.test(value)) {
        throw new UsageError('--b64 expects base64url (A-Z a-z 0-9 - _)');
    }
    const decoded = Buffer.from(value, 'base64url').toString('utf8');
    if (decoded.includes('\uFFFD')) {
        throw new UsageError('--b64 input is not valid UTF-8');
    }
    return decoded;
}
/**
 * Parse the text after the command name.
 *
 * Flags come first, each separated by whitespace: `--to <tag>`, `--quiet`,
 * `--json`, and `--b64` (the remaining text is base64url of UTF-8, which
 * keeps a text that itself starts with `--` or carries any whitespace
 * intact). An unknown `--` token ends the flags and stays part of the text.
 */
export function parseArguments(rawInput) {
    let rest = rawInput;
    let to;
    let quiet = false;
    let json = false;
    let b64 = false;
    for (;;) {
        const trimmed = rest.trimStart();
        if (!trimmed.startsWith('--')) {
            rest = trimmed;
            break;
        }
        const end = trimmed.search(/\s/u);
        const flag = end === -1 ? trimmed : trimmed.slice(0, end);
        if (flag === '--to') {
            const after = end === -1 ? '' : trimmed.slice(end).trimStart();
            const langEnd = after.search(/\s/u);
            const tag = langEnd === -1 ? after : after.slice(0, langEnd);
            if (tag === '')
                throw new UsageError('--to needs a language tag, for example --to en');
            to = tag.toLowerCase();
            rest = langEnd === -1 ? '' : after.slice(langEnd);
            continue;
        }
        if (flag !== '--quiet' && flag !== '--json' && flag !== '--b64') {
            rest = trimmed;
            break;
        }
        if (flag === '--quiet')
            quiet = true;
        else if (flag === '--json')
            json = true;
        else
            b64 = true;
        rest = end === -1 ? '' : trimmed.slice(end);
    }
    const body = rest.trim();
    return { text: b64 ? decodeBase64Url(body) : body, to, quiet, json };
}
/**
 * Pick the destination from the text's script: Chinese → English, anything
 * else → Chinese. Mixed text counts as Chinese once a tenth of its letters
 * are Han characters, so a Chinese sentence with an English word or two
 * still translates to English.
 */
export function detectTargetLanguage(text) {
    let han = 0;
    let other = 0;
    for (const char of text) {
        if (/\p{Script=Han}/u.test(char))
            han += 1;
        else if (/\p{L}/u.test(char))
            other += 1;
    }
    return han > 0 && han / (han + other) >= 0.1 ? TARGET_FOR_CHINESE : TARGET_FOR_OTHER;
}
/**
 * Split a text longer than `limit` UTF-16 code units at paragraph
 * boundaries; a single paragraph that still exceeds the limit is cut at its
 * last line break or space past the middle, else hard-cut.
 */
export function splitIntoChunks(text, limit) {
    if (text.length <= limit)
        return { pieces: [text], joins: [] };
    const pieces = [];
    const joins = [];
    const paragraphs = text.split(/\n{2,}/u);
    let current = '';
    const flush = () => {
        if (current === '')
            return;
        pieces.push(current);
        joins.push('\n\n');
        current = '';
    };
    for (const paragraph of paragraphs) {
        if (current !== '' && current.length + 2 + paragraph.length <= limit) {
            current += '\n\n' + paragraph;
            continue;
        }
        flush();
        let remaining = paragraph;
        while (remaining.length > limit) {
            const window = remaining.slice(0, limit);
            const cut = Math.max(window.lastIndexOf('\n'), window.lastIndexOf(' '));
            const at = cut > limit / 2 ? cut + 1 : limit;
            pieces.push(remaining.slice(0, at));
            joins.push('');
            remaining = remaining.slice(at);
        }
        current = remaining;
    }
    if (current !== '')
        pieces.push(current);
    return { pieces, joins: joins.slice(0, pieces.length - 1) };
}
function paragraphList(text) {
    return text.split(/\n{2,}/u).map(paragraph => paragraph.trim()).filter(paragraph => paragraph !== '');
}
function failure(error) {
    if (error instanceof TranslationFailure)
        return { message: error.message, code: error.code };
    if (error instanceof UsageError)
        return { message: error.message, code: 'EN_USAGE' };
    if (error instanceof Error)
        return { message: error.message, code: undefined };
    return { message: String(error), code: undefined };
}
/** Shape of `TranslationError` without a runtime import of the translator package. */
class TranslationFailure extends Error {
    code;
    constructor(message, code) {
        super(message);
        this.code = code;
    }
}
function asTranslationFailure(error) {
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
        return new TranslationFailure(error.message, error.code);
    }
    return error instanceof Error ? error : new Error(String(error));
}
function success(envelope, json) {
    if (json)
        return { kind: 'success', text: JSON.stringify(envelope) };
    return { kind: 'success', text: envelope.text ?? '' };
}
function errorResult(message, code, to, json) {
    if (json)
        return { kind: 'error', text: JSON.stringify({ ok: false, error: message, code, to }) };
    return { kind: 'error', text: message };
}
/** Translate one text through the translator, chunking over-long input. */
async function translateText(translator, text, to, sessionId, signal) {
    const { pieces, joins } = splitIntoChunks(text, Math.max(2, translator.maxTextChars));
    let provider;
    let from;
    let translated = '';
    for (const [index, piece] of pieces.entries()) {
        const spec = translator.resolve({ text: piece, targetLanguage: to, sessionId });
        provider ??= spec.provider;
        from ??= spec.sourceLanguage;
        translated += await translator.translate(spec, signal);
        if (index < joins.length)
            translated += joins[index] ?? '';
    }
    return { ok: true, text: translated, paragraphs: paragraphList(translated), from, to, provider };
}
/** Build the `/en` definition around one translator instance. */
export function commandDefinition(translator) {
    return {
        name: COMMAND_NAME,
        description: 'Translate text: Chinese → English, or English → Chinese when no --to is given. Flags: --to <tag> --json --quiet --b64.',
        input: { hint: '要翻译的文字 / text to translate' },
        async handler(invocation) {
            let args;
            try {
                args = parseArguments(invocation.rawInput);
            }
            catch (error) {
                return errorResult(failure(error).message, 'EN_USAGE', TARGET_FOR_OTHER, false);
            }
            const json = args.json;
            const to = args.to ?? detectTargetLanguage(args.text);
            if (args.text.trim() === '') {
                return errorResult('Usage: /en [--to <tag>] [--json] [--quiet] [--b64] <text>', 'EN_USAGE', to, json);
            }
            try {
                return success(await translateText(translator, args.text, to, invocation.agent.id, invocation.signal), json);
            }
            catch (error) {
                const { message, code } = failure(asTranslationFailure(error));
                return errorResult(code === undefined ? `Translation failed: ${message}` : `${code}: ${message}`, code, to, json);
            }
        },
    };
}
export function apply(ctx) {
    // The translator is the whole feature: fail the row loudly instead of
    // registering a command that can only answer "unavailable".
    const translator = ctx.get('translator');
    if (translator === undefined) {
        throw new Error('dsh-english-assist: ctx.translator is unavailable; mount @deepseek-ai/dsh-experimental-translator');
    }
    ctx.effect(() => ctx.commands.register(commandDefinition(translator)));
}
