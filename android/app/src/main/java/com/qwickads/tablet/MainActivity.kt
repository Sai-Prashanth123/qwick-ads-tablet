package com.qwickads.tablet

import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import java.lang.ref.WeakReference

class MainActivity : ReactActivity() {
  override fun getMainComponentName(): String = "QwickAdsTablet"

  override fun createReactActivityDelegate(): ReactActivityDelegate = DefaultReactActivityDelegate(this, mainComponentName)

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(null)
    // Android opens a second copy when the app is started both as itself and as the home screen. Two would play side by side.
    val old = AlwaysOn.screen?.get()
    AlwaysOn.screen = WeakReference(this)
    if (old != null && old !== this) Kiosk.close(old)
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    pass(intent)
    if (Build.VERSION.SDK_INT >= 27) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      @Suppress("DEPRECATION")
      window.addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON)
    }
  }

  /** Home was pressed while someone with the PIN is out of the ads: this app only passes them on. */
  private var passing = false
  private fun pass(i: Intent?): Boolean {
    if (i?.hasCategory(Intent.CATEGORY_HOME) != true || !AlwaysOn.out(this)) return false
    passing = true
    startActivity(Kiosk.otherHome(this))
    return true
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    if (!pass(intent) && intent.hasCategory(Intent.CATEGORY_HOME) && Kiosk.wanted && AlwaysOn.enabled(this) && !AlwaysOn.paused(this)) AlwaysOn.askPin()
  }

  override fun onResume() {
    super.onResume()
    if (passing) { passing = false; return }
    AlwaysOn.showing = true
    Cover.hide()
    AlwaysOn.pausedUntil(this, 0)
    KeepAliveService.start(this)
    // Offered as home screen but not chosen: take the offer back, so the Home button does not keep asking.
    if (!Kiosk.full(this) && !Kiosk.isHome(this)) Kiosk.offer(this, false)
    Kiosk.apply(this)
  }

  override fun onPause() {
    AlwaysOn.showing = false
    super.onPause()
    AlwaysOn.left(applicationContext)
  }

  override fun onWindowFocusChanged(hasFocus: Boolean) {
    super.onWindowFocusChanged(hasFocus)
    AlwaysOn.focused = hasFocus
    if (hasFocus) { hideBars(); AlwaysOn.back() } else AlwaysOn.left(applicationContext)
  }

  private fun hideBars() {
    WindowCompat.setDecorFitsSystemWindows(window, false)
    WindowInsetsControllerCompat(window, window.decorView).apply {
      systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
      hide(WindowInsetsCompat.Type.systemBars())
    }
  }
}
