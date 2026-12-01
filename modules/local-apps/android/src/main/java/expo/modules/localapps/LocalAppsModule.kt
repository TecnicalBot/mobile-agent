package expo.modules.localapps

import android.content.Context
import android.util.Log
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Local app runtime for agent-generated HTML apps.
 *
 * JS owns the app files (see `src/modules/apps/app-files.ts`); this module only
 * exposes the things the WebView/launcher cannot do from JS: a stable loopback
 * origin to serve them from, a standalone launcher activity, and home-screen
 * shortcut pinning.
 */
class LocalAppsModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext
      ?: appContext.currentActivity?.applicationContext
      ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("LocalApps")

    AsyncFunction("startServer") { workspaceDir: String ->
      val root = File(workspaceDir, "apps")
      val port = WebAssetServer.start(root)
      mapOf(
        "port" to port,
        "baseUrl" to "http://127.0.0.1:$port",
      )
    }

    AsyncFunction("isPinSupported") {
      ShortcutPinner.isSupported(context)
    }

    AsyncFunction("pinShortcut") { appId: String, label: String, emoji: String, color: String, workspaceDir: String ->
      try {
        ShortcutPinner.pin(context, appId, label, emoji, color, workspaceDir)
      } catch (error: Exception) {
        // Exceptions from ShortcutManager are the useful part of a failure, so
        // log them and hand the text back to JS instead of a bare `false`.
        Log.w("LocalApps", "Could not pin the shortcut for $appId", error)
        "error:${error.javaClass.simpleName}: ${error.message.orEmpty()}"
      }
    }

    AsyncFunction("removeShortcut") { appId: String ->
      ShortcutPinner.remove(context, appId)
    }

    AsyncFunction("launchApp") { appId: String, workspaceDir: String ->
      runCatching {
        context.startActivity(ShortcutPinner.launchIntent(context, appId, workspaceDir))
      }.isSuccess
    }
  }
}
