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
import type { Context } from '@deepseek-ai/cordis';
import type { CommandDefinition } from '@deepseek-ai/dsh-commands';
import type Translator from '@deepseek-ai/dsh-experimental-translator';
/** Loader entry name; keep it equal to the row id in cordis.patch.yml. */
export declare const name = "dsh-english-assist";
/** The command registry is required; the translator is checked in `apply`. */
export declare const inject: string[];
/** Command name the Client half executes and the Chat command row is keyed by. */
export declare const COMMAND_NAME = "en";
/** Line flags the handler understands; everything after them is the text. */
export interface ParsedArguments {
    readonly text: string;
    /** Explicit destination tag; `undefined` lets the handler detect it. */
    readonly to: string | undefined;
    /** Suppress the Chat command row (the Client half renders its own result). */
    readonly quiet: boolean;
    /** Answer with a JSON envelope instead of plain text. */
    readonly json: boolean;
}
/** Answered to the caller in `--json` mode. */
export interface Envelope {
    readonly ok: boolean;
    readonly text?: string;
    /** Translation split on blank lines, when the provider kept the structure. */
    readonly paragraphs?: readonly string[];
    readonly from?: string;
    readonly to: string;
    readonly provider?: string;
    readonly error?: string;
    readonly code?: string;
}
/**
 * Parse the text after the command name.
 *
 * Flags come first, each separated by whitespace: `--to <tag>`, `--quiet`,
 * `--json`, and `--b64` (the remaining text is base64url of UTF-8, which
 * keeps a text that itself starts with `--` or carries any whitespace
 * intact). An unknown `--` token ends the flags and stays part of the text.
 */
export declare function parseArguments(rawInput: string): ParsedArguments;
/**
 * Pick the destination from the text's script: Chinese → English, anything
 * else → Chinese. Mixed text counts as Chinese once a tenth of its letters
 * are Han characters, so a Chinese sentence with an English word or two
 * still translates to English.
 */
export declare function detectTargetLanguage(text: string): string;
/** Provider-sized pieces of one text and the separator to append after each piece but the last. */
export interface Chunks {
    readonly pieces: readonly string[];
    /** `pieces.length - 1` separators: a blank line between paragraphs, nothing inside one. */
    readonly joins: readonly string[];
}
/**
 * Split a text longer than `limit` UTF-16 code units at paragraph
 * boundaries; a single paragraph that still exceeds the limit is cut at its
 * last line break or space past the middle, else hard-cut.
 */
export declare function splitIntoChunks(text: string, limit: number): Chunks;
/** Build the `/en` definition around one translator instance. */
export declare function commandDefinition(translator: Translator): CommandDefinition;
export declare function apply(ctx: Context): void;
