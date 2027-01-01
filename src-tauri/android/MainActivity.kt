package com.openduru.app

import android.app.AlertDialog
import android.app.PendingIntent
import android.app.PictureInPictureParams
import android.app.RemoteAction
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.drawable.Icon
import android.media.AudioManager
import android.os.Bundle
import android.util.Rational
import android.view.View
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebView
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import org.json.JSONObject

class MainActivity : TauriActivity() {
    private var bridge: DuruBridge? = null
    private var wide = false

    /** 뒤로 가기는 앱이 직접 받아 화면에 알린다. 웹 화면의 기록에 기대면 누르지 않은 때 쌓은 기록을 건너뛰어 앱이 나가 버린다 */
    val back = object : OnBackPressedCallback(false) {
        private var left = true
        override fun handleOnBackStarted(e: BackEventCompat) { left = e.swipeEdge == BackEventCompat.EDGE_LEFT; bridge?.backing(0f, left) }
        override fun handleOnBackProgressed(e: BackEventCompat) { bridge?.backing(e.progress, left) }
        override fun handleOnBackCancelled() { bridge?.backing(-1f, left) }
        override fun handleOnBackPressed() { bridge?.goBack() }
    }
    /** wry의 것은 늘 켜져 있어 안드로이드가 홈으로 나가는 모습을 미리 보이지 못한다 */
    override val handleBackNavigation = false

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        // 앱이 뒤에서 정리됐다가 되살아날 때는 예전에 열려던 문서를 다시 열지 않는다
        if (savedInstanceState == null) DuruBridge.queue(intent)
        super.onCreate(savedInstanceState)
        onBackPressedDispatcher.addCallback(this, back)
        volumeControlStream = AudioManager.STREAM_MUSIC
        // 상태 표시줄, 카메라 구멍, 화면 자판이 문서를 가리지 않게 그만큼 비운다
        val root = findViewById<View>(android.R.id.content)
        root.setBackgroundResource(R.drawable.duru_start)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val i = insets.getInsets(
                if (wide || isInPictureInPictureMode) WindowInsetsCompat.Type.ime()
                else if (through) WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
                else WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            v.setPadding(i.left, i.top, i.right, i.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    override fun onWebViewCreate(webView: WebView) {
        super.onWebViewCreate(webView)
        web = webView
        webView.setBackgroundColor(0) // 화면이 뜨기 전에는 아래의 시작 그림이 비치게
        webView.settings.textZoom = 100 // 기기의 글자 크기 설정이 문서의 글자 폭을 바꾸지 않게
        bridge = DuruBridge(this, webView).also { made ->
            webView.addJavascriptInterface(made, "DuruAndroid")
            made.takeDrops()
            webView.post { webView.webViewClient = DuruWebViewClient(webView.webViewClient, made.shelf) } // wry가 제 것을 단 뒤에
        }
    }

    /** 화면의 밝기가 정해졌다. 시계 줄과 아래 막대의 바탕도 그 밝기로 맞춘다(앱에서 고른 밝기가 기기와 다를 수 있다) */
    fun dark(on: Boolean) {
        findViewById<View>(android.R.id.content).setBackgroundColor(if (on) 0xFF212423.toInt() else 0xFFFFFFFF.toInt())
        WindowInsetsControllerCompat(window, window.decorView).apply { isAppearanceLightStatusBars = !on; isAppearanceLightNavigationBars = !on }
    }

    private var web: WebView? = null
    private var through = false
    /** 문서만 볼 때는 시계와 아래 막대 뒤까지 쓴다 */
    fun behind(on: Boolean) { through = on; ViewCompat.requestApplyInsets(findViewById(android.R.id.content)) }

    // ---------------- 작은 창(PIP) ----------------
    private var shape: Rational? = null // 재생하는 영상의 비율. null이면 작은 창을 만들지 않는다
    /** 우리가 연 다른 창(파일 고르기, 보내기, 인쇄)으로 나가는 중이다. 이때는 작은 창이 되지 않는다 */
    var quiet = false

    fun small(w: Int, h: Int, playing: Boolean) {
        val can = packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE)
        val ratio = if (can && w > 0 && h > 0) Rational((w * 1000L / h).toInt().coerceIn(420, 2380), 1000) else null // 안드로이드가 받는 비율
        if (isInPictureInPictureMode) { setPictureInPictureParams(look(ratio ?: Rational(16, 9), playing)); return }
        shape = if (playing) ratio else null
    }

    private fun look(ratio: Rational, playing: Boolean): PictureInPictureParams {
        val name = if (playing) say("멈춤", "Pause") else say("재생", "Play")
        val press = PendingIntent.getBroadcast(this, 4, Intent(TOGGLE).setPackage(packageName), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val icon = Icon.createWithResource(this, if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play)
        return PictureInPictureParams.Builder().setAspectRatio(ratio).setActions(listOf(RemoteAction(icon, name, name, press))).build()
    }

    private val toggled = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) { bridge?.pip(JSONObject().put("act", "toggle")) }
    }

    /** 홈이나 다른 앱으로 나간다 */
    override fun onUserLeaveHint() {
        super.onUserLeaveHint()
        val ratio = shape ?: return
        if (!quiet) try { enterPictureInPictureMode(look(ratio, true)) } catch (_: Exception) { /* 작은 창을 막아 둔 기기 */ }
    }

    override fun onPictureInPictureModeChanged(on: Boolean, now: Configuration) {
        super.onPictureInPictureModeChanged(on, now)
        if (on) { ContextCompat.registerReceiver(this, toggled, IntentFilter(TOGGLE), ContextCompat.RECEIVER_NOT_EXPORTED); web?.onResume() }
        else try { unregisterReceiver(toggled) } catch (_: Exception) { }
        bridge?.pip(JSONObject().put("on", on))
        ViewCompat.requestApplyInsets(findViewById(android.R.id.content))
    }

    override fun onPause() {
        super.onPause()
        if (isInPictureInPictureMode) web?.onResume() // wry가 멈춘 화면을 다시 돌린다
    }

    override fun onResume() { super.onResume(); quiet = false }

    /** 작은 창을 닫거나 화면을 껐다 */
    override fun onStop() { super.onStop(); web?.onPause() }

    /** 영상과 사진을 화면 가득 볼 때. 막대는 가장자리를 쓸면 잠깐 나온다 */
    fun immersive(on: Boolean, sideways: Boolean) {
        wide = on
        val bars = WindowInsetsControllerCompat(window, window.decorView)
        bars.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        if (on) bars.hide(WindowInsetsCompat.Type.systemBars()) else bars.show(WindowInsetsCompat.Type.systemBars())
        val phone = resources.configuration.smallestScreenWidthDp < 600
        requestedOrientation = if (on && sideways && phone) ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE else ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
        ViewCompat.requestApplyInsets(findViewById(android.R.id.content))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (bridge?.asked(intent) == true) return
        DuruBridge.queue(intent)
        bridge?.openQueued()
    }

    override fun onDestroy() {
        bridge?.close()
        super.onDestroy()
    }

    /** 메모리가 모자라 화면 프로세스가 꺼졌다. 그대로 두면 앱이 말없이 닫히므로 알리고 다시 연다 */
    fun onRendererGone(detail: RenderProcessGoneDetail) {
        DuruBridge.noteRendererGone(this, detail.didCrash())
        AlertDialog.Builder(this)
            .setTitle(say("화면 종료", "Display stopped"))
            .setMessage(if (detail.didCrash()) say("문서를 표시하는 중 오류가 발생했습니다. 앱을 다시 엽니다.", "Something went wrong while showing the document. The app will reopen.") else say("메모리가 부족합니다. 앱을 다시 엽니다.", "Not enough memory. The app will reopen."))
            .setCancelable(false)
            .setPositiveButton(say("다시 열기", "Reopen")) { _, _ ->
                packageManager.getLaunchIntentForPackage(packageName)?.let {
                    startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK))
                }
                Runtime.getRuntime().exit(0)
            }
            .show()
    }

    companion object { private const val TOGGLE = "com.openduru.app.TOGGLE" }
}
