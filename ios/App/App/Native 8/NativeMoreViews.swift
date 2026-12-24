import SwiftUI
import UniformTypeIdentifiers
import CoreImage.CIFilterBuiltins

// MARK: - Virements

/// Virement gratuit du lundi, demande anticipée, compte bancaire, virements reçus.
struct PayoutsView: View {
    @State private var status: JSON = [:]
    @State private var error = ""
    @State private var note = ""
    @State private var busy = false
    @State private var asking = false
    @State private var moves = false
    @State private var all = false

    private var balance: Double { status.d("balance") }
    private var ready: Bool { status.b("configured") && status.b("connected") && status.b("detailsSubmitted") && status.b("payoutsEnabled") }
    private var pending: JSON? { status.o("withdrawals").a("requests").first { ["pending", "processing"].contains($0.s("status")) } }
    private var canAsk: Bool { ready && status.b("canCashOut") && status.o("withdrawals").b("available") && pending == nil && balance >= 10 }

    /// Mêmes frais que src/lib/withdrawals.js.
    static func fee(_ debit: Double) -> Double { max(1, ((max(0.5, (debit * 0.01 * 100).rounded() / 100) + 0.5) * 100).rounded() / 100) }
    private static func parisDay(_ iso: String) -> String { webFormatIso(iso, "yyyy-MM-dd") }

    var body: some View {
        Screen("Virements") {
            if status.isEmpty {
                ErrorText(message: error)
                if error.isEmpty { ProgressView().tint(.white).frame(maxWidth: .infinity) } else { RPButton(title: "Réessayer", white: false) { Task { await load() } } }
            } else { content }
        }
        .task { await load() }
        .sheet(isPresented: $asking) { WithdrawSheet(balance: balance) { note = "Demande envoyée. L’équipe la valide avant l’envoi."; Task { await load() } } }
        .sheet(isPresented: $moves) { BalanceMovesView() }
    }

    @ViewBuilder private var content: some View {
        let monday = Self.parisDay(status.s("nextPayoutAt")), today = WebEarningsView.parisDay()
        let days = (0..<7).map { WebEarningsView.parisDay($0 - 6, from: monday) }
        let left = Self.gap(today, monday)
        RPBox {
            VStack(alignment: .leading, spacing: 0) {
                Text(balance < 0 ? "À reprendre sur vos prochaines courses" : "Prochain virement").font(.system(size: 14)).foregroundColor(Theme.muted)
                HStack(alignment: .firstTextBaseline) {
                    Text(euro(balance)).font(.system(size: 38, weight: .bold)).foregroundColor(balance < 0 ? Theme.danger : .white).lineLimit(1).minimumScaleFactor(0.6)
                    Spacer()
                    Text(left == 1 ? "demain" : "dans \(left) jours").font(.system(size: 15)).foregroundColor(.white)
                }
                HStack(spacing: 0) {
                    ForEach(Array(days.enumerated()), id: \.offset) { index, day in
                        VStack(spacing: 7) {
                            Text(["M", "M", "J", "V", "S", "D", "L"][index]).font(.system(size: 12)).foregroundColor(Theme.muted)
                            Text("\(Int(day.suffix(2)) ?? 0)").font(.system(size: 14, weight: .bold)).foregroundColor(day == monday || day == today ? .black : Theme.muted)
                                .frame(width: 36, height: 36).background(Circle().fill(day == monday ? Theme.ok : day == today ? Color.white : Color(sd: 0x242428)))
                        }.frame(maxWidth: .infinity)
                    }
                }.padding(.vertical, 14)
                RPLine()
                HStack(spacing: 8) {
                    Image(systemName: "checkmark.circle").foregroundColor(Theme.ok)
                    Text("Virement gratuit").font(.system(size: 15, weight: .bold)).foregroundColor(Theme.ok)
                    Text("chaque lundi").font(.system(size: 13.5)).foregroundColor(Theme.muted)
                }.padding(.top, 14)
            }.padding(.vertical, 16)
        }
        ErrorText(message: error)
        if !note.isEmpty { Text(note).font(.system(size: 14.5)).foregroundColor(Theme.ok) }
        RPBox {
            HStack(spacing: 12) {
                Image(systemName: "bolt").font(.system(size: 18)).foregroundColor(.white).frame(width: 24)
                RPText(title: "Sans attendre lundi", detail: early)
                if let p = pending {
                    Text(p.s("status") == "pending" ? "En attente" : "En route").font(.system(size: 13, weight: .bold)).foregroundColor(Theme.warning)
                        .padding(.horizontal, 12).padding(.vertical, 7).background(Capsule().fill(Theme.warning.opacity(0.17)))
                } else { RPSmall(title: "Demander", white: true) { asking = true }.disabled(!canAsk).opacity(canAsk ? 1 : 0.4) }
            }.frame(minHeight: 68)
        }
        RPBox {
            if status.b("configured") {
                DPLink(icon: "building.columns", title: "Compte bancaire", value: bank, tint: ready ? Theme.muted : Theme.warning, action: onboard).disabled(busy)
                RPLine()
            }
            DPLink(icon: "list.number", title: "Mouvements du solde") { moves = true }
        }
        let list = status.a("payouts")
        if !list.isEmpty {
            HStack {
                RPTitle(text: "Virements reçus")
                if list.count > 3 && !all { Button("Tout voir") { all = true }.font(.system(size: 14)).foregroundColor(Theme.muted) }
            }
            RPBox {
                ForEach(Array(list.prefix(all ? 100 : 3).enumerated()), id: \.offset) { index, p in
                    let state = Self.state(p)
                    if index > 0 { RPLine() }
                    HStack(spacing: 12) {
                        RPIcon(icon: "building.columns")
                        RPText(title: upperFirst(webFormatIso(p.s("created_at"), "EEEE d MMMM")), detail: state.0 + (p.d("fee") > 0 ? " · frais \(euro(p.o("bank").has("charged_fee_cents") ? p.o("bank").d("charged_fee_cents") / 100 : p.d("fee")))" : ""), tint: state.1)
                        Text(euro(p.d("amount"))).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
                    }.frame(minHeight: 66)
                }
            }
        }
    }

    private var early: String {
        if let p = pending { return "\(euro(p.d("debit"))) · frais \(euro(p.d("fee")))" }
        if canAsk { return "Frais \(euro(Self.fee(balance)))" }
        return !ready ? "Ajoutez d’abord votre compte bancaire" : balance < 10 ? "À partir de 10 € de solde" : "Bientôt disponible"
    }
    private var bank: String {
        if !status.b("connected") || !status.b("detailsSubmitted") { return "Ajouter" }
        if !status.b("payoutsEnabled") { return "En vérification" }
        return status.s("bankLast4").isEmpty ? "Ajouté" : "•••• \(status.s("bankLast4"))"
    }
    private static func gap(_ from: String, _ to: String) -> Int {
        let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.timeZone = TimeZone(identifier: "UTC"); f.dateFormat = "yyyy-MM-dd"
        guard let a = f.date(from: from), let b = f.date(from: to) else { return 0 }
        return Int((b.timeIntervalSince(a) / 86_400).rounded())
    }
    private static func state(_ p: JSON) -> (String, Color) {
        let bank = p.o("bank").s("bank_status")
        if ["failed", "canceled", "reversed"].contains(bank) || p.s("status") == "failed" { return ("Refusé, recrédité", Theme.danger) }
        if bank == "manual_review" { return ("Vérification en cours", Theme.warning) }
        if bank.isEmpty ? p.s("status") == "paid" : bank == "paid" { return ("Reçu", Theme.muted) }
        return ("En route", Theme.warning)
    }

    private func load() async {
        do { status = try await NativeAPI.shared.call("GET", "/drivers/me/payouts"); error = "" }
        catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
    private func onboard() {
        busy = true; error = ""
        Task {
            do { AppPage.open(try await NativeAPI.shared.call("POST", "/drivers/me/payouts", body: ["action": "onboard"]).s("url")) }
            catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

private struct WithdrawSheet: View {
    let balance: Double
    let onSent: () -> Void
    @Environment(\.presentationMode) private var presentation
    @State private var text = ""
    @State private var busy = false
    @State private var error = ""

    private var amount: Double? {
        let clean = text.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: ",", with: ".")
        guard clean.range(of: #"^\d+(\.\d{1,2})?$"#, options: .regularExpression) != nil, let value = Double(clean) else { return nil }
        return value
    }
    private var problem: String {
        guard !text.isEmpty else { return "" }
        guard let value = amount else { return "Indiquez un montant avec deux décimales au maximum." }
        if value < 10 { return "Le minimum de retrait est de 10 €." }
        return (value * 100).rounded() > (balance * 100).rounded() ? "Le montant dépasse votre solde disponible." : ""
    }
    var body: some View {
        ZStack {
            Theme.card.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 14) {
                HStack { Text("Sans attendre lundi").font(.system(size: 21, weight: .bold)).foregroundColor(.white); Spacer(); CloseX { presentation.wrappedValue.dismiss() } }
                Field(title: "Montant en euros", text: $text, keyboard: .decimalPad)
                if let value = amount, problem.isEmpty {
                    let fee = PayoutsView.fee(value)
                    VStack(spacing: 0) { DPRow(label: "Frais, au maximum", value: euro(fee)); RPLine(); DPRow(label: "Vous recevez", value: euro(value - fee), tint: Theme.ok) }
                } else if !problem.isEmpty { Text(problem).font(.system(size: 14)).foregroundColor(Theme.warning) }
                ErrorText(message: error)
                RPButton(title: "Envoyer la demande", busy: busy, action: send).disabled(amount == nil || !problem.isEmpty).opacity(amount == nil || !problem.isEmpty ? 0.5 : 1)
                DPNote(text: "L’équipe valide la demande. Le virement du lundi reste gratuit.")
                Spacer()
            }.padding(18)
        }
        .preferredColorScheme(.dark)
        .onAppear { if text.isEmpty { text = String(format: "%.2f", balance).replacingOccurrences(of: ".", with: ",") } }
    }
    private func send() {
        busy = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/drivers/me/payouts", body: ["action": "request", "amount": text])
                onSent(); presentation.wrappedValue.dismiss()
            } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

private struct BalanceMovesView: View {
    @Environment(\.presentationMode) private var presentation
    @State private var moves: [JSON] = []
    @State private var loading = true
    @State private var error = ""
    private static let names = ["topup": "Recharge", "ride_payment": "Paiement de course", "ride_earning": "Gain de course", "tip": "Pourboire", "refund": "Remboursement", "cancellation_fee": "Frais d’annulation", "payout": "Virement vers votre banque", "payout_fee": "Frais de retrait", "payout_reversal": "Virement refusé, recrédité", "cash_commission": "Commission, course en espèces"]
    var body: some View {
        Screen("Mouvements du solde", onClose: { presentation.wrappedValue.dismiss() }) {
            ErrorText(message: error)
            if loading { ProgressView().tint(.white).frame(maxWidth: .infinity) }
            else if moves.isEmpty && error.isEmpty { RPEmpty(text: "Aucun mouvement pour le moment.") }
            if !moves.isEmpty {
                RPBox {
                    ForEach(Array(moves.enumerated()), id: \.offset) { index, m in
                        let amount = m.d("amount"), date = m.o("ride").s("date")
                        if index > 0 { RPLine() }
                        HStack(spacing: 12) {
                            RPText(title: Self.names[m.s("type")] ?? "Opération", detail: webFormatIso(date.isEmpty ? m.s("createdAt", m.s("created_at")) : date, "d MMM, HH:mm") + (m.s("type") == "cash_commission" && m.o("ride").d("total") > 0 ? " · course \(euro(m.o("ride").d("total")))" : ""))
                            Text("\(amount > 0 ? "+" : "−")\(euro(abs(amount)))").font(.system(size: 15, weight: .bold)).foregroundColor(amount > 0 ? Theme.ok : .white)
                        }.frame(minHeight: 60)
                    }
                }
            }
        }
        .preferredColorScheme(.dark)
        .task {
            do { moves = try await NativeAPI.shared.call("GET", "/wallet").a("transactions") } catch { self.error = error.localizedDescription }
            loading = false
        }
    }
}

// MARK: - Application GPS du chauffeur

/// Applications GPS proposées en plus de la carte StrasDrive. Le choix reste sur ce téléphone, là où l'application est installée.
enum NavApp: String, CaseIterable, Identifiable {
    case google, waze, apple
    static let key = "sd-nav-app"
    var id: String { rawValue }
    var title: String { self == .google ? "Google Maps" : self == .waze ? "Waze" : "Plans" }
    var symbol: String { self == .google ? "mappin.and.ellipse" : self == .waze ? "point.topleft.down.curvedto.point.bottomright.up" : "safari" }

    /// Lance le trajet dans l'application, jamais dans une page web. `missing` si elle n'est pas installée.
    @MainActor func open(_ target: JSON, missing: @escaping () -> Void) {
        let known = target.has("lat") && target.has("lng")
        let place = known ? "\(target.d("lat")),\(target.d("lng"))" : (target.s("address").addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "")
        let links: [String]
        switch self {
        case .google: links = ["comgooglemapsurl://www.google.com/maps/dir/?api=1&destination=\(place)&travelmode=driving&dir_action=navigate", "comgooglemaps://?daddr=\(place)&directionsmode=driving"]
        case .waze: links = ["waze://?\(known ? "ll" : "q")=\(place)&navigate=yes"]
        case .apple: links = ["maps://?daddr=\(place)&dirflg=d"]
        }
        Self.tryOpen(links, missing)
    }

    @MainActor private static func tryOpen(_ links: [String], _ missing: @escaping () -> Void) {
        guard let first = links.first, let url = URL(string: first) else { missing(); return }
        UIApplication.shared.open(url, options: [:]) { done in
            if !done { Task { @MainActor in tryOpen(Array(links.dropFirst()), missing) } }
        }
    }
}

/// Icône officielle si l'image « nav-google », « nav-waze » ou « nav-apple » est dans l'app ; sinon un dessin neutre.
struct NavAppIcon: View {
    let app: NavApp
    var size: CGFloat = 44
    var body: some View {
        Group {
            if let real = UIImage(named: "nav-" + app.rawValue) { Image(uiImage: real).resizable().scaledToFill() }
            else { Image(systemName: app.symbol).font(.system(size: size * 0.48, weight: .semibold)).foregroundColor(.black).frame(width: size, height: size).background(Color(sd: 0xE9EAEE)) }
        }
        .frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: size * 0.25, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: size * 0.25, style: .continuous).stroke(Color(sd: 0x3A3A40), lineWidth: 1))
    }
}

/// Choix de l'application GPS (Préférences de course).
struct NavAppSheet: View {
    @Binding var chosen: String
    let close: () -> Void
    var body: some View {
        ZStack {
            Theme.card.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 8) {
                HStack { Text("Application GPS").font(.system(size: 21, weight: .bold)).foregroundColor(.white); Spacer(); CloseX { close() } }.padding(.bottom, 8)
                row(nil)
                ForEach(NavApp.allCases) { row($0) }
                DPNote(text: "L’application choisie apparaît sur la carte pendant vos courses. La carte StrasDrive reste votre navigation.").padding(.top, 8)
                Spacer()
            }.padding(18)
        }.preferredColorScheme(.dark)
    }

    private func row(_ app: NavApp?) -> some View {
        let on = chosen == (app?.rawValue ?? "")
        return Button { chosen = app?.rawValue ?? ""; close() } label: {
            HStack(spacing: 14) {
                if let app = app { NavAppIcon(app: app, size: 42) }
                else {
                    Image(systemName: "location.north").font(.system(size: 19, weight: .semibold)).foregroundColor(.white).frame(width: 42, height: 42)
                        .background(RoundedRectangle(cornerRadius: 11).fill(Color.black)).overlay(RoundedRectangle(cornerRadius: 11).stroke(Color(sd: 0x3A3A40), lineWidth: 1))
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(app?.title ?? "StrasDrive seulement").font(.system(size: 16.5, weight: .semibold)).foregroundColor(.white)
                    Text(app == nil ? "La carte intégrée" : "Un bouton en plus en course").font(.system(size: 13)).foregroundColor(Theme.muted)
                }
                Spacer(minLength: 0)
                if on { Image(systemName: "checkmark").font(.system(size: 17, weight: .bold)).foregroundColor(.white) }
            }
            .padding(.horizontal, 14).frame(minHeight: 68)
            .background(RoundedRectangle(cornerRadius: 16).fill(on ? Color(sd: 0x1F1F23) : Color.clear))
            .overlay(RoundedRectangle(cornerRadius: 16).stroke(on ? Color.white : Color.clear, lineWidth: 2))
            .contentShape(Rectangle())
        }.buttonStyle(TapStyle())
    }
}

// MARK: - Préférences de course

struct DriverPrefsView: View {
    @State private var driver: JSON = [:]
    @State private var error = ""
    @State private var busy = false
    @State private var picking: Limit?
    @State private var choosingGps = false
    @AppStorage(NavApp.key) private var navApp = ""

    private enum Limit: String, Identifiable {
        case rating, pay
        var id: String { rawValue }
        var key: String { self == .rating ? "minRiderRating" : "minPayPerKm" }
        var title: String { self == .rating ? "Note minimale du client" : "Gain minimum" }
        var free: String { self == .rating ? "Toutes" : "Libre" }
        var options: [Double] { self == .rating ? [4, 4.3, 4.5, 4.7, 4.8] : [1.25, 1.5, 1.75, 2, 2.5] }
        var note: String { self == .rating ? "Un nouveau client, avec moins de 3 notes, reste toujours proposé." : "Commission déduite, trajet jusqu’au client compris. Plus c’est haut, moins vous recevez de courses." }
        func show(_ v: Double, short: Bool = false) -> String {
            let text = String(format: self == .rating ? "%.1f" : "%.2f", v).replacingOccurrences(of: ".", with: ",")
            return self == .rating ? text : text + (short ? " €" : " € / km")
        }
    }
    private static let classes: [String: (String, String)] = ["economy": ("Go", "person"), "comfort": ("Comfort", "star.circle"), "pet": ("Pet", "pawprint"), "xl": ("XL", "person.3")]

    private var prefs: JSON { driver.o("tripPrefs") }
    private var cash: Bool { prefs.has("acceptCash") ? prefs.b("acceptCash") : true }
    private var accepted: [String] { (driver["acceptsClasses"] as? [String]) ?? [] }

    var body: some View {
        Screen("Préférences") {
            if driver.isEmpty { if error.isEmpty { ProgressView().tint(.white).frame(maxWidth: .infinity) } }
            else {
                let own = Self.classes[driver.s("vehicleClass", "economy")] ?? ("Go", "person")
                family("Courses que je reçois")
                RPBox {
                    HStack(spacing: 12) {
                        symbol(own.1); RPText(title: own.0, detail: "Votre gamme")
                        Text("Toujours").font(.system(size: 14, weight: .bold)).foregroundColor(Theme.ok)
                    }.frame(minHeight: 62)
                    ForEach((driver["lowerClasses"] as? [String]) ?? [], id: \.self) { cls in
                        let item = Self.classes[cls] ?? (cls, "person"), on = accepted.contains(cls)
                        RPLine()
                        HStack(spacing: 12) {
                            symbol(item.1); RPText(title: item.0)
                            GreenSwitch(on: on, label: "Courses \(item.0)") { save("/drivers/me/classes", ["acceptsClasses": on ? accepted.filter { $0 != cls } : accepted + [cls]]) }
                        }.frame(minHeight: 58)
                    }
                }
                family("Paiement")
                RPBox {
                    HStack(spacing: 12) {
                        symbol("banknote"); RPText(title: "Espèces")
                        GreenSwitch(on: cash, label: "Accepter les espèces") { save("/drivers/me/preferences", ["tripPrefs": ["acceptCash": !cash]]) }
                    }.frame(minHeight: 58)
                }
                family("Navigation")
                RPBox {
                    DPLink(icon: "location.north", title: "Application GPS", value: NavApp(rawValue: navApp)?.title ?? "StrasDrive") { choosingGps = true }
                        .sheet(isPresented: $choosingGps) { NavAppSheet(chosen: $navApp) { choosingGps = false } }
                }
                family("Mes limites")
                RPBox {
                    limit(.rating, "star"); RPLine(); limit(.pay, "eurosign.circle")
                }
                DPNote(text: "Enregistré automatiquement")
            }
            ErrorText(message: error)
        }
        .disabled(busy)
        .task {
            do { driver = try await NativeAPI.shared.call("GET", "/drivers/me").o("driver") }
            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
        // Pet et Espèces se changent aussi depuis l'accueil.
        .onSaved("/drivers/me/classes", "/drivers/me/preferences") { if $0.result.has("driver") { driver = $0.result.o("driver") } }
        .sheet(item: $picking) { choices($0) }
    }

    private func family(_ text: String) -> some View { Text(text).font(.system(size: 14)).foregroundColor(Theme.muted).padding(.leading, 2).padding(.top, 6).padding(.bottom, -6) }
    private func symbol(_ name: String) -> some View { Image(systemName: name).font(.system(size: 17)).foregroundColor(.white).frame(width: 24) }
    private func limit(_ item: Limit, _ icon: String) -> some View {
        DPLink(icon: icon, title: item.title, value: prefs.has(item.key) ? item.show(prefs.d(item.key)) : item.free) { picking = item }
    }
    private func choices(_ item: Limit) -> some View {
        ZStack {
            Theme.card.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 16) {
                HStack { Text(item.title).font(.system(size: 21, weight: .bold)).foregroundColor(.white); Spacer(); CloseX { picking = nil } }
                LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                    choice(item, nil)
                    ForEach(item.options, id: \.self) { choice(item, $0) }
                }
                DPNote(text: item.note)
                Spacer()
            }.padding(18)
        }.preferredColorScheme(.dark)
    }
    private func choice(_ item: Limit, _ value: Double?) -> some View {
        let on = value == nil ? !prefs.has(item.key) : prefs.has(item.key) && prefs.d(item.key) == value
        return Button {
            let next: Any = value.map { $0 as Any } ?? (NSNull() as Any)
            save("/drivers/me/preferences", ["tripPrefs": [item.key: next]]); picking = nil
        } label: {
            Text(value.map { item.show($0, short: true) } ?? item.free).font(.system(size: 15, weight: .bold)).foregroundColor(on ? .black : .white)
                .frame(maxWidth: .infinity, minHeight: 50).background(RoundedRectangle(cornerRadius: 14).fill(on ? Color.white : Color(sd: 0x242428)))
        }.buttonStyle(TapStyle())
    }
    private func save(_ path: String, _ body: JSON) {
        busy = true; error = ""
        Task {
            do { driver = try await NativeAPI.shared.call("PATCH", path, body: body).o("driver") } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

struct GreenSwitch: View {
    let on: Bool, label: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            ZStack(alignment: on ? .trailing : .leading) {
                Capsule().fill(on ? Theme.ok : Color(sd: 0x3A3A40)).frame(width: 48, height: 29)
                Circle().fill(Color.white).frame(width: 23, height: 23).padding(.horizontal, 3)
            }
        }.buttonStyle(TapStyle()).accessibilityLabel(label).accessibilityValue(on ? "Activé" : "Désactivé")
    }
}

// MARK: - Véhicules

/// Dessin de la voiture à la couleur de la fiche ; gris foncé tant qu'elle est inconnue.
struct CarDrawing: View {
    var color = ""
    private var tones: (Color, Color) {
        let c = color.lowercased()
        func has(_ words: String...) -> Bool { words.contains { c.contains($0) } }
        if has("blanc", "white") { return (Color(sd: 0xE8E9EC), Color(sd: 0xB9BCC4)) }
        if has("noir", "black") { return (Color(sd: 0x3A3B40), Color(sd: 0x17181B)) }
        if has("bleu", "blue") { return (Color(sd: 0x6F8FB8), Color(sd: 0x3C587D)) }
        if has("rouge", "bordeaux", "red") { return (Color(sd: 0xC4524E), Color(sd: 0x7D2927)) }
        if has("vert", "green") { return (Color(sd: 0x5F9179), Color(sd: 0x345445)) }
        if has("beige", "marron", "brun") { return (Color(sd: 0xB9A68A), Color(sd: 0x7C6A50)) }
        if has("gris", "argent", "silver", "grey", "gray") { return (Color(sd: 0xA4A8B0), Color(sd: 0x6D7078)) }
        return (Color(sd: 0x4A4B51), Color(sd: 0x2B2C30))
    }
    private struct Part: Shape, @unchecked Sendable {
        let draw: (inout Path) -> Void
        func path(in rect: CGRect) -> Path {
            var p = Path(); draw(&p)
            return p.applying(CGAffineTransform(scaleX: rect.width / 320, y: rect.height / 120))
        }
    }
    private static func pt(_ x: Double, _ y: Double) -> CGPoint { CGPoint(x: x, y: y) }
    var body: some View {
        let pt = Self.pt
        ZStack {
            Part { $0.addEllipse(in: CGRect(x: 14, y: 107, width: 292, height: 10)) }.fill(Color.black.opacity(0.5))
            Part { p in
                p.move(to: pt(14, 84)); p.addCurve(to: pt(34, 58), control1: pt(12, 70), control2: pt(18, 62)); p.addLine(to: pt(84, 50))
                p.addCurve(to: pt(164, 22), control1: pt(104, 32), control2: pt(128, 22)); p.addCurve(to: pt(246, 50), control1: pt(204, 22), control2: pt(226, 34))
                p.addLine(to: pt(288, 57)); p.addCurve(to: pt(308, 84), control1: pt(304, 61), control2: pt(309, 70)); p.addCurve(to: pt(294, 94), control1: pt(307, 92), control2: pt(302, 94))
                p.addLine(to: pt(30, 94)); p.addCurve(to: pt(14, 84), control1: pt(20, 94), control2: pt(15, 92)); p.closeSubpath()
            }.fill(LinearGradient(colors: [tones.0, tones.1], startPoint: .top, endPoint: .bottom))
            Part { p in
                p.move(to: pt(98, 50)); p.addCurve(to: pt(158, 30), control1: pt(114, 36), control2: pt(134, 30)); p.addLine(to: pt(158, 51)); p.addLine(to: pt(96, 54)); p.closeSubpath()
                p.move(to: pt(165, 30)); p.addCurve(to: pt(230, 50), control1: pt(194, 30), control2: pt(212, 37)); p.addLine(to: pt(165, 51)); p.closeSubpath()
            }.fill(Color(sd: 0x0C0D0F))
            Part { p in p.move(to: pt(161, 54)); p.addLine(to: pt(161, 92)); p.move(to: pt(97, 56)); p.addCurve(to: pt(99, 92), control1: pt(93, 68), control2: pt(94, 82)) }.stroke(Color.black.opacity(0.19), lineWidth: 1)
            Part { p in p.addRect(CGRect(x: 172, y: 60, width: 14, height: 2.6)); p.addRect(CGRect(x: 108, y: 60, width: 14, height: 2.6)) }.fill(Color.black.opacity(0.27))
            Part { p in p.addLines([pt(16, 68), pt(34, 63), pt(36, 68), pt(16, 74)]); p.closeSubpath() }.fill(Color.white)
            Part { p in p.addLines([pt(306, 68), pt(290, 62), pt(288, 67), pt(307, 73)]); p.closeSubpath() }.fill(Color(sd: 0xD8433F))
            wheels(20, Color(sd: 0x0B0B0C)); wheels(13.5, Color(sd: 0x8D9097)); wheels(10, Color(sd: 0x2A2B2F))
            Part { p in
                for x in [72.0, 250.0] { for a in [0.0, 36, 72, 108, 144] {
                    let r = a * .pi / 180
                    p.move(to: pt(x + 12 * sin(r), 92 - 12 * cos(r))); p.addLine(to: pt(x - 12 * sin(r), 92 + 12 * cos(r)))
                } }
            }.stroke(Color(sd: 0xA9ACB3), lineWidth: 1.4)
        }.aspectRatio(CGFloat(320.0 / 120.0), contentMode: .fit).accessibilityHidden(true)
    }
    private func wheels(_ r: Double, _ color: Color) -> some View {
        Part { p in for x in [72.0, 250.0] { p.addEllipse(in: CGRect(x: x - r, y: 92 - r, width: 2 * r, height: 2 * r)) } }.fill(color)
    }
}

/// La vraie photo ajoutée par StrasDrive, sinon le dessin.
struct CarPicture: View {
    var photo = ""
    var color = ""
    var small = false
    var body: some View {
        if let url = URL(string: photo), !photo.isEmpty {
            Color.clear.frame(width: small ? 74 : nil, height: small ? 46 : 170)
                .overlay(AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { CarDrawing(color: color) })
                .clipShape(RoundedRectangle(cornerRadius: small ? 10 : 16))
        } else if small { CarDrawing(color: color).frame(width: 74) }
        else { CarDrawing(color: color) }
    }
}

func plateText(_ value: String) -> String {
    let plate = value.uppercased().filter { $0.isLetter || $0.isNumber }
    guard plate.range(of: #"^[A-Z]{2}\d{3}[A-Z]{2}$"#, options: .regularExpression) != nil else { return plate }
    return "\(plate.prefix(2))-\(plate.dropFirst(2).prefix(3))-\(plate.suffix(2))"
}

/// Voiture conduite en grand, puis les autres ; l'équipe vérifie chaque nouvelle plaque.
struct VehiclesView: View {
    @State private var state: JSON?
    @State private var error = ""
    @State private var busy = false
    @State private var adding = false
    @State private var opened: Opened?

    private struct Opened: Identifiable { let car: JSON; var current = false; var request = false; var id: String { car.s("plate") } }
    private static func name(_ car: JSON) -> String {
        let text = "\(car.s("make")) \(car.s("model"))".trimmingCharacters(in: .whitespaces)
        return text.isEmpty ? plateText(car.s("plate")) : text
    }

    var body: some View {
        ZStack {
            if adding { AddVehicleView(onBack: { adding = false }) { state = $0; adding = false } }
            else {
                Screen("Véhicules") {
                    ErrorText(message: error)
                    if let s = state { content(s) } else if error.isEmpty { ProgressView().tint(.white).frame(maxWidth: .infinity) }
                }
            }
        }
        .navigationBarHidden(true)
        .task {
            do { state = try await NativeAPI.shared.call("GET", "/drivers/me/vehicle") }
            catch { if !Task.isCancelled { self.error = error.localizedDescription } }
        }
        .sheet(item: $opened) { detail($0) }
    }

    @ViewBuilder private func content(_ s: JSON) -> some View {
        let car = s.o("current"), others = s.a("others"), request = s.o("request")
        let has = !car.s("plate").isEmpty, waiting = request.s("status") == "pending", refused = request.s("status") == "refused"
        if has {
            Button { opened = Opened(car: car, current: true) } label: {
                VStack(spacing: 0) {
                    CarStage { CarPicture(photo: car.s("photo"), color: car.s("color")) }
                    VStack(alignment: .leading, spacing: 0) {
                        HStack {
                            Text(Self.name(car)).font(.system(size: 20, weight: .bold)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
                            Spacer()
                            Text(plateText(car.s("plate"))).font(.system(size: 13, weight: .bold)).tracking(0.5).foregroundColor(.white).padding(.horizontal, 10).padding(.vertical, 5).overlay(RoundedRectangle(cornerRadius: 7).stroke(Color(sd: 0x4A4A50), lineWidth: 1))
                        }.padding(.top, 12)
                        Text([car.s("color"), car.i("year") > 0 ? "\(car.i("year"))" : ""].filter { !$0.isEmpty }.joined(separator: " · ")).font(.system(size: 13.5)).foregroundColor(Theme.muted).padding(.top, 3).padding(.bottom, 10)
                        RPLine(); until("wrench", "Contrôle technique", s.o("dates").s("inspection"))
                        RPLine(); until("umbrella", "Assurance", s.o("dates").s("insurance"))
                    }.padding(.horizontal, 16)
                }
                .background(Theme.card).clipShape(RoundedRectangle(cornerRadius: 20)).overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(sd: 0x2F2F33), lineWidth: 1)).contentShape(Rectangle())
            }.buttonStyle(TapStyle())
        } else if !waiting {
            VStack(spacing: 6) {
                CarDrawing().padding(.horizontal, 40).padding(.top, 20)
                Text("Ajoutez votre voiture").font(.system(size: 21, weight: .bold)).foregroundColor(.white).padding(.top, 12)
                DPNote(text: "Donnez la plaque, l’équipe remplit la fiche.")
            }
        }
        if !others.isEmpty || waiting || refused {
            RPTitle(text: "Vos autres véhicules")
            RPBox {
                ForEach(Array(others.enumerated()), id: \.offset) { index, item in
                    if index > 0 { RPLine() }
                    HStack(spacing: 13) {
                        Button { opened = Opened(car: item) } label: {
                            HStack(spacing: 13) { CarPicture(photo: item.s("photo"), color: item.s("color"), small: true); RPText(title: Self.name(item), detail: plateText(item.s("plate"))) }.contentShape(Rectangle())
                        }.buttonStyle(TapStyle())
                        RPSmall(title: "Choisir") { act(["action": "choose", "plate": item.s("plate")]) }.disabled(busy)
                    }.frame(minHeight: 70)
                }
                if waiting || refused {
                    if !others.isEmpty { RPLine() }
                    Button { opened = Opened(car: request, request: true) } label: {
                        HStack(spacing: 13) {
                            CarPicture(small: true)
                            RPText(title: plateText(request.s("plate")), detail: refused ? "Refusé : \(request.s("reason"))" : "En vérification", tint: refused ? Theme.danger : Theme.muted)
                            Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundColor(Theme.muted)
                        }.frame(minHeight: 70).contentShape(Rectangle())
                    }.buttonStyle(TapStyle())
                }
            }
        }
        RPButton(title: "Ajouter un véhicule", icon: "plus") { adding = true }
    }

    private func until(_ icon: String, _ label: String, _ date: String) -> some View {
        let today = WebEarningsView.parisDay()
        let tint = date.isEmpty ? Theme.muted : date < today ? Theme.danger : date <= WebEarningsView.parisDay(30) ? Theme.warning : Theme.ok
        let text = date.isEmpty ? "À ajouter" : date < today ? "Expiré" : "jusqu’au \(webFormatIso(date + "T12:00:00Z", "d MMMM"))"
        return HStack(spacing: 12) {
            Image(systemName: icon).font(.system(size: 16)).foregroundColor(.white).frame(width: 24)
            Text(label).font(.system(size: 15.5, weight: .bold)).foregroundColor(.white)
            Spacer()
            Text(text).font(.system(size: 13.5)).foregroundColor(tint)
        }.frame(minHeight: 52)
    }

    private func detail(_ item: Opened) -> some View {
        ZStack {
            Theme.card.ignoresSafeArea()
            VStack(alignment: .leading, spacing: 14) {
                HStack { Text(item.request ? plateText(item.car.s("plate")) : Self.name(item.car)).font(.system(size: 21, weight: .bold)).foregroundColor(.white); Spacer(); CloseX { opened = nil } }
                if item.request {
                    Text(item.car.s("status") == "refused" ? "Refusé : \(item.car.s("reason"))" : "L’équipe vérifie la voiture. Vous êtes prévenu dès que c’est fait.").font(.system(size: 15.5)).foregroundColor(.white)
                    RPButton(title: "Corriger la plaque") { opened = nil; adding = true }
                    RPButton(title: "Supprimer la demande", white: false, tint: Theme.danger, busy: busy) { act(["action": "cancel"]) }
                } else {
                    CarPicture(photo: item.car.s("photo"), color: item.car.s("color")).padding(.horizontal, item.car.s("photo").isEmpty ? 30 : 0)
                    DPNote(text: [plateText(item.car.s("plate")), item.car.s("color")].filter { !$0.isEmpty }.joined(separator: " · "))
                    if !item.current { RPButton(title: "Rouler avec", busy: busy) { act(["action": "choose", "plate": item.car.s("plate")]) } }
                    RPButton(title: "La plaque a changé", white: false) { opened = nil; adding = true }
                    if item.current { DPNote(text: "Pour supprimer cette voiture, choisissez-en d’abord une autre.") }
                    else { RPButton(title: "Supprimer", white: false, tint: Theme.danger, busy: busy) { act(["action": "remove", "plate": item.car.s("plate")]) } }
                }
                ErrorText(message: error)
                Spacer()
            }.padding(18)
        }.preferredColorScheme(.dark)
    }

    private func act(_ body: JSON) {
        guard !busy else { return }
        busy = true; error = ""
        Task {
            do { state = try await NativeAPI.shared.call("POST", "/drivers/me/vehicle", body: body); opened = nil } catch { self.error = error.localizedDescription }
            busy = false
        }
    }
}

/// Fond éclairé et pastille verte au-dessus de la voiture conduite.
struct CarStage<Content: View>: View {
    let content: Content
    init(@ViewBuilder _ content: () -> Content) { self.content = content() }
    var body: some View {
        ZStack(alignment: .topLeading) {
            RadialGradient(colors: [Color(sd: 0x2C2C31), Color(sd: 0x141416)], center: UnitPoint(x: 0.5, y: 0.7), startRadius: 0, endRadius: 190)
            content.padding(.horizontal, 32).padding(.top, 46).padding(.bottom, 10).frame(maxWidth: .infinity)
            Text("Vous roulez avec").font(.system(size: 13, weight: .bold)).foregroundColor(Theme.ok).padding(.horizontal, 12).padding(.vertical, 6).background(Capsule().fill(Color(sd: 0x14402D))).padding(14)
        }.fixedSize(horizontal: false, vertical: true)
    }
}

private struct AddVehicleView: View {
    let onBack: () -> Void
    let onSent: (JSON) -> Void
    @EnvironmentObject var session: Session
    @State private var plate = ""
    @State private var files: [(String, URL)] = []
    @State private var picking: Kind?
    @State private var busy = false
    @State private var error = ""
    private struct Kind: Identifiable { let id: String }
    private var clean: String { plate.uppercased().filter { $0.isLetter || $0.isNumber } }

    var body: some View {
        Screen("Ajouter", onClose: onBack) {
            CarDrawing().padding(.horizontal, 30)
            RPTitle(text: "Plaque d’immatriculation")
            HStack(spacing: 0) {
                Color(sd: 0x1D4ED8).frame(width: 27).overlay(Text("F").font(.system(size: 13, weight: .bold)).foregroundColor(.white).padding(.bottom, 8), alignment: .bottom)
                ZStack {
                    if plate.isEmpty { Text("AB-123-CD").foregroundColor(Color(sd: 0xC9CCD4)).allowsHitTesting(false) }
                    TextField("", text: $plate).foregroundColor(.black).accentColor(.black).multilineTextAlignment(.center).autocapitalization(.allCharacters).disableAutocorrection(true)
                }.font(.system(size: 28, weight: .bold)).frame(maxWidth: .infinity, maxHeight: .infinity).background(Color.white)
                Color(sd: 0x1D4ED8).frame(width: 27)
            }.frame(height: 62).clipShape(RoundedRectangle(cornerRadius: 12))
            Text("Notre équipe vérifie la voiture, puis remplit sa fiche. Vous continuez à rouler avec l’actuelle.").font(.system(size: 13.5)).foregroundColor(Theme.muted).fixedSize(horizontal: false, vertical: true)
            RPBox {
                extra("photo", "camera", "Ajouter des photos"); RPLine()
                extra("cartegrise", "doc.text", "Ajouter la carte grise"); RPLine()
                extra("assurance", "umbrella", "Ajouter l’assurance")
            }
            ErrorText(message: error)
            RPButton(title: "Envoyer", busy: busy, action: send).disabled(clean.count < 2).opacity(clean.count < 2 ? 0.5 : 1)
        }
        .sheet(item: $picking) { kind in
            DocumentPicker { url in
                if kind.id != "photo" { files.removeAll { $0.0 == kind.id } }
                if files.filter({ $0.0 == kind.id }).count < 6 { files.append((kind.id, url)) }
                picking = nil
            }
        }
    }
    private func extra(_ kind: String, _ icon: String, _ title: String) -> some View {
        let count = files.filter { $0.0 == kind }.count
        return DPLink(icon: icon, title: title, value: count == 0 ? "" : kind == "photo" ? "\(count) ✓" : "✓", tint: Theme.ok) { picking = Kind(id: kind) }
    }
    private func send() {
        let user = session.user.s("id")
        guard !user.isEmpty else { error = "Session indisponible, reconnectez-vous."; return }
        busy = true; error = ""
        Task {
            var sent: [String] = []
            do {
                for (index, file) in files.enumerated() {
                    guard let data = try? Data(contentsOf: file.1), data.count <= 10 * 1024 * 1024 else { throw NativeError(message: "Fichier illisible ou trop lourd (10 Mo maximum).") }
                    let ext = file.1.pathExtension.lowercased()
                    guard let mime = ["pdf": "application/pdf", "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "webp": "image/webp"][ext] else { throw NativeError(message: "Choisissez un PDF ou une photo JPG ou PNG.") }
                    let path = "\(user)/vehicule-\(clean)-\(file.0)-\(Int(Date().timeIntervalSince1970 * 1000))\(index).\(ext)"
                    try await StorageUpload.put(bucket: "driver-documents", path: path, data: data, mime: mime)
                    sent.append(path)
                }
                onSent(try await NativeAPI.shared.call("POST", "/drivers/me/vehicle", body: ["plate": plate, "files": sent]))
            } catch {
                self.error = error.localizedDescription
                for path in sent { await StorageUpload.remove(bucket: "driver-documents", path: path) }
            }
            busy = false
        }
    }
}

// MARK: - Documents

struct DocSpec {
    let type: String
    let label: String
    let date: String?      // nil, "expiry" ou "issued"
    let numberLabel: String?
}

let driverDocSpecs: [DocSpec] = [
    DocSpec(type: "identity", label: "Pièce d’identité", date: "expiry", numberLabel: nil),
    DocSpec(type: "driving_license", label: "Permis de conduire B", date: "expiry", numberLabel: nil),
    DocSpec(type: "vtc_card", label: "Carte professionnelle VTC", date: "expiry", numberLabel: "Numéro de carte"),
    DocSpec(type: "company", label: "Immatriculation de l’entreprise", date: "issued", numberLabel: "Numéro SIRET"),
    DocSpec(type: "vtc_register", label: "Inscription au registre VTC", date: "expiry", numberLabel: "Numéro d’inscription"),
    DocSpec(type: "vehicle_registration", label: "Carte grise du véhicule", date: nil, numberLabel: nil),
    DocSpec(type: "vehicle_insurance", label: "Assurance transport de personnes", date: "expiry", numberLabel: nil),
    DocSpec(type: "rc_pro", label: "Responsabilité civile professionnelle", date: "expiry", numberLabel: nil),
    DocSpec(type: "vtc_sticker", label: "Signalétique VTC (macaron)", date: nil, numberLabel: nil),
    DocSpec(type: "urssaf", label: "Attestation de vigilance URSSAF", date: "issued", numberLabel: nil),
    DocSpec(type: "technical_inspection", label: "Contrôle technique", date: "expiry", numberLabel: nil),
]

let docIcons: [String: String] = ["identity": "person.text.rectangle", "driving_license": "person.crop.rectangle", "vtc_card": "checkmark.seal", "urssaf": "building.columns", "company": "building.2", "vtc_register": "book", "rc_pro": "umbrella", "vehicle_insurance": "checkmark.shield", "technical_inspection": "wrench", "vehicle_registration": "doc.text", "vtc_sticker": "tag", "contract": "doc.text"]

/// « À faire » en haut (le plus urgent d'abord), puis les documents par famille. Tout vient déjà rangé du serveur.
struct DocumentsView: View {
    @State private var page: JSON = [:]
    @State private var error = ""
    @State private var editing: IdentifiedJSON?

    var body: some View {
        Screen("Documents") {
            ErrorText(message: error)
            if page.isEmpty { if error.isEmpty { ProgressView().tint(.white).frame(maxWidth: .infinity) } }
            let todo = page.a("todo")
            if !todo.isEmpty {
                RPTitle(text: "À faire")
                RPBox {
                    ForEach(Array(todo.enumerated()), id: \.offset) { index, d in
                        if index > 0 { RPLine() }
                        HStack(spacing: 12) {
                            Image(systemName: docIcons[d.s("type")] ?? "doc.text").font(.system(size: 17)).foregroundColor(DPDot.color(d.s("tone"))).frame(width: 24)
                            RPText(title: d.s("name"), detail: d.s("todo"), tint: DPDot.color(d.s("tone")))
                            RPSmall(title: d.s("state") == "missing" ? "Ajouter" : "Renouveler", white: true) { editing = IdentifiedJSON(json: d) }
                        }.frame(minHeight: 66)
                    }
                }
            }
            ForEach(Array(page.a("groups").enumerated()), id: \.offset) { _, group in
                Text(group.s("title")).font(.system(size: 14)).foregroundColor(Theme.muted).padding(.leading, 2).padding(.top, 4).padding(.bottom, -6)
                RPBox {
                    ForEach(Array(group.a("items").enumerated()), id: \.offset) { index, d in
                        let tone = d.s("tone")
                        if index > 0 { RPLine() }
                        DPLink(icon: docIcons[d.s("type")] ?? "doc.text", title: d.s("name"), value: d.s("text"), tint: ["warn", "bad"].contains(tone) ? DPDot.color(tone) : Theme.muted, dot: tone) { editing = IdentifiedJSON(json: d) }
                    }
                }
            }
        }
        .task { await load() }
        .sheet(item: $editing) { item in DocumentUploadView(item: item.json) { Task { await load() } } }
    }
    private func load() async {
        do { page = try await NativeAPI.shared.call("GET", "/drivers/me/documents").o("page"); error = "" }
        catch { if !Task.isCancelled { self.error = error.localizedDescription } }
    }
}

struct DocumentPicker: UIViewControllerRepresentable {
    let onPick: (URL) -> Void
    func makeUIViewController(context: Context) -> UIDocumentPickerViewController {
        let types: [UTType] = [.pdf, .jpeg, .png, .image]
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: true)
        picker.delegate = context.coordinator
        return picker
    }
    func updateUIViewController(_ vc: UIDocumentPickerViewController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(onPick) }
    final class Coordinator: NSObject, UIDocumentPickerDelegate {
        let onPick: (URL) -> Void
        init(_ onPick: @escaping (URL) -> Void) { self.onPick = onPick }
        func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
            if let u = urls.first { onPick(u) }
        }
    }
}

/// Jour choisi dans le calendrier du téléphone (AAAA-MM-JJ).
private func webDay(_ date: Date) -> String {
    let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
    return f.string(from: date)
}

struct DocumentUploadView: View {
    let item: JSON
    let onDone: () -> Void
    @EnvironmentObject var session: Session
    @Environment(\.presentationMode) private var presentation
    @State private var file: URL?
    @State private var date = Date()
    @State private var number = ""
    @State private var picking = false
    @State private var sending = false
    @State private var error = ""

    var body: some View {
        Screen(item.s("name"), onClose: { presentation.wrappedValue.dismiss() }) {
            if !item.s("reason").isEmpty { Text("Refusé : \(item.s("reason"))").font(.system(size: 15)).foregroundColor(Theme.danger) }
            Text(item.s("hint")).font(.system(size: 14.5)).foregroundColor(Theme.muted).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
            if item.has("dateLabel") {
                RPBox {
                    HStack {
                        Text(item.s("dateLabel")).font(.system(size: 15, weight: .semibold)).foregroundColor(.white)
                        Spacer()
                        DatePicker("", selection: $date, displayedComponents: .date).labelsHidden().colorScheme(.dark).environment(\.locale, Locale(identifier: "fr_FR"))
                    }.frame(minHeight: 58)
                }
            }
            if item.has("numberLabel") { Field(title: item.s("numberLabel"), text: $number) }
            RPButton(title: file?.lastPathComponent ?? "Choisir une photo ou un PDF", white: false) { picking = true }
            ErrorText(message: error)
            RPButton(title: "Envoyer", busy: sending) { send() }.disabled(file == nil).opacity(file == nil ? 0.5 : 1)
        }
        .preferredColorScheme(.dark)
        .onAppear { if number.isEmpty { number = item.s("number") } }
        .sheet(isPresented: $picking) { DocumentPicker { file = $0 } }
    }

    private func send() {
        guard let url = file else { return }
        let userId = session.user.s("id")
        guard !userId.isEmpty else { error = "Session indisponible, reconnectez-vous."; return }
        sending = true; error = ""
        Task {
            var uploadedPath: String?
            do {
                guard let data = try? Data(contentsOf: url), data.count <= 10 * 1024 * 1024 else {
                    throw NativeError(message: "Fichier illisible ou trop lourd (10 Mo maximum).")
                }
                let ext = url.pathExtension.lowercased()
                let mime = ["pdf": "application/pdf", "png": "image/png", "webp": "image/webp"][ext] ?? "image/jpeg"
                let path = "\(userId)/\(item.s("type"))-\(Int(Date().timeIntervalSince1970 * 1000)).\(ext.isEmpty ? "jpg" : ext)"
                try await StorageUpload.put(bucket: "driver-documents", path: path, data: data, mime: mime)
                uploadedPath = path
                var body: JSON = ["type": item.s("type"), "path": path, "fileName": url.lastPathComponent]
                if item.has("dateLabel") { body["date"] = webDay(date) }
                if item.has("numberLabel") { body["number"] = number }
                _ = try await NativeAPI.shared.call("POST", "/drivers/me/documents", body: body)
                onDone()
                presentation.wrappedValue.dismiss()
            } catch {
                self.error = error.localizedDescription
                if let p = uploadedPath { await StorageUpload.remove(bucket: "driver-documents", path: p) }
            }
            sending = false
        }
    }
}

/// Envoi direct vers le stockage de fichiers, avec la session de l'utilisateur.
enum StorageUpload {
    static let base = "https://c--8f236c42-e7ef-4299-af54-7ffbb54f968a-prod.lovable.cloud"
    static let key = "sb_publishable_1A4l23vsgMi8WjCECHvpgQ_MTtAX0zh"

    static func put(bucket: String, path: String, data: Data, mime: String) async throws {
        guard let token = await NativeAPI.shared.validAccessToken(),
              let url = URL(string: "\(base)/storage/v1/object/\(bucket)/\(path)") else {
            throw NativeError(message: "Votre session a expiré : reconnectez-vous", code: "SESSION_EXPIRED")
        }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue(key, forHTTPHeaderField: "apikey")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        req.setValue(mime, forHTTPHeaderField: "Content-Type")
        req.httpBody = data
        req.timeoutInterval = 60
        guard let (_, response) = try? await URLSession.shared.data(for: req, delegate: nil) else {
            throw NativeError(message: "Connexion indisponible. Vérifiez votre réseau.", code: "OFFLINE")
        }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        if status < 200 || status >= 300 { throw NativeError(message: "Envoi du fichier impossible, réessayez.") }
    }

    static func remove(bucket: String, path: String) async {
        guard let token = await NativeAPI.shared.validAccessToken(),
              let url = URL(string: "\(base)/storage/v1/object/\(bucket)/\(path)") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "DELETE"
        req.setValue(key, forHTTPHeaderField: "apikey")
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        _ = try? await URLSession.shared.data(for: req, delegate: nil)
    }
}

// MARK: - Clients privés

struct PrivateClientsView: View {
    @State private var clients: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Clients privés") {
            if loading { ProgressView() }
            ErrorText(message: error)
            NavigationLink(destination: InvitationQRView()) { Text("Afficher mon QR code d’invitation") }
                .buttonStyle(GoldButtonStyle(filled: false))
            if !loading && clients.isEmpty { Text("Aucun client privé pour le moment.").foregroundColor(Theme.muted) }
            ForEach(Array(clients.enumerated()), id: \.offset) { _, c in
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(c.s("name")).foregroundColor(Theme.text).font(.system(size: 17, weight: .semibold))
                        Text("\(c.i("completedTogether")) course(s) ensemble").foregroundColor(Theme.muted).font(.system(size: 13))
                        HStack(spacing: 10) {
                            Button { setBlocked(c.s("id"), !c.b("blocked")) } label: { Text(c.b("blocked") ? "Débloquer" : "Bloquer") }
                                .buttonStyle(GoldButtonStyle(filled: false))
                            Button { remove(c.s("id")) } label: { Text("Retirer") }
                                .buttonStyle(GoldButtonStyle(filled: false, danger: true))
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
                let res = try await NativeAPI.shared.call("GET", "/drivers/me/private-clients")
                clients = res.a("clients")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func setBlocked(_ id: String, _ blocked: Bool) {
        Task {
            do { _ = try await NativeAPI.shared.call("POST", "/drivers/me/private-clients/\(id)", body: ["blocked": blocked]); load() }
            catch { self.error = error.localizedDescription }
        }
    }

    private func remove(_ id: String) {
        Task {
            do { _ = try await NativeAPI.shared.call("DELETE", "/drivers/me/private-clients/\(id)"); load() }
            catch { self.error = error.localizedDescription }
        }
    }
}

// MARK: - Carte de la demande (arrivées gares / aéroport)

struct DiscoverView: View {
    @State private var items: [JSON] = []
    @State private var loading = true
    @State private var error = ""

    var body: some View {
        Screen("Demande à venir") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if !loading && items.isEmpty && error.isEmpty { Text("Rien à signaler pour le moment.").foregroundColor(Theme.muted) }
            ForEach(Array(items.enumerated()), id: \.offset) { _, it in
                Card {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(title(it)).foregroundColor(Theme.text).font(.system(size: 16, weight: .semibold))
                        let time = it.s("estimated", it.s("scheduled"))
                        if !time.isEmpty { Text(shortDate(time)).foregroundColor(Theme.accent).font(.system(size: 14)) }
                    }
                }
            }
        }
        .onAppear {
            Task {
                do { items = try await NativeAPI.shared.call("GET", "/drivers/me/discover").a("items") }
                catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }

    private func title(_ it: JSON) -> String {
        let parts = [it.s("number"), it.s("origin"), it.s("from"), it.s("name"), it.s("kind")].filter { !$0.isEmpty }
        return parts.isEmpty ? "Arrivée" : parts.joined(separator: " · ")
    }
}

// MARK: - QR code d'invitation

struct InvitationQRView: View {
    @State private var link = ""
    @State private var error = ""
    @State private var loading = true

    var body: some View {
        Screen("Mon QR code") {
            ErrorText(message: error)
            if loading { ProgressView() }
            if !link.isEmpty, let image = qrImage(link) {
                Card {
                    VStack(spacing: 12) {
                        Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
                            .frame(maxWidth: 260).padding(12).background(Color.white).clipShape(RoundedRectangle(cornerRadius: 12))
                        Text("Faites scanner ce code à vos passagers : ils vous retrouvent en favori.")
                            .foregroundColor(Theme.muted).font(.system(size: 14)).multilineTextAlignment(.center)
                    }.frame(maxWidth: .infinity)
                }
                Button { share(link) } label: { Label("Partager le lien", systemImage: "square.and.arrow.up") }
                    .buttonStyle(GoldButtonStyle())
            }
        }
        .onAppear {
            Task {
                do {
                    let res = try await NativeAPI.shared.call("POST", "/drivers/me/private-clients/qr", body: [:])
                    if res.s("token").isEmpty { throw NativeError(message: res.s("error", "QR code indisponible")) }
                    link = "https://strasdrive.fr/join#invite=\(res.s("token"))"
                } catch { self.error = error.localizedDescription }
                loading = false
            }
        }
    }

    private func qrImage(_ text: String) -> UIImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(text.utf8)
        filter.correctionLevel = "M"
        guard let output = filter.outputImage?.transformed(by: CGAffineTransform(scaleX: 8, y: 8)),
              let cg = CIContext().createCGImage(output, from: output.extent) else { return nil }
        return UIImage(cgImage: cg)
    }

    private func share(_ text: String) {
        presentShare([text])
    }
}

func presentShare(_ items: [Any]) {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard var top = scenes.flatMap({ $0.windows }).first(where: { $0.isKeyWindow })?.rootViewController else { return }
    while let next = top.presentedViewController { top = next }
    let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
    vc.popoverPresentationController?.sourceView = top.view
    top.present(vc, animated: true)
}
