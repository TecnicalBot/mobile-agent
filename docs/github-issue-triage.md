# GitHub issue investigation

## #13: Claude thinking type

Issue: https://github.com/TecnicalBot/mobile-agent/issues/13

The installed `@ai-sdk/anthropic` model table recognizes Sonnet 5, but not
Haiku 5.5 or Opus 5.5. Passing `reasoning: "medium"` to the real SDK with a
mock HTTP transport reproduces these request bodies:

| Model | Before this fix |
| --- | --- |
| `claude-haiku-5-5` | `thinking: { type: "enabled", budget_tokens: 1229 }` |
| `claude-opus-5-5` | `thinking: { type: "enabled", budget_tokens: 1229 }` |
| `claude-sonnet-5-5` | `thinking: { type: "adaptive" }`, `output_config.effort: "medium"` |

[Anthropic's configuration table](https://platform.claude.com/docs/en/build-with-claude/thinking/reference/configuration)
confirms that Haiku 5.5 and Opus 5.5 reject `enabled`.

`src/modules/providers/anthropic-reasoning.ts` now explicitly translates
selected reasoning levels to adaptive thinking and effort for documented
adaptive models. Both runtime drivers receive these options. Legacy models
and provider-default requests retain the SDK's behavior. Custom adaptive
Claude models are also recognized as reasoning-capable by the model profile.

`minimal` maps to `low`; `xhigh` stays `xhigh` where supported and maps to
`max` on 4.6 models and Mythos Preview. Thinking-off requests stay off where
supported; models that cannot disable thinking return an actionable error
instead of silently enabling it. Existing unrelated provider options survive.

Tests cover real SDK request serialization with mocked HTTP in streaming and
non-streaming modes, model-profile detection, and both runtime driver paths.
No paid API requests or live model output were used. Live API and device
validation remain outstanding.

## #7: Android installation / startup failure

Issue: https://github.com/TecnicalBot/mobile-agent/issues/7

The report combines an installation claim with a later startup stack trace.
The trace is an `UnsatisfiedLinkError` loading `libzstd-kmp.so` while
`expo-updates` decompresses an update response. It does not establish that
the APK is unsigned.

Inspected the GitHub release asset `mobile-agent-2.2.3.apk` from
https://github.com/TecnicalBot/mobile-agent/releases/tag/v2.2.3.

- SHA-256:
  `d33a4a3eba72671420db79893b44f9c39f1a290ae9593409c2f3702a4af7c2d7`
  (matches GitHub's asset digest).
- Android SDK `apksigner verify --verbose --print-certs` succeeds.
  APK Signature Scheme v2 is present. Missing JAR/v1 signature entries do
  **not** mean the APK is unsigned.
- `libzstd-kmp.so` is present under every packaged ABI: `arm64-v8a`,
  `armeabi-v7a`, `x86`, and `x86_64`.
- The installed Expo Updates Android dependency already includes
  `com.squareup.zstd:zstd-kmp-okio:0.4.0`; the cached Android AAR contains
  the native library for all four ABIs.

No native configuration changes were made: the inspected release does not
show the alleged missing-library or signing defect. This does not prove the
reporter's older or different APK works.

### Information needed before fixing or closing #7

1. Exact APK version, download URL, and preferably SHA-256.
2. Phone model, Android version, and supported ABIs
   (`adb shell getprop ro.product.cpu.abilist`).
3. Whether Android rejects installation or the installed app crashes.
4. For installation: the actual installer error (`adb install -r <apk>`).
   Do not uninstall first; that can erase app data.
5. For startup: a fresh crash log, including the complete native-loader
   error and any `Caused by` lines, after trying the official latest APK.

If another artifact is affected, inspect that exact APK's signature and
ABI-specific native libraries before changing dependencies or packaging.
No device reproduction was performed and the issue remains unresolved.
