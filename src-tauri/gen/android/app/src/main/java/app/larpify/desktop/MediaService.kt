package app.larpify.desktop

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import org.json.JSONObject
import java.net.URL
import kotlin.concurrent.thread

/** Media notification and lock-screen controls, the Android equivalent of Windows SMTC. */
class MediaService : Service() {
  companion object {
    var instance: MediaService? = null
    var state: JSONObject = JSONObject()
    var listener: ((String, Double) -> Unit)? = null
    private const val CHANNEL = "playback"
    private const val NOTIFICATION_ID = 1
  }

  private lateinit var session: MediaSession
  private lateinit var awake: PowerManager.WakeLock
  private var coverUrl = ""
  private var cover: Bitmap? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= 26) {
      getSystemService(NotificationManager::class.java)
        .createNotificationChannel(NotificationChannel(CHANNEL, "Larpify", NotificationManager.IMPORTANCE_LOW))
    }
    session = MediaSession(this, "Larpify")
    session.setCallback(object : MediaSession.Callback() {
      override fun onPlay() = emit("play")
      override fun onPause() = emit("pause")
      override fun onSkipToNext() = emit("next")
      override fun onSkipToPrevious() = emit("prev")
      override fun onSeekTo(pos: Long) = emit("seek", pos / 1000.0)
    })
    session.isActive = true
    awake = getSystemService(PowerManager::class.java)
      .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "larpify:playback")
      .apply { setReferenceCounted(false) }
    instance = this
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val notification = build()
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
    intent?.action?.let { emit(it) }
    loadCover()
    return START_NOT_STICKY
  }

  override fun onDestroy() {
    PlayerWidget.stopped(this)
    instance = null
    if (awake.isHeld) awake.release()
    session.release()
    super.onDestroy()
  }

  fun refresh() {
    getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, build())
    loadCover()
  }

  private fun emit(action: String, position: Double = 0.0) {
    listener?.invoke(action, position)
  }

  private fun loadCover() {
    val url = state.optString("coverUrl").takeIf { it.startsWith("http") } ?: ""
    if (url == coverUrl) return
    coverUrl = url
    cover = null
    if (url.isEmpty()) return
    thread {
      val bitmap = try {
        URL(url).openStream().use { BitmapFactory.decodeStream(it) }
      } catch (_: Exception) {
        null
      }
      if (bitmap != null && url == coverUrl && instance === this) {
        cover = bitmap
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, build())
        // build() has put the new cover on the widget too.
      }
    }
  }

  private fun text(key: String) = if (state.isNull(key)) "" else state.optString(key)

  private fun build(): Notification {
    val playing = state.optString("status") == "playing"
    // Without this the phone may doze in the gap between two songs. After a pause
    // hold on for a minute, so a short one does not matter.
    if (playing) awake.acquire() else if (awake.isHeld) awake.acquire(60_000)
    session.setMetadata(
      MediaMetadata.Builder()
        .putString(MediaMetadata.METADATA_KEY_TITLE, text("title"))
        .putString(MediaMetadata.METADATA_KEY_ARTIST, text("artist"))
        .putString(MediaMetadata.METADATA_KEY_ALBUM, text("album"))
        .putLong(MediaMetadata.METADATA_KEY_DURATION, (state.optDouble("durationSec", 0.0) * 1000).toLong())
        .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, cover)
        .build()
    )
    session.setPlaybackState(
      PlaybackState.Builder()
        .setActions(
          PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or PlaybackState.ACTION_SEEK_TO
        )
        .setState(
          if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
          (state.optDouble("positionSec", 0.0) * 1000).toLong(),
          if (playing) 1f else 0f
        )
        .build()
    )

    PlayerWidget.show(this, text("title"), text("artist"), cover, playing)

    val open = PendingIntent.getActivity(
      this, 0,
      Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE
    )
    @Suppress("DEPRECATION")
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    return builder
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentTitle(text("title"))
      .setContentText(text("artist"))
      .setLargeIcon(cover)
      .setContentIntent(open)
      .setOngoing(playing)
      .setOnlyAlertOnce(true)
      .setVisibility(Notification.VISIBILITY_PUBLIC)
      .addAction(action(android.R.drawable.ic_media_previous, "Previous", "prev"))
      .addAction(
        if (playing) action(android.R.drawable.ic_media_pause, "Pause", "pause")
        else action(android.R.drawable.ic_media_play, "Play", "play")
      )
      .addAction(action(android.R.drawable.ic_media_next, "Next", "next"))
      .setStyle(Notification.MediaStyle().setMediaSession(session.sessionToken).setShowActionsInCompactView(0, 1, 2))
      .build()
  }

  @Suppress("DEPRECATION")
  private fun action(icon: Int, title: String, command: String): Notification.Action {
    val intent = PendingIntent.getService(
      this, command.hashCode(),
      Intent(this, MediaService::class.java).setAction(command),
      PendingIntent.FLAG_IMMUTABLE
    )
    return Notification.Action.Builder(icon, title, intent).build()
  }
}
