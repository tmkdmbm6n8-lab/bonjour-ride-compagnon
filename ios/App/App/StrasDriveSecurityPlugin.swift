import Capacitor
import CFNetwork
import CoreLocation
import Foundation

@objc(StrasDriveSecurityPlugin)
public class StrasDriveSecurityPlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "StrasDriveSecurityPlugin"
    public let jsName = "StrasDriveSecurity"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkDeviceIntegrity", returnType: CAPPluginReturnPromise)
    ]

    private var manager: CLLocationManager?
    private var finishLocation: ((Bool?) -> Void)?

    @objc func checkDeviceIntegrity(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.readSignals(call)
        }
    }

    private func readSignals(_ call: CAPPluginCall) {
        #if targetEnvironment(simulator)
        let emulator = true
        let jailbroken = false
        #else
        let emulator = false
        let jailbroken = ["/Applications/Cydia.app", "/Library/MobileSubstrate/MobileSubstrate.dylib",
                          "/usr/sbin/sshd", "/private/var/lib/apt"]
            .contains { FileManager.default.fileExists(atPath: $0) }
        #endif
        let settings = CFNetworkCopySystemProxySettings()?.takeRetainedValue() as? [String: Any]
        let interfaces = settings?["__SCOPED__"] as? [String: Any]
        let vpn = interfaces?.keys.contains {
            $0.range(of: "^(tun|tap|ppp|ipsec)[0-9]+$", options: .regularExpression) != nil
        } ?? false
        let signals = ["jailbroken": jailbroken, "emulator": emulator, "vpn": vpn]
        let location = CLLocationManager()
        guard #available(iOS 15.0, *),
              location.authorizationStatus == .authorizedWhenInUse || location.authorizationStatus == .authorizedAlways,
              manager == nil else {
            call.resolve(signals)
            return
        }

        finishLocation = { simulated in
            var result = signals
            result["simulatedLocation"] = simulated
            call.resolve(result)
        }
        manager = location
        location.delegate = self
        location.desiredAccuracy = kCLLocationAccuracyHundredMeters
        location.requestLocation()
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self, weak location] in
            guard let self, let location, self.manager === location else { return }
            self.resolveLocation(nil)
        }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard manager === self.manager else { return }
        if #available(iOS 15.0, *) {
            resolveLocation(locations.last?.sourceInformation?.isSimulatedBySoftware)
        }
    }

    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard manager === self.manager else { return }
        resolveLocation(nil)
    }

    private func resolveLocation(_ simulated: Bool?) {
        manager?.delegate = nil
        manager = nil
        let finish = finishLocation
        finishLocation = nil
        finish?(simulated)
    }
}
