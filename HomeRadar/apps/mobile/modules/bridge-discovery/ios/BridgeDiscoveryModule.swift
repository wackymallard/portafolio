import ExpoModulesCore
import Network

/// Finds HomeRadar bridges on the Wi-Fi with Bonjour.
///
/// The bridge advertises `_homeradar._tcp` with a TXT record (`id`, `v`,
/// `pair`). For each service this module looks up an IPv4 address and a port,
/// then sends `onFound`. Nothing leaves the local network: Bonjour is
/// multicast DNS on the Wi-Fi, and the address lookup is a TCP connection to
/// the bridge that is closed as soon as it opens.
public class BridgeDiscoveryModule: Module {
  private let queue = DispatchQueue(label: "homeradar.bridge-discovery")
  private var browser: NWBrowser?
  private var lookups: [String: NWConnection] = [:]

  /// The error code iOS gives when the person turned off Local Network access
  /// for the app (kDNSServiceErr_PolicyDenied).
  private static let policyDenied: Int32 = -65570

  public func definition() -> ModuleDefinition {
    Name("BridgeDiscovery")

    Events("onFound", "onLost", "onError")

    Function("start") { (type: String) in
      self.queue.async { self.startBrowsing(type: type) }
    }

    Function("stop") {
      self.queue.async { self.stopBrowsing() }
    }

    OnDestroy {
      self.queue.async { self.stopBrowsing() }
    }
  }

  private func startBrowsing(type: String) {
    stopBrowsing()
    let parameters = NWParameters()
    parameters.includePeerToPeer = false
    let browser = NWBrowser(
      for: .bonjourWithTXTRecord(type: type, domain: "local."),
      using: parameters
    )
    browser.stateUpdateHandler = { [weak self] state in
      switch state {
      case .waiting(let error), .failed(let error):
        self?.report(error)
      default:
        break
      }
    }
    browser.browseResultsChangedHandler = { [weak self] _, changes in
      guard let self = self else { return }
      for change in changes {
        switch change {
        case .added(let result):
          self.lookUp(result)
        case .changed(old: _, new: let result, flags: _):
          self.lookUp(result)
        case .removed(let result):
          if let name = Self.serviceName(result.endpoint) {
            self.lookups.removeValue(forKey: name)?.cancel()
            self.sendEvent("onLost", ["name": name])
          }
        case .identical:
          break
        @unknown default:
          break
        }
      }
    }
    self.browser = browser
    browser.start(queue: queue)
  }

  private func stopBrowsing() {
    browser?.cancel()
    browser = nil
    for connection in lookups.values {
      connection.cancel()
    }
    lookups.removeAll()
  }

  private func report(_ error: NWError) {
    if case .dns(let code) = error, code == Self.policyDenied {
      sendEvent("onError", ["code": "denied", "message": "Local Network access is off for HomeRadar."])
    } else {
      sendEvent("onError", ["code": "failed", "message": error.localizedDescription])
    }
  }

  private static func serviceName(_ endpoint: NWEndpoint) -> String? {
    if case .service(name: let name, type: _, domain: _, interface: _) = endpoint {
      return name
    }
    return nil
  }

  /// Opens a short TCP connection to the service, IPv4 only, to learn its
  /// address and port, then closes it.
  private func lookUp(_ result: NWBrowser.Result) {
    guard let name = Self.serviceName(result.endpoint) else { return }
    var txt: [String: String] = [:]
    if case .bonjour(let record) = result.metadata {
      txt = record.dictionary
    }

    lookups.removeValue(forKey: name)?.cancel()
    let parameters = NWParameters.tcp
    if let ip = parameters.defaultProtocolStack.internetProtocol as? NWProtocolIP.Options {
      ip.version = .v4
    }
    parameters.includePeerToPeer = false
    let connection = NWConnection(to: result.endpoint, using: parameters)
    lookups[name] = connection

    let finish: () -> Void = { [weak self, weak connection] in
      guard let self = self, let connection = connection else { return }
      if self.lookups[name] === connection {
        self.lookups.removeValue(forKey: name)
      }
      connection.cancel()
    }

    connection.stateUpdateHandler = { [weak self, weak connection] state in
      guard let self = self, let connection = connection else { return }
      switch state {
      case .ready:
        if case .hostPort(host: let host, port: let port) = connection.currentPath?.remoteEndpoint,
          let address = Self.address(host)
        {
          self.sendEvent("onFound", [
            "name": name,
            "host": address,
            "port": Int(port.rawValue),
            "txt": txt,
          ])
        }
        finish()
      case .failed(let error):
        if case .dns(let code) = error, code == Self.policyDenied {
          self.report(error)
        }
        finish()
      case .waiting:
        finish()
      default:
        break
      }
    }
    connection.start(queue: queue)
    queue.asyncAfter(deadline: .now() + 6) { finish() }
  }

  private static func address(_ host: NWEndpoint.Host) -> String? {
    switch host {
    case .ipv4(let ip):
      return String(describing: ip).split(separator: "%").first.map(String.init)
    case .name(let name, _):
      return name
    default:
      return nil
    }
  }
}
