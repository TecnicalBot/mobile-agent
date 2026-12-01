package expo.modules.localapps

import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import kotlin.concurrent.thread

/**
 * Loopback HTTP server for agent-generated apps.
 *
 * The generated apps are plain HTML directories under `<workspace>/apps/`.
 * Loading them through `file://` would give each page an opaque origin (no
 * usable localStorage, no module/CORS behaviour), so they are served from a
 * real origin instead. The port is preferred to be stable so an app keeps its
 * localStorage/IndexedDB across launches; only a genuine port collision moves
 * it, in which case the caller gets the new URL back.
 *
 * Security posture: binds 127.0.0.1 only, serves a single allow-listed root,
 * rejects any path that escapes it, and never lists directories.
 */
object WebAssetServer {
  private const val PREFERRED_PORT = 38571
  private const val PORT_ATTEMPTS = 10

  @Volatile
  private var server: ServerSocket? = null

  @Volatile
  private var root: File? = null

  @Volatile
  var port: Int = -1
    private set

  /** Starts the server once and returns its port. Safe to call repeatedly. */
  @Synchronized
  fun start(rootDir: File): Int {
    val running = server
    if (running != null && running.isBound && !running.isClosed) {
      return running.localPort
    }

    rootDir.mkdirs()
    root = rootDir.canonicalFile

    val socket = openSocket()
    server = socket
    port = socket.localPort
    thread(name = "local-apps-server", isDaemon = true, start = true) {
      serveLoop(socket)
    }
    return port
  }

  private fun openSocket(): ServerSocket {
    for (candidate in PREFERRED_PORT until PREFERRED_PORT + PORT_ATTEMPTS) {
      try {
        return ServerSocket(candidate, 32, InetAddress.getByName("127.0.0.1"))
      } catch (_: Exception) {
        // Port taken (another app or a stale process); try the next one.
      }
    }

    return ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
  }

  private fun serveLoop(socket: ServerSocket) {
    while (!socket.isClosed) {
      try {
        val client = socket.accept()
        thread(isDaemon = true, start = true) { handle(client) }
      } catch (_: Exception) {
        if (socket.isClosed) return
      }
    }
  }

  private fun handle(client: Socket) {
    try {
      client.soTimeout = 10_000
      val input = BufferedInputStream(client.getInputStream())
      val requestLine = readLine(input) ?: run { client.close(); return }
      val parts = requestLine.split(" ")
      val out = client.getOutputStream()

      if (parts.size >= 2 && parts[0] == "OPTIONS") {
        writeEmpty(out, "204 No Content", extra = "Access-Control-Allow-Headers: Range\r\n")
        client.close()
        return
      }

      if (parts.size < 2 || (parts[0] != "GET" && parts[0] != "HEAD")) {
        writeStatus(out, "405 Method Not Allowed", "text/plain", "Method Not Allowed")
        client.close()
        return
      }

      // Drain the remaining request headers so the socket can close cleanly.
      while (true) {
        val line = readLine(input) ?: break
        if (line.isEmpty()) break
      }

      val rawPath = parts[1].substringBefore("?").substringBefore("#")
      val decoded = try {
        URLDecoder.decode(rawPath, "UTF-8")
      } catch (_: Exception) {
        writeStatus(out, "400 Bad Request", "text/plain", "Bad Request")
        client.close()
        return
      }

      if (decoded.contains("..") || decoded.contains("\u0000")) {
        writeStatus(out, "403 Forbidden", "text/plain", "Forbidden")
        client.close()
        return
      }

      val base = root ?: run {
        writeStatus(out, "503 Service Unavailable", "text/plain", "Not ready")
        client.close()
        return
      }

      val relative = decoded.removePrefix("/")
      var target = File(base, relative).canonicalFile
      if (!isInside(base, target)) {
        writeStatus(out, "403 Forbidden", "text/plain", "Forbidden")
        client.close()
        return
      }

      if (target.isDirectory) {
        target = File(target, "index.html").canonicalFile
      }

      if (!target.isFile || !isInside(base, target)) {
        writeStatus(out, "404 Not Found", "text/plain", "Not Found")
        client.close()
        return
      }

      val length = target.length()
      writeHead(
        out,
        status = "200 OK",
        contentType = mimeTypeFor(target.name),
        contentLength = length,
      )

      if (parts[0] == "GET") {
        FileInputStream(target).use { file ->
          file.copyTo(out, bufferSize = 64 * 1024)
        }
      }

      out.flush()
      client.close()
    } catch (_: Exception) {
      runCatching { client.close() }
    }
  }

  private fun isInside(base: File, candidate: File): Boolean {
    val basePath = base.path
    return candidate.path == basePath || candidate.path.startsWith(basePath + File.separator)
  }

  private fun readLine(input: BufferedInputStream): String? {
    val buffer = StringBuilder()
    while (true) {
      val byte = input.read()
      if (byte == -1) return if (buffer.isEmpty()) null else buffer.toString()
      if (byte == '\n'.code) return buffer.toString().trimEnd('\r')
      if (buffer.length > 8192) return null
      buffer.append(byte.toChar())
    }
  }

  private fun writeStatus(out: OutputStream, status: String, contentType: String, body: String) {
    val bytes = body.toByteArray(Charsets.UTF_8)
    writeHead(out, status, contentType, bytes.size.toLong())
    out.write(bytes)
    out.flush()
  }

  private fun writeEmpty(out: OutputStream, status: String, extra: String = "") {
    val headers = StringBuilder()
    headers.append("HTTP/1.1 $status\r\n")
    headers.append("Content-Length: 0\r\n")
    headers.append(extra)
    headers.append("Connection: close\r\n\r\n")
    out.write(headers.toString().toByteArray(Charsets.UTF_8))
    out.flush()
  }

  private fun writeHead(out: OutputStream, status: String, contentType: String, contentLength: Long) {
    val headers = StringBuilder()
    headers.append("HTTP/1.1 $status\r\n")
    headers.append("Content-Type: $contentType\r\n")
    headers.append("Content-Length: $contentLength\r\n")
    headers.append("Cache-Control: no-store\r\n")
    headers.append("X-Content-Type-Options: nosniff\r\n")
    // Generated apps only depend on their own origin, but CORS keeps the door
    // open for an app that fetches a sibling asset from a different port.
    headers.append("Access-Control-Allow-Origin: *\r\n")
    headers.append("Connection: close\r\n\r\n")
    out.write(headers.toString().toByteArray(Charsets.UTF_8))
  }

  private fun mimeTypeFor(name: String): String {
    return when (name.substringAfterLast('.', "").lowercase()) {
      "html", "htm" -> "text/html; charset=utf-8"
      "js", "mjs" -> "text/javascript; charset=utf-8"
      "css" -> "text/css; charset=utf-8"
      "json", "webmanifest" -> "application/json; charset=utf-8"
      "svg" -> "image/svg+xml"
      "png" -> "image/png"
      "jpg", "jpeg" -> "image/jpeg"
      "webp" -> "image/webp"
      "gif" -> "image/gif"
      "ico" -> "image/x-icon"
      "woff" -> "font/woff"
      "woff2" -> "font/woff2"
      "ttf" -> "font/ttf"
      "wasm" -> "application/wasm"
      "mp4" -> "video/mp4"
      "webm" -> "video/webm"
      "mp3" -> "audio/mpeg"
      "wav" -> "audio/wav"
      "pdf" -> "application/pdf"
      "txt", "md", "csv" -> "text/plain; charset=utf-8"
      else -> "application/octet-stream"
    }
  }
}
