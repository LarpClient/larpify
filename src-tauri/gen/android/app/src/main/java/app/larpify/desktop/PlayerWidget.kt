package app.larpify.desktop

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.widget.RemoteViews

/** Home screen widget: cover, title and playback buttons. */
class PlayerWidget : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    manager.updateAppWidget(ids, views(context))
  }

  override fun onReceive(context: Context, intent: Intent) {
    val command = intent.getStringExtra(COMMAND)
    if (command != null) MediaService.listener?.invoke(command, 0.0) else super.onReceive(context, intent)
  }

  companion object {
    private const val COMMAND = "app.larpify.widget.command"
    private var title = ""
    private var artist = ""
    private var cover: Bitmap? = null
    private var playing = false
    /** Without the running app there is nobody to take a command, so a tap opens it. */
    private var live = false

    fun show(context: Context, title: String, artist: String, cover: Bitmap?, playing: Boolean) {
      this.title = title
      this.artist = artist
      // A widget may only carry a small picture.
      this.cover = cover?.let { Bitmap.createScaledBitmap(it, 192, 192, true) }
      this.playing = playing
      live = true
      push(context)
    }

    fun stopped(context: Context) {
      playing = false
      live = false
      push(context)
    }

    private fun push(context: Context) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(ComponentName(context, PlayerWidget::class.java))
      if (ids.isNotEmpty()) manager.updateAppWidget(ids, views(context))
    }

    private fun open(context: Context) = PendingIntent.getActivity(
      context, 0,
      Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
      PendingIntent.FLAG_IMMUTABLE
    )

    private fun send(context: Context, command: String) =
      if (!live) open(context)
      else PendingIntent.getBroadcast(
        context, command.hashCode(),
        Intent(context, PlayerWidget::class.java).setAction(command).putExtra(COMMAND, command),
        PendingIntent.FLAG_IMMUTABLE
      )

    private fun views(context: Context) = RemoteViews(context.packageName, R.layout.widget_player).apply {
      setTextViewText(R.id.widget_title, title.ifEmpty { "Larpify" })
      setTextViewText(R.id.widget_artist, artist)
      val picture = cover
      if (picture != null) setImageViewBitmap(R.id.widget_cover, picture)
      else setImageViewResource(R.id.widget_cover, R.mipmap.ic_launcher)
      setImageViewResource(
        R.id.widget_play,
        if (playing) android.R.drawable.ic_media_pause else android.R.drawable.ic_media_play
      )
      setOnClickPendingIntent(R.id.widget_root, open(context))
      setOnClickPendingIntent(R.id.widget_prev, send(context, "prev"))
      setOnClickPendingIntent(R.id.widget_play, send(context, if (playing) "pause" else "play"))
      setOnClickPendingIntent(R.id.widget_next, send(context, "next"))
    }
  }
}
