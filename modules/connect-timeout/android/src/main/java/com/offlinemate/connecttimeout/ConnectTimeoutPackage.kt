package com.offlinemate.connecttimeout

import android.app.Application
import android.content.Context
import android.util.Log
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import java.util.concurrent.TimeUnit

/**
 * Gives the app's fetch a connection timeout.
 *
 * A server can have several addresses, such as IPv6 and IPv4. OkHttp 4 tries them one at a time, and React
 * Native sets no connection timeout. If the first one never answers, as on a network with broken IPv6, the
 * working one is never tried before the app's own time limit ends the request. The weather's place search
 * has both kinds of address, so weather could fail every time on a phone that's online.
 *
 * It's set as the app starts, before React Native makes its client. Expo's fetch makes its own client with
 * the same factory. Everything else about the client stays the same.
 */
class ConnectTimeoutPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          applyConnectTimeout(application)
        }
      },
    )
}

internal const val TAG = "OfflineMateNetwork"

/** For each address. Long enough for a slow network, short enough to leave time for the next address. */
internal const val CONNECT_TIMEOUT_SECONDS = 4L

internal fun applyConnectTimeout(application: Application) {
  // React Native's own HTTP cache. OkHttp needs one Cache object per folder, so these clients share it.
  // Each client still has its own cookies, because React Native and Expo each set and remove theirs.
  val cache by lazy { OkHttpClientProvider.createClientBuilder(application).build().cache }
  OkHttpClientProvider.setOkHttpClientFactory(
    OkHttpClientFactory {
      OkHttpClientProvider.createClientBuilder()
        .cache(cache)
        .connectTimeout(CONNECT_TIMEOUT_SECONDS, TimeUnit.SECONDS)
        .build()
    },
  )
  Log.i(TAG, "connect timeout=${CONNECT_TIMEOUT_SECONDS}s")
}
