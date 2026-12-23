package com.qwickads.tablet

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import android.provider.Settings
import android.util.Log

/** Brings the ads back: after switching on, after unlocking, and when someone has left the app. */
object AlwaysOn {
  const val TAG = "Qwick"
  @Volatile var showing = false

  private fun prefs(c: Context) = c.getSharedPreferences("always-on", Context.MODE_PRIVATE)
  fun enabled(c: Context) = prefs(c).getBoolean("on", false)
  fun enable(c: Context, on: Boolean) {
    prefs(c).edit().putBoolean("on", on).apply()
    if (on) wakeUpCalls(c)
  }
  fun pausedUntil(c: Context, at: Long) = prefs(c).edit().putLong("paused", at).apply()
  /** The 24 hour limit is for a clock that jumped. */
  fun paused(c: Context): Boolean = (prefs(c).getLong("paused", 0) - System.currentTimeMillis()) in 1..86_400_000

  fun show(c: Context) {
    if (showing || !enabled(c) || paused(c)) return
    if (!Settings.canDrawOverlays(c)) return // Android allows opening the app from the background only with this
    try {
      c.startActivity(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT))
    } catch (e: Exception) { Log.w(TAG, "Could not open the ads", e) }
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
