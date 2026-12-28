
import SwiftUI
import Combine
import WebKit
import UIKit
import Capacitor
import CoreLocation
import SafariServices

// Guidage GPS piloté par l'interface native.
// La carte Mapbox (caméra, flèche, bannière) reste celle du plugin existant, posée derrière la fenêtre.
// L'écran natif ci-dessous remplace la page web : bannière de manœuvre, volet de la course, boutons.

/// La carte du guidage descend sous le volet (hors écran) : le bas du SDK (bloc bleu) n'est plus visible.
private let mapOverscan: CGFloat = -160

private func sheetHeight(_ status: String) -> CGFloat {
    switch status {
    case "arrived": return 250
    case "in_progress": return 190
    default: return 200
    }
}

@MainActor
final class GuidanceModel: ObservableObject {
    @Published var ride: JSON
    @Published var street = ""
    @Published var distance = ""
    @Published var arrow: UIImage?
    @Published var userMoved = false
    var onAttention: (() -> Void)?
    @Published var busy = false
    @Published var error = ""
    @Published var pin = ""
    /// Temps / distance restants donnés par le SDK de navigation (événement « progress »).
    @Published var remainingSeconds: Double = 0
    @Published var remainingMeters: Double = 0
    /// Emplacement libre sous le bouton du son de la navigation (coordonnées écran), donné par le plugin.
    @Published var slot: CGRect = .zero
    /// Limitation de vitesse de la route (0 : inconnue ou sans limite) et vitesse actuelle, en km/h.
    @Published var speedLimit = 0
    @Published var tooFast = false
    /// Voies du prochain carrefour, de gauche à droite (vide : inconnues ou encore loin).
    @Published var lanes: [RoadLane] = []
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
        let before = status, aim = rideTarget(ride), asked = ride.o("stopRequest").s("id")
        ride = next
        // Le client demande un arrêt : un son, la demande s'affiche dans le volet.
        if !next.o("stopRequest").s("id").isEmpty, next.o("stopRequest").s("id") != asked { NativeSound.play("message"); onAttention?() }
        await MainActor.run { CallCenter.shared.inspect(next, me: "driver") }
        if next.s("status") != before {
            AppLog.log("guidage : statut \(before) → \(next.s("status"))")
            onStatusChange?(next.s("status"))
        } else if next.s("status") == "in_progress" {
            // Arrêt ajouté ou quitté : la navigation part vers le nouveau point.
            let now = rideTarget(next)
            if now.d("lat") != aim.d("lat") || now.d("lng") != aim.d("lng") { onStatusChange?("in_progress") }
        }
    }

    func act(_ action: String, body: JSON = [:]) async {
        AppLog.log("guidage : action \(action) (course \(id), statut \(status))")
        busy = true; error = ""
        defer { busy = false }
        do {
            _ = try await NativeAPI.shared.call("POST", "/rides/\(id)/\(action)", body: body)
            if action == "complete" { ReviewPrompt.noteCompletedRide() }
            if action == "start" { pin = "" }
            await refresh()
            if action == "complete" || action == "cancel" || action == "cancel_no_show" { onEnd?() }
        } catch {
            self.error = error.localizedDescription
            AppLog.log("guidage : action \(action) refusée : \(error.localizedDescription)", level: "error")
            // Action refusée : la course a sans doute déjà changé d'état côté serveur → on se recale dessus.
            await refresh()
        }
    }

    func apply(slot data: [String: Any]) {
        func n(_ k: String) -> CGFloat { CGFloat((data[k] as? NSNumber)?.doubleValue ?? 0) }
        let r = CGRect(x: n("x"), y: n("y"), width: n("w"), height: n("h"))
        if r.width > 10 { slot = r }
    }

    func apply(progress data: [String: Any]) {
        if let s = (data["durationRemaining"] as? NSNumber)?.doubleValue { remainingSeconds = max(0, s) }
        if let m = (data["distanceRemaining"] as? NSNumber)?.doubleValue { remainingMeters = max(0, m) }
        speedLimit = Int(((data["limit"] as? NSNumber)?.doubleValue ?? 0).rounded())
        // 3 km/h de marge : la vitesse du GPS varie un peu.
        tooFast = speedLimit > 0 && ((data["speed"] as? NSNumber)?.doubleValue ?? 0) > Double(speedLimit) + 3
        let next = RoadLane.list(data["lanes"] as? [[String: Any]] ?? [])
        if next != lanes { withAnimation(.easeOut(duration: 0.25)) { lanes = next } }
    }

    func apply(banner data: [String: Any]) {
        street = frenchInstruction((data["street"] as? String) ?? "")
        distance = (data["distance"] as? String) ?? ""
        if let s = data["arrow"] as? String, let comma = s.firstIndex(of: ","),
           let raw = Data(base64Encoded: String(s[s.index(after: comma)...])), let img = UIImage(data: raw) {
            arrow = img
        }
    }
}

private struct SheetTopKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { let n = nextValue(); if n > 0 { value = n } }
}

private struct OverlayRectsKey: PreferenceKey {
    static var defaultValue: [CGRect] = []
    static func reduce(value: inout [CGRect], nextValue: () -> [CGRect]) { value += nextValue() }
}

private extension View {
    /// Signale la zone occupée par ce bloc, en coordonnées écran (= celles de la page web qui couvre l'écran).
    func reportsOverlayRect() -> some View {
        background(GeometryReader { g in
            Color.clear.preference(key: OverlayRectsKey.self, value: [g.frame(in: .global)])
        })
    }
}

/// Coins arrondis seulement en haut (le volet touche le bas du téléphone).
private struct TopRounded: Shape {
    var radius: CGFloat
    func path(in rect: CGRect) -> Path {
        Path(UIBezierPath(roundedRect: rect, byRoundingCorners: [.topLeft, .topRight],
                          cornerRadii: CGSize(width: radius, height: radius)).cgPath)
    }
}

/// Coins arrondis seulement en bas (bandeau collé en haut du téléphone).
/// Le module GPS répond parfois en anglais, et ses phrases d'arrivée sont trop longues pour le bandeau.
func frenchInstruction(_ text: String) -> String {
    let t = text.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    let arrival = t.contains("destination") && (t.hasPrefix("your destination") || t.hasPrefix("you ") || t.hasPrefix("votre destination") || t.hasPrefix("vous "))
    guard arrival || t.hasPrefix("you have arrived") || t.hasPrefix("you will arrive") else { return text }
    if t.contains("left") || t.contains("gauche") { return "Destination à gauche" }
    if t.contains("right") || t.contains("droite") { return "Destination à droite" }
    return t.contains("will") || t.contains("arriverez") ? "Arrivée à destination" : "Vous êtes arrivé"
}

/// Limitation de vitesse : languette noire collée au bord gauche ; l'écriture passe au rouge des panneaux quand on roule trop vite.
private struct SpeedLimitTab: View {
    let limit: Int
    let tooFast: Bool
    var body: some View {
        let shape = RightRounded(radius: 26), red = GuidanceOverlayView.rgb(0xE8112D)
        VStack(spacing: -1) {
            Text("\(limit)").font(.system(size: 24, weight: .heavy)).foregroundColor(tooFast ? red : .white).monospacedDigit()
            Text("km/h").font(.system(size: 12, weight: .bold)).foregroundColor(tooFast ? red : GuidanceOverlayView.rgb(0xA4A9B4))
        }
        .padding(.leading, 9).padding(.trailing, 14).frame(minWidth: 62, minHeight: 52)
        .background(shape.fill(Color.black))
        .overlay(shape.stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1.5))
        .offset(x: -1.5)
        .animation(.easeInOut(duration: 0.25), value: tooFast)
        .accessibilityElement(children: .ignore).accessibilityLabel("Limitation \(limit) kilomètres heure\(tooFast ? ", vous roulez trop vite" : "")")
    }
}

/// Une voie de la chaussée : les directions permises, et celle à suivre si c'est une bonne voie.
struct RoadLane: Equatable {
    let ways: [String]
    let on: Bool
    let go: String

    static func list(_ raw: [[String: Any]]) -> [RoadLane] {
        let all = raw.map { d -> RoadLane in
            let ways = d["ways"] as? [String] ?? []
            return RoadLane(ways: ways.isEmpty ? ["straight"] : ways, on: d["on"] as? Bool ?? false, go: d["go"] as? String ?? "")
        }
        // Une seule voie, ou aucune conseillée : rien à choisir.
        return all.count > 1 && all.contains(where: { $0.on }) ? all : []
    }
}

/// Flèche d'une voie, dessinée dans une case de 24 × 30.
private struct LaneArrow: Shape {
    let way: String
    /// Voie à plusieurs directions : le virage part plus bas et plus loin, pour ne pas toucher la flèche tout droit.
    var shared = false

    func path(in rect: CGRect) -> Path {
        let left = way.contains("left")
        func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
            CGPoint(x: rect.minX + (left ? 24 - x : x) * rect.width / 24, y: rect.minY + y * rect.height / 30)
        }
        var path = Path()
        func head(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint) { path.move(to: a); path.addLine(to: b); path.addLine(to: c) }
        switch way {
        case "right" where shared, "left" where shared:
            path.move(to: p(12, 28)); path.addLine(to: p(12, 24)); path.addQuadCurve(to: p(17, 19), control: p(12, 19)); path.addLine(to: p(24, 19))
            head(p(20, 14), p(25, 19), p(20, 24))
        case "slight right" where shared, "slight left" where shared:
            path.move(to: p(12, 28)); path.addLine(to: p(12, 24)); path.addQuadCurve(to: p(14, 20), control: p(12, 22)); path.addLine(to: p(22, 12.5))
            head(p(16, 12), p(23, 12), p(23, 19))
        case "right", "left":
            path.move(to: p(12, 28)); path.addLine(to: p(12, 17)); path.addQuadCurve(to: p(17, 12), control: p(12, 12)); path.addLine(to: p(21, 12))
            head(p(16.5, 6.5), p(22, 12), p(16.5, 17.5))
        case "slight right", "slight left":
            path.move(to: p(12, 28)); path.addLine(to: p(12, 18)); path.addQuadCurve(to: p(14, 13), control: p(12, 15)); path.addLine(to: p(20, 7))
            head(p(13, 6), p(21, 6), p(21, 14))
        case "sharp right", "sharp left":
            path.move(to: p(12, 28)); path.addLine(to: p(12, 11)); path.addQuadCurve(to: p(15, 10), control: p(12, 7)); path.addLine(to: p(20.5, 16))
            head(p(21, 9), p(21, 16.5), p(13.5, 16.5))
        case "uturn":
            path.move(to: p(17, 28)); path.addLine(to: p(17, 11)); path.addCurve(to: p(7, 11), control1: p(17, 4.5), control2: p(7, 4.5)); path.addLine(to: p(7, 18))
            head(p(2, 13.5), p(7, 18.5), p(12, 13.5))
        default:
            path.move(to: p(12, 28)); path.addLine(to: p(12, 4.5))
            head(p(6, 10), p(12, 4), p(18, 10))
        }
        return path
    }
}

/// Voies à prendre : en blanc, la bonne direction ; en gris, les autres.
private struct LaneRow: View {
    let lanes: [RoadLane]

    var body: some View {
        HStack(spacing: lanes.count > 5 ? 12 : 26) {
            ForEach(Array(lanes.enumerated()), id: \.offset) { _, lane in
                let go = !lane.on ? "" : lane.go.isEmpty ? (lane.ways.first ?? "") : lane.go
                ZStack {
                    ForEach(lane.ways.filter { $0 != go }, id: \.self) { arrow($0, on: false, shared: lane.ways.count > 1) }
                    if !go.isEmpty { arrow(go, on: true, shared: lane.ways.count > 1) }
                }
                // Une flèche seule est recentrée dans sa case.
                .offset(x: shift(lane))
            }
        }
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
    }

    private func shift(_ lane: RoadLane) -> CGFloat {
        guard lane.ways.count == 1, let way = lane.ways.first else { return 0 }
        if way.contains("right") { return -5 }
        return way.contains("left") ? 5 : 0
    }

    private func arrow(_ way: String, on: Bool, shared: Bool) -> some View {
        LaneArrow(way: way, shared: shared).stroke(on ? Color.white : GuidanceOverlayView.rgb(0x5C5F66), style: StrokeStyle(lineWidth: on ? 4.2 : 3.6, lineCap: .butt, lineJoin: .miter))
            .frame(width: 29, height: 36)
    }

    private var label: String {
        "Voies à prendre, en partant de la gauche : " + lanes.indices.filter { lanes[$0].on }.map { String($0 + 1) }.joined(separator: ", ") + " sur \(lanes.count)"
    }
}

private struct RightRounded: Shape {
    var radius: CGFloat
    func path(in rect: CGRect) -> Path {
        Path(UIBezierPath(roundedRect: rect, byRoundingCorners: [.topRight, .bottomRight], cornerRadii: CGSize(width: radius, height: radius)).cgPath)
    }
}

private struct BottomRounded: Shape {
    var radius: CGFloat
    func path(in rect: CGRect) -> Path {
        Path(UIBezierPath(roundedRect: rect, byRoundingCorners: [.bottomLeft, .bottomRight],
                          cornerRadii: CGSize(width: radius, height: radius)).cgPath)
    }
}

/// Appui visible tout de suite, sans aucune animation : un bouton ne traîne jamais derrière le volet.
private struct StillButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label.opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(Rectangle())
            .transaction { $0.animation = nil }
            .tapSound(configuration.isPressed)
    }
}

struct GuidanceOverlayView: View {
    @ObservedObject var model: GuidanceModel
    var bottomInset: CGFloat = 0
    var topInset: CGFloat = 0
    let recenter: () -> Void
    let quit: () -> Void
    @State private var showChat = false
    @State private var confirmCancel = false
    @State private var detailsOpen = false
    @State private var pinOpen = false
    @State private var profileOpen = false
    @State private var soundIcon: UIImage?
    @State private var safetyOpen = false
    @State private var waybillOpen = false
    @State private var confirmNoShow = false
    @State private var confirmFinish = false
    @State private var missingApp: String?
    @AppStorage(NavApp.key) private var navApp = ""
    @State private var shareText: String?
    @State private var reporting = false
    @State private var now = Date()
    private let clock = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    // Couleurs du volet du site (drv-b).
    static func rgb(_ hex: UInt32, _ alpha: Double = 1) -> Color {
        Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255, opacity: alpha)
    }
    // Noir et blanc ; le vert (départ, espèces), le bleu (carte) et le rouge (dépôt, annuler) sont les seules couleurs.
    private let sheetBg = GuidanceOverlayView.rgb(0x000000)
    private let priceColor = GuidanceOverlayView.rgb(0xFFFFFF)
    private let mainBg = GuidanceOverlayView.rgb(0xFFFFFF), mainText = GuidanceOverlayView.rgb(0x000000)
    private let surface = GuidanceOverlayView.rgb(0x1A1A1D), line = GuidanceOverlayView.rgb(0x2F2F33)
    private let plain = GuidanceOverlayView.rgb(0xFFFFFF), payGreen = GuidanceOverlayView.rgb(0x3FBF87), cancelRed = GuidanceOverlayView.rgb(0xFF5C5C)
    private let soft = GuidanceOverlayView.rgb(0xA4A9B4)

    private var target: JSON { rideTarget(model.ride) }
    private var cash: Bool { model.ride.o("payment").s("method") == "cash" }

    /// Carte déplacée au doigt : tout s'écarte sauf la consigne, et « Recentrer » apparaît en bas.
    private var free: Bool { model.userMoved }
    private let aside = Animation.easeInOut(duration: 0.28)

    private var recenterPill: some View {
        Button(action: { model.userMoved = false; recenter() }) {
            HStack(spacing: 9) {
                Image(systemName: "location.north.fill").font(.system(size: 20, weight: .semibold))
                Text("Recentrer").font(.system(size: 17, weight: .medium))
            }
            .foregroundColor(.black)
            .padding(.horizontal, 20).frame(height: 54)
            .background(Color.white).clipShape(Capsule())
            .shadow(color: Color.black.opacity(0.3), radius: 8, y: 3)
        }
        .accessibilityLabel("Recentrer la carte")
        .reportsOverlayRect()
        .padding(.bottom, 66)
    }

    var body: some View {
        ZStack(alignment: .bottom) {
        VStack(spacing: 0) {
            banner.reportsOverlayRect()
            // Son : en haut à droite, sous le bandeau. Il ne bouge plus avec le volet
            // (le bouton du son du module de navigation est masqué et piloté par celui-ci).
            HStack {
                Button(action: toggleSound) {
                    Group {
                        if let icon = soundIcon {
                            Image(uiImage: icon.withRenderingMode(.alwaysTemplate)).resizable().scaledToFit()
                                .frame(width: roundSize * 0.44, height: roundSize * 0.44)
                        } else {
                            Image(systemName: "speaker.wave.2.fill").font(.system(size: roundSize * 0.38, weight: .semibold))
                        }
                    }
                    .foregroundColor(.white)
                    .frame(width: roundSize, height: roundSize)
                    .background(GuidanceOverlayView.rgb(0x000000)).clipShape(Circle())
                    .overlay(Circle().stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1.5))
                }
                .accessibilityLabel("Son du guidage")
                .reportsOverlayRect()
            }
            .frame(maxWidth: .infinity, alignment: .trailing).padding(.trailing, 12).padding(.top, 14)
            .offset(x: free ? 120 : 0).animation(aside, value: free)
            Spacer(minLength: 0)
            // Juste au-dessus du volet : la limitation à gauche, l'application GPS à droite.
            HStack(alignment: .bottom) {
                if model.speedLimit > 0 { SpeedLimitTab(limit: model.speedLimit, tooFast: model.tooFast).allowsHitTesting(false).offset(x: free ? -140 : 0).animation(aside, value: free) }
                Spacer(minLength: 0)
                // L'application GPS choisie dans Préférences, de l'acceptation à la fin de la course.
                if let app = NavApp(rawValue: navApp) {
                    Button { app.open(target) { missingApp = app.title } } label: { NavAppIcon(app: app) }
                        .accessibilityLabel("Ouvrir le trajet dans \(app.title)")
                        .reportsOverlayRect()
                        .padding(.trailing, 14)
                        .offset(x: free ? 120 : 0).animation(aside, value: free)
                        .alert("\(missingApp ?? "") ne s’ouvre pas", isPresented: Binding(get: { missingApp != nil }, set: { if !$0 { missingApp = nil } })) {
                            Button("Compris", role: .cancel) {}
                        } message: { Text("Vérifiez que l’application est installée sur ce téléphone, ou choisissez-en une autre dans Préférences de course.") }
                }
            }
            .padding(.bottom, 8)
            sheet.reportsOverlayRect()
                .background(GeometryReader { g in
                    Color.clear.preference(key: SheetTopKey.self, value: g.frame(in: .global).minY)
                })
                .offset(y: free ? UIScreen.main.bounds.height * 0.9 : 0).animation(aside, value: free)
        }
        if free { recenterPill.transition(.opacity) }
        }
        .animation(aside, value: free)
        // Volet écarté : la carte se déplace aussi au doigt là où il était.
        .onChange(of: free) { on in if on { NavPassThrough.rect.size.height = UIScreen.main.bounds.height } }
        .buttonStyle(StillButtonStyle())
        .ignoresSafeArea()
        .onPreferenceChange(OverlayRectsKey.self) { rects in NativeGuidance.setOverlayHoles(rects) }
        // Le volet change de hauteur (détails ouverts, attente…) : le bouton du son et la caméra suivent.
        .onPreferenceChange(SheetTopKey.self) { top in NativeGuidance.shared.sheetMoved(top: top) }
        .onReceive(clock) { now = $0; syncSoundIcon() }
        .sheet(isPresented: $showChat) { ChatView(rideId: model.id, me: "driver") }
        .sheet(isPresented: $pinOpen) { pinSheet }
        .sheet(isPresented: $profileOpen) { profileSheet }
        .sheet(isPresented: $safetyOpen) { safetySheet }
        .background(Color.clear.sheet(isPresented: $waybillOpen) { WaybillView() })
        .sheet(isPresented: $confirmFinish) { finishSheet }
        .alert(isPresented: $confirmCancel) {
            Alert(title: Text("Annuler cette course ?"), message: Text("Le passager sera prévenu et la course relancée."),
                  primaryButton: .destructive(Text("Annuler la course")) {
                      Task { await model.act("cancel", body: ["reason": "Annulation par le chauffeur"]) }
                  }, secondaryButton: .cancel(Text("Retour")))
        }
    }

    // MARK: Bandeau de manœuvre (en haut)

    private var sdkSound: UIButton? { NavPassThrough.soundView as? UIButton }

    private func syncSoundIcon() {
        if let b = sdkSound {
            b.alpha = 0  // le bouton du module reste caché : c'est le nôtre qu'on voit
            if let img = b.currentImage, img !== soundIcon { soundIcon = img }
        }
    }

    private func toggleSound() {
        sdkSound?.sendActions(for: .touchUpInside)
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 200_000_000)
            syncSoundIcon()
        }
    }

    /// Même taille que le bouton du son de la navigation.
    private var roundSize: CGFloat { model.slot.width > 10 ? model.slot.width : 49 }

    private var rider: JSON { model.ride.o("rider") }
    private var riderName: String { rider.s("name", "Passager") }
    private var initial: String { String(riderName.trimmingCharacters(in: .whitespaces).prefix(1)).uppercased() }

    private var banner: some View {
        VStack(spacing: 0) {
            instructionRow
            if !model.lanes.isEmpty {
                Rectangle().fill(GuidanceOverlayView.rgb(0x26262A)).frame(height: 1).padding(.vertical, 12)
                LaneRow(lanes: model.lanes)
            }
        }
        .padding(.horizontal, 16).padding(.top, topInset + 10).padding(.bottom, 14)
        .frame(maxWidth: .infinity)
        .background(sheetBg)
        .clipShape(BottomRounded(radius: 26))
    }

    private var instructionRow: some View {
        HStack(spacing: 12) {
            if let img = model.arrow {
                Image(uiImage: img).resizable().scaledToFit().frame(width: 40, height: 40)
            } else {
                Image(systemName: "location.north.fill").font(.system(size: 26, weight: .bold)).foregroundColor(.white).frame(width: 40, height: 40)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(model.street.isEmpty ? stage : model.street).font(.system(size: 20, weight: .heavy)).foregroundColor(.white)
                    .lineLimit(2).minimumScaleFactor(0.75).fixedSize(horizontal: false, vertical: true)
                if !model.distance.isEmpty {
                    Text(model.distance).font(.system(size: 17, weight: .heavy)).foregroundColor(priceColor)
                }
            }
            Spacer(minLength: 6)
            Button { showChat = true } label: {
                Image(systemName: "message").font(.system(size: 19, weight: .semibold)).foregroundColor(.white)
                    .frame(width: 46, height: 46).background(GuidanceOverlayView.rgb(0x1A1A1D)).clipShape(Circle())
                    .overlay(Circle().stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1.5))
            }.accessibilityLabel("Chat avec le passager")
            Button { profileOpen = true } label: { avatar(size: 46) }
                .accessibilityLabel("Informations du passager")
        }
    }

    /// Photo de profil du passager (ou son initiale), cerclée de doré.
    private func avatar(size: CGFloat) -> some View {
        ZStack {
            Circle().fill(GuidanceOverlayView.rgb(0x1A1A1D))
            Text(initial.isEmpty ? "?" : initial).font(.system(size: size * 0.42, weight: .bold)).foregroundColor(.white)
            if let url = URL(string: rider.s("avatar")), !rider.s("avatar").isEmpty {
                AsyncImage(url: url) { phase in
                    if let image = phase.image { image.resizable().scaledToFill() } else { Color.clear }
                }
            }
        }
        .frame(width: size, height: size).clipShape(Circle())
        .overlay(Circle().stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1.5))
    }

    private var profileSheet: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(spacing: 16) {
                    HStack {
                        Text("Informations du passager").font(.system(size: 18, weight: .bold)).foregroundColor(.white)
                        Spacer()
                        CloseX { profileOpen = false }
                    }
                    avatar(size: 92).padding(.top, 6)
                    Text(riderName).font(.system(size: 22, weight: .bold)).foregroundColor(.white)
                    Text("★ \(String(format: "%.2f", rider.d("rating", 5)).replacingOccurrences(of: ".", with: ","))\(rider.i("ratingCount") == 0 ? " · Nouveau" : "")")
                        .font(.system(size: 16, weight: .semibold)).foregroundColor(priceColor)
                    VStack(alignment: .leading, spacing: 14) {
                        if !rider.s("phone").trimmingCharacters(in: .whitespaces).isEmpty {
                            infoRow("Téléphone", rider.s("phone"))
                            Button {
                                let digits = rider.s("phone").filter { "+0123456789".contains($0) }
                                if let url = URL(string: "tel://\(digits)") { UIApplication.shared.open(url) }
                            } label: { Label("Appeler", systemImage: "phone.fill") }
                                .buttonStyle(GoldButtonStyle(filled: false))
                        }
                        infoRow("Prise en charge", model.ride.o("pickup").s("address", "Non renseignée"))
                        ForEach(Array(model.ride.a("stops").enumerated()), id: \.offset) { _, stop in infoRow("Arrêt", stop.s("address")) }
                        infoRow("Destination", model.ride.o("dropoff").s("address", "Non renseignée"))
                    }
                    .padding(16).frame(maxWidth: .infinity, alignment: .leading)
                    .background(sheetBg).clipShape(RoundedRectangle(cornerRadius: 18))
                }
                .padding(20)
            }
        }
    }

    private func infoRow(_ title: String, _ value: String) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(title).font(.system(size: 13)).foregroundColor(soft)
            Text(value).font(.system(size: 16)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true)
        }
    }

    // MARK: Volet du bas (comme sur le site)

    private var stage: String {
        switch model.status {
        case "arrived": return "Arrivé chez le passager"
        case "in_progress": return stopHere(model.ride) != nil ? "À l’arrêt" : stopNext(model.ride) != nil ? "Vers l’arrêt" : "Course en cours"
        default: return "En route vers le passager"
        }
    }

    private func durationText(_ s: Double) -> String {
        let sec = Int(s.rounded())
        if sec < 60 { return "\(max(sec, 1)) sec" }
        let m = Int((s / 60).rounded())
        if m < 60 { return "\(m) min" }
        return "\(m / 60) h \(String(format: "%02d", m % 60))"
    }

    private func arrivalClock(_ s: Double) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR")
        f.timeZone = TimeZone(identifier: "Europe/Paris")
        f.dateFormat = "HH:mm"
        return f.string(from: now.addingTimeInterval(s))
    }

    /// Carré à droite des adresses, dans le volet ouvert.
    private func sideTile(_ icon: String, _ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            VStack(spacing: 4) {
                Image(systemName: icon).font(.system(size: 20, weight: .semibold))
                Text(title).font(.system(size: 11, weight: .bold)).multilineTextAlignment(.center)
            }
            .foregroundColor(plain).frame(width: 76).frame(minHeight: 58).padding(.vertical, 5)
            .background(surface).clipShape(RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(line, lineWidth: 1))
        }
    }

    private var sheet: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 10) {
                VStack(alignment: .leading, spacing: 2) {
                    if model.status != "arrived" && stopHere(model.ride) == nil && model.remainingSeconds > 0 {
                        Text(durationText(model.remainingSeconds)).font(.system(size: 30, weight: .heavy)).foregroundColor(.white)
                            .monospacedDigit().lineLimit(1)
                        Text("\(kmLabel(model.remainingMeters)) · \(arrivalClock(model.remainingSeconds))")
                            .font(.system(size: 15)).foregroundColor(soft).monospacedDigit()
                    } else {
                        Text(stage).font(.system(size: 17, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.8)
                    }
                }
                Spacer(minLength: 6)
                Text(euro(model.ride.o("fare").d("driverEarnings"))).font(.system(size: 24, weight: .heavy)).foregroundColor(priceColor)
                    .monospacedDigit().lineLimit(1).minimumScaleFactor(0.7)
                Image(systemName: cash ? "banknote" : "creditcard").font(.system(size: 20, weight: .semibold)).foregroundColor(Theme.payment(cash: cash))
                    .accessibilityLabel(cash ? "Paiement en espèces" : "Paiement par carte")
                // Sans animation : le volet et tous ses boutons bougent ensemble. Le style par défaut animait
                // l'appui, et le rond de la flèche glissait encore après le volet.
                Button { detailsOpen.toggle() } label: {
                    Image(systemName: "chevron.up").font(.system(size: 15, weight: .semibold)).foregroundColor(plain)
                        .rotationEffect(.degrees(detailsOpen ? 180 : 0))
                        .frame(width: 42, height: 42).background(surface).clipShape(Circle())
                        .overlay(Circle().stroke(line, lineWidth: 1))
                }
                .buttonStyle(StillButtonStyle())
                .accessibilityLabel(detailsOpen ? "Masquer les détails" : "Afficher les détails")
            }

            // Adresses cachées : elles n'apparaissent qu'en ouvrant le volet (flèche), avec la feuille de route et Sécurité.
            if detailsOpen {
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 10) {
                        addressLine(icon: "circle.fill", tint: payGreen, title: "Prise en charge",
                                    value: model.ride.o("pickup").s("address", "Non renseignée"))
                        ForEach(Array(model.ride.a("stops").enumerated()), id: \.offset) { _, stop in
                            addressLine(icon: stop.has("leftAt") ? "checkmark" : "mappin", tint: .white, title: "Arrêt", value: stop.s("address"))
                        }
                        addressLine(icon: "flag.fill", tint: cancelRed, title: "Dépôt",
                                    value: model.ride.o("dropoff").s("address", "Non renseignée"))
                    }
                    Spacer(minLength: 0)
                    VStack(spacing: 8) {
                        sideTile("doc.text", "Feuille\nde route") { waybillOpen = true }.accessibilityLabel("Feuille de route")
                        sideTile("checkmark.shield", "Sécurité") { safetyOpen = true }.accessibilityLabel("Sécurité et assistance")
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .padding(.top, 4)
            }

            if model.status == "arrived" {
                waitingBars
                if waitElapsed >= 420 {
                    Button { confirmNoShow = true } label: {
                        Text("Annuler et recevoir la compensation").font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                            .lineLimit(1).minimumScaleFactor(0.8)
                            .frame(maxWidth: .infinity).frame(height: 50)
                            .background(GuidanceOverlayView.rgb(0x1A1A1D)).clipShape(RoundedRectangle(cornerRadius: 16))
                            .overlay(RoundedRectangle(cornerRadius: 16).stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1.5))
                    }.disabled(model.busy)
                }
            }

            if let stop = stopHere(model.ride) { stopWait(stop) }
            if model.ride.has("stopRequest") { stopRequest(model.ride.o("stopRequest")) }

            ErrorText(message: model.error)

            HStack(spacing: 10) {
                mainAction
                // Un arrêt reste à faire : terminer plus tôt reste possible, en petit.
                if model.status == "in_progress", stopHere(model.ride) != nil || stopNext(model.ride) != nil {
                    Button { confirmFinish = true } label: {
                        Image(systemName: "flag.checkered").font(.system(size: 18, weight: .bold)).foregroundColor(plain)
                            .frame(width: 54, height: 54).background(surface).clipShape(Circle()).overlay(Circle().stroke(line, lineWidth: 1))
                    }.disabled(model.busy).accessibilityLabel("Terminer la course")
                }
                // Pause et annulation : seulement avant que le client soit à bord.
                if model.status != "in_progress" {
                    RidePauseControl(rideId: model.id)
                    Button { confirmCancel = true } label: {
                        Image(systemName: "xmark").font(.system(size: 18, weight: .bold)).foregroundColor(cancelRed)
                            .frame(width: 54, height: 54).background(surface).clipShape(Circle())
                            .overlay(Circle().stroke(line, lineWidth: 1))
                    }.disabled(model.busy).accessibilityLabel("Annuler la course")
                }
            }
        }
        .padding(.horizontal, 16).padding(.top, 16).padding(.bottom, 12 + bottomInset)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(sheetBg)
        .clipShape(TopRounded(radius: 26))
        .overlay(TopRounded(radius: 26).stroke(Color.white.opacity(0.06), lineWidth: 1))
        .background(Color.clear.alert(isPresented: $confirmNoShow) {
            Alert(title: Text("Le passager ne s'est pas présenté ?"),
                  message: Text("La course sera annulée et la compensation prévue vous sera attribuée."),
                  primaryButton: .destructive(Text("Annuler et recevoir la compensation")) {
                      Task { await model.act("cancel_no_show", body: ["reason": "rider_no_show"]) }
                  }, secondaryButton: .cancel(Text("Retour")))
        })
    }

    private func addressLine(icon: String, tint: Color, title: String, value: String) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: icon).font(.system(size: icon == "circle.fill" ? 10 : 14)).foregroundColor(tint)
                .frame(width: 16).padding(.top, icon == "circle.fill" ? 5 : 2)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.system(size: 12)).foregroundColor(soft)
                Text(value).font(.system(size: 15)).foregroundColor(.white).fixedSize(horizontal: false, vertical: true)
            }
        }
    }

    // MARK: Sécurité et assistance (comme sur le site), affichée en entier et défilable

    private var safetySheet: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 0) {
                HStack {
                    Text("Sécurité et assistance").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                    Spacer()
                    CloseX { safetyOpen = false }
                }
                .padding(20)
                Divider().background(Color.white.opacity(0.1))
                ScrollView {
                    VStack(alignment: .leading, spacing: 14) {
                        (Text("Mode discret. ").bold() + Text("StrasDrive n’avertit pas le passager lorsque vous utilisez ces raccourcis d’urgence."))
                            .font(.system(size: 15)).foregroundColor(soft)
                        Text("En cas de danger immédiat, appelez les secours. StrasDrive ne contacte pas les secours à votre place.")
                            .font(.system(size: 15)).foregroundColor(soft)
                        dangerButton("Appeler la police ou la gendarmerie au 17", url: "tel://17")
                        dangerButton("Appeler le 112", url: "tel://112")
                        plainButton("Contacter le 114 par SMS", icon: nil) { open("sms:114") }
                        Text("Le 114 est accessible par SMS si vous ne pouvez pas parler.").font(.system(size: 13)).foregroundColor(soft)
                        plainButton("Partager le résumé du trajet", icon: "square.and.arrow.up") { shareText = rideSummary }
                        Text("Vous choisissez le destinataire. Le résumé contient les adresses et le véhicule, sans code PIN ni lien de suivi public.")
                            .font(.system(size: 13)).foregroundColor(soft)
                        Button("Signaler un problème de sécurité") { reporting = true }
                            .font(.system(size: 16, weight: .semibold)).foregroundColor(soft).frame(maxWidth: .infinity).padding(.top, 6)
                        Button("Contacter l’assistance pour cette course") { reporting = true }
                            .font(.system(size: 16, weight: .semibold)).foregroundColor(soft).frame(maxWidth: .infinity).padding(.bottom, 20)
                    }
                    .padding(20)
                }
            }
        }
        .sheet(isPresented: Binding(get: { shareText != nil }, set: { if !$0 { shareText = nil } })) {
            ShareSheet(items: [shareText ?? ""])
        }
        .sheet(isPresented: $reporting) { WebConversationView(thread: nil, onSent: { _ in }) }
    }

    private var rideSummary: String {
        let r = model.ride
        return ["Mon trajet StrasDrive", "Référence : \(r.s("id"))",
                "Départ : \(r.o("pickup").s("address", "Non renseigné"))",
                "Destination : \(r.o("dropoff").s("address", "Non renseignée"))",
                "Résumé partagé à cet instant, sans suivi en direct."].joined(separator: "\n")
    }

    private func open(_ s: String) { if let url = URL(string: s) { UIApplication.shared.open(url) } }

    private func dangerButton(_ title: String, url: String) -> some View {
        Button { open(url) } label: {
            Text(title).font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                .lineLimit(1).minimumScaleFactor(0.75)
                .frame(maxWidth: .infinity).frame(height: 54)
                .background(GuidanceOverlayView.rgb(0xC93A3A)).clipShape(Capsule())
        }
    }

    private func plainButton(_ title: String, icon: String?, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if let icon = icon { Image(systemName: icon) }
                Text(title).lineLimit(1).minimumScaleFactor(0.8)
            }
            .font(.system(size: 16, weight: .bold)).foregroundColor(.white)
            .frame(maxWidth: .infinity).frame(height: 54)
            .background(GuidanceOverlayView.rgb(0x1A1A1D)).clipShape(RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1.5))
        }
    }

    // MARK: Attente chez le passager : 2 min gratuites (blanc) · 5 min payantes puis délai terminé (couleur du paiement)

    private var arrivedAt: Date? {
        let raw = model.ride.s("arrived_at").isEmpty ? model.ride.s("arrivedAt") : model.ride.s("arrived_at")
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: raw) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: raw)
    }

    private var waitElapsed: Int { max(0, Int(now.timeIntervalSince(arrivedAt ?? now))) }

    /// À l'arrêt du client : trois minutes offertes, puis l'attente est payée comme au départ.
    private func stopWait(_ stop: JSON) -> some View {
        bars(elapsed: max(0, Int(now.timeIntervalSince(isoDate(stop.s("arrivedAt")) ?? now))), free: 180, waiting: "Arrêt en cours")
    }

    /// Demande d'arrêt : l'adresse, ce que ça rapporte, et deux réponses.
    private func stopRequest(_ request: JSON) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .top, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    Text("Le client demande un arrêt").font(.system(size: 13)).foregroundColor(soft)
                    Text(request.s("address")).font(.system(size: 16, weight: .bold)).foregroundColor(.white).lineLimit(2).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 6)
                VStack(alignment: .trailing, spacing: 3) {
                    Text("+\(euro(request.d("gain")))").font(.system(size: 18, weight: .heavy)).foregroundColor(.white).fixedSize()
                    Text("+\(max(1, request.i("minutes"))) min").font(.system(size: 13)).foregroundColor(soft)
                }
            }
            HStack(spacing: 10) {
                Button { Task { await model.act("stop", body: ["action": "decline", "id": request.s("id")]) } } label: {
                    Text("Refuser").font(.system(size: 16, weight: .bold)).foregroundColor(cancelRed).frame(maxWidth: .infinity).frame(height: 48)
                        .background(sheetBg).clipShape(RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(line, lineWidth: 1))
                }
                Button { Task { await model.act("stop", body: ["action": "accept", "id": request.s("id")]) } } label: {
                    Text("Accepter").font(.system(size: 16, weight: .bold)).foregroundColor(mainText).frame(maxWidth: .infinity).frame(height: 48)
                        .background(mainBg).clipShape(RoundedRectangle(cornerRadius: 14))
                }
            }.disabled(model.busy)
        }
        .padding(14).background(surface).clipShape(RoundedRectangle(cornerRadius: 18)).overlay(RoundedRectangle(cornerRadius: 18).stroke(line, lineWidth: 1))
    }

    private var waitingBars: some View { bars(elapsed: waitElapsed, free: 120, waiting: "Attente du passager") }

    private func bars(elapsed: Int, free: Int, waiting: String) -> some View {
        let paid = 300
        let p1 = min(1, Double(elapsed) / Double(free))
        let p2 = min(1, max(0, Double(elapsed - free) / Double(paid)))
        let p3: Double = elapsed >= free + paid ? 1 : 0
        let label = elapsed >= free + paid ? "Attente terminée" : elapsed >= free ? "Attente payante" : waiting
        return VStack(spacing: 8) {
            HStack {
                Text(label).font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                Spacer()
                Text(String(format: "%02d:%02d", elapsed / 60, elapsed % 60)).font(.system(size: 20, weight: .medium)).monospacedDigit()
                    .foregroundColor(.white)
            }
            HStack(spacing: 6) {
                bar(p1, GuidanceOverlayView.rgb(0xFFFFFF))
                bar(p2, Theme.payment(cash: cash))
                bar(p3, Theme.payment(cash: cash))
            }
        }
        .padding(.vertical, 2)
    }

    private func bar(_ progress: Double, _ color: Color) -> some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(GuidanceOverlayView.rgb(0x393B42))
                Capsule().fill(color).frame(width: g.size.width * CGFloat(progress))
            }
        }
        .frame(height: 5)
    }

    @ViewBuilder private var mainAction: some View {
        switch model.status {
        case "accepted":
            mainButton("Je suis arrivé", icon: "flag") { Task { await model.act("arrive") } }
        case "arrived":
            mainButton("Saisir le PIN pour démarrer", icon: "key.fill") { model.pin = ""; pinOpen = true }
        default:
            if let stop = stopHere(model.ride) { mainButton("Repartir", icon: "arrow.right") { Task { await model.act("stop", body: ["action": "leave", "index": stop.i("index")]) } } }
            else if let stop = stopNext(model.ride) { mainButton("Arrivé à l’arrêt", icon: "mappin") { Task { await model.act("stop", body: ["action": "arrive", "index": stop.i("index")]) } } }
            else { mainButton("Terminer la course", icon: "checkmark.circle") { confirmFinish = true } }
        }
    }

    private func mainButton(_ title: String, icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 8) {
                if model.busy { ProgressView().tint(mainText) } else { Image(systemName: icon).font(.system(size: 16, weight: .semibold)) }
                Text(title).font(.system(size: 17, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
            }
            .foregroundColor(mainText)
            .frame(maxWidth: .infinity).frame(height: 54)
            .background(mainBg).clipShape(RoundedRectangle(cornerRadius: 16))
        }.disabled(model.busy)
    }

    /// Confirmation avant de terminer (comme sur le site) : on peut terminer même avant la destination prévue.
    private var finishSheet: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Terminer cette course ?").font(.system(size: 22, weight: .bold)).foregroundColor(.white)
                    Spacer(minLength: 8)
                    CloseX { confirmFinish = false }
                }
                Text("Le passager est-il descendu du véhicule ? Vous pouvez terminer la course maintenant, même avant la destination prévue.")
                    .font(.system(size: 15)).foregroundColor(soft).fixedSize(horizontal: false, vertical: true)
                ErrorText(message: model.error)
                Button { confirmFinish = false } label: {
                    Text("Non, continuer la course").font(.system(size: 17, weight: .bold)).foregroundColor(.white)
                        .frame(maxWidth: .infinity).frame(height: 54)
                        .background(GuidanceOverlayView.rgb(0x1A1A1D)).clipShape(RoundedRectangle(cornerRadius: 16))
                        .overlay(RoundedRectangle(cornerRadius: 16).stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1.5))
                }.disabled(model.busy)
                Button {
                    Task {
                        // On ferme la fenêtre avant de terminer : le retour à l'écran d'accueil ne doit pas être bloqué.
                        confirmFinish = false
                        try? await Task.sleep(nanoseconds: 350_000_000)
                        await model.act("complete")
                        if !model.error.isEmpty { confirmFinish = true }
                    }
                } label: {
                    HStack(spacing: 8) {
                        if model.busy { ProgressView().tint(mainText) }
                        Text(model.busy ? "Validation…" : "Oui, terminer la course").font(.system(size: 17, weight: .bold))
                    }
                    .foregroundColor(mainText).frame(maxWidth: .infinity).frame(height: 54)
                    .background(mainBg).clipShape(RoundedRectangle(cornerRadius: 16))
                }.disabled(model.busy)
                Spacer(minLength: 0)
            }
            .padding(22)
        }
        .onAppear { model.error = "" }
    }

    private var pinSheet: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 16) {
                HStack {
                    Text("PIN du passager").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                    Spacer(minLength: 8)
                    CloseX { pinOpen = false }
                }
                Text("Demandez au passager son PIN à 4 chiffres.").font(.system(size: 14)).foregroundColor(soft)
                TextField("••••", text: $model.pin)
                    .keyboardType(.numberPad).multilineTextAlignment(.center)
                    .font(.system(size: 30, weight: .bold, design: .monospaced))
                    .padding(14).background(Color.white.opacity(0.08)).cornerRadius(14).foregroundColor(.white)
                    .onChange(of: model.pin) { v in
                        let digits = String(v.filter { $0.isNumber }.prefix(4))
                        if digits != v { model.pin = digits }
                    }
                ErrorText(message: model.error)
                Button {
                    Task {
                        await model.act("start", body: ["pin": model.pin])
                        if model.error.isEmpty { pinOpen = false }
                    }
                } label: { Text("Démarrer la course") }
                    .buttonStyle(GoldButtonStyle()).disabled(model.busy || model.pin.count != 4)
            }
            .padding(22)
        }
    }
}

/// Pause de 2 minutes, une seule fois par course (comme le bouton main du site) : prévient le passager par message.
struct RidePauseControl: View {
    let rideId: String
    @State private var startedAt: Double = 0
    @State private var stopped = false
    @State private var now = Date().timeIntervalSince1970
    private let timer = Timer.publish(every: 0.5, on: .main, in: .common).autoconnect()

    private var key: String { "strasdrive:ride-pause:\(rideId)" }
    private var seconds: Int { startedAt > 0 && !stopped ? max(0, Int((startedAt + 120 - now).rounded(.up))) : 0 }
    private var used: Bool { startedAt > 0 && seconds == 0 }

    var body: some View {
        Button(action: press) {
            ZStack {
                Circle().fill(GuidanceOverlayView.rgb(0x1A1A1D))
                Circle().stroke(GuidanceOverlayView.rgb(0x2F2F33), lineWidth: 1)
                if seconds > 0 {
                    Text("\(seconds / 60):\(String(format: "%02d", seconds % 60))").font(.system(size: 13, weight: .bold)).monospacedDigit()
                        .foregroundColor(GuidanceOverlayView.rgb(0xFFFFFF))
                } else {
                    Image(systemName: "hand.raised.fill").font(.system(size: 20, weight: .semibold))
                        .foregroundColor(GuidanceOverlayView.rgb(0xFFFFFF))
                }
            }
            .frame(width: 54, height: 54)
            .opacity(used ? 0.4 : 1)
        }
        .disabled(used)
        .accessibilityLabel(seconds > 0 ? "Arrêter la pause" : used ? "Pause utilisée" : "Pause de 2 minutes")
        .onAppear(perform: load)
        .onReceive(timer) { _ in now = Date().timeIntervalSince1970 }
    }

    private func load() {
        let saved = UserDefaults.standard.dictionary(forKey: key) ?? [:]
        startedAt = (saved["startedAt"] as? Double) ?? 0
        stopped = (saved["stopped"] as? Bool) ?? false
        now = Date().timeIntervalSince1970
    }

    private func press() {
        now = Date().timeIntervalSince1970
        if used { return }
        if startedAt == 0 {
            startedAt = now
            stopped = false
            Task {
                _ = try? await NativeAPI.shared.call("POST", "/rides/\(rideId)/messages", body: [
                    "text": "Votre chauffeur a mis la course en pause pendant 2 minutes maximum. Il reprend ensuite la route.",
                ])
            }
        } else {
            stopped = true
        }
        UserDefaults.standard.set(["startedAt": startedAt, "stopped": stopped], forKey: key)
    }
}

/// Zones (coordonnées écran) occupées par le bandeau et le volet natifs.
enum GuidanceHoles { static var rects: [CGRect] = [] }

/// Vue transparente qui laisse passer les touchers vers la carte, sauf sur le bandeau et le volet natifs.
/// (Les boutons SwiftUI répondent tous via la vue d'hébergement : on décide donc par zone, pas par vue touchée.)
final class GuidancePassView: UIView {
    weak var content: UIView?
    override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
        let global = convert(point, to: nil)
        guard GuidanceHoles.rects.contains(where: { $0.contains(global) }) else { return nil }
        let hit = super.hitTest(point, with: event)
        return hit === self ? content : hit
    }
}

@MainActor
final class NativeGuidance {
    static let shared = NativeGuidance()

    private var model: GuidanceModel?
    private var passView: GuidancePassView?
    private var hosting: UIHostingController<GuidanceOverlayView>?
    private(set) var active = false
    private var changing = false
    /// Secondes avant le prochain point, dites par la navigation ouverte.
    var secondsLeft: Double? { active && !changing && model?.status != "arrived" && (model?.remainingSeconds ?? 0) > 0 ? model?.remainingSeconds : nil }
    /// Zones du bandeau et du volet natifs : les touchers y vont aux boutons, pas à la carte.
    static var overlayHoles: [CGRect] = []
    static func setOverlayHoles(_ rects: [CGRect]) {
        overlayHoles = rects.filter { $0.width > 0 && $0.height > 0 }.map { $0.insetBy(dx: -4, dy: -4) }
        GuidanceHoles.rects = overlayHoles
        NavPassThrough.holes = overlayHoles
    }
    /// Courses dont le chauffeur a fermé le guidage : il ne se rouvre plus tout seul (bouton « Ouvrir le guidage GPS »).
    private(set) var closedRides: Set<String> = []
    /// Le GPS de cette course va s'ouvrir, ou sa carte n'est pas encore affichée.
    func isOpening(_ rideId: String) -> Bool {
        if active { return passView == nil || changing || StartupCover.shared.visible }
        return !closedRides.contains(rideId)
    }

    /// Ouvre automatiquement le guidage intégré (Mapbox) dès qu'une course est acceptée.
    /// `report` reçoit un message si l'ouverture échoue (affiché sous le bouton « Ouvrir le guidage GPS »).
    func autoBegin(ride: JSON, attempt: Int = 0, report: @escaping (String) -> Void = { _ in }) {
        let id = ride.s("id")
        guard !active, !id.isEmpty, !closedRides.contains(id),
              ["accepted", "arrived", "in_progress"].contains(ride.s("status")) else { return }
        // Position GPS ou module de navigation pas encore prêts : on réessaie quatre fois par seconde (jusqu'à ~30 s).
        if NativeLocation.shared.last == nil || plugin == nil || bridgeVC == nil {
            NativeLocation.shared.start(background: true)
            if attempt < 120 {
                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 250_000_000)
                    self?.autoBegin(ride: ride, attempt: attempt + 1, report: report)
                }
            } else {
                StartupCover.shared.finish()
                report(plugin == nil ? "Module de guidage non chargé." : "Position GPS indisponible. Activez la localisation.")
            }
            return
        }
        begin(ride: ride) { (message: String?) in if let m = message { report(m) } }
    }

    /// Chauffeur qui touche « Accepter » : l'itinéraire vers le client se calcule pendant la vérification.
    func prepare(to pickup: JSON) {
        guard !active, let here = NativeLocation.shared.last, pickup.has("lat"), pickup.has("lng") else { return }
        plugin?.prepareRoute(from: here.coordinate, to: CLLocationCoordinate2D(latitude: pickup.d("lat"), longitude: pickup.d("lng")))
    }

    private var plugin: StrasDriveNavigationPlugin? { StrasDriveNavigationPlugin.shared }
    private var bridgeVC: UIViewController? { plugin?.bridge?.viewController }

    /// Lance le guidage de la course. `completion` reçoit un message d'erreur, ou nil si tout va bien.
    func begin(ride: JSON, completion: @escaping (String?) -> Void) {
        AppLog.log("guidage : ouverture (course \(ride.s("id")), statut \(ride.s("status")), déjà actif \(active))")
        guard !active else { completion(nil); return }
        guard let plugin = plugin, bridgeVC != nil else { completion("Guidage indisponible sur cet appareil."); return }
        guard let here = NativeLocation.shared.last else { completion("Position GPS indisponible. Activez la localisation."); return }
        active = true
        // Cache la fiche de secours et l'écran noir pendant que la carte se prépare : petit rond, jamais le logo.
        StartupCover.shared.hold()
        StartupCover.shared.advance(to: 0.8)
        StrasDriveNavigationPlugin.nativeControlled = false
        let model = GuidanceModel(ride: ride)
        self.model = model
        // Étape suivante ou demande du client : le volet revient tout seul.
        model.onAttention = { [weak self, weak model] in
            guard let model = model, model.userMoved else { return }
            model.userMoved = false
            self?.plugin?.performRecenter {}
        }
        model.onStatusChange = { [weak self, weak model] _ in model?.onAttention?(); self?.restartForStatus() }
        model.onEnd = { [weak self] in
            // Course terminée ou annulée : on ne la rouvre plus automatiquement (évite le clignotement de fin de course).
            if let id = self?.model?.id { self?.closedRides.insert(id) }
            self?.end()
            NotificationCenter.default.post(name: .strasDriveRideEnded, object: nil)
        }
        StrasDriveNavigationPlugin.eventSink = { [weak model] name, data in
            Task { @MainActor in
                switch name {
                case "banner": model?.apply(banner: data)
                case "progress": model?.apply(progress: data)
                case "userMoved": model?.userMoved = true; model?.apply(slot: data)
                case "slot": model?.apply(slot: data)
                case "closed": NativeGuidance.shared.closeByUser()
                default: break
                }
            }
        }
        StopCheck.interrupted()
        NativeHost.suspendForGuidance { [weak self] in
            guard let self = self else { return }
            plugin.performStop {
                self.launch(here: here.coordinate, completion: completion)
            }
        }
    }

    private func target(of ride: JSON) -> JSON { rideTarget(ride) }
    /// Même étape, même clé : la navigation ne repart que si la destination a vraiment changé.
    private func leg(of ride: JSON) -> String {
        guard ride.s("status") == "in_progress" else { return "\(ride.s("id"))-p" }
        if let stop = stopHere(ride) ?? stopNext(ride) { return "\(ride.s("id"))-s\(stop.i("index"))" }
        return "\(ride.s("id"))-d"
    }

    private func launch(here: CLLocationCoordinate2D, completion: @escaping (String?) -> Void) {
        guard let plugin = plugin, let model = model, let window = bridgeVC?.view.window else {
            fail("Guidage indisponible.", completion); return
        }
        let t = target(of: model.ride)
        guard t.has("lat"), t.has("lng") else { fail("Adresse de la course introuvable.", completion); return }
        let status = model.status
        let focus = lastSheetTop > 0 ? lastSheetTop : window.bounds.height - sheetHeight(status) - window.safeAreaInsets.bottom
        let bannerBottom = window.safeAreaInsets.top + 96
        let key = leg(of: model.ride)
        plugin.performStart(a: here.latitude, b: here.longitude, c: t.d("lat"), d: t.d("lng"), wantsEmbedded: true,
                            top: 0, bottom: mapOverscan, focus: focus, key: key,
                            resolve: { [weak self] in
            plugin.applyLayout(top: 0, bottom: mapOverscan, focus: focus, bannerBottom: bannerBottom, interactive: true, holes: NativeGuidance.overlayHoles) {
                Task { @MainActor in
                    StrasDriveNavigationPlugin.nativeControlled = true
                    self?.showOverlay(window: window)
                    StartupCover.shared.advance(to: 0.9)
                    completion(nil)
                }
            }
        }, reject: { [weak self] message in
            Task { @MainActor in self?.fail("Guidage impossible : \(message)", completion) }
        })
    }

    private func fail(_ message: String, _ completion: @escaping (String?) -> Void) {
        AppLog.log("guidage : échec — \(message)", level: "error")
        active = false
        StrasDriveNavigationPlugin.nativeControlled = false
        StrasDriveNavigationPlugin.eventSink = nil
        model?.stopPolling()
        model = nil
        NativeHost.backToNative()
        StartupCover.shared.finish()
        completion(message)
    }

    private static func showPage(_ page: WKWebView?, _ visible: Bool) {
        page?.evaluateJavaScript("document.documentElement.style.visibility='\(visible ? "visible" : "hidden")'", completionHandler: nil)
    }

    private func showOverlay(window: UIWindow) {
        AppLog.log("guidage : écran affiché")
        guard let model = model, let bridge = bridgeVC else { return }
        // La page web est masquée : seule la carte (derrière) et l'écran natif (devant) restent visibles.
        Self.showPage(plugin?.bridge?.webView, false)
        let root = GuidanceOverlayView(model: model, bottomInset: window.safeAreaInsets.bottom, topInset: window.safeAreaInsets.top,
                                       recenter: { [weak self] in self?.plugin?.performRecenter {} },
                                       quit: { [weak self] in self?.closeByUser() })
        let host = UIHostingController(rootView: root)
        host.view.backgroundColor = .clear
        // Le volet natif est posé DANS la vue du contrôleur parent (bridge) : UIKit exige que la vue d'un
        // contrôleur enfant soit dans la hiérarchie de son parent (sinon plantage « child view controller … »).
        let container: UIView = bridge.view ?? window
        let pass = GuidancePassView(frame: container.bounds)
        pass.backgroundColor = .clear
        pass.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        bridge.addChild(host)
        host.view.frame = pass.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        pass.addSubview(host.view)
        pass.content = host.view
        container.addSubview(pass)
        container.bringSubviewToFront(pass)
        host.didMove(toParent: bridge)
        hideSdkBottomBanner()

        hosting = host
        passView = pass
        model.startPolling()
    }

    private var lastSheetTop: CGFloat = 0

    /// Le haut du volet a bougé : le bouton du son (et l'emplacement du bouton recentrer) se replacent juste au-dessus.
    private var pendingSheetTop: CGFloat = 0
    private var sheetTask: Task<Void, Never>?

    func sheetMoved(top: CGFloat) {
        // Volet écarté (carte déplacée au doigt) : la caméra garde son cadrage pour le retour.
        if top >= UIScreen.main.bounds.height { return }
        // On attend que le volet ait fini de bouger, puis on replace le bouton du son en une seule fois.
        pendingSheetTop = top
        sheetTask?.cancel()
        sheetTask = Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 60_000_000)
            guard let self = self, !Task.isCancelled else { return }
            self.placeForSheet(top: self.pendingSheetTop)
        }
    }

    private func placeForSheet(top: CGFloat) {
        guard active, !changing, top > 100, abs(top - lastSheetTop) > 2, let plugin = plugin,
              let window = bridgeVC?.view.window else { return }
        lastSheetTop = top
        let bannerBottom = window.safeAreaInsets.top + 96
        plugin.applyLayout(top: 0, bottom: mapOverscan, focus: top, bannerBottom: bannerBottom, interactive: true,
                           holes: NativeGuidance.overlayHoles) {
            Task { @MainActor in NavPassThrough.soundView?.alpha = 0 }
        }
    }

    /// Le bandeau bas du SDK Mapbox (bloc bleu sous notre volet) est masqué : notre volet le remplace.
    private func hideSdkBottomBanner(repeats: Int = 8) {
        if let web = plugin?.bridge?.webView {
            func walk(_ v: UIView) {
                for sub in v.subviews {
                    let name = NSStringFromClass(type(of: sub))
                    if name.contains("BottomBanner") || name.contains("BottomPaddingView") || name.contains("ResumeButton") {
                        sub.isHidden = true
                    } else { walk(sub) }
                }
            }
            for sub in web.subviews where sub !== passView { walk(sub) }
        }
        NavPassThrough.soundView?.alpha = 0
        // Le SDK peut le recréer juste après le démarrage : on repasse quelques fois.
        guard repeats > 0, active else { return }
        Task { @MainActor [weak self] in
            try? await Task.sleep(nanoseconds: 700_000_000)
            self?.hideSdkBottomBanner(repeats: repeats - 1)
        }
    }

    /// La course passe à l'étape suivante (arrivé, démarrée) : nouvelle destination et nouveau volet.
    private func restartForStatus(attempt: Int = 0) {
        AppLog.log("guidage : redémarrage (essai \(attempt), fenêtre ouverte \(bridgeVC?.presentedViewController != nil), changement en cours \(changing))")
        guard active, !changing, let plugin = plugin, let model = model,
              let window = bridgeVC?.view.window, let here = NativeLocation.shared.last else { return }
        let status = model.status
        let bannerBottom = window.safeAreaInsets.top + 96
        guard status == "in_progress" else {
            let focus = lastSheetTop > 0 ? lastSheetTop : window.bounds.height - sheetHeight(status) - window.safeAreaInsets.bottom
            plugin.applyLayout(top: 0, bottom: mapOverscan, focus: focus, bannerBottom: bannerBottom, interactive: true, holes: NativeGuidance.overlayHoles) {}
            return
        }
        // Le guidage ne peut pas redémarrer tant qu'une fenêtre (saisie du PIN, chat…) est encore ouverte par-dessus :
        // c'est ce qui laissait l'écran tout blanc après la validation du PIN. On attend qu'elle soit fermée.
        if bridgeVC?.presentedViewController != nil {
            if attempt < 50 {
                Task { @MainActor [weak self] in
                    try? await Task.sleep(nanoseconds: 200_000_000)
                    self?.restartForStatus(attempt: attempt + 1)
                }
            }
            return
        }
        changing = true
        let t = target(of: model.ride)
        StrasDriveNavigationPlugin.nativeControlled = false
        plugin.performStop {
            guard t.has("lat") else { Task { @MainActor in self.changing = false }; return }
            Task { @MainActor in
                let focus = self.lastSheetTop > 0 ? self.lastSheetTop : window.bounds.height - sheetHeight(status) - window.safeAreaInsets.bottom
                plugin.performStart(a: here.coordinate.latitude, b: here.coordinate.longitude, c: t.d("lat"), d: t.d("lng"),
                                    wantsEmbedded: true, top: 0, bottom: mapOverscan, focus: focus, key: self.leg(of: model.ride),
                                    resolve: {
                    plugin.applyLayout(top: 0, bottom: mapOverscan, focus: focus, bannerBottom: bannerBottom, interactive: true, holes: NativeGuidance.overlayHoles) {
                        Task { @MainActor in
                            StrasDriveNavigationPlugin.nativeControlled = true
                            Self.showPage(plugin.bridge?.webView, false)
                            self.changing = false
                            self.passView.map { $0.superview?.bringSubviewToFront($0) }
                            self.hideSdkBottomBanner()
                        }
                    }
                }, reject: { message in
                    AppLog.log("guidage : redémarrage refusé — \(message)", level: "error")
                    // Échec : on retente (quelques fois) au lieu de laisser un écran vide.
                    Task { @MainActor in
                        self.changing = false
                        if attempt < 50 {
                            try? await Task.sleep(nanoseconds: 800_000_000)
                            self.restartForStatus(attempt: attempt + 10)
                        }
                    }
                })
            }
        }
    }

    /// Le chauffeur ferme lui-même le guidage : pas de réouverture automatique pour cette course.
    func closeByUser() {
        if let id = model?.id { closedRides.insert(id) }
        end()
    }

    /// Ferme le guidage et revient à l'interface native.
    func end() {
        guard active else { return }
        AppLog.log("guidage : fermeture")
        active = false
        lastSheetTop = 0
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
        // L'écran d'accueil natif revient d'abord, PUIS la page web (cachée dessous) redevient visible :
        // sinon on voyait clignoter l'ancienne page web (« Je suis arrivé ») et un écran blanc en fin de course.
        let web = plugin?.bridge?.webView
        let restore = {
            NativeHost.backToNative()
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: 600_000_000)
                Self.showPage(web, true)
            }
        }
        if let plugin = plugin {
            plugin.performStop { Task { @MainActor in restore() } }
        } else {
            restore()
        }
    }
}

/// Feuille de partage iOS (résumé du trajet).
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}

