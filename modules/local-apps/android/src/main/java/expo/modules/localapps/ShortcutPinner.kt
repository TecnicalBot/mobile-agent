package expo.modules.localapps

import android.content.Context
import android.content.Intent
import android.content.pm.ShortcutInfo
import android.content.pm.ShortcutManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Typeface
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build

/**
 * Pins agent-generated apps to the Android launcher.
 *
 * This is the native half of "install like Chrome": the launcher asks the user
 * to confirm, then drops a real icon on the home screen. The shortcut opens the
 * standalone [AppLauncherActivity] directly (not the Mobile Agent UI), so the
 * app gets its own window and task.
 *
 * Uses the platform ShortcutManager (minSdk 26) instead of ShortcutManagerCompat
 * so the module needs no extra AndroidX dependency.
 */
object ShortcutPinner {
  private const val PREFIX = "app:"
  private const val APP_SCHEME = "mobile-agent-app"
  private const val PREFS_NAME = "local-app-shortcuts"

  private fun prefs(context: Context) =
    context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

  fun isSupported(context: Context): Boolean {
    val manager = context.getSystemService(ShortcutManager::class.java) ?: return false

    return manager.isRequestPinShortcutSupported
  }

  /**
   * Explicit intent for one app, used by both pinning and in-app launches.
   *
   * A real action is set because launchers validate pinned-shortcut intents and
   * a bare component + data is not a shape every launcher accepts.
   */
  fun launchIntent(context: Context, appId: String, workspaceDir: String?): Intent {
    val target = Uri.parse("$APP_SCHEME://app/${Uri.encode(appId)}")

    return Intent(Intent.ACTION_VIEW, target, context, AppLauncherActivity::class.java).apply {
      putExtra(AppLauncherActivity.EXTRA_APP_ID, appId)
      if (!workspaceDir.isNullOrBlank()) {
        putExtra(AppLauncherActivity.EXTRA_WORKSPACE_DIR, workspaceDir)
      }
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
  }

  /**
   * Asks the launcher to pin one app. Returns a status string instead of a bare
   * boolean so the UI can explain the failure:
   *
   * - `ok`          the launcher accepted the request (it may still ask the user)
   * - `unsupported` the launcher cannot pin shortcuts at all
   * - `refused`     the launcher rejected the request
   *
   * Real exceptions are left to the caller so they can be logged and surfaced.
   */
  fun pin(
    context: Context,
    appId: String,
    label: String,
    emoji: String,
    color: String,
    workspaceDir: String?,
  ): String {
    val manager = context.getSystemService(ShortcutManager::class.java)
      ?: return STATUS_UNSUPPORTED
    if (!manager.isRequestPinShortcutSupported) return STATUS_UNSUPPORTED

    // Every pin gets a fresh id: `requestPinShortcut` throws when the id
    // already exists in a disabled state, and unpinning disables the id it
    // removes. Reusing one id made the second pin of an app impossible.
    val id = "$PREFIX$appId:${System.currentTimeMillis()}"

    val bitmap = renderIcon(emoji, color)
    val icon = runCatching { Icon.createWithAdaptiveBitmap(bitmap) }
      .getOrElse { Icon.createWithBitmap(bitmap) }

    val builder = ShortcutInfo.Builder(context, id)
      .setShortLabel(label.ifBlank { appId }.take(40))
      .setLongLabel(label.ifBlank { appId }.take(80))
      .setIcon(icon)
      .setIntent(launchIntent(context, appId, workspaceDir))

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      builder.setLongLived(true)
    }

    return if (manager.requestPinShortcut(builder.build(), null)) {
      // Remember which id this pin used so unpinning can remove it.
      prefs(context).edit().putString(appId, id).apply()
      STATUS_OK
    } else {
      STATUS_REFUSED
    }
  }

  const val STATUS_OK = "ok"
  const val STATUS_UNSUPPORTED = "unsupported"
  const val STATUS_REFUSED = "refused"

  /**
   * Removes the app's home-screen icon.
   *
   * Unpinning is a `disableShortcuts` call on the exact ids, so it needs the id
   * that was actually pinned (kept in prefs) plus any still-pinned ids for the
   * app, which also covers pins from builds that used the bare id.
   */
  fun remove(context: Context, appId: String) {
    val manager = context.getSystemService(ShortcutManager::class.java) ?: return

    val ids = shortcutIdsFor(context, manager, appId)
    // Pins created by earlier builds used the bare id.
    if (ids.isEmpty()) ids.add("$PREFIX$appId")

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      runCatching { manager.removeLongLivedShortcuts(ids.toList()) }
    }

    runCatching { manager.disableShortcuts(ids.toList()) }
    prefs(context).edit().remove(appId).apply()
  }

  private fun shortcutIdsFor(
    context: Context,
    manager: ShortcutManager,
    appId: String,
  ): MutableSet<String> {
    val ids = linkedSetOf<String>()

    prefs(context).getString(appId, null)?.let(ids::add)

    val pinned = runCatching { pinnedShortcuts(manager) }.getOrDefault(emptyList())
    val prefix = "$PREFIX$appId"

    pinned.map { it.id }
      .filter { it == prefix || it.startsWith("$prefix:") }
      .forEach(ids::add)

    return ids
  }

  @Suppress("DEPRECATION")
  private fun pinnedShortcuts(manager: ShortcutManager): List<ShortcutInfo> {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      manager.getShortcuts(ShortcutManager.FLAG_MATCH_PINNED)
    } else {
      manager.pinnedShortcuts
    }
  }

  /**
   * Draws a self-contained launcher icon: a rounded theme-coloured tile with
   * the app's emoji in the middle. Adaptive icon bitmaps are masked by the
   * launcher, so the inner safe zone is what stays visible.
   */
  internal fun renderIcon(emoji: String, color: String): Bitmap {
    val size = 192
    val bitmap = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)

    val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      this.color = runCatching { Color.parseColor(color) }
        .getOrDefault(Color.parseColor("#5996FF"))
    }
    canvas.drawRoundRect(0f, 0f, size.toFloat(), size.toFloat(), 48f, 48f, fill)

    val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = size * 0.46f
      textAlign = Paint.Align.CENTER
      typeface = Typeface.DEFAULT
      this.color = Color.WHITE
    }
    val metrics = text.fontMetrics
    val baseline = size / 2f - (metrics.ascent + metrics.descent) / 2f
    canvas.drawText(emoji.ifBlank { "★" }, size / 2f, baseline, text)

    return bitmap
  }
}
