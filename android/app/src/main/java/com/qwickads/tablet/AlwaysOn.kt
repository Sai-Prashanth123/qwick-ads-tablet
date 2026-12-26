package com.qwickads.tablet

import android.app.Activity
import android.app.ActivityManager
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import android.view.View
import android.view.WindowManager
import java.lang.ref.WeakReference

/** Brings the ads back: after switching on, after unlocking, and when someone has left the app. */
object AlwaysOn {
  const val TAG = "Qwick"
  @Volatile var showing = false
  /** While Recents is open Android still counts the app as showing. Only its window no longer has the focus. */
  @Volatile var focused = false
  /** With the PIN someone is in the app's own settings. There a list or a question of the app itself takes the focus, and that is fine. */
  val onTop get() = showing && (focused || !Kiosk.wanted)
  fun guarding(c: Context) = enabled(c) && !paused(c)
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
    if (!Kiosk.full(c) && !Settings.canDrawOverlays(c)) return // Android allows opening the app from the background only with this
    try {
      // The open screen comes back where it was. A new one is only for when there is none, or when it did not come.
      val id = screen?.get()?.takeIf { !it.isDestroyed && !it.isFinishing }?.taskId
      val open = if (again) null else c.getSystemService(ActivityManager::class.java).appTasks.firstOrNull { (if (Build.VERSION.SDK_INT >= 29) it.taskInfo?.taskId else @Suppress("DEPRECATION") it.taskInfo?.id) == id }
        // A page of Android opened from the settings lies on top in the same window: then bringing the window to the front changes nothing.
        ?.takeIf { it.taskInfo?.topActivity?.packageName == c.packageName }
      if (open != null) return open.moveToFront()
      c.startActivity(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
    } catch (e: Exception) { Log.w(TAG, "Could not open the ads", e) }
  }

  private val main = Handler(Looper.getMainLooper())
  fun awake(c: Context) = c.getSystemService(PowerManager::class.java).isInteractive
  /** Someone left the ads without the PIN: come straight back. Older Androids hold an app back for five seconds after the Home button, so it tries again. */
  fun left(c: Context) {
    main.removeCallbacksAndMessages(null)
    if (onTop || !guarding(c)) return Cover.hide()
    if (awake(c) && Kiosk.wanted) tried = true
    closePanels(c)
    // Not at once: Home leads back to this app by itself, and that must not flash.
    main.postDelayed({ if (!showing && guarding(c) && awake(c)) Cover.show(c) }, 120)
    for (ms in longArrayOf(300, 1200, 2800, 5600)) main.postDelayed({ if (awake(c) && guarding(c) && !onTop) { closePanels(c); show(c, ms == 2800L || ms == 5600L) } }, ms)
    main.postDelayed({ Cover.hide() }, 9000) // never leave a black screen behind, whatever went wrong
  }
  /** Notifications, quick settings and Recents. Newer Androids allow this only to themselves: there the full lock does it. */
  private fun closePanels(c: Context) {
    if (Build.VERSION.SDK_INT < 31 && !Kiosk.full(c)) try { @Suppress("DEPRECATION") c.sendBroadcast(Intent(Intent.ACTION_CLOSE_SYSTEM_DIALOGS)) } catch (e: Exception) { Log.w(TAG, "Could not close the panels", e) }
  }

  /** Every 15 minutes, in case the system has stopped the service. */
  fun wakeUpCalls(c: Context) {
    val i = PendingIntent.getBroadcast(c, 1, Intent(c, StartReceiver::class.java).setAction("com.qwickads.tablet.CHECK"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    c.getSystemService(AlarmManager::class.java).setInexactRepeating(
      AlarmManager.ELAPSED_REALTIME_WAKEUP, SystemClock.elapsedRealtime() + AlarmManager.INTERVAL_FIFTEEN_MINUTES, AlarmManager.INTERVAL_FIFTEEN_MINUTES, i)
  }
}

/** Hides any other app, and takes the touches meant for it, until the ads are back. */
object Cover {
  private var view: View? = null
  fun show(c: Context) {
    if (view != null || Kiosk.full(c) || !Settings.canDrawOverlays(c)) return
    val type = if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else @Suppress("DEPRECATION") WindowManager.LayoutParams.TYPE_SYSTEM_ALERT
    val how = WindowManager.LayoutParams(WindowManager.LayoutParams.MATCH_PARENT, WindowManager.LayoutParams.MATCH_PARENT, type,
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS, PixelFormat.OPAQUE)
    val v = View(c).apply { setBackgroundColor(Color.BLACK) }
    try { c.getSystemService(WindowManager::class.java).addView(v, how); view = v } catch (e: Exception) { Log.w(AlwaysOn.TAG, "Could not cover the other app", e) }
  }
  fun hide() {
    val v = view ?: return
    view = null
    try { v.context.getSystemService(WindowManager::class.java).removeViewImmediate(v) } catch (e: Exception) { /* already gone */ }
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
