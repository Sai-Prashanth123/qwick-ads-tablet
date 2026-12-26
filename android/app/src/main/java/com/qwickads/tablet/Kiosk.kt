package com.qwickads.tablet

import android.app.Activity
import android.app.ActivityManager
import android.app.admin.DeviceAdminReceiver
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.UserManager
import android.util.Log

/** Receives the role "device owner" when a tablet is set up with Lock-Tablet.bat. */
class OwnerReceiver : DeviceAdminReceiver()

/**
 * Keeps passengers in the ads. There are two levels:
 * - Full lock, once the app is the device owner: Android itself blocks Home, Recents, the bars and every other app.
 * - Without that setup the app can be the tablet's home screen, so the Home button leads back to the ads, and
 *   AlwaysOn brings the ads back from anywhere else within seconds.
 */
object Kiosk {
  /** The ads or the PIN pad are on the screen. False while someone with the PIN is in the app's settings. The lock itself stays on there too. */
  @Volatile var wanted = true

  private fun dpm(c: Context) = c.getSystemService(DevicePolicyManager::class.java)
  private fun me(c: Context) = ComponentName(c, OwnerReceiver::class.java)
  private fun home(c: Context) = ComponentName(c.packageName, "com.qwickads.tablet.Home")
  private val homeIntent get() = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME)

  fun full(c: Context) = dpm(c).isDeviceOwnerApp(c.packageName)
  fun isHome(c: Context) = c.packageManager.resolveActivity(homeIntent, PackageManager.MATCH_DEFAULT_ONLY)?.activityInfo?.packageName == c.packageName
  private fun offered(c: Context) = c.packageManager.getComponentEnabledSetting(home(c)) == PackageManager.COMPONENT_ENABLED_STATE_ENABLED
  /** Whether Android may choose this app as the home screen. It is off on phones that only open the panel. */
  fun offer(c: Context, on: Boolean) {
    if (offered(c) != on) c.packageManager.setComponentEnabledSetting(home(c), if (on) PackageManager.COMPONENT_ENABLED_STATE_ENABLED else PackageManager.COMPONENT_ENABLED_STATE_DISABLED, PackageManager.DONT_KILL_APP)
  }

  private fun locked(a: Activity) = a.getSystemService(ActivityManager::class.java).lockTaskModeState == ActivityManager.LOCK_TASK_MODE_LOCKED

  /** What nobody may do while the ads run. All of it is given back when the lock opens. */
  private val forbidden = listOfNotNull(
    UserManager.DISALLOW_SAFE_BOOT, // safe mode starts without this app
    if (Build.VERSION.SDK_INT >= 28) UserManager.DISALLOW_SYSTEM_ERROR_DIALOGS else null, // "App keeps stopping"
  )

  /**
   * Large screens have a bar at the bottom with a list of all apps, and it opens over the ads even when Android keeps the apps themselves shut.
   * It belongs to the tablet's own home screen, so that one is put away while the ads run. Its name is written down first, to be sure it comes back.
   */
  private fun stowed(c: Context) = c.getSharedPreferences("kiosk", Context.MODE_PRIVATE)
  private fun stow(c: Context) = safely("put the home screen away") {
    if (Build.VERSION.SDK_INT < 32 || c.resources.configuration.smallestScreenWidthDp < 600) return@safely
    val now = c.packageManager.queryIntentActivities(homeIntent, 0).map { it.activityInfo.packageName }.filter { it != c.packageName && it != "com.android.settings" }
    if (now.isEmpty()) return@safely
    if (stowed(c).edit().putStringSet("away", stowed(c).getStringSet("away", emptySet())!! + now).commit()) now.forEach { dpm(c).setApplicationHidden(me(c), it, true) }
  }
  private fun unstow(c: Context) = safely("bring the home screen back") {
    stowed(c).getStringSet("away", emptySet())!!.forEach { dpm(c).setApplicationHidden(me(c), it, false) }
    stowed(c).edit().remove("away").apply()
  }

  /** For a page of Android that someone with the PIN opens from the settings: that page may show, everything else stays shut. */
  fun allow(c: Context, i: Intent) = safely("allow a page") {
    if (full(c)) dpm(c).setLockTaskPackages(me(c), setOfNotNull(c.packageName, i.resolveActivity(c.packageManager)?.packageName).toTypedArray())
  }

  /** Locks or unlocks to fit the moment. Runs on the main thread, with the app on the screen. */
  fun apply(a: Activity) = safely("lock") {
    if (!full(a)) return@safely
    if (AlwaysOn.enabled(a)) {
      if (AlwaysOn.paused(a)) return@safely
      val d = dpm(a); val me = me(a)
      offer(a, true)
      d.setLockTaskPackages(me, arrayOf(a.packageName))
      // The power menu stays, so the driver can switch the tablet off. It leads nowhere else.
      if (Build.VERSION.SDK_INT >= 28) d.setLockTaskFeatures(me, DevicePolicyManager.LOCK_TASK_FEATURE_GLOBAL_ACTIONS)
      d.addPersistentPreferredActivity(me, IntentFilter(Intent.ACTION_MAIN).apply { addCategory(Intent.CATEGORY_HOME); addCategory(Intent.CATEGORY_DEFAULT) }, home(a))
      forbidden.forEach { d.addUserRestriction(me, it) }
      d.setKeyguardDisabled(me, true)
      d.setStatusBarDisabled(me, true)
      if (!locked(a)) a.startLockTask()
      stow(a)
    } else if (locked(a)) a.stopLockTask()
  }

  fun close(a: Activity) = safely("close") { if (locked(a)) a.stopLockTask(); a.finishAndRemoveTask() }

  /** This tablet no longer shows ads: Home belongs to its own home screen again. */
  fun end(c: Context, a: Activity?) {
    open(c, a)
    safely("give up home") { offer(c, false) }
    // Android closes a screen that was opened as the home screen when that role ends. The person who did this still needs it.
    if (a != null) for (ms in longArrayOf(700, 2000)) Handler(Looper.getMainLooper()).postDelayed({ if (!AlwaysOn.showing) safely("stay open") { c.startActivity(Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } }, ms)
  }

  /** Opens the way out: to the tablet's own home screen, or because this tablet is no longer in use. */
  fun open(c: Context, a: Activity?) = safely("unlock") {
    if (a != null && locked(a)) a.stopLockTask()
    if (full(c)) { unstow(c); dpm(c).clearPackagePersistentPreferredActivities(me(c), c.packageName); forbidden.forEach { dpm(c).clearUserRestriction(me(c), it) }; dpm(c).setKeyguardDisabled(me(c), false); dpm(c).setStatusBarDisabled(me(c), false); offer(c, false) }
  }
  /** Gives the device owner role back. Without this the app could never be removed from the tablet. */
  @Suppress("DEPRECATION")
  fun giveBack(c: Context, a: Activity?) { end(c, a); safely("give back") { if (full(c)) dpm(c).clearDeviceOwnerApp(c.packageName) } }

  /** The tablet's own home screen, never this app. */
  fun otherHome(c: Context): Intent {
    val x = c.packageManager.queryIntentActivities(homeIntent, 0).map { it.activityInfo }.filter { it.packageName != c.packageName }
    // Android's settings bring a bare stand-in home screen of their own. It is the last choice.
    val best = x.firstOrNull { it.packageName != "com.android.settings" } ?: x.firstOrNull()
    return homeIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).apply { if (best != null) component = ComponentName(best.packageName, best.name) }
  }

  private fun safely(what: String, f: () -> Unit) { try { f() } catch (e: Exception) { Log.w(AlwaysOn.TAG, "Could not $what", e) } }
}
