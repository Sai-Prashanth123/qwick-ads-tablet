package com.qwickads.tablet

import android.app.Activity
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import java.lang.ref.WeakReference

/** Brings the ads back: after switching on, after unlocking, and when someone has left the app. */
object AlwaysOn {
  const val TAG = "Qwick"
  @Volatile var showing = false
  /** While Recents is open Android still counts the app as showing. Only its window no longer has the focus. */
  @Volatile var focused = false
  val onTop get() = showing && focused
  /** The one screen of the app, while it is open. */
  @Volatile var screen: WeakReference<Activity>? = null

  private fun prefs(c: Context) = c.getSharedPreferences("always-on", Context.MODE_PRIVATE)
  fun enabled(c: Context) = prefs(c).getBoolean("on", false)
  fun enable(c: Context, on: Boolean) {
    prefs(c).edit().putBoolean("on", on).apply()
    if (on) wakeUpCalls(c)
  }
  fun pausedUntil(c: Context, at: Long, out: Boolean = false) = prefs(c).edit().putLong("paused", at).putBoolean("out", out).apply()
  /** Someone with the PIN has left the ads on purpose. The Home button then leads to the tablet's own home screen. */
  fun out(c: Context) = paused(c) && prefs(c).getBoolean("out", false)
  /** Someone without the PIN tried to leave: the PIN pad is waiting when the app is back. */
  @Volatile private var tried = false
  fun askPin() { tried = false; QwickModule.signal("leave") }
  fun back() { if (tried) askPin() }
  /** The 24 hour limit is for a clock that jumped. */
  fun paused(c: Context): Boolean = (prefs(c).getLong("paused", 0) - System.currentTimeMillis()) in 1..86_400_000

  fun show(c: Context, again: Boolean = false) {
    if (onTop || !enabled(c) || paused(c)) return
    if (!Settings.canDrawOverlays(c)) return // Android allows opening the app from the background only with this
    try {
      // The open screen comes back where it was. A new one is only for when there is none, or when it did not come.
      val id = screen?.get()?.takeIf { !it.isDestroyed && !it.isFinishing }?.taskId
      val open = if (again) null else c.getSystemService(ActivityManager::class.java).appTasks.firstOrNull { (if (Build.VERSION.SDK_INT >= 29) it.taskInfo?.taskId else @Suppress("DEPRECATION") it.taskInfo?.id) == id }
      if (open != null) return open.moveToFront()
      c.startActivity(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
    } catch (e: Exception) { Log.w(TAG, "Could not open the ads", e) }
  }

  private val main = Handler(Looper.getMainLooper())
  fun awake(c: Context) = c.getSystemService(PowerManager::class.java).isInteractive
  /** Someone left the ads without the PIN: come straight back. Older Androids hold an app back for five seconds after the Home button, so it tries again. */
  fun left(c: Context) {
    main.removeCallbacksAndMessages(null)
    if (!Kiosk.wanted) return
    if (enabled(c) && awake(c) && !paused(c)) tried = true
    for (ms in longArrayOf(300, 1200, 2800, 5600)) main.postDelayed({ if (Kiosk.wanted && awake(c)) show(c, ms == 2800L || ms == 5600L) }, ms)
  }

  /** Every 15 minutes, in case the system has stopped the service. */
  fun wakeUpCalls(c: Context) {
    val i = PendingIntent.getBroadcast(c, 1, Intent(c, StartReceiver::class.java).setAction("com.qwickads.tablet.CHECK"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    c.getSystemService(AlarmManager::class.java).setInexactRepeating(
      AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + AlarmManager.INTERVAL_FIFTEEN_MINUTES, AlarmManager.INTERVAL_FIFTEEN_MINUTES, i)
  }
}

class StartReceiver : BroadcastReceiver() {
  override fun onReceive(c: Context, intent: Intent) {
    if (!AlwaysOn.enabled(c)) return
    AlwaysOn.wakeUpCalls(c)
    KeepAliveService.start(c)
    if (intent.action != "com.qwickads.tablet.CHECK") AlwaysOn.show(c)
  }
}
