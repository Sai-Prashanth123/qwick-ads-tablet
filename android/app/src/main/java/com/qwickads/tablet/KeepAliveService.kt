package com.qwickads.tablet

import android.Manifest
import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.NetworkRequest
import android.os.BatteryManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import androidx.core.content.ContextCompat
import com.facebook.react.ReactApplication

/**
 * Keeps the app alive, gives it a tick every 10 seconds, follows the position, and brings the ads back.
 */
class KeepAliveService : Service() {
  private val main = Handler(Looper.getMainLooper())
  private var awaySince = 0L
  /** The permission and sources the position is followed with now. A change starts it again. */
  private var following = ""
  /** Whether Android counts this as an app that may follow the position in the background. */
  private var placed = false
  private var told: Location? = null
  private var toldState = ""
  private var toldAt = 0L

  private val tick = object : Runnable {
    override fun run() {
      main.postDelayed(this, 10_000)
      try {
        // After a restart by the system there is no screen yet: the app still has to run to stay in step.
        (application as ReactApplication).reactHost?.start()
        QwickModule.signal("tick")
        // Allowed after the service had started: say so to Android, or the position stops when the app is not on the screen.
        if (Build.VERSION.SDK_INT >= 34 && !placed && located(this@KeepAliveService) && AlwaysOn.showing) foreground() else follow()
        tell()
        comeBack()
      } catch (e: Exception) { Log.w(AlwaysOn.TAG, "Tick failed", e) }
    }
  }
  private val screen = object : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) { if (i.action == Intent.ACTION_SCREEN_OFF) main.postDelayed(wake, 1500) else main.postDelayed({ AlwaysOn.show(this@KeepAliveService) }, 1500) }
  }
  /** A passenger pressed the power button. On a charger the cab is in use, so the screen comes back on. Without power it stays off and saves the battery. */
  private val wake = Runnable {
    val c = this@KeepAliveService
    if (AlwaysOn.awake(c) || !AlwaysOn.guarding(c)) return@Runnable
    if ((registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) == 0) return@Runnable
    try { @Suppress("DEPRECATION") getSystemService(PowerManager::class.java).newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP, "qwick:wake").acquire(3000) }
    catch (e: Exception) { Log.w(AlwaysOn.TAG, "Could not switch the screen on", e) }
  }
  private val internet = object : ConnectivityManager.NetworkCallback() {
    override fun onCapabilitiesChanged(n: Network, c: NetworkCapabilities) {
      val ok = c.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
      if (ok && !online) QwickModule.signal("online")
      online = ok
    }
    override fun onLost(n: Network) { online = false }
  }
  private val places = object : LocationListener {
    override fun onLocationChanged(l: Location) {
      val old = lastPlace
      // A rough position from the network must not replace a fresh exact one.
      if (old == null || l.time - old.time > 180_000 || l.accuracy <= old.accuracy * 1.5f) lastPlace = l
      tell()
    }
    override fun onProviderEnabled(p: String) {}
    override fun onProviderDisabled(p: String) {}
    @Deprecated("Needed on Android 9 and older") override fun onStatusChanged(p: String?, s: Int, e: Bundle?) {}
  }

  override fun onBind(i: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    foreground()
    ContextCompat.registerReceiver(this, screen, IntentFilter().apply { addAction(Intent.ACTION_USER_PRESENT); addAction(Intent.ACTION_SCREEN_ON); addAction(Intent.ACTION_SCREEN_OFF); addAction(Intent.ACTION_POWER_CONNECTED) }, ContextCompat.RECEIVER_NOT_EXPORTED)
    getSystemService(ConnectivityManager::class.java).registerNetworkCallback(NetworkRequest.Builder().addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(), internet)
    main.post(tick)
  }

  override fun onStartCommand(i: Intent?, flags: Int, id: Int): Int { foreground(); return START_STICKY }

  override fun onDestroy() {
    main.removeCallbacksAndMessages(null)
    unregisterReceiver(screen)
    getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(internet)
    getSystemService(LocationManager::class.java).removeUpdates(places)
    super.onDestroy()
  }

  private fun foreground() {
    val nm = getSystemService(NotificationManager::class.java)
    val b = if (Build.VERSION.SDK_INT >= 26) {
      nm.createNotificationChannel(NotificationChannel("ads", getString(R.string.channel), NotificationManager.IMPORTANCE_LOW))
      Notification.Builder(this, "ads")
    } else { @Suppress("DEPRECATION") Notification.Builder(this) }
    val open = PendingIntent.getActivity(this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE)
    val n = b.setSmallIcon(R.drawable.ic_notification).setContentTitle(getString(R.string.running)).setContentIntent(open).setOngoing(true).build()
    try {
      when {
        // Position in the background is allowed when this starts while the app is on the screen.
        Build.VERSION.SDK_INT >= 34 && located(this) && (AlwaysOn.showing || placed) -> { startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE or ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); placed = true }
        Build.VERSION.SDK_INT >= 34 -> startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        Build.VERSION.SDK_INT >= 29 && located(this) -> startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        else -> startForeground(1, n)
      }
    } catch (e: Exception) { Log.w(AlwaysOn.TAG, "Could not stay in the foreground", e) }
    follow()
  }

  @SuppressLint("MissingPermission")
  private fun follow() {
    if (!located(this)) return
    val lm = getSystemService(LocationManager::class.java)
    // "fused" joins satellites, Wi-Fi and mobile masts, so it also finds a tablet indoors.
    val all = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, "fused").filter { it in lm.allProviders }
    val how = "${exact(this)} $all ${all.filter { lm.isProviderEnabled(it) }}"
    if (how == following) return
    lm.removeUpdates(places)
    // An approximate position from before must not stay once the exact one is allowed.
    if (following.startsWith("false") && exact(this)) lastPlace = null
    following = how
    for (p in all) try {
      lm.getLastKnownLocation(p)?.let { if (lastPlace == null || it.time > lastPlace!!.time) lastPlace = it }
      lm.requestLocationUpdates(p, if (p == LocationManager.GPS_PROVIDER) 10_000 else 20_000, 0f, places, Looper.getMainLooper())
    } catch (e: Exception) { Log.w(AlwaysOn.TAG, "No position from $p", e) }
  }

  /** Has the panel told at once about the first position, a real move, or a new reason why there is none. At most twice a minute for moves. */
  private fun tell() {
    val l = lastPlace; val state = state(this); val now = SystemClock.elapsedRealtime(); val old = told
    val first = l != null && old == null
    val moved = l != null && old != null && now - toldAt > 30_000 && (l.distanceTo(old) > 100 || l.accuracy < old.accuracy / 3)
    if (!first && !moved && state == toldState) return
    told = l; toldState = state; toldAt = now
    QwickModule.signal("place")
  }

  /** Nobody gets time outside the ads, unless the PIN opened the way. A tablet that was put to sleep gets a minute and a half. */
  private fun comeBack() {
    if (AlwaysOn.onTop || AlwaysOn.paused(this)) { awaySince = 0; return }
    if (awaySince == 0L) awaySince = SystemClock.elapsedRealtime()
    else if (SystemClock.elapsedRealtime() - awaySince >= (if (AlwaysOn.guarding(this) && AlwaysOn.awake(this)) 5_000 else 90_000)) AlwaysOn.show(this)
  }

  companion object {
    @Volatile var lastPlace: Location? = null
    @Volatile var online = false
    private fun has(c: Context, p: String) = c.checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED
    fun exact(c: Context) = has(c, Manifest.permission.ACCESS_FINE_LOCATION)
    fun located(c: Context) = exact(c) || has(c, Manifest.permission.ACCESS_COARSE_LOCATION)
    /** Android's own switch for the whole tablet. */
    fun switchedOn(c: Context): Boolean {
      val lm = c.getSystemService(LocationManager::class.java)
      return if (Build.VERSION.SDK_INT >= 28) lm.isLocationEnabled else lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
    }
    /** What stands in the way of an exact position, in the words the panel knows. */
    fun state(c: Context) = when { !located(c) -> "denied"; !switchedOn(c) -> "off"; !exact(c) -> "rough"; lastPlace == null -> "searching"; else -> "ok" }
    fun start(c: Context) {
      try { ContextCompat.startForegroundService(c, Intent(c, KeepAliveService::class.java)) } catch (e: Exception) { Log.w(AlwaysOn.TAG, "The service could not start", e) }
    }
  }
}
