package com.openduru.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.graphics.drawable.Icon
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.MediaPlayer
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.os.PowerManager
import androidx.core.content.ContextCompat
import org.json.JSONObject

/**
 * 소리 재생. 웹 화면이 못 푸는 형식(돌비, AMR, WMA …)도 기기가 풀 수 있으면 나온다.
 * 알림창과 잠금 화면의 조절은 MediaSession이, 앱을 뒤로 보낸 동안의 재생은 SoundService가 맡는다.
 * 모두 주 스레드에서 부른다. 화면은 src/mobile/sound.js다.
 */
class DuruSound(private val context: Context, private val tell: (JSONObject) -> Unit) {
    private val main = Handler(Looper.getMainLooper())
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val sound = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build()
    private val label = context.applicationInfo.loadLabel(context.packageManager).toString()

    private var player: MediaPlayer? = null
    private var session: MediaSession? = null
    private var turn = 0 // 화면이 매긴 번호. 앞 소리의 늦은 소식을 화면이 가려낸다
    private var title = ""
    private var ready = false
    private var want = false // 재생하려는 중
    private var resume = false // 전화처럼 잠깐 빼앗긴 것이 끝나면 이어서
    private var rate = 1f
    private var loop = false
    private var before = false
    private var after = false
    private var listening = false
    @Volatile private var shown: MediaPlayer? = null // 준비된 것. 화면이 아무 때나 자리를 묻는다

    val playing get() = ready && player?.isPlaying == true

    // ---------------- 화면이 부탁하는 일 ----------------
    fun load(turn: Int, file: ParcelFileDescriptor, title: String, play: Boolean) {
        main.removeCallbacks(finish)
        drop()
        this.turn = turn; this.title = title; want = play
        val p = MediaPlayer()
        player = p
        p.setAudioAttributes(sound)
        p.setWakeMode(context, PowerManager.PARTIAL_WAKE_LOCK)
        p.setOnPreparedListener { if (player === it) { ready = true; shown = it; it.isLooping = loop; info(); say("ready"); if (want) play() else state() } }
        p.setOnCompletionListener { if (player === it) { want = false; quiet(); state(); note(); main.postDelayed(finish, REST); say("ended") } }
        p.setOnErrorListener { it, _, _ -> if (player === it) broken(); true }
        try { file.use { p.setDataSource(it.fileDescriptor) }; p.prepareAsync() } catch (_: Exception) { broken() }
    }

    fun play() {
        want = true
        val p = player ?: return
        if (!ready) return
        main.removeCallbacks(finish)
        if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) { want = false; say("pause"); return } // 통화 중
        resume = false
        p.start()
        fast(p)
        listen(true)
        session().isActive = true
        state(); say("play")
        try { ContextCompat.startForegroundService(context, Intent(context, SoundService::class.java)); starting = true } catch (_: Exception) { note() } // 뒤에서 막히면 알림만 띄운다
    }

    fun pause() {
        want = false
        val p = player ?: return
        if (!ready) return
        if (p.isPlaying) p.pause()
        listen(false)
        state(); say("pause"); note()
        main.removeCallbacks(finish); main.postDelayed(finish, REST)
    }

    fun seek(ms: Int) {
        val p = player ?: return
        if (!ready) return
        p.seekTo(ms.coerceIn(0, p.duration.coerceAtLeast(0)).toLong(), MediaPlayer.SEEK_CLOSEST)
        state(ms.toLong())
    }

    fun speed(r: Float) { rate = r; if (playing) player?.let { fast(it) }; state() }
    fun repeat(on: Boolean) { loop = on; if (ready) player?.isLooping = on }
    fun nearby(before: Boolean, after: Boolean) { this.before = before; this.after = after; state(); note() }

    /** 지금 자리(1/1000초). 아무 스레드에서나 */
    fun at(): Int = try { shown?.currentPosition ?: 0 } catch (_: Exception) { 0 }

    /** 이 소리를 내린다. 바로 다음 소리를 올리는 때가 많아 알림은 조금 있다가 걷는다 */
    fun unload() { drop(); main.removeCallbacks(finish); main.postDelayed(finish, 1500) }

    fun close() { main.removeCallbacks(finish); drop(); finish.run() }

    // ---------------- 안에서 ----------------
    private fun say(what: String) = tell(JSONObject().put("turn", turn).put("what", what).put("length", if (ready) player?.duration ?: 0 else 0))

    /** 빠르기. 멈춰 있을 때 정하면 저절로 재생되므로 재생하는 동안에만 부른다 */
    private fun fast(p: MediaPlayer) { try { if (p.playbackParams.speed != rate) p.playbackParams = p.playbackParams.setSpeed(rate) } catch (_: Exception) { } }

    private fun broken() { drop(); say("error") }

    private fun drop() { shown = null; ready = false; want = false; resume = false; listen(false); player?.release(); player = null }

    private fun quiet() { listen(false); audio.abandonAudioFocusRequest(focus) }

    /** 쉰 지 오래됐거나 다 들었다: 알림을 걷고 뒤에서 도는 것을 멈춘다 */
    private val finish = object : Runnable { override fun run() {
        if (playing) return
        if (starting) { main.postDelayed(this, 500); return } // 서비스가 뜨기 전에 멈추면 안드로이드가 앱을 끈다
        audio.abandonAudioFocusRequest(focus)
        session?.isActive = false
        context.stopService(Intent(context, SoundService::class.java))
        notes().cancel(NOTE)
        if (player == null) { session?.release(); session = null }
    } }

    private val focus: AudioFocusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(sound)
        .setOnAudioFocusChangeListener({ change ->
            when (change) {
                AudioManager.AUDIOFOCUS_LOSS -> { resume = false; if (playing) pause() }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> if (playing) { pause(); resume = true } // 전화
                AudioManager.AUDIOFOCUS_GAIN -> if (resume) play()
            }
        }, main).build()

    /** 이어폰이 빠지면 멈춘다 */
    private val unplugged = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) { if (i.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) pause() }
    }
    private fun listen(on: Boolean) {
        if (on == listening) return
        listening = on
        if (on) ContextCompat.registerReceiver(context, unplugged, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED)
        else context.unregisterReceiver(unplugged)
    }

    private fun session(): MediaSession = session ?: MediaSession(context, "duru").also { s ->
        session = s
        s.setCallback(object : MediaSession.Callback() {
            override fun onPlay() = play()
            override fun onPause() = pause()
            override fun onStop() = pause()
            override fun onSeekTo(pos: Long) = seek(pos.toInt())
            override fun onSkipToNext() = act("next")
            override fun onSkipToPrevious() = act("prev")
            override fun onRewind() = act("back")
            override fun onFastForward() = act("on")
            override fun onCustomAction(action: String, extras: Bundle?) = act(action)
        }, main)
    }

    /** 알림의 단추와 이어폰의 단추 */
    fun act(what: String) {
        when (what) {
            "play" -> play()
            "pause" -> pause()
            "back" -> seek(at() - STEP)
            "on" -> seek(at() + STEP)
            "next", "prev" -> say(what) // 다음 파일은 화면이 안다
        }
    }

    private fun info() {
        session().setMetadata(
            MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, label)
                .putLong(MediaMetadata.METADATA_KEY_DURATION, (player?.duration ?: -1).toLong()).build()
        )
    }

    private fun state(at: Long = at().toLong()) {
        val s = session ?: return
        var can = PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or PlaybackState.ACTION_SEEK_TO or
            PlaybackState.ACTION_REWIND or PlaybackState.ACTION_FAST_FORWARD
        if (before) can = can or PlaybackState.ACTION_SKIP_TO_PREVIOUS
        if (after) can = can or PlaybackState.ACTION_SKIP_TO_NEXT
        val b = PlaybackState.Builder().setActions(can)
            .setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED, at, if (playing) rate else 0f)
        // 앞뒤 파일이 없으면 그 자리에 10초 앞뒤가 나온다(안드로이드 13부터는 알림이 아니라 이것을 보고 단추를 놓는다)
        b.addCustomAction("back", say("10초 되감기", "Back 10 seconds"), android.R.drawable.ic_media_rew)
        b.addCustomAction("on", say("10초 건너뛰기", "Forward 10 seconds"), android.R.drawable.ic_media_ff)
        s.setPlaybackState(b.build())
    }

    private fun notes() = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

    private fun note() { if (session?.isActive == true) try { notes().notify(NOTE, notice()) } catch (_: Exception) { } }

    fun notice(): Notification {
        notes().createNotificationChannel(NotificationChannel("sound", say("소리 재생", "Audio playback"), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        val home = context.packageManager.getLaunchIntentForPackage(context.packageName)
        val keep = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        fun key(what: String, name: String, art: Int) = Notification.Action.Builder(
            Icon.createWithResource(context, art), name, PendingIntent.getService(context, what.hashCode(), Intent(context, SoundService::class.java).setAction(what), keep)
        ).build()
        val b = Notification.Builder(context, "sound").setSmallIcon(R.drawable.ic_note).setContentTitle(title.ifEmpty { label }).setContentText(label)
            .setVisibility(Notification.VISIBILITY_PUBLIC).setCategory(Notification.CATEGORY_TRANSPORT).setOngoing(playing).setShowWhen(false)
            .setContentIntent(home?.let { PendingIntent.getActivity(context, 0, it, keep) })
            .addAction(if (before) key("prev", say("이전", "Previous"), android.R.drawable.ic_media_previous) else key("back", say("10초 되감기", "Back 10 seconds"), android.R.drawable.ic_media_rew))
            .addAction(if (playing) key("pause", say("멈춤", "Pause"), android.R.drawable.ic_media_pause) else key("play", say("재생", "Play"), android.R.drawable.ic_media_play))
            .addAction(if (after) key("next", say("다음", "Next"), android.R.drawable.ic_media_next) else key("on", say("10초 건너뛰기", "Forward 10 seconds"), android.R.drawable.ic_media_ff))
        session?.let { b.setStyle(Notification.MediaStyle().setMediaSession(it.sessionToken).setShowActionsInCompactView(0, 1, 2)) }
        return b.build()
    }

    /** 서비스가 떴다 */
    fun started() { starting = false }
    private var starting = false

    init { now = this }

    companion object {
        const val NOTE = 1
        private const val STEP = 10_000
        private const val REST = 10 * 60_000L
        /** 지금 앱의 소리. 서비스가 찾는다 */
        @Volatile var now: DuruSound? = null
    }
}

/** 앱을 뒤로 보내거나 화면을 꺼도 소리가 이어지게 하는 자리. 재생은 DuruSound가 한다 */
class SoundService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val s = DuruSound.now
        if (s == null) { stopSelf(); return START_NOT_STICKY }
        intent?.action?.let { s.act(it) }
        startForeground(DuruSound.NOTE, s.notice(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        s.started()
        return START_NOT_STICKY
    }

    /** 최근 앱에서 밀어 닫으면 소리도 끝난다 */
    override fun onTaskRemoved(rootIntent: Intent?) { DuruSound.now?.close(); stopSelf() }
}
