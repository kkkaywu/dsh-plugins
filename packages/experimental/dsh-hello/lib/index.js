/** Loader entry name; keep it equal to the row id in cordis.patch.yml. */
export const name = 'dsh-hello';
export function apply(ctx) {
    // `ctx.effect` ties the resource to this plugin instance: the disposer it
    // returns runs on unload, override, or HMR.
    ctx.effect(() => {
        console.log('[dsh-hello] loaded');
        return () => {
            console.log('[dsh-hello] unloaded');
        };
    });
}
