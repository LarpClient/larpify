package app.larpify.desktop

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.util.Base64
import android.view.View
import android.webkit.WebView
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.concurrent.thread

/**
 * Android counterpart of the desktop-only shell features: file/folder pickers,
 * opening the system browser, saving exports, installing updates and the media
 * notification. Reachable only from the app's own top-level page.
 */
class MainActivity : TauriActivity() {
  private var webView: WebView? = null
  private var pending: Pair<Int, JavaScriptReplyProxy>? = null
  private var pendingSave: ByteArray? = null
  private var keepPlaying = false

  private val musicRoot get() = File(filesDir, "music")
  private val folderPrefs get() = getSharedPreferences("larpify-folders", MODE_PRIVATE)

  private val filePicker = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
    val (id, reply) = takePending() ?: return@registerForActivityResult
    thread {
      val dir = File(musicRoot, "files").apply { mkdirs() }
      val paths = JSONArray()
      for (uri in uris) {
        val (name, size) = nameAndSize(uri) ?: continue
        // One folder per size keeps equally named songs from overwriting each other.
        val dest = File(File(dir, size.toString()).apply { mkdirs() }, safeName(name))
        if (copy(uri, dest)) paths.put(dest.absolutePath)
      }
      respond(reply, id, paths)
    }
  }

  private val folderPicker = registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { tree ->
    val (id, reply) = takePending() ?: return@registerForActivityResult
    if (tree == null) {
      respond(reply, id, JSONObject.NULL)
      return@registerForActivityResult
    }
    thread {
      try {
        contentResolver.takePersistableUriPermission(tree, Intent.FLAG_GRANT_READ_URI_PERMISSION)
      } catch (_: SecurityException) {
      }
      val treeId = DocumentsContract.getTreeDocumentId(tree)
      val label = safeName(treeId.substringAfterLast('/').substringAfterLast(':').ifEmpty { "Music" })
      val dest = File(musicRoot, "$label-${Integer.toHexString(tree.toString().hashCode())}")
      mirror(tree, treeId, dest, 0)
      folderPrefs.edit().putString(dest.absolutePath, tree.toString()).apply()
      respond(reply, id, dest.absolutePath)
    }
  }

  private val saver = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
    val (id, reply) = takePending() ?: return@registerForActivityResult
    val bytes = pendingSave
    pendingSave = null
    thread {
      val ok = uri != null && bytes != null && try {
        contentResolver.openOutputStream(uri)?.use { it.write(bytes) } != null
      } catch (_: Exception) {
        false
      }
      respond(reply, id, ok)
    }
  }

  private val lanPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
    val (id, reply) = takePending() ?: return@registerForActivityResult
    respond(reply, id, granted)
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Keep the UI clear of the status bar, navigation bar and on-screen keyboard.
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(Color.parseColor("#07080a"))
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      view.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      WindowInsetsCompat.CONSUMED
    }
  }

  override fun onWebViewCreate(webView: WebView) {
    this.webView = webView
    // Allow background track transitions and resume across all engines without a foreground tap.
    webView.settings.mediaPlaybackRequiresUserGesture = false
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
    WebViewCompat.addWebMessageListener(
      webView, "LarpifyNative", setOf("http://tauri.localhost", "https://tauri.localhost")
    ) { _, message, _, isMainFrame, reply ->
      if (isMainFrame) message.data?.let { handle(it, reply) }
    }
    MediaService.listener = { action, position ->
      val detail = JSONObject().put("action", action).put("position", position)
      runOnUiThread {
        this.webView?.evaluateJavascript(
          "window.dispatchEvent(new CustomEvent('larpify-media',{detail:$detail}))", null
        )
      }
    }
  }

  private fun keepWebViewActive() {
    val wv = webView ?: return
    wv.onResume()
    wv.resumeTimers()
    // Keep Chromium WebView in VISIBLE window state so YouTube <video> audio is not muted/suspended in background.
    wv.dispatchWindowVisibilityChanged(View.VISIBLE)
    wv.post {
      if (keepPlaying) {
        wv.onResume()
        wv.resumeTimers()
        wv.dispatchWindowVisibilityChanged(View.VISIBLE)
      }
    }
  }

  override fun onPause() {
    super.onPause()
    // Same idea as "close to tray" on desktop: keep audio going in the background for all sources.
    if (keepPlaying) keepWebViewActive()
  }

  override fun onStop() {
    super.onStop()
    if (keepPlaying) keepWebViewActive()
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    if (!hasFocus && keepPlaying) keepWebViewActive()
  }

  override fun onDestroy() {
    MediaService.listener = null
    stopService(Intent(this, MediaService::class.java))
    super.onDestroy()
  }

  private fun handle(raw: String, reply: JavaScriptReplyProxy) {
    val msg = JSONObject(raw)
    val id = msg.optInt("id")
    val args = msg.optJSONObject("args") ?: JSONObject()
    when (msg.optString("cmd")) {
      "pickFiles" -> {
        setPending(id, reply)
        filePicker.launch(arrayOf("audio/*", "application/ogg"))
      }
      "pickFolder" -> {
        setPending(id, reply)
        folderPicker.launch(null)
      }
      "saveFile" -> {
        setPending(id, reply)
        pendingSave = Base64.decode(args.getString("data"), Base64.DEFAULT)
        saver.launch(args.getString("name"))
      }
      "syncFolder" -> thread {
        val dir = File(args.getString("path"))
        folderPrefs.getString(dir.absolutePath, null)?.let {
          try {
            val tree = Uri.parse(it)
            mirror(tree, DocumentsContract.getTreeDocumentId(tree), dir, 0)
          } catch (_: Exception) {
            // Permission revoked or storage removed: keep the existing copy.
          }
        }
        respond(reply, id, true)
      }
      "removeFolder" -> thread {
        val dir = File(args.getString("path"))
        if (dir.canonicalPath.startsWith(musicRoot.canonicalPath + File.separator)) {
          dir.deleteRecursively()
          folderPrefs.edit().remove(dir.absolutePath).apply()
        }
        respond(reply, id, true)
      }
      "requestLan" -> {
        // Android 17 blocks local network connections until the user allows them.
        val permission = "android.permission.ACCESS_LOCAL_NETWORK"
        if (Build.VERSION.SDK_INT < 37 || checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED) {
          respond(reply, id, true)
        } else {
          setPending(id, reply)
          lanPermission.launch(permission)
        }
      }
      "openUrl" -> {
        val uri = Uri.parse(args.getString("url"))
        if (uri.scheme == "https" || uri.scheme == "http") {
          try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
          } catch (_: Exception) {
          }
        }
        respond(reply, id, true)
      }
      "installApk" -> {
        val apk = File(args.getString("path"))
        if (apk.canonicalPath.startsWith(cacheDir.canonicalPath + File.separator) && apk.extension == "apk") {
          val uri = FileProvider.getUriForFile(this, "$packageName.fileprovider", apk)
          startActivity(
            Intent(Intent.ACTION_VIEW)
              .setDataAndType(uri, "application/vnd.android.package-archive")
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
          )
        }
        respond(reply, id, true)
      }
      "media" -> {
        updateMedia(args)
        respond(reply, id, true)
      }
    }
  }

  private fun updateMedia(args: JSONObject) {
    val status = args.optString("status", "stopped")
    keepPlaying = status == "playing"
    val intent = Intent(this, MediaService::class.java)
    if (status == "stopped") {
      stopService(intent)
      return
    }
    MediaService.state = args
    val running = MediaService.instance
    if (running != null) {
      running.refresh()
    } else if (status == "playing") {
      if (Build.VERSION.SDK_INT >= 33 &&
        checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
      ) {
        requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 1)
      }
      try {
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(intent) else startService(intent)
      } catch (_: Exception) {
        // Android refuses foreground starts from the background.
      }
    }
  }

  private fun setPending(id: Int, reply: JavaScriptReplyProxy) {
    pending?.let { (oldId, oldReply) -> respond(oldReply, oldId, JSONObject.NULL) }
    pending = id to reply
  }

  private fun takePending() = pending.also { pending = null }

  private fun respond(reply: JavaScriptReplyProxy, id: Int, result: Any) {
    runOnUiThread { reply.postMessage(JSONObject().put("id", id).put("result", result).toString()) }
  }

  private fun nameAndSize(uri: Uri): Pair<String, Long>? =
    contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
      if (it.moveToFirst()) it.getString(0)?.let { name -> name to it.getLong(1) } else null
    }

  private fun safeName(name: String) = name.replace(Regex("[\\\\/:*?\"<>|]"), "_").trimStart('.').ifEmpty { "_" }

  private fun copy(uri: Uri, dest: File): Boolean = try {
    val part = File(dest.path + ".part")
    contentResolver.openInputStream(uri)!!.use { input -> part.outputStream().use { input.copyTo(it) } }
    part.renameTo(dest)
  } catch (_: Exception) {
    false
  }

  /** Copies audio and .lrc files into app storage, where the Rust scanner can read them. */
  private fun mirror(tree: Uri, documentId: String, dest: File, depth: Int) {
    if (depth > 8) return
    val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, documentId)
    val columns = arrayOf(
      DocumentsContract.Document.COLUMN_DOCUMENT_ID,
      DocumentsContract.Document.COLUMN_DISPLAY_NAME,
      DocumentsContract.Document.COLUMN_MIME_TYPE,
      DocumentsContract.Document.COLUMN_SIZE
    )
    val cursor = contentResolver.query(children, columns, null, null, null) ?: return
    dest.mkdirs()
    val seen = HashSet<String>()
    val wanted = Regex("(?i).*\\.(flac|wav|mp3|ogg|opus|m4a|aac|aiff|webm|lrc)$")
    cursor.use {
      while (it.moveToNext()) {
        val childId = it.getString(0)
        val name = safeName(it.getString(1) ?: continue)
        val target = File(dest, name)
        if (it.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR) {
          seen.add(name)
          mirror(tree, childId, target, depth + 1)
        } else if (wanted.matches(name)) {
          seen.add(name)
          if (!target.isFile || target.length() != it.getLong(3)) {
            copy(DocumentsContract.buildDocumentUriUsingTree(tree, childId), target)
          }
        }
      }
    }
    dest.listFiles()?.filter { it.name !in seen }?.forEach { it.deleteRecursively() }
  }
}
