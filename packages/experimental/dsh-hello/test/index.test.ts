import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Context } from '@deepseek-ai/cordis'
import { apply, name } from '../src/index.js'

/** Minimal stand-in for a Cordis context: records effect disposers. */
function fakeContext() {
  const disposers: Array<() => void> = []
  const ctx = {
    effect(setup: () => () => void) {
      disposers.push(setup())
    },
  } as unknown as Context
  return {
    ctx,
    dispose() {
      for (const dispose of disposers) dispose()
    },
  }
}

/** Collects console.log lines emitted while `run` executes. */
function captureLog(run: () => void): string[] {
  const lines: string[] = []
  const original = console.log
  console.log = (line: string) => {
    lines.push(line)
  }
  try {
    run()
  } finally {
    console.log = original
  }
  return lines
}

test('exports the plugin name used by the loader row', () => {
  assert.equal(name, 'dsh-hello')
})

test('logs once on load and once on dispose', () => {
  const { ctx, dispose } = fakeContext()
  const lines = captureLog(() => {
    apply(ctx)
    dispose()
  })
  assert.deepEqual(lines, ['[dsh-hello] loaded', '[dsh-hello] unloaded'])
})
