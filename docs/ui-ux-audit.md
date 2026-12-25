# UI/UX review

## Scope

Source review of shared controls, chat/sidebar interactions, Apps, Library, and
the main Settings screen. This is a first pass, not a complete device or
accessibility audit. No Android device/emulator was connected; native layout,
screen-reader behavior, keyboard interactions, and FPS remain unverified.

## Fixed

| Area | Issue | Change |
| --- | --- | --- |
| Select | Saved plugin options show the placeholder until the menu is opened, because closed menu items never register their labels. | Resolve declared labels before opening, including nested groups, fragments, and empty-string values. |
| Select | `asChild` triggers can ignore the parent Select's disabled state. | Propagate disabled state and prevent either press handler from running. |
| Buttons | Loading buttons without an explicit variant use the text-colored spinner on a text-colored background. | Apply the same default variant to styling and spinner color. |
| Accessibility | Shared buttons omit busy/disabled announcements; compact controls have small tap targets. | Merge loading/disabled accessibility state; expand compact button, checkbox, search-clear, and file/app action targets. |
| Search | Keyboard capitalization/autocorrect depends on each caller remembering overrides. | Provide search-friendly defaults, retaining explicit overrides. Add disabled state for bulk operations. |
| Settings | The two-second native polling interval continues on covered screens, can overlap slow requests, and leaves rejections unhandled. | Poll only while focused and foregrounded; wait for each request and ignore late results after cleanup. |
| Settings | Background permission status remains stale inside its own drawer; non-Android platforms show an indefinite loading indicator. | Refresh the background drawer on foreground return; show “Android only” elsewhere. |
| Apps | A non-scrolling mapped list makes lower apps inaccessible and mounts every row. | Use the already-installed FlashList with bounded available space. No FPS improvement has been measured. |
| Apps | Pin failures have no visible error; overlapping pin/uninstall operations share a single busy ID. | Show actionable alerts, serialize mutations, and disable conflicting action buttons. |
| Apps | Failed shortcut cleanup reports an uninstall failure even after the app's files have been removed. | Distinguish partial cleanup failures, offer manual shortcut removal, and refresh the list in cleanup. |
| Library | Small inline lists cannot scroll when the viewport shrinks or text grows. | Keep short cards content-sized but allow them to shrink and scroll. |
| Library | Exiting selection resets busy state while bulk work continues. Android Back navigates away instead of leaving selection. | Preserve busy state, lock selection/filter controls during bulk work, and handle Back while selection is active. |
| Sidebar | Chat deletion is immediate, unlike file/app deletion; failures are console-only. | Require destructive confirmation and show a failure alert. |

## Automated validation

- Regression tests in `src/components/ui/__tests__/controls.test.tsx` cover initial
  select labels, disabled slotted triggers, loading/accessibility defaults, touch
  targets, and search behavior using React server rendering with native mocks.
- `src/core/__tests__/polling.test.ts` covers immediate loading, slow requests,
  cleanup, and recovery using fake timers.
- Under Node 22 / pnpm 10.29.2: `pnpm test` passed 2,217 tests;
  `pnpm exec tsc --noEmit` passed; `pnpm lint` passed with 22 existing warnings.
- These tests do not establish native layout correctness or native animation
  performance. Existing unrelated lint warnings remain.

## Follow-up device checks

1. Test Apps with many entries, landscape, the keyboard open, and large system
   fonts; verify the last row and all actions remain reachable.
2. Test Library with 1–6 files on a small viewport, selection Back behavior, and
   slow bulk operations. Verify repeated taps cannot start conflicting work.
3. Open a saved plugin option before ever opening its Select; test disabled
   fields and empty-string options.
4. Change Android battery permissions, return to the open Background agent
   drawer, and verify immediate status refresh. Check that polling stops when
   Settings loses focus or the app backgrounds.
5. Exercise pin/uninstall failures and failed shortcut cleanup; check alerts and
   the refreshed list.
6. Verify chat deletion cancellation and confirmation, including failure cases.
7. Check light/dark themes and TalkBack/VoiceOver announcements for loading,
   disabled controls, compact actions, and selection.
8. Continue the accessibility-label sweep across settings drill-down headers:
   several icon-only navigation buttons still lack explicit labels.
9. Profile release-build chat streaming, long markdown/tool results, sidebar
   session lists, image galleries, and drawer transitions before changing
   memoization, subscriptions, or animation strategies. The sidebar's remote
   sessions still render inside the list header rather than virtualized rows.
