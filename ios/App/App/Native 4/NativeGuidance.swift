import SwiftUI
import UIKit
import Capacitor
import CoreLocation

// Guidage GPS piloté par l'interface native.
// La carte Mapbox (caméra, flèche, bannière) reste celle du plugin existant, posée derrière la fenêtre.
// L'écran natif ci-dessous remplace la page web : bannière de manœuvre, volet de la course, boutons.

private func sheetHeight(_ status: String) -> CGFloat {
    switch status {
    case "arrived": return 300
    case "in_progress": return 210
    default: return 240
    }
}

@MainActor
final class GuidanceModel: ObservableObject {
    @Published var ride: JSON
    @Published var street = ""
    @Published var distance = ""
    @Published var arrow: UIImage?
    @Published var userMoved = false
    @Published var busy = false
    @Published var error = ""
    @Published var pin = ""
    var onStatusChange: ((String) -> Void)?
    var onEnd: (() -> Void)?
    private var loop: Task<Void, Never>?

    init(ride: JSON) { self.ride = ride }

    var status: String { ride.s("status") }
    var id: String { ride.s("id") }

    func startPolling() {
        loop?.cancel()
        loop = Task { [weak self] in
            while !Task.isCancelled {
                try? await Task.sleep(nanoseconds: 2_500_000_000)
                await self?.refresh()
            }
        }
    }

    func stopPolling() { loop?.cancel(); loop = nil }

    func refresh() async {
        guard let res = try? await NativeAPI.shared.call("GET", "/rides/active?view=driver") else { return }
        guard let next = res["ride"] as? JSON, next.s("id") == id,
              ["accepted", "arrived", "in_progress"].contains(next.s("status")) else {
            onEnd?(); return
        }
        let before = status
        ride = next
        if next.s("status") != before { onStatusChange?(next.s("status")) }
    }

    func act(_ action: String, body: JSON = [:]) async {
        busy = true; error = ""
        defer { busy = false }
        do {
            _ = try await NativeAPI.shared.call("POST", "/rides/\(id)/\(action)", body: body)
            if action == "complete" { ReviewPrompt.noteCompletedRide() }
            if action == "start" { pin = "" }
            await refresh()
            if action == "complete" || action == "cancel" { onEnd?() }
        } catch { self.error = error.localizedDescription }
    }

    func apply(banner data: [String: Any]) {
        street = (data["street"] as? String) ?? ""
        distance = (data["distance"] as? String) ?? ""
        if let s = data["arrow"] as? String, let comma = s.firstIndex(of: ","),
           let raw = Data(base64Encoded: String(s[s.index(after: comma)...])), let img = UIImage(data: raw) {
            arrow = img
        }
    }
}

struct GuidanceOverlayView: View {
    @ObservedObject var model: GuidanceModel
    let recenter: () -> Void
    let quit: () -> Void
    @State private var showChat = false
    @State private var confirmCancel = false

    private var target: JSON { model.status == "in_progress" ? model.ride.o("dropoff") : model.ride.o("pickup") }

    var body: some View {
        VStack(spacing: 0) {
            banner
            Spacer(minLength: 0)
            HStack {
                if model.userMoved {
                    Button(action: { model.userMoved = false; recenter() }) {
                        Image(systemName: "location.fill").font(.system(size: 18, weight: .bold)).foregroundColor(.black)
                            .frame(width: 46, height: 46).background(Theme.gold).clipShape(Circle())
                    }
                }
                Spacer()
            }.padding(.horizontal, 12).padding(.bottom, 6)
            sheet
        }
        .sheet(isPresented: $showChat) { ChatView(rideId: model.id, me: "driver") }
        .alert(isPresented: $confirmCancel) {
            Alert(title: Text("Annuler la course ?"), message: Text("Le passager sera prévenu et la course relancée."),
                  primaryButton: .destructive(Text("Annuler la course")) {
                      Task { await model.act("cancel", body: ["reason": "Annulation par le chauffeur"]) }
                  }, secondaryButton: .cancel(Text("Retour")))
        }
    }

    private var banner: some View {
        HStack(spacing: 12) {
            if let img = model.arrow {
                Image(uiImage: img).resizable().scaledToFit().frame(width: 44, height: 44)
            } else {
                Image(systemName: "arrow.up").font(.system(size: 30, weight: .bold)).foregroundColor(.white).frame(width: 44, height: 44)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(model.distance.isEmpty ? "—" : model.distance).font(.system(size: 26, weight: .bold)).foregroundColor(Theme.gold)
                Text(model.street.isEmpty ? target.s("address") : model.street).font(.system(size: 16, weight: .semibold))
                    .foregroundColor(.white).lineLimit(2)
            }
            Spacer()
            Button(action: quit) {
                Image(systemName: "xmark").font(.system(size: 14, weight: .bold)).foregroundColor(.white)
                    .frame(width: 34, height: 34).background(Color.white.opacity(0.14)).clipShape(Circle())
            }
        }
        .padding(12)
        .background(Color(red: 11 / 255, green: 13 / 255, blue: 18 / 255))
        .clipShape(RoundedRectangle(cornerRadius: 18))
        .padding(.horizontal, 10).padding(.top, 6)
    }

    private var sheet: some View {
        VStack(spacing: 10) {
            HStack {
                VStack(alignment: .leading, spacing: 2) {
                    Text(model.status == "in_progress" ? "Course en cours" : (model.status == "arrived" ? "Arrivé chez le passager" : "En route vers le passager"))
                        .font(.system(size: 18, weight: .bold)).foregroundColor(.white)
                    Text("\(model.ride.o("rider").s("name", "Passager")) · \(target.s("address"))")
                        .font(.system(size: 13)).foregroundColor(Theme.muted).lineLimit(1)
                }
                Spacer()
                Text(euro(model.ride.o("fare").d("driverEarnings"))).font(.system(size: 16, weight: .bold)).foregroundColor(Theme.gold)
            }
            if !model.error.isEmpty { Text(model.error).font(.system(size: 13)).foregroundColor(Theme.danger) }
            if model.status == "accepted" {
                Button { Task { await model.act("arrive") } } label: { Text("Je suis arrivé") }
                    .buttonStyle(GoldButtonStyle()).disabled(model.busy)
            } else if model.status == "arrived" {
                TextField("Code PIN du passager", text: $model.pin).keyboardType(.numberPad)
                    .padding(12).background(Color.white.opacity(0.1)).cornerRadius(12).foregroundColor(.white)
                Button { Task { await model.act("start", body: ["pin": model.pin]) } } label: { Text("Démarrer la course") }
                    .buttonStyle(GoldButtonStyle()).disabled(model.busy || model.pin.count < 4)
            } else {
                Button { Task { await model.act("complete") } } label: { Text("Terminer la course") }
                    .buttonStyle(GoldButtonStyle()).disabled(model.busy)
            }
            HStack(spacing: 10) {
                Button { showChat = true } label: { Label("Messages", systemImage: "message.fill") }
                    .buttonStyle(GoldButtonStyle(filled: false))
                if !model.ride.o("rider").s("phone").isEmpty {
                    Button {
                        let digits = model.ride.o("rider").s("phone").filter { "+0123456789".contains($0) }
                        if let url = URL(string: "tel://\(digits)") { UIApplication.shared.open(url) }
                    } label: { Label("Appeler", systemImage: "phone.fill") }
                        .buttonStyle(GoldButtonStyle(filled: false))
                }
                if model.status != "in_progress" {
                    Button { confirmCancel = true } label: { Text("Annuler") }
                        .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                }
            }
        }
        .padding(14)
        .frame(maxWidth: .infinity)
        .background(Color(red: 11 / 255, green: 13 / 255, blue: 18 / 255))
        .clipShape(RoundedRectangle(cornerRadius: 22))
    }
}

/// Vue transparente qui laisse passer les touchers vers la carte, sauf sur les commandes natives.
final class GuidancePassView: UIView {
    weak var content: UIView?
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let hit = super.hitTest(point, with: event)
        if hit === self || hit === content { return nil }
        return hit
    }
}

@MainActor
final class NativeGuidance {
    static let shared = NativeGuidance()

    private var model: GuidanceModel?
    private var passView: GuidancePassView?
    private var hosting: UIHostingController<GuidanceOverlayView>?
    private var active = false
    private var changing = false

    private var plugin: StrasDriveNavigationPlugin? { StrasDriveNavigationPlugin.shared }
    private var bridgeVC: UIViewController? { plugin?.bridge?.viewController }

    /// Lance le guidage de la course. `completion` reçoit un message d'erreur, ou nil si tout va bien.
    func begin(ride: JSON, completion: @escaping (String?) -> Void) {
        guard !active else { completion(nil); return }
        guard let plugin = plugin, bridgeVC != nil else { completion("Guidage indisponible sur cet appareil."); return }
        guard let here = NativeLocation.shared.last else { completion("Position GPS indisponible. Activez la localisation."); return }
        active = true
        StrasDriveNavigationPlugin.nativeControlled = false
        let model = GuidanceModel(ride: ride)
        self.model = model
        model.onStatusChange = { [weak self] _ in self?.restartForStatus() }
        model.onEnd = { [weak self] in self?.end() }
        StrasDriveNavigationPlugin.eventSink = { [weak model] name, data in
            Task { @MainActor in
                switch name {
                case "banner": model?.apply(banner: data)
                case "userMoved": model?.userMoved = true
                case "closed": NativeGuidance.shared.end()
                default: break
                }
            }
        }
        NativeHost.suspendForGuidance { [weak self] in
            guard let self = self else { return }
            plugin.performStop {
                self.launch(here: here.coordinate, completion: completion)
            }
        }
    }

    private func target(of ride: JSON) -> JSON { ride.s("status") == "in_progress" ? ride.o("dropoff") : ride.o("pickup") }

    private func launch(here: CLLocationCoordinate2D, completion: @escaping (String?) -> Void) {
        guard let plugin = plugin, let model = model, let window = bridgeVC?.view.window else {
            fail("Guidage indisponible.", completion); return
        }
        let t = target(of: model.ride)
        guard t.has("lat"), t.has("lng") else { fail("Adresse de la course introuvable.", completion); return }
        let status = model.status
        let focus = window.bounds.height - sheetHeight(status) - window.safeAreaInsets.bottom
        let bannerBottom = window.safeAreaInsets.top + 96
        let key = "\(model.id)-\(status == "in_progress" ? "d" : "p")"
        plugin.performStart(a: here.latitude, b: here.longitude, c: t.d("lat"), d: t.d("lng"), wantsEmbedded: true,
                            top: 0, bottom: 0, focus: focus, key: key,
                            resolve: { [weak self] in
            plugin.applyLayout(top: 0, bottom: 0, focus: focus, bannerBottom: bannerBottom, interactive: true, holes: []) {
                Task { @MainActor in
                    StrasDriveNavigationPlugin.nativeControlled = true
                    self?.showOverlay(window: window)
                    completion(nil)
                }
            }
        }, reject: { [weak self] message in
            Task { @MainActor in self?.fail("Guidage impossible : \(message)", completion) }
        })
    }

    private func fail(_ message: String, _ completion: @escaping (String?) -> Void) {
        active = false
        StrasDriveNavigationPlugin.nativeControlled = false
        StrasDriveNavigationPlugin.eventSink = nil
        model?.stopPolling()
        model = nil
        NativeHost.backToNative()
        completion(message)
    }

    private func showOverlay(window: UIWindow) {
        guard let model = model, let bridge = bridgeVC else { return }
        // La page web est masquée : seule la carte (derrière) et l'écran natif (devant) restent visibles.
        (plugin?.bridge?.webView)?.evaluateJavaScript("document.documentElement.style.visibility='hidden'", completionHandler: nil)
        let root = GuidanceOverlayView(model: model,
                                       recenter: { [weak self] in self?.plugin?.performRecenter {} },
                                       quit: { [weak self] in self?.end() })
        let host = UIHostingController(rootView: root)
        host.view.backgroundColor = .clear
        let pass = GuidancePassView(frame: window.bounds)
        pass.backgroundColor = .clear
        pass.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        bridge.addChild(host)
        host.view.frame = pass.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        pass.addSubview(host.view)
        pass.content = host.view
        window.addSubview(pass)
        host.didMove(toParent: bridge)
        hosting = host
        passView = pass
        model.startPolling()
    }

    /// La course passe à l'étape suivante (arrivé, démarrée) : nouvelle destination et nouveau volet.
    private func restartForStatus() {
        guard active, !changing, let plugin = plugin, let model = model,
              let window = bridgeVC?.view.window, let here = NativeLocation.shared.last else { return }
        let status = model.status
        let focus = window.bounds.height - sheetHeight(status) - window.safeAreaInsets.bottom
        let bannerBottom = window.safeAreaInsets.top + 96
        if status == "in_progress" {
            changing = true
            let t = target(of: model.ride)
            StrasDriveNavigationPlugin.nativeControlled = false
            plugin.performStop {
                guard t.has("lat") else { self.changing = false; return }
                plugin.performStart(a: here.coordinate.latitude, b: here.coordinate.longitude, c: t.d("lat"), d: t.d("lng"),
                                    wantsEmbedded: true, top: 0, bottom: 0, focus: focus, key: "\(model.id)-d",
                                    resolve: {
                    plugin.applyLayout(top: 0, bottom: 0, focus: focus, bannerBottom: bannerBottom, interactive: true, holes: []) {
                        Task { @MainActor in
                            StrasDriveNavigationPlugin.nativeControlled = true
                            (plugin.bridge?.webView)?.evaluateJavaScript("document.documentElement.style.visibility='hidden'", completionHandler: nil)
                            self.changing = false
                        }
                    }
                }, reject: { _ in Task { @MainActor in self.changing = false } })
            }
        } else {
            plugin.applyLayout(top: 0, bottom: 0, focus: focus, bannerBottom: bannerBottom, interactive: true, holes: []) {}
        }
    }

    /// Ferme le guidage et revient à l'interface native.
    func end() {
        guard active else { return }
        active = false
        model?.stopPolling()
        model = nil
        if let host = hosting {
            host.willMove(toParent: nil)
            host.view.removeFromSuperview()
            host.removeFromParent()
        }
        passView?.removeFromSuperview()
        hosting = nil
        passView = nil
        StrasDriveNavigationPlugin.eventSink = nil
        StrasDriveNavigationPlugin.nativeControlled = false
        (plugin?.bridge?.webView)?.evaluateJavaScript("document.documentElement.style.visibility='visible'", completionHandler: nil)
        plugin?.performStop {
            Task { @MainActor in NativeHost.backToNative() }
        }
    }
}
