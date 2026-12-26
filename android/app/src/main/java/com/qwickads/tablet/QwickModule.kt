package com.qwickads.tablet

import android.Manifest
import android.app.role.RoleManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.media.MediaMetadataRetriever
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.telephony.TelephonyManager
import android.util.AtomicFile
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.modules.core.PermissionAwareActivity
import com.facebook.react.modules.core.PermissionListener
import com.qwickads.specs.NativeQwickSpec
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody

class QwickModule(private val context: ReactApplicationContext) : NativeQwickSpec(context) {
  private val files = File(context.filesDir, "state").apply { mkdirs() }
  private val ads = File(context.filesDir, "ads").apply { mkdirs() }
  private val disk = Executors.newSingleThreadExecutor()
  private val net = Executors.newFixedThreadPool(2)
  /** Apart from the talk with the panel, so a long download never holds up a change. */
  private val loads = Executors.newFixedThreadPool(3)
  private val http = OkHttpClient.Builder().connectTimeout(20, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).writeTimeout(30, TimeUnit.SECONDS).build()
  private val api = http.newBuilder().callTimeout(60, TimeUnit.SECONDS).build()

  init { current = this }
  override fun invalidate() { if (current === this) current = null; disk.shutdown(); net.shutdownNow(); loads.shutdownNow(); super.invalidate() }

  override fun getTypedExportedConstants(): Map<String, Any> = mapOf(
    "apiUrl" to BuildConfig.API_URL, "appVersion" to BuildConfig.VERSION_NAME, "androidVersion" to Build.VERSION.RELEASE,
    "model" to if (Build.MODEL.startsWith(Build.MANUFACTURER, true)) Build.MODEL else Build.MANUFACTURER.replaceFirstChar { it.uppercase() } + " " + Build.MODEL)

  /* ---- the tablet ---- */
  override fun info(p: Promise) {
    val b = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    val level = b?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
    val scale = b?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
    val cm = context.getSystemService(ConnectivityManager::class.java)
    val caps = cm.getNetworkCapabilities(cm.activeNetwork)
    val l = KeepAliveService.lastPlace
    p.resolve(Arguments.createMap().apply {
      putDouble("battery", if (level < 0) -1.0 else level * 100.0 / scale)
      putBoolean("charging", (b?.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) ?: 0) != 0)
      putString("network", network(caps))
      putBoolean("online", caps?.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true)
      putDouble("lat", l?.latitude ?: 0.0); putDouble("lng", l?.longitude ?: 0.0); putDouble("locationAt", l?.time?.toDouble() ?: 0.0)
      putDouble("accuracy", if (l?.hasAccuracy() == true) l.accuracy.toDouble() else 0.0); putString("locationState", KeepAliveService.state(context))
      putDouble("freeBytes", ads.usableSpace.toDouble())
    })
  }
  private fun network(c: NetworkCapabilities?): String = when {
    c == null -> "Offline"
    c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "Wi-Fi"
    c.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> mobile(c)
    else -> "Online"
  }
  /** The exact kind needs the phone permission, which is not worth asking for: the speed tells 4G from the rest. */
  private fun mobile(c: NetworkCapabilities): String {
    if (Build.VERSION.SDK_INT < 30) try {
      @Suppress("DEPRECATION") return when (context.getSystemService(TelephonyManager::class.java).networkType) {
        TelephonyManager.NETWORK_TYPE_LTE -> "4G"
        TelephonyManager.NETWORK_TYPE_EDGE, TelephonyManager.NETWORK_TYPE_GPRS -> "2G"
        TelephonyManager.NETWORK_TYPE_UNKNOWN -> "Mobile data"
        else -> "3G"
      }
    } catch (e: SecurityException) { /* newer than expected */ }
    return "Mobile data"
  }
  override fun uuid(): String = UUID.randomUUID().toString()

  /* ---- server ---- */
  override fun post(url: String, body: String, key: String, p: Promise) = net.execute {
    try {
      val r = Request.Builder().url(url).post(body.toRequestBody("application/json".toMediaType())).header("X-Qwick", "1")
      if (key.isNotEmpty()) r.header("X-Tablet-Key", key)
      api.newCall(r.build()).execute().use { a -> p.resolve(Arguments.createMap().apply { putDouble("status", a.code.toDouble()); putString("body", a.body?.string().orEmpty()) }) }
    } catch (e: Exception) { p.reject("OFFLINE", e.message, e) }
  }

  override fun get(url: String, p: Promise) = net.execute {
    try {
      api.newCall(Request.Builder().url(url).header("Cache-Control", "no-cache").build()).execute().use { a -> p.resolve(Arguments.createMap().apply { putDouble("status", a.code.toDouble()); putString("body", a.peekBody(4096).string()) }) }
    } catch (e: Exception) { p.reject("OFFLINE", e.message, e) }
  }

  /* ---- small files ---- */
  override fun read(name: String, p: Promise) = disk.execute {
    try { p.resolve(AtomicFile(File(files, safe(name))).readFully().toString(Charsets.UTF_8)) } catch (e: IOException) { p.resolve("") }
  }
  override fun write(name: String, text: String, p: Promise) = disk.execute {
    val f = AtomicFile(File(files, safe(name))); var out: FileOutputStream? = null
    try { out = f.startWrite(); out.write(text.toByteArray()); f.finishWrite(out); p.resolve(null) } catch (e: IOException) { out?.let(f::failWrite); p.reject("DISK", e.message, e) }
  }
  private fun safe(n: String) = n.also { require(Regex("[A-Za-z0-9_-]{1,64}").matches(it)) }

  /* ---- videos ---- */
  override fun videos(p: Promise) = disk.execute { p.resolve(Arguments.fromList(ads.list().orEmpty().filter { !it.endsWith(".tag") })) }
  override fun videoUri(name: String): String = Uri.fromFile(File(ads, safe(name))).toString()
  override fun removeVideo(name: String, p: Promise) = disk.execute { listOf("", ".part", ".tag").forEach { File(ads, safe(name) + it).delete() }; p.resolve(null) }

  override fun download(url: String, name: String, p: Promise) = loads.execute {
    val part = File(ads, safe(name) + ".part"); val tag = File(ads, "$name.tag"); var code = "OFFLINE"
    try {
      // Half a video is kept, to carry on later. After three days without progress it goes.
      ads.listFiles()?.filter { (it.name.endsWith(".part") || it.name.endsWith(".tag")) && !it.name.startsWith("$name.") && System.currentTimeMillis() - it.lastModified() > 259_200_000 }?.forEach { it.delete() }
      val had = if (tag.exists()) part.length() else 0
      val r = Request.Builder().url(url).header("Accept-Encoding", "identity")
      // Carry on only with the very same file: the tag proves it did not change meanwhile.
      if (had > 0) r.header("Range", "bytes=$had-").header("If-Range", tag.readText())
      http.newCall(r.build()).execute().use { a ->
        if (a.code == 416) { part.delete(); tag.delete() }
        if (!a.isSuccessful) { code = if (a.code >= 500) "OFFLINE" else "HTTP"; throw IOException("HTTP ${a.code}") }
        val b = a.body ?: throw IOException("Empty"); val type = b.contentType(); code = "NOT_VIDEO"
        if (type != null && (type.type == "text" || type.subtype.contains("mpegurl", true) || type.subtype == "json" || type.type == "image")) throw IOException("It is $type")
        val more = a.code == 206; val from = if (more) had else 0; val size = b.contentLength().let { if (it < 0) -1 else it + from }
        code = "NO_SPACE"
        if (ads.usableSpace < maxOf(size - from, 0) + 200_000_000) throw IOException("No space")
        code = "OFFLINE"
        val mark = a.header("ETag")?.takeIf { !it.startsWith("W/") } ?: a.header("Last-Modified")
        if (!more) { tag.delete(); if (mark != null && a.header("Accept-Ranges") == "bytes") tag.writeText(mark) }
        var done = from; var told = 0L
        FileOutputStream(part, more).use { out ->
          b.byteStream().use { input ->
            val buf = ByteArray(65536)
            while (true) {
              val n = input.read(buf); if (n < 0) break
              try { out.write(buf, 0, n) } catch (e: IOException) { code = "NO_SPACE"; throw e }
              done += n
              if (size > 0 && done - told > size / 50) { told = done; signal("progress", name, done.toDouble() / size) }
            }
          }
          out.fd.sync()
        }
        if (size in 0 until done || (size > 0 && done < size)) throw IOException("$done of $size bytes")
      }
      if (!isVideo(part)) { code = "NOT_VIDEO"; part.delete(); tag.delete(); throw IOException("No video inside") }
      if (!part.renameTo(File(ads, name))) { code = "NO_SPACE"; throw IOException("Could not store it") }
      tag.delete()
      p.resolve(File(ads, name).length().toDouble())
    } catch (e: Exception) {
      if (e is IllegalArgumentException) code = "NOT_VIDEO" // not a usable address
      Log.w(AlwaysOn.TAG, "Download of $name: $code ${e.message}")
      p.reject(code, e.message, e)
    }
  }
  private fun isVideo(f: File): Boolean {
    val m = MediaMetadataRetriever()
    return try { m.setDataSource(f.path); m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO) != null } catch (e: Exception) { false } finally { try { m.release() } catch (e: Exception) { /* already gone */ } }
  }

  /* ---- permissions ---- */
  private fun granted(vararg n: String) = n.any { context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED }
  override fun access(p: Promise) = p.resolve(Arguments.createMap().apply {
    putBoolean("location", KeepAliveService.exact(context) && KeepAliveService.switchedOn(context))
    putString("locationState", KeepAliveService.state(context))
    putBoolean("overlay", Settings.canDrawOverlays(context) || Kiosk.full(context))
    putBoolean("battery", context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName))
    putBoolean("notifications", Build.VERSION.SDK_INT < 33 || granted(Manifest.permission.POST_NOTIFICATIONS))
    putBoolean("home", Kiosk.isHome(context) || Kiosk.full(context)); putBoolean("full", Kiosk.full(context))
  })
  override fun askAccess(what: String, p: Promise) {
    val pkg = Uri.parse("package:${context.packageName}")
    when (what) {
      "location" -> if (KeepAliveService.exact(context)) open(p, Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS), Intent(Settings.ACTION_SETTINGS)) else ask(p, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
      "notifications" -> if (Build.VERSION.SDK_INT >= 33) ask(p, Manifest.permission.POST_NOTIFICATIONS) else p.resolve(null)
      "overlay" -> open(p, Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg), Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION), Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg))
      "battery" -> open(p, Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, pkg), Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
      "home" -> {
        Kiosk.offer(context, true)
        val a = context.currentActivity
        // Android's own question "use as home app?" must be asked for an answer, or it stays silent.
        if (Build.VERSION.SDK_INT >= 29 && a != null) try {
          val r = a.getSystemService(RoleManager::class.java)
          if (r.isRoleAvailable(RoleManager.ROLE_HOME)) { away(); a.startActivityForResult(r.createRequestRoleIntent(RoleManager.ROLE_HOME), 9); return p.resolve(null) }
        } catch (e: Exception) { /* use the list instead */ }
        open(p, Intent(Settings.ACTION_HOME_SETTINGS), Intent(Settings.ACTION_SETTINGS))
      }
      "wifi" -> open(p, Intent(Settings.ACTION_WIFI_SETTINGS), Intent(Settings.ACTION_SETTINGS))
      else -> p.reject("UNKNOWN", what)
    }
  }
  /** Someone with the PIN goes to a page of Android: leave them there for up to three minutes, or ten during the first setup. */
  private fun away() = AlwaysOn.pausedUntil(context, System.currentTimeMillis() + if (AlwaysOn.enabled(context)) 180_000 else 600_000)
  private fun open(p: Promise, vararg tries: Intent) {
    away()
    val from: Context = context.currentActivity ?: context
    for (i in tries) try { Kiosk.allow(context, i); from.startActivity(if (from === context) i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) else i); return p.resolve(null) } catch (e: Exception) { /* some makers leave this page out */ }
    p.reject("UNKNOWN", "This page is missing on this tablet")
  }
  private fun ask(p: Promise, vararg names: String) {
    val a = context.currentActivity as? PermissionAwareActivity ?: return p.resolve(null)
    val act = context.currentActivity!!
    val prefs = context.getSharedPreferences("asked", Context.MODE_PRIVATE)
    // After "Don't allow" twice Android shows nothing any more: open the app's own page instead.
    if (prefs.getBoolean(names[0], false) && names.none { act.shouldShowRequestPermissionRationale(it) }) return open(p, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}")))
    away()
    context.runOnUiQueueThread {
      a.requestPermissions(arrayOf(*names), 7, PermissionListener { _, _, _ ->
        prefs.edit().putBoolean(names[0], true).apply()
        AlwaysOn.pausedUntil(context, 0)
        KeepAliveService.start(context)
        p.resolve(null)
        true
      })
    }
  }

  /* ---- staying on ---- */
  override fun setAlwaysOn(on: Boolean) {
    val was = AlwaysOn.enabled(context)
    AlwaysOn.enable(context, on)
    context.runOnUiQueueThread { if (was && !on) Kiosk.end(context, context.currentActivity) else onScreen() }
  }
  private fun onScreen() { if (AlwaysOn.showing) context.currentActivity?.let(Kiosk::apply) }
  override fun setLocked(on: Boolean) { Kiosk.wanted = on; context.runOnUiQueueThread { onScreen() } }
  override fun removeLock(p: Promise) { context.runOnUiQueueThread { Kiosk.giveBack(context, context.currentActivity); p.resolve(null) } }
  override fun leaveFor(minutes: Double) {
    AlwaysOn.pausedUntil(context, System.currentTimeMillis() + (minutes * 60_000).toLong(), true)
    context.runOnUiQueueThread { Kiosk.open(context, context.currentActivity); context.startActivity(Kiosk.otherHome(context)) }
  }

  companion object {
    @Volatile private var current: QwickModule? = null
    fun signal(type: String, name: String = "", value: Double = 0.0) {
      try { current?.emitOnSignal(Arguments.createMap().apply { putString("type", type); putString("name", name); putDouble("value", value) }) }
      catch (e: Exception) { /* the app is still starting and will look by itself */ }
    }
  }
}
