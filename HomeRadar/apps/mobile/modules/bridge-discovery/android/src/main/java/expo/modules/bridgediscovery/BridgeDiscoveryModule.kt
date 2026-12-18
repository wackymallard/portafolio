package expo.modules.bridgediscovery

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.annotation.TargetApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.net.Inet4Address
import java.net.InetAddress
import java.util.concurrent.Executors

/**
 * Finds HomeRadar bridges on the Wi-Fi with Android's network service
 * discovery (multicast DNS). Nothing leaves the local network.
 *
 * For each `_homeradar._tcp` service it resolves an IPv4 address, a port and
 * the TXT record (`id`, `v`, `pair`), then sends `onFound`.
 */
class BridgeDiscoveryModule : Module() {
  private val lock = Any()
  private val executor = Executors.newSingleThreadExecutor()
  private var manager: NsdManager? = null
  private var listener: NsdManager.DiscoveryListener? = null

  // Before Android 14 only one resolve can run at a time, so they queue.
  private val queue = ArrayDeque<NsdServiceInfo>()
  private var resolving = false

  // Android 14 and later: one callback per service, removed once resolved.
  private val callbacks = mutableMapOf<String, Any>()

  override fun definition() = ModuleDefinition {
    Name("BridgeDiscovery")

    Events("onFound", "onLost", "onError")

    Function("start") { type: String ->
      start(type)
    }

    Function("stop") {
      stop()
    }

    OnDestroy {
      stop()
    }
  }

  private fun start(type: String) {
    stop()
    val context = appContext.reactContext
    if (context == null) {
      sendEvent("onError", mapOf("code" to "failed", "message" to "The app isn't ready yet."))
      return
    }
    val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
    val discovery = object : NsdManager.DiscoveryListener {
      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
        sendEvent("onError", mapOf("code" to "failed", "message" to "Couldn't search the Wi-Fi (error $errorCode)."))
      }

      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}

      override fun onDiscoveryStarted(serviceType: String) {}

      override fun onDiscoveryStopped(serviceType: String) {}

      override fun onServiceFound(info: NsdServiceInfo) {
        resolve(info)
      }

      override fun onServiceLost(info: NsdServiceInfo) {
        sendEvent("onLost", mapOf("name" to info.serviceName))
      }
    }
    synchronized(lock) {
      manager = nsd
      listener = discovery
    }
    try {
      nsd.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, discovery)
    } catch (error: Exception) {
      sendEvent("onError", mapOf("code" to "failed", "message" to (error.message ?: "Couldn't search the Wi-Fi.")))
    }
  }

  private fun stop() {
    val nsd: NsdManager?
    val discovery: NsdManager.DiscoveryListener?
    val modern: List<Any>
    synchronized(lock) {
      nsd = manager
      discovery = listener
      modern = callbacks.values.toList()
      manager = null
      listener = null
      callbacks.clear()
      queue.clear()
      resolving = false
    }
    if (nsd == null) return
    if (discovery != null) {
      try {
        nsd.stopServiceDiscovery(discovery)
      } catch (_: Exception) {}
    }
    if (Build.VERSION.SDK_INT >= 34) {
      for (callback in modern) {
        unregister(nsd, callback)
      }
    }
  }

  private fun resolve(info: NsdServiceInfo) {
    if (Build.VERSION.SDK_INT >= 34) {
      resolveModern(info)
      return
    }
    synchronized(lock) {
      if (manager == null) return
      queue.addLast(info)
    }
    next()
  }

  private fun next() {
    val nsd: NsdManager
    val info: NsdServiceInfo
    synchronized(lock) {
      if (resolving) return
      nsd = manager ?: return
      info = queue.removeFirstOrNull() ?: return
      resolving = true
    }
    @Suppress("DEPRECATION")
    nsd.resolveService(info, object : NsdManager.ResolveListener {
      override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
        done()
      }

      override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
        @Suppress("DEPRECATION")
        found(serviceInfo, listOfNotNull(serviceInfo.host))
        done()
      }
    })
  }

  private fun done() {
    synchronized(lock) {
      resolving = false
    }
    next()
  }

  @TargetApi(34)
  private fun resolveModern(info: NsdServiceInfo) {
    val name = info.serviceName
    val callback = object : NsdManager.ServiceInfoCallback {
      override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) {
        synchronized(lock) {
          if (callbacks[name] === this) callbacks.remove(name)
        }
      }

      override fun onServiceUpdated(serviceInfo: NsdServiceInfo) {
        if (serviceInfo.hostAddresses.isEmpty()) return
        found(serviceInfo, serviceInfo.hostAddresses)
        val nsd = synchronized(lock) {
          if (callbacks[name] === this) callbacks.remove(name)
          manager
        }
        if (nsd != null) unregister(nsd, this)
      }

      override fun onServiceLost() {}

      override fun onServiceInfoCallbackUnregistered() {}
    }
    val nsd: NsdManager
    val previous: Any?
    synchronized(lock) {
      nsd = manager ?: return
      previous = callbacks.put(name, callback)
    }
    if (previous != null) unregister(nsd, previous)
    try {
      nsd.registerServiceInfoCallback(info, executor, callback)
    } catch (_: Exception) {
      synchronized(lock) {
        if (callbacks[name] === callback) callbacks.remove(name)
      }
    }
  }

  @TargetApi(34)
  private fun unregister(nsd: NsdManager, callback: Any) {
    try {
      nsd.unregisterServiceInfoCallback(callback as NsdManager.ServiceInfoCallback)
    } catch (_: Exception) {}
  }

  private fun found(info: NsdServiceInfo, addresses: List<InetAddress>) {
    val ipv4 = addresses.firstOrNull { it is Inet4Address } ?: return
    val host = ipv4.hostAddress ?: return
    val txt = mutableMapOf<String, String>()
    for ((key, value) in info.attributes) {
      txt[key] = if (value == null) "" else String(value, Charsets.UTF_8)
    }
    sendEvent(
      "onFound",
      mapOf(
        "name" to info.serviceName,
        "host" to host,
        "port" to info.port,
        "txt" to txt,
      ),
    )
  }
}
