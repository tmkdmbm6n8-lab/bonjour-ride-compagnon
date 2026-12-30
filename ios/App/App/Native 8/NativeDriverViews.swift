
import SwiftUI
import Combine
import MapKit
import MapboxMaps
import CoreLocation
import AudioToolbox
import UIKit
import UIKit.UIGestureRecognizerSubclass

// MARK: - Modèle chauffeur

@MainActor
final class DriverModel: ObservableObject {
    @Published var driver: JSON = [:]
    @Published var online = false
    @Published var offer: JSON?
    /// Réservation à l'avance proposée (comme sur le site : /api/drivers/me/advance-reservations).
    @Published var reservation: JSON?
    @Published var ride: JSON?
    @Published var nextRide: JSON?
    @Published var busy = false
    @Published var error = ""
    /// Course acceptée trop tard : pourquoi elle n'est plus là (autre chauffeur, client).
    @Published var gone: String?
    /// Passage en ligne refusé : la localisation n'est pas sur « Toujours ».
    @Published var needsAlwaysLocation = false
    @Published var loaded = false
    @Published var todayEarnings: Double = 0
    @Published var lastRideEarnings: Double = 0
    /// Pourboire tout juste reçu : montré 3 secondes à côté des montants d'avant, puis additionné.
    @Published var tip: JSON?
    @Published var tipThanked = false
    /// L'onglet Accueil est à l'écran : le pourboire s'y affiche, sans notification en plus.
    static var homeOnScreen = true
    private var tipObserver: NSObjectProtocol?
    /// Solde du portefeuille chauffeur (négatif = somme due à StrasDrive). nil tant qu'il n'est pas connu.
    @Published var walletBalance: Double?
    @Published var toggling: String?

    private var loop: Task<Void, Never>?
    private var lastSent: Date = .distantPast
    private var lastPoint: CLLocation?
    private var lastOfferId = ""
    private var expiredOffer = ""
    /// Une même course peut revenir plus tard (nouveau tour) : chaque tour a sa propre clé.
    private func turnKey(_ o: JSON) -> String { o.s("rideId") + "|" + o.s("phase") + "|" + o.s("offerIssuedAt") }
    private var stopRing: (() -> Void)?
    private var lastOfferWasMine = false
    private var reservationRing: (() -> Void)?
    private static let handledKey = "strasdrive.native.handledReservations"
    /// Réservations déjà acceptées, refusées ou expirées sur ce téléphone : elles ne sonnent plus.
    private var handledReservations: [String] = (UserDefaults.standard.array(forKey: DriverModel.handledKey) as? [String]) ?? []
    /// Change à chaque passage en ligne / hors ligne : une lecture du profil partie avant ne doit pas écraser le nouvel état.
    private var statusVersion = 0
    private var statusTask: Task<Void, Never>?
    /// En ligne / hors ligne déjà affiché, pas encore confirmé par le serveur.
    private var switching = false
    /// Change à chaque réglage enregistré (espèces, Pet, destination, véhicule), depuis n'importe quel écran.
    private var savedVersion = 0
    private var savedObserver: NSObjectProtocol?

    private var endObserver: NSObjectProtocol?
    private var acceptObserver: NSObjectProtocol?

    /// Accueil chauffeur en marche : un seul à la fois, arrêté à la déconnexion.
    private(set) static weak var current: DriverModel?

    /// Compte déconnecté (ou accueil remplacé) : plus aucune demande au serveur, ni position, ni sonnerie.
    func shutdown() {
        stop()
        for observer in [endObserver, acceptObserver, savedObserver, tipObserver] {
            if let observer = observer { NotificationCenter.default.removeObserver(observer) }
        }
        endObserver = nil; acceptObserver = nil; savedObserver = nil; tipObserver = nil
        stopRing?(); stopRing = nil
        clearReservation()
        if !lastOfferId.isEmpty { closeOfferIsland(lastOfferId); lastOfferId = "" }
        offer = nil; ride = nil; nextRide = nil; online = false
        updateTracking()
        if Self.current === self { Self.current = nil }
    }

    func start() {
        if let old = Self.current, old !== self { old.shutdown() }
        Self.current = self
        // Abonnement Gold pris dans l'app : achat ou renouvellement transmis au serveur.
        AppleGold.shared.listen()
        Task { _ = try? await AppleGold.shared.sync() }
        loop?.cancel()
        if endObserver == nil {
            // Fin de course signalée par le guidage : l'accueil oublie la course tout de suite et se met à jour.
            endObserver = NotificationCenter.default.addObserver(forName: .strasDriveRideEnded, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in
                    self?.ride = nil
                    self?.nextRide = nil
                    await self?.refreshRide()
                }
            }
        }
        if savedObserver == nil {
            savedObserver = NotificationCenter.default.addObserver(forName: .strasDriveSaved, object: nil, queue: .main) { [weak self] note in
                guard let saved = note.object as? Saved else { return }
                Task { @MainActor in self?.changed(saved) }
            }
        }
        if tipObserver == nil {
            tipObserver = NotificationCenter.default.addObserver(forName: .strasDriveTip, object: nil, queue: .main) { [weak self] note in
                guard let got = note.object as? JSON else { return }
                Task { @MainActor in await self?.show(tip: got) }
            }
        }
        NativeLocation.shared.onFix = { [weak self] loc in
            Task { @MainActor in self?.sendLocation(loc) }
        }
        NativeLive.shared.start()
        if acceptObserver == nil {
            acceptObserver = NotificationCenter.default.addObserver(forName: .strasDriveOfferAccept, object: nil, queue: .main) { [weak self] _ in
                Task { @MainActor in if let id = OfferLink.take() { await self?.acceptOutside(id) } }
            }
        }
        loop = Task {
            if let id = OfferLink.take() { await acceptOutside(id) }
            var tick = 0
            var profileAt = Date.distantPast
            while !Task.isCancelled {
                await refreshRide()
                // Course en cours : le chargement reste affiché jusqu'à la carte du guidage, sans passer par l'accueil.
                if tick == 0 {
                    if ["accepted", "arrived", "in_progress"].contains(ride?.s("status") ?? "") { StartupCover.shared.advance(to: 0.7) }
                    else { StartupCover.shared.finish() }
                }
                // Profil, solde et gains : toutes les 5 s sans canal temps réel, toutes les 2 min avec.
                if Date().timeIntervalSince(profileAt) >= (NativeLive.shared.ready ? 120 : 5) {
                    profileAt = Date()
                    await refreshProfile()
                }
                if tick % 4 == 0 {
                    AppLog.log("chauffeur en ligne=\(online) course=\(ride?.s("id") ?? "aucune") statut=\(ride?.s("status") ?? "-") offre=\(offer?.s("rideId") ?? "aucune")")
                }
                if online || ride != nil { await refreshOffer() }
                // À l'arrêt, iOS n'envoie plus de position : on renvoie la dernière reçue, en course comme en attente.
                if Date().timeIntervalSince(lastSent) >= (ride != nil ? 25 : 30), let loc = NativeLocation.shared.live { sendLocation(loc) }
                if online && ride == nil && offer == nil { await refreshReservation() } else if reservation != nil { clearReservation() }
                tick += 1
                // Le serveur réveille l'appli dès qu'une offre ou la course change ; sinon vérification
                // à l'échéance de l'offre affichée, ou de secours (voir NativeLive.nextDelay).
                let live = NativeLive.shared
                await live.waitFor(live.nextDelay(view: "driver", status: ride?.s("status"), nextAt: offer.flatMap { isoDate($0.s("expiresAt")) }))
            }
        }
    }

    func stop() {
        loop?.cancel()
        NativeLocation.shared.onFix = nil
    }

    private func refreshProfile() async {
        let version = statusVersion, saves = savedVersion
        if let res = try? await NativeAPI.shared.call("GET", "/drivers/me") {
            // Un réglage vient d'être enregistré pendant cette lecture : la réponse est déjà ancienne, on relit.
            if saves != savedVersion { await refreshProfile(); return }
            var fresh = res.o("driver")
            // Réponse partie avant un changement d'état : on garde l'état que l'on vient d'enregistrer.
            if version != statusVersion || busy || switching { fresh["isOnline"] = online }
            if !sameJSON(driver, fresh) { driver = fresh }
            if let me = try? await NativeAPI.shared.call("GET", "/users/me"), let wallet = me.o("user").o("wallet")["balance"] ?? me.o("wallet")["balance"] {
                let balance = (wallet as? NSNumber)?.doubleValue ?? Double("\(wallet)")
                if walletBalance != balance { walletBalance = balance }
            }
            if let e = try? await NativeAPI.shared.call("GET", "/drivers/me/earnings") {
                let recent = e.a("recentRides").first ?? [:]
                let today = e.o("today").d("earnings"), last = recent.o("fare").d("driverEarnings") + recent.o("tip").d("amount")
                // Pourboire à l'écran : les montants d'avant restent, l'addition suit.
                if tip == nil {
                    if todayEarnings != today { todayEarnings = today }
                    if lastRideEarnings != last { lastRideEarnings = last }
                }
            }
            if !busy, !switching, version == statusVersion, online != driver.b("isOnline") { online = driver.b("isOnline") }
            updateTracking()
        }
        if !loaded { loaded = true }
    }

    private func show(tip got: JSON) async {
        guard got.d("tip") > 0 else { return }
        tipThanked = false
        withAnimation(.spring(response: 0.35)) { tip = got }
        NativeSound.play("offer-accepted")
        try? await Task.sleep(nanoseconds: 3_000_000_000)
        guard tip?.s("rideId") == got.s("rideId") else { return }
        withAnimation(.easeOut(duration: 0.25)) { tip = nil }
        await refreshProfile()
    }

    func thankForTip() {
        guard let id = tip?.s("rideId"), !id.isEmpty, !tipThanked else { return }
        tipThanked = true
        Task { _ = try? await NativeAPI.shared.call("POST", "/rides/\(id)/thank", body: [:]) }
    }

    func reloadProfile() { Task { await refreshProfile() } }

    /// Réglage enregistré sur un autre écran (Préférences, Véhicules, Flotte, Virements) : les boutons de l'accueil suivent tout de suite.
    private func changed(_ saved: Saved) {
        if saved.touches(["/drivers/me/classes", "/drivers/me/preferences"]), saved.result.has("driver") {
            savedVersion += 1
            // La réponse est plus courte que le profil complet (ni destination ni avertissements) : on garde le reste.
            var fresh = driver.merging(saved.result.o("driver")) { $1 }
            fresh["isOnline"] = online
            driver = fresh
        } else if saved.touches(["/drivers/me/classes", "/drivers/me/preferences", "/drivers/me/destination", "/drivers/me/vehicle", "/drivers/me/documents", "/drivers/me/payouts", "/fleet"]) {
            savedVersion += 1
            reloadProfile()
        } else if saved.touches(["/drivers/me/accepted-reservations/start"]) {
            // Réservation démarrée : la course s'ouvre tout de suite.
            Task { await refreshRide() }
        }
    }

    /// StrasDrive Pet : ajoute ou retire la gamme « pet » des gammes acceptées.
    func togglePet() {
        guard toggling == nil else { return }
        if driver.s("vehicleClass") == "pet" { error = "StrasDrive Pet est votre gamme principale."; return }
        var classes = (driver["acceptsClasses"] as? [String]) ?? []
        if classes.contains("pet") { classes.removeAll { $0 == "pet" } } else { classes.append("pet") }
        save("pet", "/drivers/me/classes", ["acceptsClasses": classes])
    }

    /// Courses en espèces : accepte ou refuse.
    func toggleCash() {
        guard toggling == nil else { return }
        let current = (driver.o("tripPrefs")["acceptCash"] as? Bool) ?? true
        save("cash", "/drivers/me/preferences", ["tripPrefs": ["acceptCash": !current]])
    }

    private func save(_ key: String, _ path: String, _ body: JSON) {
        toggling = key; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("PATCH", path, body: body)
            } catch { self.error = error.localizedDescription }
            toggling = nil
        }
    }

    private func refreshRide() async {
        if let res = try? await NativeAPI.shared.call("GET", "/rides/active?view=driver") {
            // Rien de nouveau : l'écran n'est pas redessiné.
            let now = res["ride"] as? JSON, after = res["nextRide"] as? JSON
            if !sameJSON(ride, now) { ride = now }
            if !sameJSON(nextRide, after) { nextRide = after }
            if let ride { await MainActor.run { CallCenter.shared.inspect(ride, me: "driver") } }
            updateTracking()
        }
    }

    private func refreshOffer() async {
        let res: JSON
        let asked = Date()
        do { res = try await NativeAPI.shared.call("GET", "/drivers/offers") } catch {
            if Task.isCancelled { return }
            AppLog.log("ERREUR lecture des offres : \(error.localizedDescription)", level: "error")
            return
        }
        if let n = res["offer"] as? JSON, n.s("rideId") != lastOfferId { AppLog.log("nouvelle offre reçue : \(n.s("rideId"))") }
        // Une réponse (accepter, refuser) est en route : la fenêtre ne bouge pas avant le résultat.
        if busy { return }
        var next = res["offer"] as? JSON
        if let n = next {
            // Fin calculée depuis l'envoi de la demande : le compte à rebours n'a jamais de retard sur le serveur.
            next?["deadline"] = asked.addingTimeInterval(Double(n.i("expiresInSeconds"))).timeIntervalSince1970
            if turnKey(n) == expiredOffer { next = nil }
        }
        if let n = next, n.s("rideId") != lastOfferId {
            lastOfferId = n.s("rideId")
            stopRing?()
            let kind = n.s("rideId").isEmpty ? "reservation-offer" : (n.s("phase") == "destination" ? "destination-offer" : "offer")
            stopRing = NativeSound.ring(kind)
        }
        if next == nil {
            if !lastOfferId.isEmpty { closeOfferIsland(lastOfferId); stopRing?(); stopRing = nil; if lastOfferWasMine == false { NativeSound.play("cancelled") } }
            lastOfferId = ""; lastOfferWasMine = false
        }
        if offer != nil || next != nil { offer = next }
    }

    /// Compte à rebours terminé sans réponse : la fenêtre se ferme tout de suite, sans message.
    func offerExpired(_ id: String) {
        guard !busy, let current = offer, current.s("rideId") == id else { return }
        expiredOffer = turnKey(current)
        stopRing?(); stopRing = nil
        lastOfferWasMine = true
        offer = nil
    }

    private func refreshReservation() async {
        guard let res = try? await NativeAPI.shared.call("GET", "/drivers/me/advance-reservations") else { return }
        guard online, ride == nil, offer == nil else { return }
        let list = res.a("reservations")
        if let current = reservation, list.contains(where: { $0.s("id") == current.s("id") }) { return }
        if let next = list.first(where: { !handledReservations.contains($0.s("id")) }) {
            var r = next
            r["deadline"] = Date().addingTimeInterval(45).timeIntervalSince1970
            reservationRing?()
            reservationRing = NativeSound.ring("reservation-offer")
            AppLog.log("réservation proposée \(r.s("id"))")
            reservation = r
        } else if reservation != nil {
            clearReservation()
        }
    }

    private func clearReservation() {
        reservationRing?(); reservationRing = nil
        reservation = nil
    }

    private func rememberReservation(_ id: String) {
        guard !id.isEmpty, !handledReservations.contains(id) else { return }
        handledReservations.append(id)
        if handledReservations.count > 250 { handledReservations.removeFirst(handledReservations.count - 250) }
        UserDefaults.standard.set(handledReservations, forKey: Self.handledKey)
    }

    /// Refus (ou délai écoulé) : la réservation reste ouverte aux autres chauffeurs, elle ne sonne plus ici.
    func dismissReservation(expired: Bool = false) {
        guard let r = reservation else { return }
        rememberReservation(r.s("id"))
        clearReservation()
        if !expired {
            NativeSound.play("offer-dismissed")
            // Client dont il est le favori : la course s'ouvre aussitôt aux autres chauffeurs.
            let id = r.s("id")
            Task { _ = try? await NativeAPI.shared.call("POST", "/drivers/me/advance-reservations/decline", body: ["id": id]) }
        }
    }

    func acceptReservation() async {
        guard let r = reservation else { return }
        AppLog.log("acceptation réservation \(r.s("id"))")
        busy = true; error = ""
        defer { busy = false }
        do {
            _ = try await NativeAPI.shared.call("POST", "/drivers/me/advance-reservations/accept", body: ["id": r.s("id")])
            rememberReservation(r.s("id"))
            clearReservation()
            NativeSound.play("offer-accepted")
        } catch {
            self.error = error.localizedDescription
            rememberReservation(r.s("id"))
            clearReservation()
        }
    }

    private func updateTracking() {
        if online || ride != nil {
            UIApplication.shared.isIdleTimerDisabled = true
            NativeLocation.shared.start(background: true)
        } else {
            UIApplication.shared.isIdleTimerDisabled = false
            NativeLocation.shared.stop()
        }
    }

    private func sendLocation(_ loc: CLLocation) {
        guard online || ride != nil else { return }
        // Toutes les 5 s en course ; sinon toutes les 30 s ou après 300 m (voir src/lib/live-poll.js).
        let elapsed = Date().timeIntervalSince(lastSent)
        let moved = lastPoint.map { loc.distance(from: $0) } ?? .greatestFiniteMagnitude
        let due = ride != nil ? elapsed >= 5 : (elapsed >= 30 || moved >= 300)
        if !due { return }
        lastSent = Date()
        lastPoint = loc
        var body: JSON = ["lat": loc.coordinate.latitude, "lng": loc.coordinate.longitude]
        if loc.course >= 0 { body["heading"] = loc.course }
        if loc.speed >= 0 { body["speed"] = loc.speed }
        // Temps restant calculé par la navigation : la Dynamic Island du client le montre.
        if let left = NativeGuidance.shared.secondsLeft { body["etaSeconds"] = left }
        Task { _ = try? await NativeAPI.shared.call("POST", "/drivers/location", body: body) }
    }

    /// L'écran change tout de suite ; la position et le serveur suivent sans se voir. En cas d'échec, retour en arrière avec un message.
    func setOnline(_ on: Bool) {
        guard on != online, !needsAlwaysLocation else { return }
        // Première autorisation « Toujours » à donner : on attend la réponse du chauffeur avant d'afficher « en ligne ».
        guard !on || NativeLocation.shared.alwaysAllowed else { askAlways(); return }
        statusVersion += 1
        let mine = statusVersion, before = statusTask
        error = ""; gone = nil; switching = true
        show(online: on)
        NativeSound.play(on ? "driver-online" : "driver-offline")
        statusTask = Task {
            // Deux appuis rapprochés : dans l'ordre, et seul le dernier compte.
            await before?.value
            guard mine == statusVersion else { return }
            do {
                var body: JSON = ["online": on]
                if on {
                    guard let loc = await NativeLocation.shared.here() else {
                        throw NativeError(message: "Position GPS introuvable pour le moment. Vérifiez la localisation puis réessayez.")
                    }
                    guard mine == statusVersion else { return }
                    body["location"] = ["lat": loc.coordinate.latitude, "lng": loc.coordinate.longitude,
                                        "heading": max(loc.course, 0), "speed": max(loc.speed, 0)]
                    body["securitySignals"] = NativeLocation.shared.securitySignals()
                }
                _ = try await NativeAPI.shared.call("POST", "/drivers/me/status", body: body)
            } catch {
                if mine == statusVersion { show(online: !on); self.error = error.localizedDescription }
            }
            if mine == statusVersion { statusVersion += 1; switching = false }
        }
    }

    private func show(online on: Bool) {
        online = on
        driver["isOnline"] = on
        if !on { offer = nil; stopRing?(); stopRing = nil; clearReservation() }
        updateTracking()
    }

    /// Égalité entre chauffeurs : en ligne seulement si la position part aussi appli en arrière-plan.
    private func askAlways() {
        guard !busy else { return }
        busy = true
        Task {
            let allowed = await NativeLocation.shared.ensureAlways()
            busy = false
            if allowed { setOnline(true) } else {
                needsAlwaysLocation = true
                error = "Autorisez la localisation « Toujours » pour passer en ligne."
            }
        }
    }

    /// « Accepter » touché hors de l'app (Dynamic Island, écran verrouillé, notification).
    func acceptOutside(_ id: String) async {
        guard !busy, ride?.s("id") != id else { return }
        if offer?.s("rideId") != id { await refreshOffer() }
        _ = await rideAction(id, "accept")
    }

    func rideAction(_ id: String, _ action: String, body: JSON = [:]) async -> Bool {
        AppLog.log("action course \(action) (course \(id))")
        busy = true; error = ""; gone = nil
        defer { busy = false }
        if action == "accept", let current = offer, current.s("rideId") == id, ride == nil { NativeGuidance.shared.prepare(to: current.o("pickup")) }
        if action == "accept" || action == "decline" {
            // Réponse au doigt : la sonnerie s'arrête tout de suite ; un refus ferme aussi la fenêtre sans attendre le serveur.
            stopRing?(); stopRing = nil; lastOfferWasMine = true
            if action == "decline" {
                NativeSound.play("offer-dismissed")
                if let current = offer, current.s("rideId") == id { expiredOffer = turnKey(current) }
                offer = nil
            }
        }
        do {
            let res = try await NativeAPI.shared.call("POST", "/rides/\(id)/\(action)", body: body)
            if action == "accept" || action == "decline" { closeOfferIsland(id) }
            if action == "complete" { ReviewPrompt.noteCompletedRide(); NativeSound.play("completed") }
            if action == "accept" { NativeSound.play("offer-accepted") }
            // La réponse contient déjà la course : passage direct à la navigation, sous le petit rond, sans revoir l’accueil.
            if action == "accept", let mine = res["ride"] as? JSON, mine.s("status") == "accepted", !NativeGuidance.shared.active {
                if offer != nil { StartupCover.shared.hold(spinner: OfferSpinner.frame) }
                ride = mine
                updateTracking()
            } else { await refreshRide() }
            if offer != nil { offer = nil }
            return true
        } catch {
            // Refus non transmis : l'offre expire toute seule côté serveur, rien à signaler au chauffeur.
            let reason = error.localizedDescription
            if action != "decline" && !(action == "accept" && GoneNotice.explains(reason)) { self.error = reason }
            AppLog.log("action \(action) refusée : \(error.localizedDescription)", level: "error")
            if action == "accept" {
                // Course prise ou terminée : on ferme la fenêtre ; si elle est encore valable (réseau), elle revient.
                stopRing?(); stopRing = nil; lastOfferWasMine = true
                busy = false
                if GoneNotice.explains(reason) {
                    closeOfferIsland(id)
                    if let current = offer, current.s("rideId") == id { expiredOffer = turnKey(current) }
                    offer = nil; gone = reason
                    NativeSound.play("cancelled")
                } else { await refreshOffer() }
            }
            return false
        }
    }
}

// MARK: - Racine chauffeur

struct DriverRootView: View {
    @EnvironmentObject var session: Session
    @StateObject private var model = DriverModel()
    @State private var tab = 0

    var body: some View {
        // Mêmes onglets que le site (Accueil, Réserv, Clients, Trafic, Revenus, Inbox, Menu).
        SDTabHost(
            tabs: [
                SDTab(title: "Accueil", icon: "gauge"), SDTab(title: "Réserv", icon: "calendar"),
                SDTab(title: "Clients", icon: "qrcode"), SDTab(title: "Trafic", icon: "point.topleft.down.curvedto.point.bottomright.up"),
                SDTab(title: "Revenus", icon: "wallet.pass"), SDTab(title: "Inbox", icon: "bubble.left.and.bubble.right"),
                SDTab(title: "Menu", icon: "line.3.horizontal"),
            ],
            rider: false,
            pages: [
                AnyView(DriverHomeView().environmentObject(model)),
                AnyView(WebDriverReservationsView()),
                AnyView(WebPrivateClientsView()),
                AnyView(WebTrafficView()),
                AnyView(WebEarningsView()),
                AnyView(WebInboxView()),
                AnyView(WebDriverMenuView(onInbox: { tab = 5 })),
            ],
            selected: $tab
        )
        .accentColor(Theme.accent)
        .onAppear { model.start() }
        // Réservation démarrée : l'accueil ouvre la course et son guidage.
        .onSaved("/drivers/me/accepted-reservations/start") { _ in tab = 0 }
        .task { while !Task.isCancelled { await MenuBadge.shared.refresh(); try? await Task.sleep(nanoseconds: 60_000_000_000) } }
        .alert("Localisation « Toujours » requise", isPresented: $model.needsAlwaysLocation) {
            Button("Ouvrir les réglages") {
                if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            }
            Button("Plus tard", role: .cancel) {}
        } message: {
            Text("Pour recevoir les courses comme les autres chauffeurs, même appli en arrière-plan, choisissez Réglages › StrasDrive › Position › Toujours, puis repassez en ligne.")
        }
        // Pas d'arrêt quand l'écran disparaît : pendant le guidage (écran natif masqué), la position doit
        // continuer d'être envoyée et les nouvelles courses vérifiées ; sinon plus rien n'arrive après une course.
    }
}

// MARK: - Accueil chauffeur

struct DriverHomeView: View {
    @EnvironmentObject var model: DriverModel
    @EnvironmentObject var session: Session

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            if let ride = model.ride {
                DriverRideView(ride: ride).environmentObject(model)
            } else if let offer = model.offer {
                OfferView(offer: offer).environmentObject(model).buttonStyle(PlainButtonStyle())
            } else if let reservation = model.reservation {
                ReservationOfferView(reservation: reservation).environmentObject(model).buttonStyle(PlainButtonStyle()).id(reservation.s("id"))
            } else {
                idle
            }
        }
        .animation(.easeOut(duration: 0.2), value: stage)
    }

    /// Course, offre, réservation ou attente : le passage de l'un à l'autre se fait en fondu.
    private var stage: Int { model.ride != nil ? 1 : model.offer != nil ? 2 : model.reservation != nil ? 3 : 0 }

    private var idle: some View { DriverIdleView().environmentObject(model) }
}

struct SOSView: View {
    var onClose: (() -> Void)? = nil
    @Environment(\.presentationMode) private var presentation
    private let items: [(String, String, String)] = [
        ("SAMU", "Urgence médicale", "15"), ("Police / Gendarmerie", "Danger, agression, accident", "17"),
        ("Sapeurs-pompiers", "Incendie, accident, secours", "18"), ("Urgences européennes", "Tous types d’urgence", "112"),
        ("Urgence par SMS", "Personnes sourdes, malentendantes ou ne pouvant pas parler", "114"),
        ("Enfance en danger", "Enfant en danger ou en risque de l’être", "119"), ("Prévention du suicide", "Détresse psychologique", "3114"),
    ]
    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Text("SOS — Urgences en France").font(.system(size: 18, weight: .bold)).foregroundColor(Theme.text)
                        Spacer()
                        CloseX { if let close = onClose { close() } else { presentation.wrappedValue.dismiss() } }
                    }
                    Text("Mode discret. StrasDrive n’avertit pas le passager lorsque vous utilisez ces raccourcis d’urgence. StrasDrive ne contacte pas les secours à votre place. Pour votre sécurité, arrêtez-vous dès que possible dans un endroit sûr.")
                        .font(.system(size: 13.5)).foregroundColor(Theme.muted)
                    ForEach(items, id: \.2) { item in
                        Button {
                            if let url = URL(string: "tel://\(item.2)") { UIApplication.shared.open(url) }
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(item.0).font(.system(size: 15, weight: .bold)).foregroundColor(Theme.text)
                                    Text(item.1).font(.system(size: 12)).foregroundColor(Theme.muted).multilineTextAlignment(.leading)
                                }
                                Spacer()
                                Text(item.2).font(.system(size: 24, weight: .bold)).foregroundColor(Theme.accent)
                            }
                            .padding(12).background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 12))
                            .overlay(RoundedRectangle(cornerRadius: 12).stroke(Theme.line, lineWidth: 1))
                        }
                    }
                }.padding(16)
            }
        }
    }
}

// MARK: - Offre

/// Notification de course : même habillage que le site (strasdrive.fr), mais les adresses
/// sont remplacées par une carte (bonhomme = prise en charge, point = arrivée, ligne GPS dorée).
struct OfferView: View {
    @EnvironmentObject var model: DriverModel
    let offer: JSON
    @State private var remaining: Int = 0
    @State private var duration: Int = 45
    private let timer = Timer.publish(every: 0.5, on: .main, in: .common).autoconnect()

    private static func rgb(_ hex: UInt32, _ alpha: Double = 1) -> Color {
        Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255, opacity: alpha)
    }
    private let cardTop = OfferView.rgb(0x141416), cardBottom = OfferView.rgb(0x141416)
    private let titleColor = OfferView.rgb(0xFFFFFF), borderColor = OfferView.rgb(0x2F2F33)
    private let priceBorder = OfferView.rgb(0x2F2F33), priceBg = OfferView.rgb(0x1A1A1D)
    private let green = OfferView.rgb(0x3FBF87)
    private let red = OfferView.rgb(0xFF5C5C)
    private let soft = OfferView.rgb(0xA4A9B4)

    private var title: String {
        if offer.b("isChained") { return "Prochaine course" }
        if !(offer["airportReturn"] is NSNull) && offer["airportReturn"] != nil { return "Retour aéroport possible" }
        switch offer.s("rideClass") {
        case "economy": return "StrasDrive Go"
        case "comfort": return "StrasDrive Comfort"
        case "pet": return "StrasDrive Pet"
        case "xl": return "StrasDrive XL"
        default: return "Nouvelle course"
        }
    }
    private var payment: String { offer.s("paymentMethod", "wallet") }
    private var paymentIcon: String { payment == "cash" ? "banknote" : payment == "card" ? "creditcard" : "wallet.pass" }

    var body: some View {
        VStack(spacing: 0) {  // plein écran : la carte prend toute la place libre
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "calendar.badge.clock").font(.system(size: 20, weight: .semibold)).foregroundColor(titleColor)
                    Text(title).font(.system(size: 20, weight: .bold)).foregroundColor(titleColor).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer()
                    Image(systemName: paymentIcon).font(.system(size: 22, weight: .semibold))
                        .foregroundColor(payment == "cash" ? green : payment == "card" ? Theme.cardBlue : Theme.text)
                        .accessibilityLabel(payment == "cash" ? "Paiement en espèces" : payment == "card" ? "Paiement par carte" : "Paiement portefeuille")
                    Button { decline() } label: {
                        CloseMark()
                    }.disabled(model.busy).accessibilityLabel("Refuser")
                }
                HStack {
                    Text("Net chauffeur").font(.system(size: 15)).foregroundColor(Theme.text.opacity(0.9))
                    Spacer()
                    Text(euro(offer.d("earnings"))).font(.system(size: 34, weight: .heavy)).foregroundColor(Theme.text).minimumScaleFactor(0.6).lineLimit(1)
                }
                .padding(.horizontal, 16).padding(.vertical, 20)
                .background(priceBg).clipShape(RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(priceBorder, lineWidth: 1))
                .padding(.top, 22)
                if !offer.s("scheduledAt").isEmpty {
                    Label("Réservé pour \(webFormatIso(offer.s("scheduledAt"), "HH:mm"))", systemImage: "calendar.badge.clock")
                        .font(.system(size: 17, weight: .bold)).foregroundColor(.white).padding(.top, 14)
                }
                Text("Prise en charge à \(max(1, offer.i("etaMinutes"))) min · \(kmLabel(offer.d("distanceToPickupMeters")))")
                    .font(.system(size: 14)).foregroundColor(soft).padding(.top, 16).padding(.bottom, 12)
                OfferMiniMap(offer: offer)
                    .frame(minHeight: 150, maxHeight: .infinity)
                    .clipShape(RoundedRectangle(cornerRadius: 20))
                    .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))
                    .accessibilityLabel("Carte : départ \(offer.o("pickup").s("address")), arrivée \(offer.o("dropoff").s("address"))")
                Text("\(kmLabel(offer.d("distanceMeters"))) · \(minutesLabel(offer.d("durationSeconds")))\(offer.a("stops").isEmpty ? "" : " · \(offer.a("stops").count) arrêt\(offer.a("stops").count > 1 ? "s" : "")")")
                    .font(.system(size: 14)).foregroundColor(soft).padding(.top, 12).padding(.bottom, 16)
                ErrorText(message: model.error)
                if model.busy { OfferSpinner() } else { HStack(spacing: 12) {
                    Button { decline() } label: {
                        Text("Refuser").font(.system(size: 19, weight: .heavy)).foregroundColor(red).lineLimit(1).minimumScaleFactor(0.7)
                            .frame(maxWidth: .infinity).frame(height: 58)
                            .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 18))
                            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
                    }
                    .frame(maxWidth: .infinity)
                    Button { Task { _ = await model.rideAction(offer.s("rideId"), "accept") } } label: {
                        ZStack(alignment: .leading) {
                            Theme.muted
                            GeometryReader { g in
                                Color.white
                                    .frame(width: g.size.width * CGFloat(min(1, Double(remaining) / Double(max(1, duration)))))
                                    .animation(.linear(duration: 1), value: remaining)
                            }
                            HStack { Spacer()
                                Text("Accepter · \(remaining) s").font(.system(size: 19, weight: .heavy)).foregroundColor(.black).monospacedDigit().lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 6)
                                Spacer() }
                        }
                        .frame(height: 58).clipShape(RoundedRectangle(cornerRadius: 18))
                    }
                    .frame(maxWidth: .infinity)
                    .disabled(remaining == 0)
                } }
            }
            .padding(.horizontal, 20).padding(.top, 22).padding(.bottom, 20)
            .background(LinearGradient(colors: [cardTop, cardBottom], startPoint: .top, endPoint: .bottom))
            .clipShape(RoundedRectangle(cornerRadius: 30))
            .overlay(RoundedRectangle(cornerRadius: 30).stroke(borderColor, lineWidth: 1))
            .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 12)
        }
        .background(Theme.bg.ignoresSafeArea())
        .onAppear {
            let left = secondsLeft
            remaining = left
            duration = max(1, left > 0 ? left : 45)
        }
        .onReceive(timer) { _ in
            remaining = secondsLeft
            if remaining == 0 { model.offerExpired(offer.s("rideId")) }
        }
    }

    private var secondsLeft: Int { max(0, Int((offer.d("deadline") - Date().timeIntervalSince1970).rounded(.up))) }

    private func decline() { Task { _ = await model.rideAction(offer.s("rideId"), "decline") } }
}

/// Réponse envoyée : les deux boutons laissent la place à un petit rond blanc, sans fond, le temps de vérifier.
struct OfferSpinner: View {
    /// Place du rond à l'écran, reprise pendant que la navigation se prépare.
    static var frame: CGRect?
    var body: some View {
        ProgressView().tint(.white)
            .background(GeometryReader { g in Color.clear.onAppear { Self.frame = g.frame(in: .global) }.onDisappear { Self.frame = nil } })
            .frame(maxWidth: .infinity).frame(height: 58)
            .accessibilityLabel("Vérification de la course")
    }
}

/// La course vient d'échapper au chauffeur : la raison, en clair.
struct GoneNotice: View {
    let reason: String
    static func explains(_ text: String) -> Bool { ["autre chauffeur", "annulé la course", "plus disponible"].contains { text.contains($0) } }
    private var kind: (String, String) {
        if reason.contains("autre chauffeur") { return ("Course déjà prise", "person.fill.checkmark") }
        if reason.contains("annulé") { return ("Course annulée", "xmark") }
        return ("Course terminée", "clock")
    }
    var body: some View {
        HStack(spacing: 13) {
            Image(systemName: kind.1).font(.system(size: 17, weight: .semibold)).foregroundColor(.white).frame(width: 42, height: 42).background(Circle().fill(Color(sd: 0x242428)))
            VStack(alignment: .leading, spacing: 3) {
                Text(kind.0).font(.system(size: 16, weight: .bold)).foregroundColor(.white)
                Text(reason).font(.system(size: 14)).foregroundColor(Theme.muted).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 16).padding(.vertical, 14)
        .background(RoundedRectangle(cornerRadius: 22).fill(Theme.card)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Color(sd: 0x2F2F33), lineWidth: 1))
        .shadow(color: Color.black.opacity(0.45), radius: 10, y: 4)
    }
}

/// Réservation à l'avance : même fenêtre que sur le site (« COURSE PLANIFIÉE »).
struct ReservationOfferView: View {
    @EnvironmentObject var model: DriverModel
    let reservation: JSON
    @State private var remaining = 45
    /// Positions GPS du départ / de l'arrivée + tracé, calculés à partir des adresses de la réservation.
    @State private var mapData: JSON?
    @State private var mapFailed = false
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private static func rgb(_ hex: UInt32, _ alpha: Double = 1) -> Color {
        Color(red: Double((hex >> 16) & 255) / 255, green: Double((hex >> 8) & 255) / 255, blue: Double(hex & 255) / 255, opacity: alpha)
    }
    private let plain = Color.white
    private let box = ReservationOfferView.rgb(0x242428)
    private let red = ReservationOfferView.rgb(0xFF5C5C)
    private let soft = ReservationOfferView.rgb(0xA4A9B4)

    private var date: Date? {
        let raw = reservation.s("scheduled_at")
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        if let d = f.date(from: raw) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: raw)
    }
    private func format(_ pattern: String) -> String {
        guard let d = date else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "fr_FR")
        f.timeZone = TimeZone(identifier: "Europe/Paris")
        f.dateFormat = pattern
        return f.string(from: d)
    }
    private var payment: String { reservation.s("payment_method", "wallet") }
    private var deadline: Double { reservation.d("deadline") }

    var body: some View {
        VStack(spacing: 0) {  // plein écran : la carte prend toute la place libre
            VStack(alignment: .leading, spacing: 0) {
                HStack(spacing: 10) {
                    Image(systemName: "calendar.badge.clock").font(.system(size: 20, weight: .semibold)).foregroundColor(plain)
                    Text("COURSE PLANIFIÉE").font(.system(size: 18, weight: .bold)).foregroundColor(plain).lineLimit(1).minimumScaleFactor(0.8)
                    Spacer()
                    Image(systemName: payment == "cash" ? "banknote" : "creditcard").font(.system(size: 22, weight: .semibold))
                        .foregroundColor(Theme.payment(cash: payment == "cash"))
                    Button { model.dismissReservation() } label: {
                        CloseMark()
                    }.disabled(model.busy).accessibilityLabel("Fermer la demande")
                }
                // Date + heure et tarif sur une seule ligne compacte, pour que tout tienne à l'écran.
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text("PRISE EN CHARGE PRÉVUE").font(.system(size: 10, weight: .bold)).tracking(0.8).foregroundColor(plain)
                        Text(date == nil ? "Date indisponible" : format("EEE d MMM")).font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                            .lineLimit(1).minimumScaleFactor(0.8)
                        if date != nil { Text(format("HH:mm")).font(.system(size: 26, weight: .heavy)).foregroundColor(plain).monospacedDigit() }
                    }
                    Spacer(minLength: 8)
                    VStack(alignment: .trailing, spacing: 3) {
                        Text("Tarif estimé").font(.system(size: 12)).foregroundColor(Theme.text.opacity(0.85))
                        Text(reservation["estimated_price"] is NSNumber ? euro(reservation.d("estimated_price")) : "—")
                            .font(.system(size: 26, weight: .heavy)).foregroundColor(plain).lineLimit(1).minimumScaleFactor(0.6)
                    }
                }
                .padding(.horizontal, 14).padding(.vertical, 12)
                .background(box).clipShape(RoundedRectangle(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(plain.opacity(0.25), lineWidth: 1))
                .padding(.top, 16)
                if !reservation.s("transport_type").isEmpty || !reservation.s("transport_number").isEmpty {
                    Label("\(transportLabel) \(reservation.s("transport_number"))", systemImage: transportIcon)
                        .font(.system(size: 14, weight: .semibold)).foregroundColor(plain).padding(.top, 10)
                }
                if let data = mapData {
                    OfferMiniMap(offer: data)
                        .frame(minHeight: 150, maxHeight: .infinity)
                        .clipShape(RoundedRectangle(cornerRadius: 20))
                        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))
                        .accessibilityLabel("Carte : départ \(reservation.s("pickup_address")), arrivée \(reservation.s("dropoff_address"))")
                        .padding(.top, 12)
                    if data.d("distanceMeters") > 0 {
                        Text("\(kmLabel(data.d("distanceMeters"))) · \(minutesLabel(data.d("durationSeconds")))")
                            .font(.system(size: 14)).foregroundColor(soft).padding(.top, 8)
                    }
                } else if mapFailed {
                    address(icon: "mappin.and.ellipse", tint: ReservationOfferView.rgb(0x3FBF87), title: "Départ", value: reservation.s("pickup_address")).padding(.top, 18)
                    address(icon: "flag", tint: red, title: "Arrivée", value: reservation.s("dropoff_address")).padding(.top, 14)
                    Spacer(minLength: 0)
                } else {
                    ZStack {
                        ReservationOfferView.rgb(0x1A1A1D)
                        ProgressView().tint(plain)
                    }
                    .frame(minHeight: 150, maxHeight: .infinity).clipShape(RoundedRectangle(cornerRadius: 20)).padding(.top, 12)
                }
                ErrorText(message: model.error).padding(.top, 8)
                Group { if model.busy { OfferSpinner() } else { HStack(spacing: 12) {
                    Button { model.dismissReservation() } label: {
                        Text("Refuser").font(.system(size: 19, weight: .heavy)).foregroundColor(red).lineLimit(1).minimumScaleFactor(0.7)
                            .frame(maxWidth: .infinity).frame(height: 58)
                            .background(Theme.raised).clipShape(RoundedRectangle(cornerRadius: 18))
                            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Theme.line, lineWidth: 1))
                    }
                    Button { Task { await model.acceptReservation() } } label: {
                        ZStack(alignment: .leading) {
                            Theme.muted
                            GeometryReader { g in
                                Color.white
                                    .frame(width: g.size.width * CGFloat(min(1, Double(remaining) / 45)))
                                    .animation(.linear(duration: 1), value: remaining)
                            }
                            HStack { Spacer()
                                Text("Accepter · \(remaining) s").font(.system(size: 19, weight: .heavy)).foregroundColor(.black)
                                    .monospacedDigit().lineLimit(1).minimumScaleFactor(0.7).padding(.horizontal, 6)
                                Spacer() }
                        }
                        .frame(height: 58).clipShape(RoundedRectangle(cornerRadius: 18))
                    }
                    .disabled(remaining == 0)
                } } }
                .padding(.top, 14)
            }
            .padding(.horizontal, 18).padding(.top, 16).padding(.bottom, 18)
            .background(LinearGradient(colors: [ReservationOfferView.rgb(0x1A1A1D), ReservationOfferView.rgb(0x141416)], startPoint: .top, endPoint: .bottom))
            .clipShape(RoundedRectangle(cornerRadius: 30))
            .overlay(RoundedRectangle(cornerRadius: 30).stroke(Theme.line, lineWidth: 1))
            .padding(.horizontal, 16).padding(.top, 10).padding(.bottom, 12)
        }
        .background(Theme.bg.ignoresSafeArea())
        .onAppear { tick() }
        .onReceive(timer) { _ in tick() }
        .task(id: reservation.s("id")) {
            mapData = nil; mapFailed = false
            if let data = await ReservationRoute.load(id: reservation.s("id"), pickup: reservation.s("pickup_address"), dropoff: reservation.s("dropoff_address")) {
                mapData = data
            } else { mapFailed = true }
        }
    }

    private func tick() {
        let left = deadline > 0 ? Int((deadline - Date().timeIntervalSince1970).rounded(.up)) : 45
        remaining = max(0, min(45, left))
        if remaining == 0 && !model.busy { model.dismissReservation(expired: true) }
    }

    private var transportLabel: String {
        switch reservation.s("transport_type") {
        case "flight", "plane", "avion": return "Vol"
        case "train": return "Train"
        default: return reservation.s("transport_type").capitalized
        }
    }
    private var transportIcon: String { ["flight", "plane", "avion"].contains(reservation.s("transport_type")) ? "airplane" : "tram.fill" }

    private func address(icon: String, tint: Color, title: String, value: String) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).font(.system(size: 17, weight: .semibold)).foregroundColor(tint).frame(width: 22)
            VStack(alignment: .leading, spacing: 4) {
                Text(title).font(.system(size: 13)).foregroundColor(soft)
                Text(value.isEmpty ? "—" : value).font(.system(size: 16)).foregroundColor(Theme.text).fixedSize(horizontal: false, vertical: true)
            }
        }
    }
}

/// Adresses de réservation → positions GPS (recherche d'adresse du site) + tracé routier Mapbox.
/// Si le tracé échoue, la carte relie quand même les deux points en ligne droite.
@MainActor
enum ReservationRoute {
    private static var cache: [String: JSON] = [:]

    static func load(id: String, pickup: String, dropoff: String) async -> JSON? {
        if let hit = cache[id] { return hit }
        guard let a = await geocode(pickup), let b = await geocode(dropoff) else { return nil }
        var data: JSON = [
            "rideId": "reservation-\(id)",
            "pickup": ["address": pickup, "lat": a.latitude, "lng": a.longitude],
            "dropoff": ["address": dropoff, "lat": b.latitude, "lng": b.longitude],
        ]
        if let route = await directions(a, b) {
            data["routeGeometry"] = route.0
            data["distanceMeters"] = route.1
            data["durationSeconds"] = route.2
        }
        cache[id] = data
        return data
    }

    private static func geocode(_ address: String) async -> CLLocationCoordinate2D? {
        let q = address.trimmingCharacters(in: .whitespacesAndNewlines)
        guard q.count >= 3 else { return nil }
        let enc = q.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? q
        if let res = try? await NativeAPI.shared.call("GET", "/geo/search?q=\(enc)"), let first = res.a("results").first {
            let c = CLLocationCoordinate2D(latitude: first.d("lat"), longitude: first.d("lng"))
            if CLLocationCoordinate2DIsValid(c), !(c.latitude == 0 && c.longitude == 0) { return c }
        }
        // Secours : géocodeur d'Apple.
        if let marks = try? await CLGeocoder().geocodeAddressString(q), let loc = marks.first?.location { return loc.coordinate }
        return nil
    }

    private static func directions(_ a: CLLocationCoordinate2D, _ b: CLLocationCoordinate2D) async -> ([[Double]], Double, Double)? {
        guard let token = Bundle.main.object(forInfoDictionaryKey: "MBXAccessToken") as? String, !token.isEmpty else { return nil }
        let coords = "\(a.longitude),\(a.latitude);\(b.longitude),\(b.latitude)"
        guard var comps = URLComponents(string: "https://api.mapbox.com/directions/v5/mapbox/driving-traffic/\(coords)") else { return nil }
        comps.queryItems = [URLQueryItem(name: "geometries", value: "geojson"), URLQueryItem(name: "overview", value: "full"),
                            URLQueryItem(name: "access_token", value: token)]
        guard let url = comps.url, let result = try? await URLSession.shared.data(from: url, delegate: nil),
              (result.1 as? HTTPURLResponse)?.statusCode == 200,
              let json = (try? JSONSerialization.jsonObject(with: result.0)) as? JSON,
              let route = (json["routes"] as? [JSON])?.first,
              let raw = route.o("geometry")["coordinates"] as? [[Double]], raw.count >= 2 else { return nil }
        return (raw, route.d("distance"), route.d("duration"))
    }
}

/// Carte de l'offre : même style sombre Mapbox, même ligne GPS blanche que l'app.
/// La carte est posée dans un conteneur UIKit à sa vraie taille dès la création, et elle se recadre
/// à chaque changement de taille tant que le chauffeur ne l'a pas touchée.
struct OfferMiniMap: UIViewRepresentable {
    let offer: JSON
    /// Simple image du trajet : ni gestes, ni bouton « recentrer ».
    var still = false

    private var pickup: CLLocationCoordinate2D? { Self.coord(offer.o("pickup")) }
    private var dropoff: CLLocationCoordinate2D? { Self.coord(offer.o("dropoff")) }

    private var stops: [CLLocationCoordinate2D] { offer.a("stops").compactMap { Self.coord($0) } }

    private static func coord(_ p: JSON) -> CLLocationCoordinate2D? {
        guard p["lat"] != nil, p["lng"] != nil, !(p["lat"] is NSNull), !(p["lng"] is NSNull) else { return nil }
        let c = CLLocationCoordinate2D(latitude: p.d("lat"), longitude: p.d("lng"))
        return CLLocationCoordinate2DIsValid(c) && !(c.latitude == 0 && c.longitude == 0) ? c : nil
    }

    /// Géométrie GeoJSON du trajet ([[lng, lat], …]) envoyée avec l'offre ; sinon ligne droite.
    private var line: [CLLocationCoordinate2D] {
        let raw = (offer["routeGeometry"] as? [Any]) ?? []
        let pts: [CLLocationCoordinate2D] = raw.compactMap { item in
            guard let pair = item as? [Any], pair.count >= 2,
                  let lng = (pair[0] as? NSNumber)?.doubleValue, let lat = (pair[1] as? NSNumber)?.doubleValue else { return nil }
            return CLLocationCoordinate2D(latitude: lat, longitude: lng)
        }
        if pts.count >= 2 { return pts }
        if let a = pickup, let b = dropoff { return [a] + stops + [b] }
        return []
    }

    func makeUIView(context: Context) -> OfferMapContainer {
        let screen = UIScreen.main.bounds.width
        let initial = CGRect(x: 0, y: 0, width: max(200, screen - 72), height: 300)
        let center = pickup ?? NativeLocation.shared.last?.coordinate ?? CLLocationCoordinate2D(latitude: 48.5734, longitude: 7.7521)
        let map = MapView(frame: initial, mapInitOptions: MapInitOptions(cameraOptions: CameraOptions(center: center, zoom: 13), styleURI: .dark))
        map.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        map.ornaments.options.scaleBar.visibility = .hidden
        map.ornaments.options.compass.visibility = .hidden
        map.ornaments.options.logo.margins = CGPoint(x: -9999, y: -9999)
        map.ornaments.options.attributionButton.margins = CGPoint(x: -9999, y: -9999)
        // Un doigt = déplacer, pincer = zoomer/dézoomer (zoom centré sous les doigts), double tap = zoom.
        map.gestures.options.panEnabled = true
        map.gestures.options.pinchEnabled = true
        map.gestures.options.pinchPanEnabled = false
        map.gestures.options.simultaneousRotateAndPinchZoomEnabled = false
        map.gestures.options.rotateEnabled = false
        map.gestures.options.pitchEnabled = false
        map.gestures.options.doubleTapToZoomInEnabled = true
        map.gestures.options.doubleTouchToZoomOutEnabled = false
        map.gestures.options.quickZoomEnabled = false
        map.gestures.options.focalPoint = nil

        let box = OfferMapContainer(frame: initial, map: map)
        let c = context.coordinator
        c.box = box
        box.onResize = { [weak c] in c?.fitIfUntouched() }

        // Tant qu'un doigt touche la carte, la page autour ne défile plus ; la carte arrête aussi de se recadrer seule.
        let lock = ScrollLockGesture(target: nil, action: nil)
        lock.delegate = c
        lock.onTouch = { [weak c] in c?.touched = true }
        map.addGestureRecognizer(lock)

        // Bouton « recentrer » : revient sur le trajet complet.
        let recenter = UIButton(type: .system)
        recenter.setImage(UIImage(systemName: "scope", withConfiguration: UIImage.SymbolConfiguration(pointSize: 16, weight: .semibold)), for: .normal)
        recenter.tintColor = .white
        recenter.backgroundColor = UIColor(red: 11 / 255, green: 13 / 255, blue: 19 / 255, alpha: 0.85)
        recenter.layer.cornerRadius = 19
        recenter.layer.borderWidth = 1
        recenter.layer.borderColor = UIColor.white.withAlphaComponent(0.15).cgColor
        recenter.accessibilityLabel = "Recentrer sur le trajet"
        recenter.translatesAutoresizingMaskIntoConstraints = false
        map.isUserInteractionEnabled = !still
        recenter.isHidden = still
        box.addSubview(recenter)
        NSLayoutConstraint.activate([
            recenter.widthAnchor.constraint(equalToConstant: 38), recenter.heightAnchor.constraint(equalToConstant: 38),
            recenter.topAnchor.constraint(equalTo: box.topAnchor, constant: 10),
            recenter.trailingAnchor.constraint(equalTo: box.trailingAnchor, constant: -10),
        ])
        recenter.addAction(UIAction { [weak c] _ in c?.fit(animated: true) }, for: .touchUpInside)

        c.lines = map.annotations.makePolylineAnnotationManager()
        c.points = map.annotations.makePointAnnotationManager()
        c.loaded = map.mapboxMap.onMapLoaded.observeNext { [weak c] _ in c?.fitIfUntouched() }
        return box
    }

    func updateUIView(_ box: OfferMapContainer, context: Context) {
        let c = context.coordinator
        let key = offer.s("rideId")
        guard key != c.key else { return }
        c.key = key
        c.touched = false
        let route = line
        if route.count >= 2 {
            c.lines?.lineCap = .round
            c.lines?.annotations = RouteInk.lines(RouteInk.rounded(route), width: 5)
        } else {
            c.lines?.annotations = []
        }
        var marks: [PointAnnotation] = []
        if let b = dropoff ?? route.last {
            var a = PointAnnotation(coordinate: b)
            a.image = .init(image: Self.destinationImage(), name: "offer-dropoff")
            marks.append(a)
        }
        if let p = pickup ?? route.first {
            var a = PointAnnotation(coordinate: p)
            a.image = .init(image: Self.pickupImage(), name: "offer-pickup")
            marks.append(a)
        }
        for stop in stops {
            var a = PointAnnotation(coordinate: stop)
            a.image = .init(image: MapMark.stop, name: "sd-stop")
            marks.append(a)
        }
        c.points?.annotations = marks
        var all = route + stops
        if let p = pickup { all.append(p) }
        if let d = dropoff { all.append(d) }
        c.coords = all
        c.fitIfUntouched()
        DispatchQueue.main.async { c.fitIfUntouched() }
    }

    /// Bonhomme (prise en charge) : silhouette verte, sans rond.
    private static func pickupImage() -> UIImage { MapMark.person(MapMark.green) }

    /// Point (arrivée) : rond noir cerclé de blanc, centre rouge.
    private static func destinationImage() -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 32, height: 32)).image { _ in
            let ring = UIBezierPath(ovalIn: CGRect(x: 3, y: 3, width: 26, height: 26))
            UIColor.black.setFill(); ring.fill()
            UIColor.white.setStroke(); ring.lineWidth = 3; ring.stroke()
            MapMark.red.setFill()
            UIBezierPath(ovalIn: CGRect(x: 10.5, y: 10.5, width: 11, height: 11)).fill()
        }
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, UIGestureRecognizerDelegate {
        var lines: PolylineAnnotationManager?
        var points: PointAnnotationManager?
        var key = ""
        var coords: [CLLocationCoordinate2D] = []
        weak var box: OfferMapContainer?
        var loaded: Any?
        var touched = false

        func fitIfUntouched() { if !touched { fit(animated: false) } }

        /// Cadre départ + arrivée + trajet au centre de la carte, avec une marge autour.
        func fit(animated: Bool) {
            guard let box = box, !coords.isEmpty else { return }
            let map = box.map
            let size = map.bounds.size
            guard size.width > 50, size.height > 50 else { return }
            let lats = coords.map { $0.latitude }, lngs = coords.map { $0.longitude }
            let minLat = lats.min()!, maxLat = lats.max()!, minLng = lngs.min()!, maxLng = lngs.max()!
            // Centre en Mercator (exact même quand le trajet est haut/bas).
            func mercY(_ lat: Double) -> Double { log(tan(.pi / 4 + lat * .pi / 360)) }
            func latFromY(_ y: Double) -> Double { (2 * atan(exp(y)) - .pi / 2) * 180 / .pi }
            let yMin = mercY(minLat), yMax = mercY(maxLat)
            let center = CLLocationCoordinate2D(latitude: latFromY((yMin + yMax) / 2), longitude: (minLng + maxLng) / 2)
            let pad: Double = 48
            let w = max(40, Double(size.width) - pad * 2), h = max(40, Double(size.height) - pad * 2)
            // Au zoom z, le monde fait 512·2^z points de large (tuiles Mapbox).
            let spanX = max((maxLng - minLng) / 360, 0.000_002)
            let spanY = max((yMax - yMin) / (2 * .pi), 0.000_002)
            let zoom = max(3, min(16, min(log2(w / (512 * spanX)), log2(h / (512 * spanY)))))
            let target = CameraOptions(center: center, padding: .zero, zoom: CGFloat(zoom), bearing: 0, pitch: 0)
            if animated { _ = map.camera.ease(to: target, duration: 0.45) } else { map.mapboxMap.setCamera(to: target) }
        }

        func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
    }
}

/// Conteneur de la carte : garde la carte à la taille exacte de son cadre SwiftUI.
final class OfferMapContainer: UIView {
    let map: MapView
    var onResize: (() -> Void)?
    private var lastSize: CGSize = .zero

    init(frame: CGRect, map: MapView) {
        self.map = map
        super.init(frame: frame)
        clipsToBounds = true
        map.frame = bounds
        addSubview(map)
    }

    required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

    override func layoutSubviews() {
        super.layoutSubviews()
        if map.frame != bounds { map.frame = bounds }
        if bounds.size != lastSize, bounds.width > 50, bounds.height > 50 {
            lastSize = bounds.size
            map.layoutIfNeeded()
            onResize?()
        }
    }
}

/// Bloque le défilement des ScrollView parentes tant qu'un doigt touche la carte,
/// sans gêner les gestes de la carte (déplacer, pincer, pivoter).
final class ScrollLockGesture: UIGestureRecognizer {
    private var locked: [UIScrollView] = []
    var onTouch: (() -> Void)?

    override init(target: Any?, action: Selector?) {
        super.init(target: target, action: action)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        onTouch?()
        if locked.isEmpty {
            var v = view?.superview
            while let current = v {
                if let scroll = current as? UIScrollView, scroll.isScrollEnabled {
                    scroll.isScrollEnabled = false
                    locked.append(scroll)
                }
                v = current.superview
            }
        }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) { finishIfDone(event) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) { finishIfDone(event) }

    private func finishIfDone(_ event: UIEvent) {
        let stillDown = event.allTouches?.contains { t in t.view?.isDescendant(of: view ?? UIView()) == true && t.phase != .ended && t.phase != .cancelled } ?? false
        if !stillDown { unlock(); state = .failed }
    }

    override func reset() { super.reset(); unlock() }

    private func unlock() {
        locked.forEach { $0.isScrollEnabled = true }
        locked.removeAll()
    }
}

// MARK: - Course en cours (chauffeur)

struct DriverRideView: View {
    @EnvironmentObject var model: DriverModel
    let ride: JSON
    @State private var pin = ""
    @State private var showChat = false
    @State private var confirmCancel = false
    @State private var guideError = ""

    private var status: String { ride.s("status") }
    private var id: String { ride.s("id") }

    var body: some View {
        ScrollView {
            VStack(spacing: 12) {
                MapPane(pins: pins).frame(height: 220).clipShape(RoundedRectangle(cornerRadius: 18))
                    // Course acceptée : le guidage Mapbox intégré (carte + volet comme sur le site) s'ouvre tout seul.
                    .onAppear { NativeGuidance.shared.autoBegin(ride: ride) { guideError = $0 } }
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(title).font(.system(size: 22, weight: .bold)).foregroundColor(Theme.text)
                        Row(title: "Passager", value: ride.o("rider").s("name", "Passager"))
                        Row(title: status != "in_progress" ? "Prise en charge" : stopHere(ride) != nil || stopNext(ride) != nil ? "Arrêt" : "Destination",
                            value: rideTarget(ride).s("address"))
                        Row(title: "Gains estimés", value: euro(ride.o("fare").d("driverEarnings")))
                    }
                }
                Button {
                    guideError = ""
                    NativeGuidance.shared.begin(ride: ride) { guideError = $0 ?? "" }
                } label: { Label("Ouvrir le guidage GPS", systemImage: "location.north.fill") }
                    .buttonStyle(GoldButtonStyle())
                ErrorText(message: guideError)
                if !ride.o("rider").s("phone").isEmpty {
                    Button {
                        let digits = ride.o("rider").s("phone").filter { "+0123456789".contains($0) }
                        if let url = URL(string: "tel://\(digits)") { UIApplication.shared.open(url) }
                    } label: { Label("Appeler le passager", systemImage: "phone.fill") }
                        .buttonStyle(GoldButtonStyle(filled: false))
                }
                Button { showChat = true } label: { Label("Messages", systemImage: "message.fill") }
                    .buttonStyle(GoldButtonStyle(filled: false))
                ErrorText(message: model.error)
                primaryAction
                if status != "in_progress" {
                    Button { confirmCancel = true } label: { Text("Annuler la course") }
                        .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                }
            }.padding(14)
        }
        .sheet(isPresented: $showChat) { ChatView(rideId: id, me: "driver") }
        .alert(isPresented: $confirmCancel) {
            Alert(title: Text("Annuler la course ?"), message: Text("Le passager sera prévenu et la course relancée."),
                  primaryButton: .destructive(Text("Annuler la course")) {
                      Task { _ = await model.rideAction(id, "cancel", body: ["reason": "Annulation par le chauffeur"]) }
                  }, secondaryButton: .cancel(Text("Retour")))
        }
    }

    private var title: String {
        switch status {
        case "accepted": return "En route vers le passager"
        case "arrived": return "Arrivé chez le passager"
        case "in_progress": return "Course en cours"
        default: return "Course"
        }
    }

    @ViewBuilder private var primaryAction: some View {
        if status == "accepted" {
            Button { Task { _ = await model.rideAction(id, "arrive") } } label: { Text("Je suis arrivé") }
                .buttonStyle(GoldButtonStyle()).disabled(model.busy)
        } else if status == "arrived" {
            Field(title: "Code PIN du passager", text: $pin, keyboard: .numberPad)
            Button {
                Task { if await model.rideAction(id, "start", body: ["pin": pin]) { pin = "" } }
            } label: { Text("Démarrer la course") }
                .buttonStyle(GoldButtonStyle()).disabled(model.busy || pin.count < 4)
        } else if status == "in_progress" {
            if let stop = stopHere(ride) {
                Button { Task { _ = await model.rideAction(id, "stop", body: ["action": "leave", "index": stop.i("index")]) } } label: { Text("Repartir") }
                    .buttonStyle(GoldButtonStyle()).disabled(model.busy)
            } else if let stop = stopNext(ride) {
                Button { Task { _ = await model.rideAction(id, "stop", body: ["action": "arrive", "index": stop.i("index")]) } } label: { Text("Arrivé à l’arrêt") }
                    .buttonStyle(GoldButtonStyle()).disabled(model.busy)
            }
            Button { Task { _ = await model.rideAction(id, "complete") } } label: { Text("Terminer la course") }
                .buttonStyle(GoldButtonStyle()).disabled(model.busy)
        }
    }

    private var pins: [MapPin] {
        var out: [MapPin] = []
        let target = rideTarget(ride)
        if target.has("lat") {
            out.append(MapPin(title: status == "in_progress" ? "Arrivée" : "Passager",
                              coordinate: CLLocationCoordinate2D(latitude: target.d("lat"), longitude: target.d("lng")), tint: .systemYellow))
        }
        return out
    }
}

// MARK: - Réservations

struct ReservationsView: View {
    @State private var pending: [JSON] = []
    @State private var accepted: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Réservations") {
            ErrorText(message: error)
            if loading { ProgressView() }
            Text("Acceptées").font(.system(size: 18, weight: .bold)).foregroundColor(Theme.text)
            if accepted.isEmpty && !loading { Text("Aucune réservation acceptée.").foregroundColor(Theme.muted) }
            ForEach(Array(accepted.enumerated()), id: \.offset) { _, r in
                card(r) {
                    Button { act("/drivers/me/accepted-reservations/cancel", r.s("id")) } label: { Text("Me retirer") }
                        .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                }
            }
            Text("Disponibles").font(.system(size: 18, weight: .bold)).foregroundColor(Theme.text).padding(.top, 8)
            if pending.isEmpty && !loading { Text("Aucune réservation disponible.").foregroundColor(Theme.muted) }
            ForEach(Array(pending.enumerated()), id: \.offset) { _, r in
                card(r) {
                    Button { act("/drivers/me/advance-reservations/accept", r.s("id")) } label: { Text("Accepter") }
                        .buttonStyle(GoldButtonStyle())
                }
            }
        }
        .onAppear { load() }
    }

    private func card<Content: View>(_ r: JSON, @ViewBuilder _ actions: () -> Content) -> some View {
        Card {
            VStack(alignment: .leading, spacing: 8) {
                Text(shortDate(r.s("scheduled_at"))).font(.system(size: 16, weight: .bold)).foregroundColor(Theme.accent)
                Text(r.s("pickup_address")).foregroundColor(Theme.text).font(.system(size: 15))
                Text("→ \(r.s("dropoff_address"))").foregroundColor(Theme.text).font(.system(size: 15))
                if r.has("estimated_price") { Text(euro(r.d("estimated_price"))).foregroundColor(Theme.muted) }
                actions()
            }
        }
    }

    private func load() {
        Task {
            do {
                let a = try await NativeAPI.shared.call("GET", "/drivers/me/accepted-reservations")
                accepted = a.a("reservations")
                NativePush.scheduleReminders(accepted)
                let p = try await NativeAPI.shared.call("GET", "/drivers/me/advance-reservations")
                pending = p.a("reservations").isEmpty ? p.a("requests") : p.a("reservations")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func act(_ path: String, _ id: String) {
        Task {
            do { _ = try await NativeAPI.shared.call("POST", path, body: ["id": id]); load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Revenus

struct EarningsView: View {
    @State private var data: JSON = [:]
    @State private var loading = true
    @State private var error = ""

    private func tile(_ value: String, _ label: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(value).font(.system(size: 24, weight: .bold)).foregroundColor(Theme.text)
            Text(label).font(.system(size: 12.5)).foregroundColor(Theme.muted)
        }
        .padding(14).frame(maxWidth: .infinity, alignment: .leading)
        .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1))
    }

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Revenus").font(.system(size: 30, weight: .bold)).foregroundColor(Theme.text).padding(.top, 6)
                    ErrorText(message: error)
                    if loading { ProgressView() }
                    let week = data.o("week")
                    Card {
                        VStack(alignment: .leading, spacing: 8) {
                            Text("AUJOURD’HUI").font(.system(size: 12, weight: .bold)).tracking(1).foregroundColor(Theme.muted)
                            Text(euro(data.o("today").d("earnings"))).font(.system(size: 40, weight: .bold)).foregroundColor(Theme.text)
                            HStack {
                                Text("Cette semaine").foregroundColor(Theme.muted)
                                Spacer()
                                Text(euro(week.d("earnings", week.d("total")))).foregroundColor(Theme.accent).font(.system(size: 15, weight: .bold))
                            }.font(.system(size: 14))
                        }
                    }
                    HStack(spacing: 10) {
                        tile("\(data.o("stats").i("totalTrips"))", "Courses")
                        tile(String(format: "%.2f", data.o("stats").d("rating", 5)), "Note chauffeur")
                    }
                    ForEach(Array(week.a("byDay").enumerated()), id: \.offset) { _, day in
                        HStack {
                            Text(day.s("_id")).foregroundColor(Theme.muted)
                            Spacer()
                            Text(euro(day.d("earnings"))).foregroundColor(Theme.text).font(.system(size: 15, weight: .semibold))
                        }.font(.system(size: 14)).padding(.horizontal, 6)
                    }
                    Text("COURSES DU JOUR").font(.system(size: 13, weight: .bold)).tracking(1).foregroundColor(Theme.muted).padding(.top, 8)
                    ForEach(Array(data.a("recentRides").enumerated()), id: \.offset) { _, r in
                        Card {
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Text("Terminée").font(.system(size: 11.5, weight: .bold)).foregroundColor(Theme.ok)
                                        .padding(.horizontal, 9).padding(.vertical, 3).background(Theme.ok.opacity(0.15)).clipShape(Capsule())
                                    Spacer()
                                }
                                Text(r.o("pickup").s("address")).foregroundColor(Theme.text).font(.system(size: 14.5)).lineLimit(2)
                                Text(r.o("dropoff").s("address")).foregroundColor(Theme.text).font(.system(size: 14.5)).lineLimit(2)
                                HStack {
                                    Text("Vous avez gagné").foregroundColor(Theme.muted).font(.system(size: 13))
                                    Spacer()
                                    Text("+" + euro(r.o("fare").d("driverEarnings"))).foregroundColor(Theme.accent).font(.system(size: 15, weight: .bold))
                                }
                            }
                        }
                    }
                    HStack {
                        Text("Solde").foregroundColor(Theme.text)
                        Spacer()
                        Text(euro(data.o("wallet").d("balance"))).foregroundColor(Theme.accent).font(.system(size: 17, weight: .bold))
                    }
                    .font(.system(size: 16, weight: .semibold)).padding(16).background(Theme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.line, lineWidth: 1))
                    NavigationLink(destination: RidesListView(view: "driver")) { Text("Historique complet") }
                        .buttonStyle(GoldButtonStyle(filled: false))
                }
                .padding(.horizontal, 16).padding(.bottom, 24)
            }
        }
        .navigationBarHidden(true)
        .onAppear {
            Task {
                do { data = try await NativeAPI.shared.call("GET", "/drivers/me/earnings") }
                catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }
}

struct InboxView: View {
    @State private var items: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Assistance") {
            ErrorText(message: error)
            if loading { ProgressView() }
            if !loading && items.isEmpty { Text("Aucun message.").foregroundColor(Theme.muted) }
            ForEach(Array(items.enumerated()), id: \.offset) { _, m in
                Card {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(m.s("subject", m.s("title", "Message"))).font(.system(size: 16, weight: .bold)).foregroundColor(Theme.text)
                        Text(m.s("message", m.s("body", m.s("text")))).foregroundColor(Theme.muted).font(.system(size: 14))
                        if m.has("created_at") { Text(shortDate(m.s("created_at"))).foregroundColor(Theme.muted).font(.system(size: 12)) }
                    }
                }
            }
        }
        .onAppear {
            Task {
                do {
                    let res = try await NativeAPI.shared.call("GET", "/drivers/me/inbox")
                    items = res.a("messages").isEmpty ? res.a("items") : res.a("messages")
                } catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }
}

// MARK: - Journal de l'app (5 appuis sur « Menu »)

struct AppLogView: View {
    @Environment(\.presentationMode) private var presentation
    @State private var lines: [[String: Any]] = []
    @State private var filter = "tout"
    @State private var sharing = false
    private let timer = Timer.publish(every: 1, on: .main, in: .common).autoconnect()

    private var shown: [[String: Any]] {
        let l = filter == "tout" ? lines : lines.filter { ($0["level"] as? String) == filter || (filter == "error" && ($0["level"] as? String) == "crash") }
        return Array(l.reversed())
    }

    private var asText: String {
        "StrasDrive \(AppLog.appVersion) — \(AppLog.model) iOS \(UIDevice.current.systemVersion)\n" +
        lines.map { "\($0["at"] as? String ?? "") [\($0["level"] as? String ?? "")] \($0["message"] as? String ?? "")  (\($0["origin"] as? String ?? ""))" }
            .joined(separator: "\n")
    }

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 10) {
                HStack {
                    Text("Journal de l'app").font(.system(size: 20, weight: .bold)).foregroundColor(Theme.text)
                    Spacer()
                    Button { sharing = true } label: { Image(systemName: "square.and.arrow.up").foregroundColor(Theme.accent) }
                        .accessibilityLabel("Partager le journal")
                    CloseX { presentation.wrappedValue.dismiss() }
                }
                Picker("", selection: $filter) {
                    Text("Tout").tag("tout")
                    Text("Erreurs").tag("error")
                    Text("Crashs").tag("crash")
                }.pickerStyle(SegmentedPickerStyle())
                Text("\(lines.count) lignes gardées sur ce téléphone · envoi au serveur toutes les 5 s")
                    .font(.system(size: 12)).foregroundColor(Theme.muted).frame(maxWidth: .infinity, alignment: .leading)
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        ForEach(Array(shown.enumerated()), id: \.offset) { _, l in
                            let level = l["level"] as? String ?? "info"
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(String((l["at"] as? String ?? "").prefix(19)).replacingOccurrences(of: "T", with: " ")) · \(level.uppercased())")
                                    .font(.system(size: 11, weight: .semibold, design: .monospaced))
                                    .foregroundColor(level == "crash" || level == "error" ? Theme.danger : Theme.muted)
                                Text(l["message"] as? String ?? "").font(.system(size: 13, design: .monospaced))
                                    .foregroundColor(level == "crash" ? Theme.danger : Theme.text).textSelection(.enabled)
                            }
                            .padding(8).frame(maxWidth: .infinity, alignment: .leading)
                            .background(Color.white.opacity(level == "crash" ? 0.08 : 0.04)).clipShape(RoundedRectangle(cornerRadius: 8))
                        }
                    }
                }
            }
            .padding(16)
        }
        .onAppear { lines = AppLog.shared.history() }
        .onReceive(timer) { _ in lines = AppLog.shared.history() }
        .sheet(isPresented: $sharing) { LogShareSheet(text: asText) }
    }
}

private struct LogShareSheet: UIViewControllerRepresentable {
    let text: String
    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: [text], applicationActivities: nil)
    }
    func updateUIViewController(_ vc: UIActivityViewController, context: Context) {}
}
