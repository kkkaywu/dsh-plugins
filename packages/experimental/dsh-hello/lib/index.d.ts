/**
 * Host half of the dsh-hello bundle.
 *
 * DSH loads this module when the profile applies the row that
 * `cordis.patch.yml` inserts, and calls `apply` once every injected service
 * is ready. Anything registered through `ctx` is disposed when the row is
 * removed, overridden, or hot-reloaded.
 */
import type { Context } from '@deepseek-ai/cordis';
/** Loader entry name; keep it equal to the row id in cordis.patch.yml. */
export declare const name = "dsh-hello";
export declare function apply(ctx: Context): void;
