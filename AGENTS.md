# Mobile Agent — agent notes

## Stack and setup

- Expo SDK 57 (React Native 0.86, React 19.2, Expo Router, NativeWind 4, React Compiler). Read the exact versioned docs at https://docs.expo.dev/versions/v57.0.0/ before writing Expo/native code — APIs differ from older Expo versions.
- Use pnpm 10.29.2 and Node 22. Run `pnpm install --frozen-lockfile`; do not use npm/yarn.
- `postinstall` patches `node_modules/ai` for Hermes/AI SDK telemetry, and `patches/` + `pnpm.patchedDependencies` patch other packages. Do not remove or skip these when changing dependencies.
- Root `modules/` are local Expo native modules; `src/modules/` is TypeScript app logic. `android/` and `ios/` are generated and gitignored — make native changes in `modules/<name>/android` or Expo config plugins in `plugins/`, not in generated native projects.
- `plugins/` are Expo config plugins (prebuild/native config). User-facing runtime plugins live in `src/modules/plugins` and `catalog/plugins/`.

## Commands

```bash
pnpm start                 # Expo/Metro dev server
pnpm android               # expo run:android
pnpm test                  # full Vitest suite (CI)
pnpm exec vitest run src/modules/chat/__tests__/tool-summary.test.ts  # single test
pnpm lint                  # expo lint
pnpm exec tsc --noEmit      # TypeScript check
pnpm catalog:verify        # network: validates Hugging Face sizes/hashes (CI)
pnpm bridges -- --lan --pair
./scripts/eas-build-local.sh dev|prod  # resource-capped local APK build
```

- CI runs only `pnpm test` and `pnpm catalog:verify`; lint and typecheck are not CI gates.
- `pnpm lint` currently exits 0 with existing warnings. `pnpm exec tsc --noEmit` passes; check for new type errors rather than assuming a known failure.
- Vitest runs in a Node environment with the `@` alias. Keep testable logic pure and mock native/Expo modules explicitly; there is no React Native test renderer.
- For shared-control initial-render tests, follow `src/components/ui/__tests__/controls.test.tsx`: React server rendering with native mocks. These tests do not run effects or validate native layout, keyboard behavior, screen readers, or animation performance.

## Commit conventions

- Use a one-line imperative subject under 72 characters: `type(scope): summary`. Scope is optional; types are `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, and `chore`.
- After a blank line, start the body with a simple, plain-language explanation of what changed and why, at most two lines. Avoid jargon and file-by-file narration.
- Follow with a blank line and detail bullets, at most two lines per bullet. Include only relevant implementation details, behavior changes, or validation; do not claim checks that were not run. Wrap body text around 72 characters so the line limits stay meaningful.
- Keep each commit focused and stage only related changes. Commit or push only when explicitly requested.

Example:

```text
fix(ui): prevent conflicting library actions

Keep file selection locked until a bulk action finishes.
This prevents downloads or deletions from overlapping.

- Disable selection and filter changes during bulk work.
- Let Android Back exit selection only when no bulk action is running.
```

## Code map

- `index.js` must keep the scheduler headless registration before `expo-router/entry`; it lets native alarms run the scheduler in a killed app process.
- Routes are in `src/app/`. Run orchestration and most DB side effects are in `src/providers/app-state/` (especially `agent-run.ts`), with hooks in `src/hooks/`.
- Providers/models: `src/modules/providers/`; AI SDK runtime: `src/modules/runtime/` (`drivers/ai-sdk-runtime.ts`).
- Database is Expo SQLite + Drizzle schema (`src/core/db/schema.ts`). Migrations are hand-written in `src/core/db/migrations.ts`: add a new `currentVersion === N` block, bump `DATABASE_VERSION`, and keep the fresh-install/repair schema in sync. Drizzle is a type layer here, not a migration generator.
- New built-in agent tools need registration in `src/modules/tools/workspace-tools.ts`, a `BuiltInToolKey`/settings entry in `src/modules/config/built-in-tools.ts` and `src/core/types/app-state.ts`, and a family mapping in `src/modules/tools/families.ts` when optional.
- Agent-facing prompt prose lives in `src/modules/prompts/text/*.md`. They import as strings via `scripts/metro-prompt-transformer.js` (Metro) and the `prompt-text` plugin in `vitest.config.mts`; edit prompts there instead of TypeScript. Tool schemas and one-line tool descriptions stay with their tools.
- ACP harness profiles are duplicated between `src/modules/harnesses/acp-profile.ts` and `tools/acp-bridge/bridge.mjs`. A new harness also needs `tools/<id>-bridge/bridge.mjs` and an installer entry; `scripts/harness-manifest.test.mjs` enforces sync.
- Video export is split between the JS pipeline in `src/modules/preview/` and the native encoder in `modules/html-video-export/`. Read `docs/remote-render.md` before changing render backends, cache keys, segmentation, or concat order.
- UI styling uses NativeWind `className` with semantic tokens (`bg-card`, `text-foreground`, `border-border`, and `*-dark` variants) defined in `tailwind.config.js` / `src/constants/theme-tokens.js`; spacing tokens are `sp-*`.

## UI/UX guardrails

- Reuse shared controls in `src/components/ui/` and `src/components/shared/`. Give icon-only actions explicit accessibility labels, expose loading/disabled/selection state, and aim for touch targets of at least 44×44 logical pixels without overlapping adjacent controls.
- Keep lists scrollable on small screens, with the keyboard open, and at large system font sizes. Use the installed FlashList for long lists; short content-sized cards must still be able to shrink and scroll.
- Confirm irreversible user-facing deletions, show actionable failure feedback, and prevent conflicting mutations. Do not clear busy state or allow selection changes while bulk work is still running.
- Prefer `startPolling` in `src/core/polling.ts` for simple polling. Scope screen polling to navigation focus and app foreground, and call its disposer on cleanup; it ignores late results but does not abort an in-flight native request.
- Measure the target interaction before and after performance changes. Do not claim FPS/render improvements from source inspection or mocked tests alone; explicitly report when device validation is unavailable. Keep detailed findings and the device checklist in `docs/ui-ux-audit.md`.

## Content, OTA, and release behavior

- `catalog/*.json` is fetched from GitHub `main` at runtime with a 30-minute cache and a bundled fallback. Catalog-only changes need no app rebuild/OTA after merge; keep the schema `version` stable unless the app already parses the new version.
- `catalog/on-device-models.json` and `catalog/voice-models.json` pin exact `sizeBytes`/`sha256`. Run `pnpm catalog:verify` after changing them; stale values make downloads fail safely.
- OTA is for JS-only changes. Any change to `package.json`, `app.json`, `eas.json`, `plugins/`, `modules/`, `android/`, or `ios/` skips OTA and needs a new build. Changes only under `catalog/`, `tools/`, `.github/`, `docs/`, or root `*.md` also skip OTA because they are not in the JS bundle. Markdown under `src/` is bundled (prompt text files import as strings) and does publish an OTA.
- `.release-notes.md` is the release-note source. The Android release workflow triggers when the `package.json` version differs from the latest `v*` tag; OTA embeds only that push's note delta.
