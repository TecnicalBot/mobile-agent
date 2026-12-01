package expo.modules.localapps

import android.app.Activity
import android.app.ActivityManager
import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.ColorDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.View
import android.view.ViewGroup
import android.view.WindowInsetsController
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.File

/**
 * Standalone host for one agent-generated app.
 *
 * The launcher shortcut opens this activity directly instead of Mobile Agent,
 * so the app gets its own window, task-switcher card, label and icon — the same
 * shape as a normal installed app. It only renders the app's WebView; there is
 * no chat, sidebar or settings chrome.
 */
class AppLauncherActivity : Activity() {
  companion object {
    const val EXTRA_APP_ID = "appId"
    const val EXTRA_WORKSPACE_DIR = "workspaceDir"

    private val APP_ID_PATTERN = Regex("^[a-z0-9][a-z0-9-]{0,63}$")
    private const val DEFAULT_THEME = "#5996FF"
  }

  private var webView: WebView? = null
  private var workspaceDir: String? = null
  private var serverPort: Int = -1

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)

    val appId = resolveAppId(intent)
    if (appId == null) {
      finish()
      return
    }

    val workspace = resolveWorkspaceDir(intent)
    workspaceDir = workspace

    val appsDir = File(workspace, "apps")
    val appDir = File(appsDir, appId)
    val metadata = readMetadata(File(appDir, "app.json"))

    if (metadata == null || !appDir.isDirectory) {
      showError("This app is no longer installed.")
      return
    }

    val name = metadata.optString("name", appId).ifBlank { appId }
    val emoji = metadata.optString("icon", "★").ifBlank { "★" }
    val themeColor = parseColor(
      metadata.optString("themeColor"),
      Color.parseColor(DEFAULT_THEME),
    )
    val backgroundColor = parseColor(metadata.optString("backgroundColor"), Color.WHITE)

    configureWindow(backgroundColor, themeColor)
    setTaskDescription(
      ActivityManager.TaskDescription(
        name,
        ShortcutPinner.renderIcon(emoji, colorToString(themeColor)),
        themeColor,
      ),
    )

    val port = try {
      WebAssetServer.start(appsDir)
    } catch (_: Exception) {
      showError("Could not start the app runtime.")
      return
    }
    serverPort = port

    val web = buildWebView(backgroundColor)
    showApp(web, themeColor, backgroundColor)
    web.loadUrl("http://127.0.0.1:$port/${Uri.encode(appId)}/index.html")
  }

  private fun resolveAppId(intent: Intent?): String? {
    val candidate = (intent?.data?.lastPathSegment
      ?: intent?.getStringExtra(EXTRA_APP_ID))?.lowercase()

    return candidate?.takeIf { APP_ID_PATTERN.matches(it) }
  }

  private fun resolveWorkspaceDir(intent: Intent?): String {
    val extra = intent?.getStringExtra(EXTRA_WORKSPACE_DIR)

    if (!extra.isNullOrBlank()) {
      return extra.removePrefix("file://")
    }

    return File(filesDir, "mobile-agent/workspace").absolutePath
  }

  private fun readMetadata(file: File): JSONObject? {
    if (!file.isFile) return null
    return runCatching { JSONObject(file.readText()) }.getOrNull()
  }

  private fun configureWindow(backgroundColor: Int, themeColor: Int) {
    window.setBackgroundDrawable(ColorDrawable(backgroundColor))
    window.statusBarColor = themeColor
    window.navigationBarColor = backgroundColor

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      window.attributes = window.attributes.apply {
        layoutInDisplayCutoutMode =
          WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
      }
    }

    WindowCompat.setDecorFitsSystemWindows(window, false)
    applyBarIconContrast(isLight(themeColor), isLight(backgroundColor))
  }

  private fun applyBarIconContrast(lightStatusBar: Boolean, lightNavBar: Boolean) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
      val controller = window.insetsController ?: return
      var appearance = 0

      if (lightStatusBar) {
        appearance = appearance or WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
      }
      if (lightNavBar) {
        appearance = appearance or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
      }

      controller.setSystemBarsAppearance(appearance, appearance)
      return
    }

    var flags = 0
    if (lightStatusBar) flags = flags or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
    if (lightNavBar) flags = flags or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR

    @Suppress("DEPRECATION")
    window.decorView.systemUiVisibility = flags
  }

  private fun buildWebView(backgroundColor: Int): WebView {
    val web = WebView(this)
    web.setBackgroundColor(backgroundColor)
    web.settings.apply {
      javaScriptEnabled = true
      domStorageEnabled = true
      databaseEnabled = true
      allowFileAccess = false
      allowContentAccess = false
      setSupportMultipleWindows(false)
      javaScriptCanOpenWindowsAutomatically = false
      mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
      cacheMode = WebSettings.LOAD_DEFAULT
    }

    web.webChromeClient = WebChromeClient()
    web.webViewClient = object : WebViewClient() {
      override fun shouldOverrideUrlLoading(
        view: WebView?,
        request: WebResourceRequest?,
      ): Boolean {
        val target = request?.url ?: return false
        return handleUri(target)
      }

      @Suppress("DEPRECATION")
      override fun shouldOverrideUrlLoading(view: WebView?, url: String?): Boolean =
        url?.let { handleUri(Uri.parse(it)) } ?: false
    }

    webView = web
    return web
  }

  private fun handleUri(target: Uri): Boolean {
    val scheme = target.scheme?.lowercase() ?: return true

    if (scheme == "http" || scheme == "https") {
      if (isSameOrigin(target)) return false
      return openExternally(target)
    }

    if (scheme == "app") {
      val other = (target.host ?: target.lastPathSegment)?.lowercase()

      if (other != null && APP_ID_PATTERN.matches(other)) {
        runCatching {
          startActivity(ShortcutPinner.launchIntent(this, other, workspaceDir))
        }
        return true
      }
    }

    return openExternally(target)
  }

  private fun isSameOrigin(target: Uri): Boolean {
    return target.scheme.equals("http", ignoreCase = true) &&
      target.host == "127.0.0.1" &&
      target.port == serverPort
  }

  private fun openExternally(target: Uri): Boolean {
    return runCatching {
      startActivity(Intent(Intent.ACTION_VIEW, target))
      true
    }.getOrDefault(true)
  }

  private fun showApp(web: WebView, themeColor: Int, backgroundColor: Int) {
    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      setBackgroundColor(backgroundColor)
    }
    val statusBar = View(this).apply { setBackgroundColor(themeColor) }
    val navBar = View(this).apply { setBackgroundColor(backgroundColor) }

    root.addView(
      statusBar,
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0),
    )
    root.addView(
      web,
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f),
    )
    root.addView(
      navBar,
      LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0),
    )

    ViewCompat.setOnApplyWindowInsetsListener(root) { _, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
      val cutout = insets.getInsets(WindowInsetsCompat.Type.displayCutout())

      statusBar.layoutParams = statusBar.layoutParams.apply {
        height = maxOf(bars.top, cutout.top)
      }
      navBar.layoutParams = navBar.layoutParams.apply { height = bars.bottom }
      web.setPadding(
        maxOf(bars.left, cutout.left),
        0,
        maxOf(bars.right, cutout.right),
        0,
      )
      statusBar.requestLayout()
      navBar.requestLayout()
      insets
    }

    setContentView(root)
  }

  private fun showError(message: String) {
    val container = FrameLayout(this).apply {
      setBackgroundColor(Color.WHITE)
      setPadding(48, 48, 48, 48)
    }
    val text = TextView(this).apply {
      this.text = message
      textSize = 16f
      setTextColor(Color.DKGRAY)
    }

    container.addView(text)
    setContentView(container)
  }

  private fun parseColor(value: String?, fallback: Int): Int {
    return runCatching { Color.parseColor(value) }.getOrDefault(fallback)
  }

  private fun colorToString(color: Int): String {
    return String.format("#%06X", 0xFFFFFF and color)
  }

  private fun isLight(color: Int): Boolean {
    fun channel(value: Int): Double {
      val c = value / 255.0
      return if (c <= 0.03928) c / 12.92 else Math.pow((c + 0.055) / 1.055, 2.4)
    }

    val luminance = 0.2126 * channel(Color.red(color)) +
      0.7152 * channel(Color.green(color)) +
      0.0722 * channel(Color.blue(color))

    return luminance > 0.5
  }

  @Suppress("DEPRECATION")
  override fun onBackPressed() {
    val web = webView

    if (web != null && web.canGoBack()) {
      web.goBack()
      return
    }

    super.onBackPressed()
  }

  override fun onResume() {
    super.onResume()
    webView?.onResume()
  }

  override fun onPause() {
    webView?.onPause()
    super.onPause()
  }

  override fun onDestroy() {
    webView?.let {
      it.loadUrl("about:blank")
      it.destroy()
    }
    webView = null
    super.onDestroy()
  }
}
