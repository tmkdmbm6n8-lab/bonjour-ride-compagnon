import SwiftUI
import MapKit
import WebKit

// MARK: - Carte

struct MapPin: Identifiable {
    let id = UUID()
    let title: String
    let coordinate: CLLocationCoordinate2D
    let tint: UIColor
}

// MARK: - Modèle de course passager

@MainActor
final class RiderModel: ObservableObject {
    @Published var ride: JSON?
    @Published var completed: JSON?
    @Published var loaded = false { didSet { if loaded && !oldValue { StartupCover.shared.finish() } } }
    @Published var unread = 0
    @Published var lastMessage: JSON?
    var chatOpen = false
    private var seenDriverMessages = -1
    private var task: Task<Void, Never>?
    /// Prochaine étape du dispatch pendant la recherche : l'appli revient à cette heure-là.
    private var nextAt: Date?

    func start() {
        task?.cancel()
        NativeLive.shared.start()
        NativeLive.shared.onCarMoved = { [weak self] lat, lng, heading in
            guard let self, var current = self.ride else { return }
            var driver = current.o("driver")
            var location: JSON = ["lat": lat, "lng": lng]
            if let heading { location["heading"] = heading }
            driver["location"] = location
            current["driver"] = driver
            self.ride = current
        }
        task = Task {
            while !Task.isCancelled {
                await refresh()
                let live = NativeLive.shared
                await live.waitFor(live.nextDelay(view: "rider", status: ride?.s("status"), nextAt: nextAt))
            }
        }
    }

    func stop() { task?.cancel() }

    func refresh() async {
        do {
            let res = try await NativeAPI.shared.call("GET", "/rides/active?view=rider")
            nextAt = isoDate(res.s("nextAt"))
            if let next = res["ride"] as? JSON {
                let before = ride?.s("status") ?? ""
                let after = next.s("status")
                if !before.isEmpty, before != after {
                    switch after {
                    case "accepted": NativeSound.play("driver-found")
                    case "arrived": NativeSound.play("arrived")
                    case "in_progress": NativeSound.play("started")
                    default: break
                    }
                }
                // Messages du chauffeur : son, vibration, bandeau et compteur (comme le site).
                let fromDriver = next.a("messages").filter { $0.s("from") == "driver" }
                if seenDriverMessages < 0 || ride?.s("id") != next.s("id") { seenDriverMessages = fromDriver.count }
                else if fromDriver.count > seenDriverMessages {
                    let added = fromDriver.count - seenDriverMessages
                    seenDriverMessages = fromDriver.count
                    NativeSound.play("message")
                    if !chatOpen { unread += added; lastMessage = fromDriver.last }
                }
                ride = next
                await MainActor.run { CallCenter.shared.inspect(next, me: "rider") }
            } else if let old = ride {
                seenDriverMessages = -1; unread = 0; lastMessage = nil
                ride = nil
                await loadCompleted(old.s("id"))
            }
            loaded = true
        } catch {
            loaded = true
        }
    }

    private func loadCompleted(_ id: String) async {
        guard !id.isEmpty else { return }
        if let res = try? await NativeAPI.shared.call("GET", "/rides/\(id)") {
            let r = res.has("ride") ? res.o("ride") : res
            if r.s("status") == "completed" { completed = r; NativeSound.play("completed") }
            else if r.s("status") == "cancelled" { NativeSound.play("cancelled") }
        }
    }
}

// MARK: - Racine passager

struct RiderRootView: View {
    @EnvironmentObject var session: Session
    @StateObject private var model = RiderModel()
    @State private var tab = 0

    // Mêmes onglets que le site (Voyager, Favori, Réservation, Récurrents, Menu).
    var body: some View {
        SDTabHost(
            tabs: [
                SDTab(title: "Voyager", icon: "location.north"), SDTab(title: "Favori", icon: "heart"),
                SDTab(title: "Réservation", icon: "calendar.badge.clock"), SDTab(title: "Récurrents", icon: "repeat"),
                SDTab(title: "Menu", icon: "line.3.horizontal"),
            ],
            rider: true,
            pages: [
                AnyView(WebRiderHomeView().environmentObject(model)),
                AnyView(WebFavoriteView()),
                AnyView(WebTransportView()),
                AnyView(WebRecurringView()),
                AnyView(WebRiderMenuView()),
            ],
            selected: $tab
        )
        .accentColor(Theme.accent)
        .onAppear {
            model.start()
            NativeLocation.shared.start(background: false)
        }
        .onDisappear { model.stop() }
    }
}

// MARK: - Accueil passager

struct RiderHomeView: View {
    @EnvironmentObject var model: RiderModel

    var body: some View {
        Group {
            if let ride = model.ride {
                ActiveRideView(ride: ride).environmentObject(model)
            } else if let done = model.completed {
                RateRideView(ride: done) { model.completed = nil }
            } else {
                BookingView().environmentObject(model)
            }
        }
        .navigationBarTitle("StrasDrive", displayMode: .inline)
    }
}

// MARK: - Réservation

struct BookingView: View {
    @EnvironmentObject var model: RiderModel
    @EnvironmentObject var session: Session
    @ObservedObject private var location = NativeLocation.shared
    @State private var pickup: Place?
    @State private var dropoff: Place?
    @State private var estimate: JSON?
    @State private var vehicle = "economy"
    @State private var payment = "wallet"
    @State private var picking: String?
    @State private var loading = false
    @State private var booking = false
    @State private var error = ""
    @State private var web: WebPage?

    private let vehicles: [(String, String)] = [("economy", "Éco"), ("comfort", "Confort"), ("pet", "Animaux"), ("xl", "XL")]

    var body: some View {
        ZStack(alignment: .bottom) {
            MapPane(pins: pins).ignoresSafeArea(edges: .top)
            ScrollView {
                VStack(spacing: 12) {
                    Card {
                        VStack(alignment: .leading, spacing: 10) {
                            addressButton(title: "Départ", place: pickup, tint: Theme.ok) { picking = "pickup" }
                            addressButton(title: "Destination", place: dropoff, tint: Theme.accent) { picking = "dropoff" }
                        }
                    }
                    if loading { ProgressView().padding(8) }
                    if let est = estimate { estimateCard(est) }
                    ErrorText(message: error)
                    if estimate != nil {
                        Button { book() } label: { if booking { ProgressView() } else { Text("Commander · \(euro(selectedTotal))") } }
                            .buttonStyle(GoldButtonStyle()).disabled(booking)
                    }
                }
                .padding(14)
                .background(Theme.bg.opacity(0.96))
                .clipShape(RoundedRectangle(cornerRadius: 22))
            }
            .frame(maxHeight: 470)
        }
        .background(Theme.bg.ignoresSafeArea())
        .sheet(item: Binding(get: { picking.map { PickKind(id: $0) } }, set: { picking = $0?.id })) { kind in
            PlaceSearchView(title: kind.id == "pickup" ? "Point de départ" : "Destination") { place in
                if kind.id == "pickup" { pickup = place } else { dropoff = place }
                refreshEstimate()
            }
        }
        .sheet(item: $web) { page in SafariView(url: page.url) }
        .onAppear { fillPickup() }
        .onChange(of: location.last) { _ in fillPickup() }
    }

    struct PickKind: Identifiable { let id: String }

    private var pins: [MapPin] {
        var out: [MapPin] = []
        if let p = pickup { out.append(MapPin(title: "Départ", coordinate: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lng), tint: .systemGreen)) }
        if let d = dropoff { out.append(MapPin(title: "Destination", coordinate: CLLocationCoordinate2D(latitude: d.lat, longitude: d.lng), tint: .systemYellow)) }
        return out
    }

    private var selectedTotal: Double {
        (estimate?.o("estimates").o(vehicle)).map { $0.d("total") } ?? 0
    }

    private func addressButton(title: String, place: Place?, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                Circle().fill(tint).frame(width: 10, height: 10)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title).font(.system(size: 12)).foregroundColor(Theme.muted)
                    Text(place?.name.isEmpty == false ? place!.name : "Choisir une adresse")
                        .foregroundColor(place == nil ? Theme.muted : .white).font(.system(size: 16, weight: .medium))
                        .lineLimit(1)
                }
                Spacer()
            }
        }
    }

    private func estimateCard(_ est: JSON) -> some View {
        let route = est.o("route")
        let list = vehicles.filter { est.o("estimates").has($0.0) }
        return VStack(spacing: 10) {
            Card {
                VStack(spacing: 8) {
                    Row(title: "Distance", value: kmLabel(route.d("distanceMeters")))
                    Row(title: "Durée estimée", value: minutesLabel(route.d("durationSeconds")))
                }
            }
            ForEach(list, id: \.0) { item in
                let fare = est.o("estimates").o(item.0)
                Button { vehicle = item.0 } label: {
                    HStack {
                        Text(item.1).font(.system(size: 17, weight: .semibold))
                        Spacer()
                        Text(euro(fare.d("total"))).font(.system(size: 17, weight: .bold))
                    }
                    .foregroundColor(vehicle == item.0 ? .black : .white)
                    .padding(16)
                    .background(vehicle == item.0 ? Theme.accent : Theme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                }
            }
            Picker("Paiement", selection: $payment) {
                Text("Portefeuille").tag("wallet")
                Text("Carte").tag("card")
                Text("Espèces").tag("cash")
            }.pickerStyle(SegmentedPickerStyle())
        }
    }

    private func fillPickup() {
        guard pickup == nil, let loc = location.last else { return }
        let c = loc.coordinate
        pickup = Place(name: "Ma position", address: "Ma position", lat: c.latitude, lng: c.longitude)
        Task {
            let res = try? await NativeAPI.shared.call("GET", "/geo/search?reverse=1&lat=\(c.latitude)&lng=\(c.longitude)")
            if let first = res?.a("results").first {
                await MainActor.run { pickup = Place(first); refreshEstimate() }
            }
        }
    }

    private func refreshEstimate() {
        guard let p = pickup, let d = dropoff else { estimate = nil; return }
        loading = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/rides/estimate", body: ["pickup": p.payload, "dropoff": d.payload])
                estimate = res
                if !res.o("estimates").has(vehicle), let firstKey = vehicles.first(where: { res.o("estimates").has($0.0) })?.0 { vehicle = firstKey }
            } catch { self.error = error.localizedDescription; estimate = nil }
            loading = false
        }
    }

    private func book() {
        guard let p = pickup, let d = dropoff else { return }
        booking = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/rides", body: [
                    "pickup": p.payload, "dropoff": d.payload,
                    "vehicleType": vehicle, "paymentMethod": payment,
                    "favorite": false, "deviceKey": InstallKey.value,
                ])
                if res.has("ride") { model.ride = res.o("ride") }
                await model.refresh()
            } catch {
                self.error = error.localizedDescription
            }
            booking = false
        }
    }
}

// MARK: - Course en cours (passager)

struct ActiveRideView: View {
    @EnvironmentObject var model: RiderModel
    let ride: JSON
    @State private var showChat = false
    @State private var confirmCancel = false
    @State private var policy: JSON = [:]
    @State private var error = ""

    private var status: String { ride.s("status") }
    private var driver: JSON { ride.o("driver") }

    var body: some View {
        ZStack {
            Theme.bg.ignoresSafeArea()
            VStack(spacing: 0) {
                MapPane(pins: pins).frame(height: 260)
                ScrollView {
                    VStack(spacing: 12) {
                        Card {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(statusTitle).font(.system(size: 22, weight: .bold)).foregroundColor(Theme.text)
                                if status == "searching" { ProgressView().progressViewStyle(CircularProgressViewStyle(tint: Theme.accent)) }
                                Text(statusDetail).foregroundColor(Theme.muted).font(.system(size: 15))
                            }
                        }
                        if ride.has("driver") { driverCard }
                        if ["accepted", "arrived"].contains(status), !ride.s("pin").isEmpty {
                            Card {
                                VStack(spacing: 6) {
                                    Text("Code PIN à donner au chauffeur").foregroundColor(Theme.muted).font(.system(size: 13))
                                    Text(ride.s("pin")).font(.system(size: 40, weight: .bold, design: .monospaced)).foregroundColor(Theme.accent)
                                }.frame(maxWidth: .infinity)
                            }
                        }
                        Card {
                            VStack(alignment: .leading, spacing: 8) {
                                Row(title: "Départ", value: ride.o("pickup").s("address"))
                                Row(title: "Arrivée", value: ride.o("dropoff").s("address"))
                                Row(title: "Prix", value: euro(ride.o("fare").d("total")))
                            }
                        }
                        ErrorText(message: error)
                        if ["accepted", "arrived", "in_progress"].contains(status) {
                            Button { showChat = true } label: { Label("Message au chauffeur", systemImage: "message.fill") }
                                .buttonStyle(GoldButtonStyle(filled: false))
                            sosRow
                        }
                        if status != "in_progress" {
                            Button { prepareCancel() } label: { Text("Annuler la course") }
                                .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                        }
                    }.padding(14)
                }
            }
        }
        .sheet(isPresented: $showChat) { ChatView(rideId: ride.s("id"), me: "rider") }
        .alert(isPresented: $confirmCancel) {
            let fee = policy.d("fee")
            let msg = policy.b("enabled") && fee > 0 ? "Des frais d’annulation de \(euro(fee)) s’appliquent." : "Voulez-vous vraiment annuler cette course ?"
            return Alert(title: Text("Annuler la course"), message: Text(msg),
                         primaryButton: .destructive(Text("Annuler la course")) { cancel() },
                         secondaryButton: .cancel(Text("Retour")))
        }
    }

    private var pins: [MapPin] {
        var out: [MapPin] = []
        let p = ride.o("pickup"), d = ride.o("dropoff")
        if p.has("lat") { out.append(MapPin(title: "Départ", coordinate: CLLocationCoordinate2D(latitude: p.d("lat"), longitude: p.d("lng")), tint: .systemGreen)) }
        if d.has("lat") { out.append(MapPin(title: "Arrivée", coordinate: CLLocationCoordinate2D(latitude: d.d("lat"), longitude: d.d("lng")), tint: .systemYellow)) }
        let loc = driver.o("location")
        if loc.has("lat") { out.append(MapPin(title: "Chauffeur", coordinate: CLLocationCoordinate2D(latitude: loc.d("lat"), longitude: loc.d("lng")), tint: .white)) }
        return out
    }

    private var statusTitle: String {
        switch status {
        case "searching": return "Recherche d’un chauffeur…"
        case "accepted": return "Votre chauffeur arrive"
        case "arrived": return "Votre chauffeur est arrivé"
        case "in_progress": return "Course en cours"
        case "queued": return "Chauffeur en fin de course"
        default: return "Course"
        }
    }

    private var statusDetail: String {
        switch status {
        case "searching": return "Nous contactons les chauffeurs proches de vous."
        case "accepted": return driver.has("name") ? "\(driver.s("name")) se dirige vers votre point de départ." : ""
        case "arrived": return "Rejoignez-le et donnez-lui votre code PIN."
        case "in_progress": return "Bon trajet !"
        case "queued": return "Votre chauffeur termine une course puis vient vous chercher."
        default: return ""
        }
    }

    private var driverCard: some View {
        let v = driver.o("vehicle")
        return Card {
            VStack(alignment: .leading, spacing: 6) {
                Text(driver.s("name", "Chauffeur")).font(.system(size: 18, weight: .bold)).foregroundColor(Theme.text)
                Text("★ \(String(format: "%.1f", driver.d("rating", 5))) · \(driver.i("totalTrips")) courses").foregroundColor(Theme.muted).font(.system(size: 14))
                let car = [v.s("make"), v.s("model"), v.s("color")].filter { !$0.isEmpty }.joined(separator: " ")
                if !car.isEmpty { Text(car).foregroundColor(Theme.text).font(.system(size: 15)) }
                if !v.s("plate").isEmpty { Text(v.s("plate")).font(.system(size: 17, weight: .bold, design: .monospaced)).foregroundColor(Theme.accent) }
            }
        }
    }

    private var sosRow: some View {
        HStack(spacing: 10) {
            Button { call("17") } label: { Text("Police 17") }.buttonStyle(GoldButtonStyle(filled: false, danger: true))
            Button { call("112") } label: { Text("Urgences 112") }.buttonStyle(GoldButtonStyle(filled: false, danger: true))
        }
    }

    private func call(_ number: String) {
        if let url = URL(string: "tel://\(number)") { UIApplication.shared.open(url) }
    }

    private func prepareCancel() {
        Task {
            policy = (try? await NativeAPI.shared.call("GET", "/rides/\(ride.s("id"))/cancellation-policy")) ?? [:]
            confirmCancel = true
        }
    }

    private func cancel() {
        error = ""
        Task {
            var body: JSON = ["reason": "Annulation par le passager"]
            if policy.b("enabled") { body["expectedCancellationCents"] = Int((policy.d("fee") * 100).rounded()) }
            do {
                _ = try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/cancel", body: body)
                model.ride = nil
                await model.refresh()
            } catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Note de fin de course

struct RateRideView: View {
    let ride: JSON
    let onDone: () -> Void
    @State private var rating = 5
    @State private var outside = false
    @State private var comment = ""
    @State private var error = ""
    @State private var sending = false

    var body: some View {
        Screen("Course terminée") {
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Merci d’avoir voyagé avec StrasDrive").font(.system(size: 20, weight: .bold)).foregroundColor(Theme.text)
                    Row(title: "Total", value: euro(ride.o("fare").d("total")))
                    Row(title: "Trajet", value: "\(ride.o("pickup").s("address")) → \(ride.o("dropoff").s("address"))")
                }
            }
            Card {
                VStack(spacing: 12) {
                    Text("Notez votre chauffeur").foregroundColor(Theme.muted)
                    HStack(spacing: 8) {
                        ForEach(1...5, id: \.self) { n in
                            Button { rating = n } label: {
                                Image(systemName: n <= rating ? "star.fill" : "star").font(.system(size: 32)).foregroundColor(Theme.accent)
                            }
                        }
                    }
                    if rating < 5 { OutsideToggle(on: $outside) }
                    Field(title: "Commentaire (facultatif)", text: $comment)
                }.frame(maxWidth: .infinity)
            }
            ErrorText(message: error)
            Button { send() } label: { if sending { ProgressView() } else { Text("Envoyer ma note") } }
                .buttonStyle(GoldButtonStyle()).disabled(sending)
            Button("Passer") { onDone() }.foregroundColor(Theme.muted).frame(maxWidth: .infinity)
        }
    }

    private func send() {
        sending = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/rides/\(ride.s("id"))/rate", body: ["rating": rating, "comment": comment, "outside": outside && rating < 5])
                onDone()
            } catch { self.error = error.localizedDescription }
            sending = false
        }
    }
}

/// Comme chez Uber : une note basse due à une cause extérieure ne compte pas dans la moyenne du chauffeur.
struct OutsideToggle: View {
    @Binding var on: Bool
    var body: some View {
        Toggle(isOn: $on) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Pas la faute du chauffeur").font(.system(size: 14.5, weight: .semibold)).foregroundColor(.white)
                Text("Bouchons, météo, prix… : sa note ne baissera pas.").font(.system(size: 12.5)).foregroundColor(Theme.muted)
            }
        }.tint(Theme.ok)
    }
}

// MARK: - Chat

struct ChatView: View {
    let rideId: String
    let me: String // "rider" ou "driver"
    @Environment(\.presentationMode) private var presentation
    @State private var messages: [JSON] = []
    @State private var text = ""
    @State private var error = ""
    @State private var task: Task<Void, Never>?
    @State private var pickingPhoto = false
    @StateObject private var voice = VoiceRecorder()
    @ObservedObject private var calls = CallCenter.shared

    var body: some View {
        NavigationView {
            ZStack {
                Theme.bg.ignoresSafeArea()
                VStack(spacing: 0) {
                    ScrollView {
                        VStack(spacing: 8) {
                            ForEach(Array(messages.enumerated()), id: \.offset) { _, m in bubble(m) }
                        }.padding(14)
                    }
                    ErrorText(message: error).padding(.horizontal, 14)
                    HStack(spacing: 10) {
                        Button { pickingPhoto = true } label: { Image(systemName: "photo").foregroundColor(Theme.accent).padding(10) }
                        Button { toggleVoice() } label: {
                            Image(systemName: voice.recording ? "stop.circle.fill" : "mic.fill")
                                .foregroundColor(voice.recording ? Theme.danger : Theme.accent).padding(10)
                        }
                        TextField("Votre message", text: $text)
                            .foregroundColor(Theme.text).padding(12).background(Theme.card)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        Button { send() } label: { Image(systemName: "paperplane.fill").foregroundColor(.black).padding(12).background(Theme.accent).clipShape(Circle()) }
                            .disabled(text.trimmingCharacters(in: .whitespaces).isEmpty)
                    }.padding(12)
                }
            }
            .navigationBarTitle("Messages", displayMode: .inline)
            .navigationBarItems(
                leading: Button { CallCenter.shared.start(ride: rideId, me: me) } label: { Label("Appeler", systemImage: "phone.fill").labelStyle(.titleAndIcon) }
                    .foregroundColor(Theme.accent).disabled(calls.active),
                trailing: Button { presentation.wrappedValue.dismiss() } label: { Image(systemName: "xmark") }.foregroundColor(.white).accessibilityLabel("Fermer")
            )
        }
        .accentColor(Theme.accent)
        .sheet(isPresented: $pickingPhoto) { PhotoPicker { sendPhoto($0) } }
        .onAppear { poll() }
        .onDisappear { task?.cancel() }
    }

    private func sendPhoto(_ data: Data) {
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/rides/\(rideId)/attachment", body: ["mime": "image/jpeg", "data": data.base64EncodedString()])
            } catch { self.error = error.localizedDescription }
        }
    }

    private func bubble(_ m: JSON) -> some View {
        let mine = m.s("from") == me
        let kind = m.s("type")
        return HStack {
            if mine { Spacer() }
            if kind == "image" || kind == "audio" {
                ChatMediaView(rideId: rideId, message: m, mine: mine)
            } else {
                Text(kind == "location" ? "📍 Position partagée" : m.s("text")).foregroundColor(mine ? .black : .white).padding(10)
                    .background(mine ? Theme.accent : Theme.card).clipShape(RoundedRectangle(cornerRadius: 14))
            }
            if !mine { Spacer() }
        }
    }

    private func toggleVoice() {
        if !voice.recording { voice.start(); return }
        guard let (data, seconds) = voice.stop() else { error = "Enregistrement trop long ou vide."; return }
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/rides/\(rideId)/attachment", body: [
                    "mime": "audio/mp4", "data": data.base64EncodedString(), "duration": seconds,
                ])
            } catch { self.error = error.localizedDescription }
        }
    }

    private func poll() {
        task?.cancel()
        task = Task {
            while !Task.isCancelled {
                if let res = try? await NativeAPI.shared.call("GET", "/rides/\(rideId)/messages") {
                    await MainActor.run { messages = res.a("messages") }
                }
                try? await Task.sleep(nanoseconds: 2_500_000_000)
            }
        }
    }

    private func send() {
        let t = text.trimmingCharacters(in: .whitespaces)
        guard !t.isEmpty else { return }
        text = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/rides/\(rideId)/messages", body: ["text": t])
                if let res = try? await NativeAPI.shared.call("GET", "/rides/\(rideId)/messages") { messages = res.a("messages") }
            } catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Historique des courses (passager et chauffeur)

struct RidesListView: View {
    let view: String
    @State private var rides: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Mes courses") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if !loading && rides.isEmpty && error.isEmpty { Text("Aucune course pour le moment.").foregroundColor(Theme.muted) }
            ForEach(Array(rides.enumerated()), id: \.offset) { _, r in
                NavigationLink(destination: RideDetailView(ride: r, view: view)) {
                    Card {
                        VStack(alignment: .leading, spacing: 6) {
                            HStack {
                                Text(shortDate(r.s("createdAt"))).foregroundColor(Theme.muted).font(.system(size: 13))
                                Spacer()
                                Text(statusLabel(r.s("status"))).font(.system(size: 13, weight: .semibold)).foregroundColor(statusColor(r.s("status")))
                            }
                            Text(r.o("pickup").s("address")).foregroundColor(Theme.text).font(.system(size: 15)).lineLimit(1)
                            Text("→ \(r.o("dropoff").s("address"))").foregroundColor(Theme.text).font(.system(size: 15)).lineLimit(1)
                            Text(view == "driver" ? euro(r.o("fare").d("driverEarnings", r.o("fare").d("total"))) : euro(r.o("fare").d("total")))
                                .foregroundColor(Theme.accent).font(.system(size: 16, weight: .bold))
                        }
                    }
                }
            }
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/rides?view=\(view)&limit=50")
                rides = res.a("rides")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }
}

func statusLabel(_ s: String) -> String {
    switch s {
    case "completed": return "Terminée"
    case "cancelled": return "Annulée"
    case "searching": return "Recherche"
    case "accepted": return "Acceptée"
    case "arrived": return "Arrivé"
    case "in_progress": return "En cours"
    case "queued": return "En attente"
    default: return s
    }
}

func statusColor(_ s: String) -> Color {
    switch s {
    case "completed": return Theme.ok
    case "cancelled": return Theme.danger
    default: return Theme.accent
    }
}

struct RideDetailView: View {
    let ride: JSON
    let view: String
    @State private var web: WebPage?

    var body: some View {
        Screen("Détail de la course") {
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Row(title: "Date", value: shortDate(ride.s("createdAt")))
                    Row(title: "Statut", value: statusLabel(ride.s("status")))
                    Row(title: "Départ", value: ride.o("pickup").s("address"))
                    Row(title: "Arrivée", value: ride.o("dropoff").s("address"))
                    Row(title: "Distance", value: kmLabel(ride.o("route").d("distanceMeters")))
                    Row(title: "Durée", value: minutesLabel(ride.o("route").d("durationSeconds")))
                    Row(title: "Total", value: euro(ride.o("fare").d("total")))
                    if view == "driver" { Row(title: "Gains", value: euro(ride.o("fare").d("driverEarnings"))) }
                }
            }
            if ride.s("status") == "completed" {
                Button { WebFallback.open("/rides/\(ride.s("id"))") } label: { Text("Voir la facture") }
                    .buttonStyle(GoldButtonStyle(filled: false))
            }
        }
        .sheet(item: $web) { page in SafariView(url: page.url) }
    }
}

// MARK: - Portefeuille

struct WalletView: View {
    @EnvironmentObject var session: Session
    @State private var balance: Double = 0
    @State private var transactions: [JSON] = []
    @State private var loading = true
    @State private var error = ""
    @State private var paying = false
    @State private var form: PayForm?

    var body: some View {
        Screen("Portefeuille") {
            Card {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Solde").foregroundColor(Theme.muted).font(.system(size: 14))
                    Text(euro(balance)).font(.system(size: 34, weight: .bold)).foregroundColor(Theme.accent)
                }
            }
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Recharger").foregroundColor(Theme.muted).font(.system(size: 13))
                    HStack(spacing: 8) {
                        ForEach([10, 20, 50, 100], id: \.self) { amount in
                            Button { topUp(amount) } label: { Text("\(amount) €") }
                                .buttonStyle(GoldButtonStyle(filled: false)).disabled(paying)
                        }
                    }
                }
            }
            NavigationLink(destination: CardsView()) { Text("Mes cartes bancaires") }
                .buttonStyle(GoldButtonStyle(filled: false))
            ErrorText(message: error)
            if loading { ProgressView() }
            ForEach(Array(transactions.enumerated()), id: \.offset) { _, t in
                Card {
                    HStack {
                        VStack(alignment: .leading, spacing: 3) {
                            Text(label(t.s("type"))).foregroundColor(Theme.text).font(.system(size: 15, weight: .medium))
                            Text(shortDate(t.s("created_at"))).foregroundColor(Theme.muted).font(.system(size: 12))
                        }
                        Spacer()
                        Text("\(t.d("amount") >= 0 ? "+" : "−")\(euro(abs(t.d("amount"))))")
                            .foregroundColor(t.d("amount") >= 0 ? Theme.ok : .white).font(.system(size: 15, weight: .bold))
                    }
                }
            }
        }
        .sheet(item: $form) { f in PaySheet(form: f) { _ in finishTopUp(f.session) } }
        .onAppear { load() }
    }

    private func topUp(_ amount: Int) {
        paying = true; error = ""
        Task {
            do {
                let res = try await NativeAPI.shared.call("POST", "/wallet/checkout", body: [
                    "amount": amount, "inApp": true, "origin": "https://strasdrive.fr",
                ])
                form = try PayForm(title: "Recharger \(amount) €", button: "Payer \(amount) €", type: "checkout", from: res)
            } catch { self.error = error.localizedDescription }
            paying = false
        }
    }

    private func finishTopUp(_ id: String) {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/wallet/checkout?session_id=\(id)&hosted=1")
                if !res.b("paid") { error = res.s("error", "Paiement en cours de vérification : votre solde sera mis à jour dès sa confirmation.") }
            } catch { self.error = error.localizedDescription }
            await session.refreshUser()
            load()
        }
    }

    private func label(_ type: String) -> String {
        switch type {
        case "topup": return "Recharge"
        case "ride_payment": return "Course"
        case "ride_earning": return "Gain de course"
        case "cash_commission": return "Course en espèces"
        case "payout": return "Virement"
        case "refund": return "Remboursement"
        default: return type.isEmpty ? "Opération" : type
        }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/wallet")
                balance = res.o("wallet").d("balance")
                transactions = res.a("transactions")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }
}

// MARK: - Profil (commun passager / chauffeur)

struct ProfileView: View {
    @EnvironmentObject var session: Session
    @State private var name = ""
    @State private var phone = ""
    @State private var message = ""
    @State private var saving = false
    @State private var legal: WebPage?
    @State private var confirmSignOut = false

    var body: some View {
        Screen("Profil") {
            Card {
                VStack(alignment: .leading, spacing: 4) {
                    Text(session.name.isEmpty ? "Mon compte" : session.name).font(.system(size: 22, weight: .bold)).foregroundColor(Theme.text)
                    Text(session.user.s("email")).foregroundColor(Theme.muted)
                    Text("★ \(String(format: "%.2f", session.user.o("rating").d("average", 5)).replacingOccurrences(of: ".", with: ","))").foregroundColor(Theme.accent)
                }
            }
            Field(title: "Nom", text: $name)
            Field(title: "Téléphone", text: $phone, keyboard: .phonePad)
            Text(message).foregroundColor(Theme.ok).font(.system(size: 14))
            Button { save() } label: { if saving { ProgressView() } else { Text("Enregistrer") } }
                .buttonStyle(GoldButtonStyle()).disabled(saving)
            Group {
            if session.canDrive {
                Button { session.setDriverMode(!session.driverMode) } label: {
                    Text(session.driverMode ? "Passer en mode passager" : "Passer en mode chauffeur")
                }.buttonStyle(GoldButtonStyle(filled: false))
            }
            // L’administration n’est accessible que depuis un navigateur (jamais dans l’appli).
            if !session.canDrive && !session.isAdmin {
                NavigationLink(destination: BecomeDriverView()) { Text("Devenir chauffeur") }
                    .buttonStyle(GoldButtonStyle(filled: false))
            }
            Group {
                NavigationLink(destination: RidesListView(view: "rider")) { linkLabel("Mes courses") }
                NavigationLink(destination: WalletView()) { linkLabel("Portefeuille") }
                NavigationLink(destination: TransportBoardView()) { linkLabel("Arrivées gare et aéroport") }
                NavigationLink(destination: FavoriteView()) { linkLabel("Mon chauffeur favori") }
                NavigationLink(destination: DebtsView()) { linkLabel("Solde à régulariser") }
                NavigationLink(destination: SupportView()) { linkLabel("Assistance") }
            }
            }
            Group {
                linkRow("Aide et contact", "https://strasdrive.fr/contact")
                linkRow("Conditions d’utilisation", "https://strasdrive.fr/terms")
                linkRow("Politique de confidentialité", "https://strasdrive.fr/privacy")
                linkRow("Mentions légales", "https://strasdrive.fr/mentions-legales")
            }
            Group {
                NavigationLink(destination: PrivacyView()) { Text("Données personnelles et suppression du compte") }
                    .buttonStyle(GoldButtonStyle(filled: false))
                Button { confirmSignOut = true } label: { Text("Se déconnecter") }
                    .buttonStyle(GoldButtonStyle(filled: false, danger: true))
            }
        }
        .onAppear { name = session.name; phone = session.user.s("phone") }
        .sheet(item: $legal) { page in SafariView(url: page.url) }
        .alert(isPresented: $confirmSignOut) {
            Alert(title: Text("Se déconnecter ?"), primaryButton: .destructive(Text("Se déconnecter")) { session.signOut() }, secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func linkLabel(_ title: String) -> some View {
        HStack { Text(title).foregroundColor(Theme.text); Spacer(); Image(systemName: "chevron.right").foregroundColor(Theme.muted) }
            .padding(14).background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 12))
    }

    private func linkRow(_ title: String, _ url: String) -> some View {
        Button { legal = WebPage(url: URL(string: url)!) } label: {
            HStack { Text(title).foregroundColor(Theme.text); Spacer(); Image(systemName: "chevron.right").foregroundColor(Theme.muted) }
                .padding(14).background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 12))
        }
    }

    private func save() {
        saving = true; message = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("PATCH", "/users/me", body: ["name": name, "phone": phone])
                await session.refreshUser()
                message = "Profil enregistré."
            } catch { message = error.localizedDescription }
            saving = false
        }
    }
}


// MARK: - Formulaire de carte dans l'app

/// Ce qu'il faut au formulaire : type (« setup » = enregistrer une carte, « checkout » = payer), clé publique et secret du paiement.
struct PayForm: Identifiable {
    let id = UUID()
    let title: String
    let button: String
    let type: String
    let publicKey: String
    let secret: String
    var email = ""
    var session = ""

    init(title: String, button: String, type: String, from res: JSON) throws {
        guard !res.s("clientSecret").isEmpty, !res.s("publicKey").isEmpty else { throw NativeError(message: res.s("error", "Paiement indisponible pour le moment.")) }
        self.title = title; self.button = button; self.type = type
        publicKey = res.s("publicKey"); secret = res.s("clientSecret"); email = res.s("email"); session = res.s("sessionId")
    }

    var url: URL? {
        var safe = CharacterSet.alphanumerics; safe.insert(charactersIn: "-_.")
        let values = [("type", type), ("k", publicKey), ("s", secret), ("label", button), ("email", email)]
        let hash = values.map { "\($0.0)=\($0.1.addingPercentEncoding(withAllowedCharacters: safe) ?? "")" }.joined(separator: "&")
        return URL(string: "https://strasdrive.fr/pay.html#\(hash)")
    }
}

/// Fenêtre de l'app : titre, X, et seulement les champs de carte sécurisés de Stripe à l'intérieur.
struct PaySheet: View {
    let form: PayForm
    /// Identifiant de la carte (enregistrement) ou texte vide (paiement).
    let onDone: (String) -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var ready = false

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(form.title).font(.system(size: 22, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                Spacer()
                Button { presentation.wrappedValue.dismiss() } label: {
                    Image(systemName: "xmark").font(.system(size: 16, weight: .medium)).foregroundColor(.white)
                        .frame(width: 44, height: 44).background(Circle().fill(Theme.raised))
                }.accessibilityLabel("Fermer")
            }.padding(.horizontal, 18).padding(.top, 18).padding(.bottom, 12)
            ZStack {
                PayWebView(form: form, onReady: { ready = true }) { card in
                    presentation.wrappedValue.dismiss()
                    onDone(card)
                }
                if !ready { Color.black; ProgressView().tint(.white) }
            }
        }
        .background(Color.black.ignoresSafeArea())
        .preferredColorScheme(.dark)
    }
}

private struct PayWebView: UIViewRepresentable {
    let form: PayForm
    let onReady: () -> Void
    let onDone: (String) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "pay")
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false; web.backgroundColor = .black; web.scrollView.backgroundColor = .black
        web.navigationDelegate = context.coordinator; web.uiDelegate = context.coordinator
        if let url = form.url { web.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData)) }
        return web
    }
    func updateUIView(_ web: WKWebView, context: Context) {}
    static func dismantleUIView(_ web: WKWebView, coordinator: Coordinator) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "pay")
    }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        private let view: PayWebView
        private var finished = false
        init(_ view: PayWebView) { self.view = view }

        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            // Seule notre page a le droit de parler à l'app (jamais le cadre de la banque).
            guard message.frameInfo.isMainFrame, message.frameInfo.securityOrigin.host == "strasdrive.fr",
                  let text = message.body as? String, let data = text.data(using: .utf8),
                  let m = try? JSONSerialization.jsonObject(with: data) as? JSON else { return }
            if m.s("type") == "ready" { view.onReady() }
            if m.s("type") == "done", !finished { finished = true; view.onDone(m.s("paymentMethod")) }
        }
        /// L'app de la banque s'ouvre dehors ; ses pages de vérification restent dans la fenêtre.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url, let scheme = url.scheme?.lowercased(), !["https", "http", "about", "data", "blob"].contains(scheme) else { decisionHandler(.allow); return }
            if action.targetFrame?.isMainFrame ?? true { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { view.onReady() }
        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            view.onReady()
            webView.loadHTMLString("<meta name=viewport content='width=device-width'><body style='background:#000;color:#a4a9b4;font:16px -apple-system;text-align:center;padding:40px 24px'>Connexion impossible. Vérifiez votre réseau, fermez cette fenêtre puis réessayez.", baseURL: nil)
        }
        /// Lien ouvert dans un nouvel onglet (conditions de Stripe) : navigateur du téléphone.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url, url.scheme == "https" { UIApplication.shared.open(url) }
            return nil
        }
    }
}

/// Ajout d'une carte du passager : même parcours depuis « Mes cartes » et depuis la commande.
enum RiderCards {
    static func form() async throws -> PayForm {
        try PayForm(title: "Ajouter une carte", button: "Enregistrer la carte", type: "setup", from: try await NativeAPI.shared.call("POST", "/rider/cards/setup", body: [:]))
    }
    static func save(_ card: String) async throws {
        _ = try await NativeAPI.shared.call("POST", "/rider/cards/save", body: ["paymentMethodId": card, "isDefault": true])
    }
    static func label(_ c: JSON) -> String { "\(c.s("brand").capitalized) •••• \(c.s("last4"))" }
}

// MARK: - Cartes bancaires

struct CardsView: View {
    @State private var cards: [JSON] = []
    @State private var loading = true
    @State private var error = ""
    @State private var form: PayForm?

    var body: some View {
        Screen("Mes cartes") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if !loading && cards.isEmpty { Text("Aucune carte enregistrée.").foregroundColor(Theme.muted) }
            ForEach(Array(cards.enumerated()), id: \.offset) { _, c in
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text("\(c.s("brand").capitalized) •••• \(c.s("last4"))").foregroundColor(Theme.text).font(.system(size: 17, weight: .semibold))
                            Spacer()
                            if c.b("is_default") { Text("Par défaut").foregroundColor(Theme.accent).font(.system(size: 13, weight: .semibold)) }
                        }
                        Text("Expire \(String(format: "%02d", c.i("exp_month")))/\(c.i("exp_year"))").foregroundColor(Theme.muted).font(.system(size: 13))
                        HStack(spacing: 10) {
                            if !c.b("is_default") {
                                Button { act("/rider/cards/default", c.s("id")) } label: { Text("Par défaut") }
                                    .buttonStyle(GoldButtonStyle(filled: false))
                            }
                            Button { act("/rider/cards/delete", c.s("id")) } label: { Text("Supprimer") }
                                .buttonStyle(GoldButtonStyle(filled: false, danger: true))
                        }
                    }
                }
            }
            Button { addCard() } label: { Text("Ajouter une carte") }
                .buttonStyle(GoldButtonStyle())
        }
        .sheet(item: $form) { f in PaySheet(form: f) { card in finishSetup(card) } }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do { cards = try await NativeAPI.shared.call("GET", "/rider/cards").a("cards") }
            catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func act(_ path: String, _ id: String) {
        Task {
            do { _ = try await NativeAPI.shared.call("POST", path, body: ["cardId": id]); load() }
            catch { self.error = error.localizedDescription }
        }
    }

    private func addCard() {
        error = ""
        Task {
            do {
                form = try await RiderCards.form()
            } catch { self.error = error.localizedDescription }
        }
    }

    private func finishSetup(_ card: String) {
        Task {
            do { try await RiderCards.save(card) } catch { self.error = error.localizedDescription }
            load()
        }
    }
}
