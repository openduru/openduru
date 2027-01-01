package com.openduru.app

import android.app.Activity
import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import android.print.PrintDocumentAdapter
import android.print.PrintDocumentInfo
import android.print.PrintManager
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.system.OsConstants
import android.util.Base64
import android.view.DragEvent
import android.view.inputmethod.InputMethodManager
import android.webkit.JavascriptInterface
import android.webkit.MimeTypeMap
import android.webkit.WebView
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream
import java.io.InputStream
import java.io.RandomAccessFile
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors

/** 안드로이드가 보이는 글(알림, 안내 창)의 말. 화면의 글은 src/i18n이 맡는다 */
internal var korean = java.util.Locale.getDefault().language == "ko"
internal fun say(ko: String, en: String) = if (korean) ko else en

/**
 * 화면(src/mobile/native.js)과 안드로이드 사이의 다리. 화면에서는 window.DuruAndroid다.
 * 문서는 사용자가 고르거나 다른 앱이 건넨 것만, 앱 안의 임시 폴더(cache/open)에 사본을 두고 읽는다. 원본에는 사용자가 저장을 누른 때만, 그 앱이 쓰기를 허락한 파일에만 쓴다.
 */
class DuruBridge(private val activity: MainActivity, private val webView: WebView) {
    private val work = Executors.newSingleThreadExecutor()
    private val inbox = File(activity.cacheDir, "open").canonicalFile
    private val outbox = File(activity.cacheDir, "out").canonicalFile
    val shelf = MediaShelf(activity)
    private val sound = DuruSound(activity.applicationContext) { tell("sound", it) }

    init {
        work.execute {
            inbox.deleteRecursively(); inbox.mkdirs()
            outbox.deleteRecursively(); outbox.mkdirs()
        }
    }

    fun close() { sound.close(); work.shutdown() }

    // ---------------- 뒤로 가기 ----------------
    /** 닫을 것이 있는 동안은 뒤로 가기를 화면이 받는다: back. 없으면 안드로이드가 앱을 뒤로 보낸다 */
    @JavascriptInterface
    fun holdBack(on: Boolean) = activity.runOnUiThread { activity.back.isEnabled = on }

    fun goBack() = tell("back", JSONObject())

    /** 가장자리를 쓰는 동안: backing { p: 0~1, left: 왼쪽에서 }. 그만두면 p가 -1 */
    fun backing(p: Float, left: Boolean) = tell("backing", JSONObject().put("p", p.toDouble()).put("left", left))

    // ---------------- 작은 창(PIP) ----------------
    /** 영상이 재생되는 동안만 앱을 나갈 때 작은 창이 된다. w, h: 영상의 크기(0이면 하지 않는다) */
    @JavascriptInterface
    fun small(w: Int, h: Int, playing: Boolean) = activity.runOnUiThread { activity.small(w, h, playing) }

    /** pip { on } 작은 창이 됨·돌아옴, { act: toggle } 작은 창의 단추 */
    fun pip(v: JSONObject) = tell("pip", v)

    /** 문서만 볼 때: 시계와 아래 막대 뒤까지 쓴다 */
    @JavascriptInterface
    fun behind(on: Boolean) = activity.runOnUiThread { activity.behind(on) }

    // ---------------- 인쇄 ----------------
    /** 만들어 둔 PDF를 기기의 인쇄 창으로 보낸다. w, h: 첫 쪽의 크기(mm) */
    @JavascriptInterface
    fun print(path: String, title: String, w: Double, h: Double) {
        val from = inside(outbox, path)
        activity.runOnUiThread {
            val sizes = listOf(PrintAttributes.MediaSize.ISO_A4, PrintAttributes.MediaSize.ISO_A3, PrintAttributes.MediaSize.ISO_A5, PrintAttributes.MediaSize.JIS_B4, PrintAttributes.MediaSize.JIS_B5, PrintAttributes.MediaSize.NA_LETTER, PrintAttributes.MediaSize.NA_LEGAL)
            val near = sizes.minBy { Math.abs(it.widthMils * 0.0254 - minOf(w, h)) + Math.abs(it.heightMils * 0.0254 - maxOf(w, h)) }
            val want = PrintAttributes.Builder().setMediaSize(if (w > h) near.asLandscape() else near).setMinMargins(PrintAttributes.Margins.NO_MARGINS).build()
            activity.quiet = true
            try {
                (activity.getSystemService(Context.PRINT_SERVICE) as PrintManager).print(title, PdfPrint(from, title), want)
            } catch (e: Exception) { tell("failed", JSONObject().put("what", "print").put("why", e.javaClass.simpleName)) }
        }
    }

    /** 지금 화면에서 인쇄할 것(글)만 남겨 두고 부른다. 고른 용지에 맞춰 글이 다시 흐른다 */
    @JavascriptInterface
    fun printView(title: String) = activity.runOnUiThread {
        activity.quiet = true
        try { (activity.getSystemService(Context.PRINT_SERVICE) as PrintManager).print(title, webView.createPrintDocumentAdapter(title), PrintAttributes.Builder().build()) }
        catch (e: Exception) { tell("failed", JSONObject().put("what", "print").put("why", e.javaClass.simpleName)) }
    }

    /** 다 만든 PDF를 그대로 건넨다. 쪽 고르기, 용지, 흑백은 인쇄 창이 맡는다 */
    private class PdfPrint(private val from: File, private val title: String) : PrintDocumentAdapter() {
        override fun onLayout(was: PrintAttributes?, now: PrintAttributes, stop: CancellationSignal, done: LayoutResultCallback, extras: Bundle?) {
            if (stop.isCanceled) { done.onLayoutCancelled(); return }
            val n = try { ParcelFileDescriptor.open(from, ParcelFileDescriptor.MODE_READ_ONLY).use { fd -> PdfRenderer(fd).use { it.pageCount } } } catch (_: Exception) { PrintDocumentInfo.PAGE_COUNT_UNKNOWN }
            done.onLayoutFinished(PrintDocumentInfo.Builder("$title.pdf").setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT).setPageCount(n).build(), false)
        }
        override fun onWrite(pages: Array<out PageRange>, to: ParcelFileDescriptor, stop: CancellationSignal, done: WriteResultCallback) {
            Thread {
                try {
                    from.inputStream().use { a -> FileOutputStream(to.fileDescriptor).use { a.copyTo(it, 1 shl 16) } }
                    if (stop.isCanceled) done.onWriteCancelled() else done.onWriteFinished(arrayOf(PageRange.ALL_PAGES))
                } catch (e: Exception) { done.onWriteFailed(e.message) }
            }.start()
        }
        override fun onFinish() { from.parentFile?.deleteRecursively() }
    }

    // ---------------- 다른 앱에서 끌어 놓기 ----------------
    private fun hasFile(e: DragEvent) = e.localState == null && e.clipDescription?.let { d -> (0 until d.mimeTypeCount).any { d.getMimeType(it).let { t -> t == "text/uri-list" || !t.startsWith("text/") } } } == true

    /** 화면을 나눠 쓸 때 내 파일 같은 앱에서 끌어 온 파일을 연다: dragging { on } */
    fun takeDrops() = webView.setOnDragListener { _, e ->
        when (e.action) {
            DragEvent.ACTION_DRAG_STARTED -> hasFile(e)
            DragEvent.ACTION_DRAG_ENTERED -> { tell("dragging", JSONObject().put("on", true)); true }
            DragEvent.ACTION_DRAG_EXITED, DragEvent.ACTION_DRAG_ENDED -> { tell("dragging", JSONObject().put("on", false)); true }
            DragEvent.ACTION_DROP -> {
                tell("dragging", JSONObject().put("on", false))
                val uris = (0 until (e.clipData?.itemCount ?: 0)).mapNotNull { e.clipData.getItemAt(it).uri }
                if (uris.isNotEmpty() && activity.requestDragAndDropPermissions(e) != null) { bringAll(uris, true); true } else false // 받은 권한은 앱을 닫을 때까지 둔다(제자리에 저장할 수 있게)
            }
            else -> hasFile(e)
        }
    }

    // ---------------- 소리 ----------------
    /** 보기에 올린 소리를 재생할 준비를 한다. 소식은 sound { turn, what: ready|play|pause|ended|error|next|prev, length } */
    @JavascriptInterface
    fun soundLoad(turn: Int, id: String, name: String, play: Boolean) = activity.runOnUiThread {
        val file = try { shelf.fileOf(id) } catch (_: Exception) { null }
        if (file == null) tell("sound", JSONObject().put("turn", turn).put("what", "error")) else sound.load(turn, file, name, play)
    }

    /** play · pause · unload · back · on(10초 앞뒤) */
    @JavascriptInterface
    fun soundDo(what: String) = activity.runOnUiThread { if (what == "unload") sound.unload() else sound.act(what) }

    @JavascriptInterface
    fun soundSeek(ms: Int) = activity.runOnUiThread { sound.seek(ms) }

    @JavascriptInterface
    fun soundSet(rate: Double, loop: Boolean, before: Boolean, after: Boolean) = activity.runOnUiThread {
        sound.speed(rate.toFloat()); sound.repeat(loop); sound.nearby(before, after)
    }

    @JavascriptInterface
    fun soundAt(): Int = sound.at()

    // ---------------- 열기 ----------------
    /** 화면이 준비됐다. 기다리던 문서가 있으면 연다 */
    @JavascriptInterface
    fun ready() = activity.runOnUiThread { openQueued(); activity.intent?.let { asked(it) } }

    /** 알림이나 앱 그림의 바로 가기로 들어왔으면 그 일을 한다 → 했나 */
    fun asked(i: Intent): Boolean {
        val what = i.action
        if (what !in setOf(FOLDER, SAVED, NEW, PICK)) return false
        i.action = null // 화면을 돌려 다시 만들 때 또 하지 않게
        when (what) {
            FOLDER -> showFolder()
            SAVED -> i.data?.let { bringAll(listOf(it), true) }
            NEW -> tell("make", JSONObject())
            PICK -> pick()
        }
        return true
    }

    /** 알림을 눌러 들어왔다. 폴더를 열 앱이 없으면 화면이 알린다 */
    fun showFolder() { if (!openFolder()) tell("noFolder", JSONObject()) }

    fun openQueued() {
        val all = synchronized(waiting) { waiting.toList().also { waiting.clear() } }
        if (all.isNotEmpty()) bringAll(all.map { it.first }, all.first().second)
    }

    /** 여러 파일을 연다. 사진·영상·소리는 한데 모아 함께 넘겨 보고, 나머지는 하나씩 */
    private fun bringAll(uris: List<Uri>, keep: Boolean) {
        if (uris.isEmpty()) return
        tell("coming", JSONObject().put("n", uris.size)) // 이름을 알아내는 데도 오래 걸릴 수 있어 먼저 알린다. 화면은 다 올 때까지 다른 일을 막는다
        val mine = turn
        if (uris.size < 2) { bringIn(uris[0], keep, mine); return }
        work.execute {
            if (mine != turn) return@execute
            val shown = uris.filter { it.scheme == "content" && try { isMedia(about(it).first) } catch (_: Exception) { false } }
            val files = JSONArray()
            var missed = 0
            for (uri in shown) try { files.put(shelve(uri, about(uri).first, keep && hold(uri))) } catch (_: Exception) { missed++ }
            if (mine != turn) return@execute
            if (shown.isNotEmpty()) tell("media", JSONObject().put("files", files).put("missed", missed))
            for (uri in uris) if (uri !in shown) bringIn(uri, keep, mine)
        }
    }

    /** 그만둘 때마다 늘어난다. 앞서 가져오던 것은 번호가 달라져 버려진다 */
    @Volatile private var turn = 0
    @Volatile private var reading: CancellationSignal? = null

    /** 파일을 가져오다 그만둔다 */
    @JavascriptInterface
    fun giveUp() { turn++; reading?.cancel() }

    /** 고른 것들의 주소 */
    private fun picked(got: Intent?): List<Uri> {
        val clip = got?.clipData ?: return listOfNotNull(got?.data)
        return (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri }
    }

    /** 파일 고르기 창. 여러 개를 고를 수 있다. HWP의 종류 이름은 앱마다 달라서 거르지 않고 모두 보인다 */
    @JavascriptInterface
    fun pick() = activity.runOnUiThread {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*").putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        launch(i) { bringAll(picked(it), true) }
    }

    /** 도구(합치기, 변환, 사진 …)가 쓸 파일을 고른다. 문서로 열지 않고 사본의 자리만 알린다: picked { files: [{ name, size, path }] } */
    @JavascriptInterface
    fun pickFiles(mime: String, many: Boolean) = activity.runOnUiThread {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime)
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, many).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        launch(i) { got ->
            val uris = picked(got)
            work.execute {
                val files = JSONArray()
                var missed = 0
                for (uri in uris) {
                    if (uri.scheme != "content") { missed++; continue }
                    try {
                        val (name, _) = about(uri)
                        val to = copyIn(uri)
                        files.put(JSONObject().put("name", name).put("size", to.length()).put("path", to.path).put("folder", parentOf(uri)?.let { DocumentsContract.getDocumentId(it) } ?: ""))
                    } catch (_: Exception) { missed++ }
                }
                tell("picked", JSONObject().put("files", files).put("missed", missed))
            }
        }
    }

    /** 이름과 크기(모르면 -1) */
    private fun about(uri: Uri): Pair<String, Long> {
        var name = say("문서", "Document")
        var size = -1L
        activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                if (!c.isNull(0)) name = c.getString(0)
                if (!c.isNull(1)) size = c.getLong(1)
            }
        }
        // 사진첩 같은 앱은 이름 끝(.jpg)을 빼고 주기도 한다
        if ('.' !in name) mimeOf(uri)?.let { MimeTypeMap.getSingleton().getExtensionFromMimeType(it) }?.let { name += ".$it" }
        return name to size
    }

    private fun mimeOf(uri: Uri): String? = try { activity.contentResolver.getType(uri) } catch (_: Exception) { null }

    /** 사진·영상·소리인가. 이 셋은 사본을 만들지 않고 원본에서 바로 읽는다 */
    private fun isMedia(name: String) = name.substringAfterLast('.', "").lowercase() in MEDIA

    /** 보기에 올린다 → { name, size, media: 표, uri: 다시 열 수 있으면 그 자리 } */
    private fun shelve(uri: Uri, name: String, kept: Boolean): JSONObject {
        val mime = listOf(mimeOf(uri), MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase()))
            .firstOrNull { it != null && (it.startsWith("image/") || it.startsWith("video/") || it.startsWith("audio/")) } ?: "application/octet-stream"
        val (id, size) = shelf.put(uri, mime) ?: shelf.putFile(copyIn(uri), mime)
        return JSONObject().put("name", name).put("size", size).put("media", id).put("uri", if (kept) uri.toString() else "")
    }

    /** 앱을 껐다 켜도 다시 읽을 수 있게 권한을 받아 둔다 */
    private fun hold(uri: Uri): Boolean = ours(uri) || try {
        try { activity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } catch (_: SecurityException) { /* 읽기만 하게 해 준 파일 */ }
        activity.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION); true
    } catch (_: SecurityException) { false /* 한 번만 읽게 해 주는 앱도 있다 */ }

    /** 사진·영상·소리를 여러 개 고른다. 고른 것은 함께 넘겨 본다: media { files: [{ name, size, media, uri }] } */
    @JavascriptInterface
    fun pickMedia() = activity.runOnUiThread {
        val i = Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*")
            .putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("image/*", "video/*", "audio/*")).putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        launch(i) { got ->
            val uris = picked(got)
            work.execute {
                val files = JSONArray()
                var missed = 0
                for (uri in uris) try {
                    require(uri.scheme == "content")
                    files.put(shelve(uri, about(uri).first, hold(uri)))
                } catch (_: Exception) { missed++ }
                tell("media", JSONObject().put("files", files).put("missed", missed))
            }
        }
    }

    /** 압축 파일 안에서 꺼낸 사진(begin·write로 쓴 것)을 올린다 → 표 */
    @JavascriptInterface
    fun shelveCopy(path: String): String = shelf.putFile(inside(outbox, path), "application/octet-stream").first

    /** 보고 있는 사진을 돌려 그 자리에 저장해도 되나 → saveOver에 줄 주소, 안 되면 빈 글 */
    @JavascriptInterface
    fun shelfOver(id: String): String {
        val uri = shelf.uriOf(id) ?: return ""
        if (!canWrite(uri)) return ""
        seen.putIfAbsent(uri.toString(), "")
        return uri.toString()
    }

    /** 앱이 쓰는 말(ko, en). 알림과 안내 창도 같은 말로 나온다 */
    @JavascriptInterface
    fun useLang(lang: String) { korean = lang == "ko" }

    @JavascriptInterface
    fun useDark(on: Boolean) = activity.runOnUiThread { activity.dark(on) }

    @JavascriptInterface
    fun unshelve(id: String) = shelf.drop(id)

    /** 이 앱이 재생하지 못하는 영상과 소리를 다른 앱에 넘긴다. 받을 앱은 사용자가 고른다 → 넘길 수 있었나 */
    @JavascriptInterface
    fun openOutside(id: String, mime: String): Boolean {
        val uri = shelf.uriOf(id) ?: return false
        val i = Intent(Intent.ACTION_VIEW).setDataAndType(uri, mimeOf(uri) ?: mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return start(i)
    }

    /** 보고 있는 사진·영상·소리의 원본을 다른 앱으로 보낸다 */
    @JavascriptInterface
    fun shareMedia(id: String, mime: String): Boolean {
        val uri = shelf.uriOf(id) ?: return false
        val i = Intent(Intent.ACTION_SEND).setType(mimeOf(uri) ?: mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        i.clipData = android.content.ClipData.newRawUri(null, uri)
        return start(i)
    }

    /** 우리가 받은 권한을 다시 나눠 주지 못하게 막은 앱의 파일이면 false */
    private fun start(i: Intent): Boolean = try {
        activity.quiet = true
        activity.startActivity(Intent.createChooser(i, null).apply { clipData = i.clipData; addFlags(i.flags) }); true
    } catch (_: Exception) { false }

    /** 화면 가득 볼 때 시스템 막대를 숨긴다. sideways: 가로로 긴 영상이면 화면도 가로로 */
    @JavascriptInterface
    fun immersive(on: Boolean, sideways: Boolean) = activity.runOnUiThread { activity.immersive(on, sideways) }

    /** 영상을 보는 동안 화면이 꺼지지 않게 */
    @JavascriptInterface
    fun awake(on: Boolean) = activity.runOnUiThread { webView.keepScreenOn = on }

    // ---------------- 폴더에 풀기 ----------------
    private var tree: Uri? = null
    private val made = HashMap<String, Uri>() // 이번에 만든 폴더: "가/나" → 자리
    private var loose = false // 고른 폴더 바로 밑에 푼 파일이 있다

    /** 압축을 풀 폴더를 고른다: folder { ok, name } */
    @JavascriptInterface
    fun pickFolder() = activity.runOnUiThread {
        launch(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE)) { got ->
            val uri = got?.data
            work.execute {
                made.clear(); loose = false
                tree = uri?.let { DocumentsContract.buildDocumentUriUsingTree(it, DocumentsContract.getTreeDocumentId(it)) }
                tell("folder", JSONObject().put("ok", tree != null))
            }
        }
    }

    /** 써 둔 사본 하나를 고른 폴더 안의 자리(가/나/다.hwp)에 옮긴다 → ""이거나 못 한 까닭. 같은 이름이 있으면 안드로이드가 번호를 붙인다 */
    @JavascriptInterface
    fun putInFolder(path: String, to: String): String {
        val from = inside(outbox, path)
        return try {
            val parts = to.split('/').filter { it.isNotEmpty() && it != "." && it != ".." }
            val dir = folder(parts.dropLast(1))
            if (parts.size < 2) loose = true
            val uri = DocumentsContract.createDocument(activity.contentResolver, dir, "application/octet-stream", parts.last())!! // 종류를 정해 주면 이름 끝을 바꾸는 앱이 있다
            activity.contentResolver.openOutputStream(uri, "wt")!!.use { out -> from.inputStream().use { it.copyTo(out, 1 shl 16) } }
            ""
        } catch (e: Exception) { e.javaClass.simpleName } finally { from.parentFile?.deleteRecursively() }
    }

    /** 폴더를 찾거나 만든다. 맨 위 폴더는 늘 새로 만들어 원래 있던 것과 섞이지 않는다 */
    private fun folder(parts: List<String>): Uri {
        var at = tree!!
        for (n in parts.indices) {
            val key = parts.subList(0, n + 1).joinToString("/")
            at = made.getOrPut(key) { DocumentsContract.createDocument(activity.contentResolver, at, DocumentsContract.Document.MIME_TYPE_DIR, parts[n])!! }
        }
        return at
    }

    /** 다 풀었다: 푼 폴더를 기억하고 알림을 띄운다. 알림을 처음 띄울 때 허락을 묻고, 거절하면 띄우지 않는다 */
    @JavascriptInterface
    fun unpacked(text: String) {
        val tops = made.keys.filter { '/' !in it }
        val at = (if (tops.size == 1 && !loose) made[tops[0]] else tree) ?: return
        notes(activity).edit().putString("folder", DocumentsContract.buildDocumentUri(at.authority, DocumentsContract.getDocumentId(at)).toString()).apply()
        mayNote { noteUnpacked(text) }
    }

    private fun mayNote(then: () -> Unit) = activity.runOnUiThread {
        val can = Build.VERSION.SDK_INT < 33 || activity.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (can) then() else activity.requestPermissions(arrayOf(android.Manifest.permission.POST_NOTIFICATIONS)) { ok -> if (ok == true) then() }
    }

    /** 새 파일로 저장했다: 누르면 그 파일을 열고, 단추로 그 폴더를 연다 */
    private fun noteSaved(uri: Uri, name: String) = mayNote {
        val m = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        m.createNotificationChannel(NotificationChannel("save", say("파일 저장", "Saved files"), NotificationManager.IMPORTANCE_LOW))
        val flags = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        val open = PendingIntent.getActivity(activity, 2, Intent(activity, MainActivity::class.java).setAction(SAVED).setData(uri), flags)
        val b = Notification.Builder(activity, "save").setSmallIcon(R.drawable.ic_note).setContentTitle(say("파일을 저장했습니다", "File saved")).setContentText(name).setContentIntent(open).setAutoCancel(true)
        parentOf(uri)?.let {
            notes(activity).edit().putString("folder", it.toString()).apply()
            val dir = PendingIntent.getActivity(activity, 3, Intent(activity, MainActivity::class.java).setAction(FOLDER), flags)
            b.addAction(Notification.Action.Builder(null, say("폴더 열기", "Open folder"), dir).build())
        }
        m.notify(3, b.build())
    }

    /** 기기 안의 파일이면 그 폴더. 구름 저장소처럼 자리를 알 수 없으면 null */
    private fun parentOf(uri: Uri): Uri? = try {
        if (uri.authority == MediaStore.AUTHORITY) activity.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.RELATIVE_PATH), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0)?.trim('/')?.takeIf { it.isNotEmpty() }?.let { DocumentsContract.buildDocumentUri(STORAGE, "primary:$it") } else null
        } else if (!DocumentsContract.isDocumentUri(activity, uri)) {
            // 파일 앱이 준 자리(삼성 내 파일 등): 주소 안에 기기 속 자리가 그대로 들어 있으면 그 폴더다
            val path = uri.path ?: ""
            listOf("/storage/emulated/0/", "/device_storage/", "/external_files/").firstNotNullOfOrNull { k -> path.indexOf(k).takeIf { it >= 0 }?.let { path.substring(it + k.length) } }
                ?.substringBeforeLast('/', "")?.takeIf { ".." !in it && !it.startsWith("Android") }?.let { DocumentsContract.buildDocumentUri(STORAGE, "primary:$it") }
        } else {
        val id = DocumentsContract.getDocumentId(uri)
        if (uri.authority == "com.android.providers.downloads.documents") DocumentsContract.buildDocumentUri(STORAGE, "primary:Download")
        else if (uri.authority != STORAGE || ':' !in id) null
        else DocumentsContract.buildDocumentUri(uri.authority, if ('/' in id) id.substringBeforeLast('/') else id.substringBefore(':') + ":")
        }
    } catch (_: Exception) { null }

    private fun noteUnpacked(text: String) {
        val m = activity.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        m.createNotificationChannel(NotificationChannel("unpack", say("압축 풀기", "Extraction"), NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(activity, 1, Intent(activity, MainActivity::class.java).setAction(FOLDER), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        m.notify(2, Notification.Builder(activity, "unpack").setSmallIcon(R.drawable.ic_note).setContentTitle(text).setContentText(say("폴더 열기", "Open folder")).setContentIntent(open).setAutoCancel(true).build())
    }

    /** 마지막에 푼 폴더를 파일 앱으로 연다 → 열었나 */
    @JavascriptInterface
    fun openFolder(): Boolean {
        val at = notes(activity).getString("folder", null)?.let { Uri.parse(it) } ?: return false
        val look = Intent(Intent.ACTION_VIEW).setDataAndType(at, DocumentsContract.Document.MIME_TYPE_DIR).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (go(look)) return true
        look.flags = 0 // 다시 나눠 줄 수 없는 자리면 권한 없이. 파일 앱은 스스로 읽을 수 있다
        return go(look)
    }

    private fun go(i: Intent): Boolean = try { activity.quiet = true; activity.startActivity(i); true } catch (_: Exception) { false }

    private fun copyIn(uri: Uri): File {
        val to = File(File(inbox, System.nanoTime().toString(36)).apply { mkdirs() }, "doc")
        val stop = CancellationSignal().also { reading = it }
        try {
            activity.contentResolver.openAssetFileDescriptor(uri, "r", stop)!!.createInputStream().use { from ->
                FileOutputStream(to).use { out -> val part = ByteArray(1 shl 16); while (true) { stop.throwIfCanceled(); val n = from.read(part); if (n < 0) break; out.write(part, 0, n) } }
            }
        } catch (e: Exception) { to.parentFile?.deleteRecursively(); throw e } finally { reading = null }
        return to
    }

    /** 최근 문서를 다시 연다 */
    @JavascriptInterface
    fun openAgain(uri: String) = activity.runOnUiThread { bringAll(listOf(Uri.parse(uri)), true) }

    /** 최근 문서에서 뺐다. 그 파일을 읽을 권한도 돌려준다 */
    @JavascriptInterface
    fun forget(uri: String) {
        try {
            val at = Uri.parse(uri)
            try { activity.contentResolver.releasePersistableUriPermission(at, Intent.FLAG_GRANT_WRITE_URI_PERMISSION) } catch (_: Exception) { }
            activity.contentResolver.releasePersistableUriPermission(at, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: Exception) { }
    }

    private fun launch(i: Intent, then: (Intent?) -> Unit) {
        activity.quiet = true
        try {
            activity.launchActivityForResult(i) { r -> then(if (r?.resultCode == Activity.RESULT_OK) r.data else null) }
        } catch (e: Exception) {
            tell("failed", JSONObject().put("what", "launch").put("why", e.javaClass.simpleName))
        }
    }

    private fun bringIn(uri: Uri, keep: Boolean, mine: Int) {
        if (uri.scheme != "content") { // 다른 앱이 앱 안의 파일(file://)을 가리켜도 열지 않는다
            tell("failed", JSONObject().put("what", "open").put("why", "scheme")); return
        }
        work.execute {
            if (mine != turn) return@execute
            var name = say("문서", "Document")
            var kept = false
            try {
                if (keep) kept = hold(uri)
                val (called, size) = about(uri)
                name = called
                if (mine != turn) return@execute
                if (isMedia(name)) { tell("media", JSONObject().put("files", JSONArray().put(shelve(uri, name, kept)))); return@execute }
                tell("opening", JSONObject().put("name", name).put("size", size))
                val to = copyIn(uri)
                if (mine != turn) { to.parentFile?.deleteRecursively(); return@execute }
                val over = canWrite(uri)
                if (over) seen[uri.toString()] = to.inputStream().use { digest(it) }
                tell("open", JSONObject().put("name", name).put("size", to.length()).put("path", to.path).put("uri", if (kept) uri.toString() else "").put("over", if (over) uri.toString() else ""))
            } catch (e: Exception) {
                if (mine == turn) tell("failed", JSONObject().put("what", "open").put("name", name).put("uri", uri.toString()).put("why", e.javaClass.simpleName))
            }
        }
    }

    /** 사본에서 한 토막(base64). 큰 문서도 메모리를 한꺼번에 쓰지 않게 나눠 읽는다 */
    @JavascriptInterface
    fun read(path: String, at: Double, n: Int): String {
        val f = inside(inbox, path)
        RandomAccessFile(f, "r").use { r ->
            r.seek(at.toLong())
            val b = ByteArray(minOf(n.toLong(), r.length() - at.toLong(), MOST.toLong()).coerceAtLeast(0).toInt())
            r.readFully(b)
            return Base64.encodeToString(b, Base64.NO_WRAP)
        }
    }

    /** 다 읽은 사본은 바로 지운다 */
    @JavascriptInterface
    fun drop(path: String) { inside(inbox, path).parentFile?.takeIf { it != inbox }?.deleteRecursively() }

    // ---------------- 내보내기 ----------------
    /** 내보낼 파일을 만들기 시작한다 → 자리 */
    @JavascriptInterface
    fun begin(name: String): String {
        val safe = name.replace(Regex("[\\\\/:*?\"<>|\\p{Cntrl}]"), "_").trim('.', ' ').takeLast(120).ifEmpty { say("문서", "Document") }
        return File(File(outbox, System.nanoTime().toString(36)).apply { mkdirs() }, safe).path
    }

    @JavascriptInterface
    fun write(path: String, part: String) {
        FileOutputStream(inside(outbox, path), true).use { it.write(Base64.decode(part, Base64.NO_WRAP)) }
    }

    /** 만든 사본을 다른 앱으로 보낸다. 받을 앱은 사용자가 고른다 */
    @JavascriptInterface
    fun share(path: String, mime: String) {
        val uri = FileProvider.getUriForFile(activity, "${activity.packageName}.fileprovider", inside(outbox, path))
        val i = Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        i.clipData = android.content.ClipData.newRawUri(null, uri)
        activity.runOnUiThread { activity.startActivity(Intent.createChooser(i, null)) }
    }

    @JavascriptInterface
    fun shareText(text: String) = activity.runOnUiThread {
        activity.startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), null))
    }

    private fun board() = activity.getSystemService(Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager

    /** 다른 앱에서 복사한 글. 없으면 빈 글 */
    @JavascriptInterface
    fun clip(): String = try { board().primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(activity)?.toString() ?: "" } catch (_: Exception) { "" }

    @JavascriptInterface
    fun copyText(text: String) { try { board().setPrimaryClip(android.content.ClipData.newPlainText("", text)) } catch (_: Exception) { } }

    /** 만든 사본을 사용자가 고른 자리에 새 파일로 저장한다 */
    @JavascriptInterface
    fun saveAs(path: String, name: String, mime: String) {
        val from = inside(outbox, path)
        activity.runOnUiThread {
            val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name)
            launch(i) { got ->
                val made = got?.data
                if (made == null) { tell("saved", JSONObject().put("ok", false).put("cancelled", true)); return@launch }
                work.execute {
                    try {
                        val uri = tidyName(made)
                        activity.contentResolver.openOutputStream(uri, "wt")!!.use { to -> from.inputStream().use { it.copyTo(to, 1 shl 16) } }
                        seen[uri.toString()] = from.inputStream().use { digest(it) }
                        val called = try { about(uri).first } catch (_: Exception) { name }
                        tell("saved", JSONObject().put("ok", true).put("uri", uri.toString()).put("name", called).put("kept", hold(uri)))
                        noteSaved(uri, called)
                    } catch (e: Exception) {
                        tell("saved", JSONObject().put("ok", false).put("why", e.javaClass.simpleName))
                    }
                }
            }
        }
    }

    /** 같은 이름이 있으면 안드로이드가 '글.hwpx (1)'처럼 확장자 뒤에 번호를 붙인다. '글 (1).hwpx'로 바꾼다. 못 바꾸면 그대로 둔다 */
    private fun tidyName(uri: Uri): Uri = try {
        val m = Regex("^(.+)(\\.[A-Za-z0-9]{1,5}) \\((\\d+)\\)$").find(about(uri).first)
        if (m == null) uri else DocumentsContract.renameDocument(activity.contentResolver, uri, "${m.groupValues[1]} (${m.groupValues[3]})${m.groupValues[2]}") ?: uri
    } catch (_: Exception) { uri }

    // ---------------- 연 문서의 폴더에 저장 ----------------
    /** 연 문서 옆에 새 파일을 만든다. 다운로드와 문서 폴더는 묻지 않고, 다른 폴더는 처음 한 번만 허락을 받아 기억한다.
     *  폴더를 알 수 없거나 허락하지 않으면 다운로드에 둔다: saved { ok, uri, name, kept, where } */
    @JavascriptInterface
    fun saveBeside(path: String, near: String, name: String) {
        val from = inside(outbox, path)
        work.execute {
            val dir = (if (near.isEmpty()) null else parentOf(Uri.parse(near)))?.let { DocumentsContract.getDocumentId(it) }
            val open = dir == null || publicDir(dir) != null
            if (open) { put(from, name) { shared(publicDir(dir) ?: "Download", name) }; return@execute }
            treeOver(dir!!)?.let { t -> if (put(from, name, last = false) { inTree(t, dir, name) }) return@execute }
            activity.runOnUiThread {
                val i = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).putExtra(DocumentsContract.EXTRA_INITIAL_URI, DocumentsContract.buildDocumentUri(STORAGE, dir))
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
                launch(i) { got ->
                    val t = got?.data
                    work.execute {
                        if (t != null) {
                            hold(t)
                            val at = DocumentsContract.getTreeDocumentId(t)
                            if (put(from, name, last = false) { inTree(t, if (covers(at, dir)) dir else at, name) }) return@execute
                        }
                        put(from, name) { shared("Download", name) }
                    }
                }
            }
        }
    }

    /** make가 만든 자리에 쓰고 알린다 → 썼나. last: 안 되면 실패를 알린다(뒤에 해 볼 길이 없다) */
    private fun put(from: File, name: String, last: Boolean = true, make: () -> Pair<Uri, String>): Boolean {
        var made: Uri? = null
        return try {
            val (uri, where) = make()
            made = uri
            activity.contentResolver.openOutputStream(uri, "wt")!!.use { to -> from.inputStream().use { it.copyTo(to, 1 shl 16) } }
            if (uri.authority == MediaStore.AUTHORITY) activity.contentResolver.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            seen[uri.toString()] = from.inputStream().use { digest(it) }
            val called = try { about(uri).first } catch (_: Exception) { name }
            tell("saved", JSONObject().put("ok", true).put("uri", uri.toString()).put("name", called).put("kept", true).put("where", where))
            noteSaved(uri, called)
            true
        } catch (e: Exception) {
            made?.let { try { if (it.authority == MediaStore.AUTHORITY) activity.contentResolver.delete(it, null, null) else DocumentsContract.deleteDocument(activity.contentResolver, it) } catch (_: Exception) { } } // 쓰다 만 빈 파일을 남기지 않는다
            if (last) tell("saved", JSONObject().put("ok", false).put("why", e.javaClass.simpleName))
            false
        }
    }

    /** 묻지 않고 새 파일을 둘 수 있는 곳(다운로드, 문서)이면 그 자리(Download 아래의 폴더까지) */
    private fun publicDir(dir: String?): String? = dir?.takeIf { it.startsWith("primary:") }?.substringAfter(':')?.takeIf { it.substringBefore('/') in setOf("Download", "Documents") }

    private fun shared(dir: String, name: String): Pair<Uri, String> {
        val v = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, name)
            put(MediaStore.MediaColumns.MIME_TYPE, "application/octet-stream") // 종류를 정해 주면 이름 끝을 바꾸는 기기가 있다
            put(MediaStore.MediaColumns.RELATIVE_PATH, dir)
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val at = if (dir.startsWith("Download")) MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY) else MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
        return activity.contentResolver.insert(at, v)!! to when (dir) { "Download" -> say("다운로드", "Downloads"); "Documents" -> say("문서", "Document"); else -> dir.substringAfterLast('/') }
    }

    private fun covers(tree: String, dir: String) = dir == tree || dir.startsWith(if (tree.endsWith(":")) tree else "$tree/")

    /** 앞서 허락받은 폴더 가운데 이 자리를 품은 것 */
    private fun treeOver(dir: String): Uri? = activity.contentResolver.persistedUriPermissions
        .filter { it.isWritePermission && it.uri.authority == STORAGE && DocumentsContract.isTreeUri(it.uri) }.map { it.uri }
        .firstOrNull { covers(DocumentsContract.getTreeDocumentId(it), dir) }

    private fun inTree(tree: Uri, dir: String, name: String): Pair<Uri, String> {
        val at = DocumentsContract.buildDocumentUriUsingTree(tree, dir)
        return tidyName(DocumentsContract.createDocument(activity.contentResolver, at, "application/octet-stream", name)!!) to dir.substringAfter(':').substringAfterLast('/')
    }

    /** 이 앱이 만든 공용 폴더의 파일인가. 허락 없이 다시 열고 고칠 수 있다 */
    private fun ours(uri: Uri): Boolean = uri.authority == MediaStore.AUTHORITY && try {
        activity.contentResolver.query(uri, arrayOf(MediaStore.MediaColumns.OWNER_PACKAGE_NAME), null, null, null)?.use { it.moveToFirst() && it.getString(0) == activity.packageName } == true
    } catch (_: Exception) { false }

    /** 쓸 수 있는 파일의 자리 → 연 때(또는 저장한 때)의 내용. 여기에 있는 자리에만 쓴다 */
    private val seen = ConcurrentHashMap<String, String>()

    private fun digest(from: InputStream): String {
        val d = MessageDigest.getInstance("SHA-256")
        val b = ByteArray(1 shl 16)
        while (true) { val n = from.read(b); if (n < 0) break; d.update(b, 0, n) }
        return Base64.encodeToString(d.digest(), Base64.NO_WRAP)
    }

    /** 이 파일을 건넨 앱이 고쳐 써도 된다고 했는가 */
    private fun canWrite(uri: Uri): Boolean = ours(uri) || try {
        activity.checkUriPermission(uri, android.os.Process.myPid(), android.os.Process.myUid(), Intent.FLAG_GRANT_WRITE_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED &&
            (!DocumentsContract.isDocumentUri(activity, uri) || activity.contentResolver.query(uri, arrayOf(DocumentsContract.Document.COLUMN_FLAGS), null, null, null)?.use {
                it.moveToFirst() && it.getInt(0) and DocumentsContract.Document.FLAG_SUPPORTS_WRITE != 0
            } == true)
    } catch (_: Exception) { false }

    /** 연 뒤에 다른 앱이 그 파일을 고쳤나 → same | changed | gone(읽을 수 없음) */
    @JavascriptInterface
    fun lookAt(uri: String): String {
        val was = seen[uri] ?: return "gone"
        return try { if (activity.contentResolver.openInputStream(Uri.parse(uri))!!.use { digest(it) } == was) "same" else "changed" } catch (_: Exception) { "gone" }
    }

    /** 만든 사본을 연 파일의 자리에 쓴다. 쓰다가 멈추면 있던 내용으로 되돌린다: saved { ok, lost: 되돌리지도 못함 } */
    @JavascriptInterface
    fun saveOver(path: String, uri: String) {
        val from = inside(outbox, path)
        work.execute {
            var old: File? = null
            var began = false
            try {
                require(seen.containsKey(uri))
                val at = Uri.parse(uri)
                old = copyIn(at)
                began = true
                activity.contentResolver.openOutputStream(at, "wt")!!.use { to -> from.inputStream().use { it.copyTo(to, 1 shl 16) } }
                seen[uri] = from.inputStream().use { digest(it) }
                tell("saved", JSONObject().put("ok", true))
            } catch (e: Exception) {
                val back = !began || try {
                    activity.contentResolver.openOutputStream(Uri.parse(uri), "wt")!!.use { to -> old!!.inputStream().use { it.copyTo(to, 1 shl 16) } }; true
                } catch (_: Exception) { false }
                tell("saved", JSONObject().put("ok", false).put("lost", !back).put("why", e.javaClass.simpleName))
            } finally { old?.parentFile?.deleteRecursively() }
        }
    }

    /** 문서 속 주소를 기본 브라우저나 메일 앱으로 연다 */
    @JavascriptInterface
    fun openLink(url: String): Boolean {
        val uri = Uri.parse(url)
        if (uri.scheme?.lowercase() !in setOf("http", "https", "mailto")) return false
        activity.runOnUiThread {
            try { activity.startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)) } catch (_: Exception) { }
        }
        return true
    }

    // ---------------- 화면 자판, 시험 기록 ----------------
    private var wantKeys = false

    /**
     * 화면 자판을 올리거나 내린다. 화면이 입력칸을 고른 바로 뒤에는 안드로이드가 아직 그것을 몰라
     * 올려 달라는 말을 흘려듣는다. 그래서 올라왔는지 보고 몇 번 더 말한다.
     */
    @JavascriptInterface
    fun keyboard(show: Boolean) = activity.runOnUiThread {
        val m = activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager
        wantKeys = show
        if (!show) { m.hideSoftInputFromWindow(webView.windowToken, 0); return@runOnUiThread }
        webView.requestFocus()
        m.showSoftInput(webView, 0)
        for (after in longArrayOf(120, 350, 700)) webView.postDelayed({
            val up = ViewCompat.getRootWindowInsets(webView)?.isVisible(WindowInsetsCompat.Type.ime()) ?: false
            if (wantKeys && !up) m.showSoftInput(webView, 0)
        }, after)
    }

    /** 기기와 메모리. 시험 기록에 적는다(문서 이름이나 내용은 없다) */
    @JavascriptInterface
    fun device(): String {
        val m = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val i = ActivityManager.MemoryInfo().also { m.getMemoryInfo(it) }
        return JSONObject()
            .put("model", "${Build.MANUFACTURER} ${Build.MODEL}").put("android", Build.VERSION.RELEASE).put("webview", activity.version)
            .put("freeMB", i.availMem / MB).put("totalMB", i.totalMem / MB).put("low", i.lowMemory)
            .put("app", BuildConfig.VERSION_NAME).put("build", BuildConfig.VERSION_CODE).toString()
    }

    /** 지난번에 화면이 꺼졌으면 까닭("memory"·"crash"). 한 번 알려 주면 지운다 */
    @JavascriptInterface
    fun lastGone(): String {
        val p = notes(activity)
        val why = p.getString("gone", "") ?: ""
        if (why.isNotEmpty()) p.edit().remove("gone").apply()
        return why
    }

    /**
     * 지난번에 앱이 끝난 까닭 { why, at, mb }. 한 번 알려 준 것은 다시 주지 않는다.
     * why: memory 메모리 부족 · error 오류 · anr 오래 멈춤 · user 사용자가 닫음 · update 새 버전 설치 · signal 까닭을 알리지 않고 안드로이드가 끔 · other
     */
    @JavascriptInterface
    fun lastExit(): String {
        if (Build.VERSION.SDK_INT < 30) return "{}"
        val m = activity.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val p = notes(activity)
        val x = m.getHistoricalProcessExitReasons(null, 0, 8).firstOrNull { it.processName == activity.packageName } ?: return "{}"
        if (x.timestamp <= p.getLong("exit", 0)) return "{}"
        p.edit().putLong("exit", x.timestamp).apply()
        val why = when (x.reason) {
            ApplicationExitInfo.REASON_LOW_MEMORY, ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "memory"
            ApplicationExitInfo.REASON_CRASH, ApplicationExitInfo.REASON_CRASH_NATIVE, ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "error"
            ApplicationExitInfo.REASON_ANR -> "anr"
            15, 16 -> "update" // REASON_PACKAGE_STATE_CHANGE, REASON_PACKAGE_UPDATED(안드로이드 14부터)
            ApplicationExitInfo.REASON_USER_REQUESTED, ApplicationExitInfo.REASON_USER_STOPPED -> if (updated(x.timestamp)) "update" else "user"
            ApplicationExitInfo.REASON_SIGNALED -> if (updated(x.timestamp)) "update" else if (x.status == OsConstants.SIGKILL) "signal" else "error"
            else -> "other"
        }
        return JSONObject().put("why", why).put("at", x.timestamp).put("mb", x.pss / 1024).toString()
    }

    /** 앱이 끝난 그 무렵에 새 버전이 깔렸나 */
    private fun updated(at: Long): Boolean = try { Math.abs(activity.packageManager.getPackageInfo(activity.packageName, 0).lastUpdateTime - at) < 120_000 } catch (_: Exception) { false }

    /** 화면에 알린다: window.duruNative(이름, 값) */
    private fun tell(event: String, data: JSONObject) {
        val js = "window.duruNative && window.duruNative(${JSONObject.quote(event)}, $data)"
        activity.runOnUiThread { webView.evaluateJavascript(js, null) }
    }

    /** 화면이 준 자리가 정해 둔 폴더 안인지 본다 */
    private fun inside(dir: File, path: String): File {
        val f = File(path).canonicalFile
        require(f.path.startsWith(dir.path + File.separator)) { "outside" }
        return f
    }

    companion object {
        private const val MOST = 4 * 1024 * 1024
        /** 저장 알림을 눌렀다, 앱 그림을 길게 눌러 고른 것(res/xml/shortcuts.xml) */
        private const val STORAGE = "com.android.externalstorage.documents"
        const val SAVED = "com.openduru.app.SAVED"
        const val NEW = "com.openduru.app.NEW"
        const val PICK = "com.openduru.app.PICK"
        /** 압축 풀기 알림을 눌렀다 */
        const val FOLDER = "com.openduru.app.FOLDER"
        private const val MB = 1024L * 1024
        /** src/media/formats.js의 형식과 같아야 한다(tests/mobile.test.mjs가 견준다) */
        private val MEDIA = setOf(
            "jpg", "jpeg", "jfif", "png", "gif", "webp", "avif", "bmp", "svg", "ico", "heic", "heif", "tif", "tiff",
            "mp4", "m4v", "mov", "webm", "mkv", "3gp", "avi", "wmv", "asf", "flv", "mpg", "mpeg", "mts", "m2ts",
            "mp3", "m4a", "aac", "wav", "ogg", "oga", "opus", "flac", "weba", "mka", "aif", "aiff", "wma", "amr",
        )
        private val waiting = ArrayDeque<Pair<Uri, Boolean>>()

        private fun notes(c: Context) = c.getSharedPreferences("duru", Context.MODE_PRIVATE)
        fun noteRendererGone(c: Context, crashed: Boolean) {
            notes(c).edit().putString("gone", if (crashed) "crash" else "memory").commit()
        }

        /** 다른 앱이 건넨 문서를 줄 세운다. 화면이 준비되면 연다 */
        fun queue(intent: Intent?) {
            val uris: List<Uri?> = when (intent?.action) {
                Intent.ACTION_VIEW -> listOf(intent.data)
                Intent.ACTION_SEND ->
                    listOf(if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
                    else @Suppress("DEPRECATION") intent.getParcelableExtra(Intent.EXTRA_STREAM))
                Intent.ACTION_SEND_MULTIPLE ->
                    (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
                    else @Suppress("DEPRECATION") intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)).orEmpty()
                else -> emptyList()
            }
            synchronized(waiting) { for (uri in uris) if (uri != null) waiting.addLast(uri to false) }
        }
    }
}
