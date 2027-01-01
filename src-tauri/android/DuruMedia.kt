package com.openduru.app

import android.content.Context
import android.graphics.Bitmap
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.system.Os
import android.system.OsConstants
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.InputStream
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlin.math.sqrt

/**
 * 사진·영상·소리를 사본 없이 원본에서 바로 읽어 화면에 준다: http://tauri.localhost/duru-media/<표>
 * 사용자가 고르거나 다른 앱이 건넨 파일만 표를 받는다. 표가 없는 것은 읽을 수 없다.
 */
class MediaShelf(private val context: Context) {
    private class Item(val uri: Uri?, val file: File?, val mime: String)
    private val items = ConcurrentHashMap<String, Item>()

    /** 원본을 올려 둔다 → 표. 처음부터만 읽을 수 있는 것(구름 저장소 등)이면 null이고, 그때는 사본을 만들어 putFile로 올린다 */
    fun put(uri: Uri, mime: String): Pair<String, Long>? {
        val size = context.contentResolver.openFileDescriptor(uri, "r")?.use { fd ->
            try { Os.lseek(fd.fileDescriptor, 0, OsConstants.SEEK_CUR); fd.statSize } catch (_: Exception) { -1L }
        } ?: -1L
        return if (size < 0) null else keep(Item(uri, null, mime)) to size
    }

    fun putFile(file: File, mime: String): Pair<String, Long> = keep(Item(null, file, mime)) to file.length()

    /** 다 본 것을 내린다. 사본이었으면 지운다 */
    fun drop(id: String) { items.remove(id)?.file?.parentFile?.deleteRecursively() }

    fun uriOf(id: String): Uri? = items[id]?.uri

    /** 소리를 기기의 풀개로 재생할 때 */
    fun fileOf(id: String): ParcelFileDescriptor? = items[id]?.let { open(it) }

    private fun keep(item: Item) = UUID.randomUUID().toString().also { items[it] = item }

    /** 화면이 부른 주소가 이곳 것이면 답한다. 아니면 null(Tauri가 답한다) */
    fun answer(request: WebResourceRequest): WebResourceResponse? {
        val at = request.url
        if (at.host != "tauri.localhost" || at.pathSegments.firstOrNull() != "duru-media") return null
        val item = items[at.pathSegments.getOrNull(1)] ?: return none(404, "Not Found")
        return try {
            if (at.getQueryParameter("as") == "jpeg") picture(item)
            else part(item, request.requestHeaders.entries.firstOrNull { it.key.equals("Range", true) }?.value)
        } catch (_: Exception) { none(404, "Not Found") }
    }

    private fun none(code: Int, why: String, more: Map<String, String> = emptyMap()) =
        WebResourceResponse("text/plain", null, code, why, HEAD + more, ByteArrayInputStream(ByteArray(0)))

    private fun open(item: Item): ParcelFileDescriptor =
        item.file?.let { ParcelFileDescriptor.open(it, ParcelFileDescriptor.MODE_READ_ONLY) }
            ?: context.contentResolver.openFileDescriptor(item.uri!!, "r")!!

    private fun part(item: Item, range: String?): WebResourceResponse {
        val fd = open(item)
        val size = fd.statSize
        val want = range?.trim()?.let { RANGE.matchEntire(it) }
        if (want == null) return WebResourceResponse(item.mime, null, 200, "OK", HEAD, Part(ParcelFileDescriptor.AutoCloseInputStream(fd), 0, size - 1, size))
        val from = want.groupValues[1].toLong()
        val to = minOf(want.groupValues[2].toLongOrNull() ?: (size - 1), size - 1)
        if (from > to) { fd.close(); return none(416, "Range Not Satisfiable", mapOf("Content-Range" to "bytes */$size")) }
        return WebResourceResponse(item.mime, null, 206, "Partial Content", HEAD + ("Content-Range" to "bytes $from-$to/$size"), Part(ParcelFileDescriptor.AutoCloseInputStream(fd), from, to, size))
    }

    /** 브라우저 엔진이 못 여는 사진(HEIC)을 기기의 풀개로 풀어 JPG로 준다. 아주 큰 사진은 줄여서 푼다 */
    private fun picture(item: Item): WebResourceResponse {
        val from = item.file?.let { ImageDecoder.createSource(it) } ?: ImageDecoder.createSource(context.contentResolver, item.uri!!)
        val shot = ImageDecoder.decodeBitmap(from) { decoder, info, _ ->
            decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            val w = info.size.width
            val h = info.size.height
            val dots = w.toLong() * h
            if (dots > MOST) sqrt(MOST.toDouble() / dots).let { k -> decoder.setTargetSize((w * k).toInt().coerceAtLeast(1), (h * k).toInt().coerceAtLeast(1)) }
        }
        val out = ByteArrayOutputStream()
        shot.compress(Bitmap.CompressFormat.JPEG, 92, out)
        shot.recycle()
        return WebResourceResponse("image/jpeg", null, 200, "OK", HEAD, ByteArrayInputStream(out.toByteArray()))
    }

    companion object {
        private const val MOST = 24_000_000L
        private val RANGE = Regex("""bytes=(\d+)-(\d*)""")
        private val HEAD = mapOf("Cache-Control" to "no-store", "Accept-Ranges" to "bytes")
    }
}

/**
 * 파일의 from부터 to까지. WebView는 우리가 앞을 잘라 준 줄 모르고 읽기 전에 from만큼 스스로 건너뛴다(크로미움 571186732).
 * 그래서 읽기 전의 건너뛰기는 세기만 하고, 읽기는 늘 from에서 시작한다. 그 버그가 고쳐져도 그대로 맞는다.
 */
class Part(private val file: FileInputStream, private val from: Long, private val to: Long, private val size: Long) : InputStream() {
    private var at = -1L // 아직 읽지 않았으면 -1
    private var passed = 0L

    /** WebView는 이 값을 파일의 크기로 알고 범위를 따진다. 2GB를 넘으면 담지 못하므로 0(따지지 않음) */
    override fun available(): Int = (size - (if (at < 0) passed else at)).let { if (it > Int.MAX_VALUE) 0 else it.toInt() }

    override fun skip(n: Long): Long {
        if (n <= 0) return 0
        if (at < 0) return minOf(n, from - passed, Int.MAX_VALUE.toLong()).also { passed += it }
        return minOf(n, to + 1 - at).also { at += it; file.channel.position(at) }
    }

    override fun read(b: ByteArray, off: Int, len: Int): Int {
        if (at < 0) { at = from; file.channel.position(at) }
        val left = to + 1 - at
        if (left <= 0) return -1
        return file.read(b, off, minOf(len.toLong(), left).toInt()).also { if (it > 0) at += it }
    }

    override fun read(): Int = ByteArray(1).let { if (read(it, 0, 1) < 1) -1 else it[0].toInt() and 0xff }

    override fun close() = file.close()
}

/**
 * wry가 단 WebViewClient 앞에 서서 /duru-media/만 답하고 나머지는 모두 넘긴다.
 * wry가 새로 받는 일이 생기면 여기에도 더해야 한다. tools/android/build.mjs가 견준다.
 */
class DuruWebViewClient(private val inner: WebViewClient, private val shelf: MediaShelf) : WebViewClient() {
    override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
        shelf.answer(request) ?: inner.shouldInterceptRequest(view, request)
    override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = inner.shouldOverrideUrlLoading(view, request)
    override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) = inner.onPageStarted(view, url, favicon)
    override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = inner.doUpdateVisitedHistory(view, url, isReload)
    override fun onPageFinished(view: WebView, url: String) = inner.onPageFinished(view, url)
    override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) = inner.onReceivedError(view, request, error)
    override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean = inner.onRenderProcessGone(view, detail)
}
