# Tests

`npm test` runs every `tests/*.test.ts` and `tests/*.test.tsx` file with `tsx --test`. CI (`.github/workflows/ci.yml`) runs it on Node 26. The desktop app runs on the Node inside Electron, which is Node 24 for Electron 44.

## Known local failures

### Node 22

Three tests fail on Node 22 and pass on Node 24 and 26. They are runtime-version failures, not macOS or app bugs. Use Node 24 or newer locally. To check them on this machine without installing another Node, run them on Electron's Node:

```sh
NODE_ENV=test ELECTRON_RUN_AS_NODE=1 npx electron --import tsx --test tests/passive-tooltip.test.tsx tests/plugin-document-proxy.test.ts tests/subscription-auth.test.ts
```

| Test | File | Why it fails on Node 22 |
| --- | --- | --- |
| waits a cold 500ms, opens focus immediately, and never creates an interaction owner | `passive-tooltip.test.tsx` | Node 22 still marks MockTimers experimental. The first `mock.timers.enable()` prints an `ExperimentalWarning` through `console.error`. The fixture captures that output, so its "no console errors" check fails. Node 24 prints no warning. |
| installed Next forced-clone control demonstrates the previous oversized-epilogue acceptance | `plugin-document-proxy.test.ts` | Node 22 bundles undici 6, and its `formData()` parser rejects any bytes after the closing boundary. The control appends a legal MIME epilogue, which undici 7 (Node 24 and later) ignores per RFC 2046. On Node 22 the upload is refused with a 400, so the acceptance the control is there to show never happens. |
| main loader resolves Pi's import-only PUBLIC package exports and native OAuth without a CLI or network | `subscription-auth.test.ts` | `loadSubscriptionSDK` in `electron/subscriptions.cjs` adds the `import` condition through a `module.registerHooks` resolve hook. Node 22 does not call that hook for `require.resolve`, so the import-only `@earendil-works/pi-ai` package fails with `ERR_PACKAGE_PATH_NOT_EXPORTED`. Electron's Node 24 calls the hook, so the app is not affected. |

### Heavy load

`plugin-grading-types.test.ts` and `plugin-problem-types.test.ts` each spawn `tsc` with a 120-second timeout. Run alone, each file takes about 15 seconds. During a full parallel run on a machine that is already busy (other suites, dev servers), `tsc` can pass the timeout. The child is then killed and the check reports `null !== 0`. Rerun the file alone before treating it as a real failure.
