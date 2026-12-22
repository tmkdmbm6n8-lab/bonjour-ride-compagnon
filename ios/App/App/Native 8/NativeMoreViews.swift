import SwiftUI
import UniformTypeIdentifiers
import CoreImage.CIFilterBuiltins

// MARK: - Préférences de course

struct DriverPrefsView: View {
    @State private var acceptCash = true
    @State private var minRating: Double = 0
    @State private var minPay: Double = 0
    @State private var loading = true
    @State private var saving = false
    @State private var message = ""
    @State private var error = ""

    private let ratings: [Double] = [0, 4.0, 4.3, 4.5, 4.7, 4.8]
    private let pays: [Double] = [0, 1.25, 1.5, 1.75, 2.0, 2.5]

    var body: some View {
        Screen("Préférences de course") {
            if loading { ProgressView() }
            Card {
                Toggle(isOn: $acceptCash) {
                    Text("Accepter les paiements en espèces").foregroundColor(Theme.text)
                }.toggleStyle(SwitchToggleStyle(tint: Theme.ok))
            }
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Note minimale du passager").foregroundColor(Theme.muted).font(.system(size: 13))
                    Picker("Note", selection: $minRating) {
                        ForEach(ratings, id: \.self) { Text($0 == 0 ? "Aucune" : String(format: "%.1f", $0)).tag($0) }
                    }.pickerStyle(SegmentedPickerStyle())
                }
            }
            Card {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Gain net minimum par km").foregroundColor(Theme.muted).font(.system(size: 13))
                    Picker("Gain", selection: $minPay) {
                        ForEach(pays, id: \.self) { Text($0 == 0 ? "Aucun" : String(format: "%.2f", $0)).tag($0) }
                    }.pickerStyle(SegmentedPickerStyle())
                }
            }
            ErrorText(message: error)
            Text(message).foregroundColor(Theme.ok).font(.system(size: 14))
            Button { save() } label: { if saving { ProgressView() } else { Text("Enregistrer") } }
                .buttonStyle(GoldButtonStyle()).disabled(saving || loading)
        }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/drivers/me")
                let prefs = res.o("driver").o("tripPrefs")
                acceptCash = prefs.has("acceptCash") ? prefs.b("acceptCash") : true
                minRating = prefs.d("minRiderRating")
                minPay = prefs.d("minPayPerKm")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func save() {
        saving = true; error = ""; message = ""
        Task {
            var prefs: JSON = ["acceptCash": acceptCash]
            prefs["minRiderRating"] = minRating == 0 ? (NSNull() as Any) : (minRating as Any)
            prefs["minPayPerKm"] = minPay == 0 ? (NSNull() as Any) : (minPay as Any)
            do {
                _ = try await NativeAPI.shared.call("PATCH", "/drivers/me/preferences", body: ["tripPrefs": prefs])
                message = "Préférences enregistrées."
            } catch { self.error = error.localizedDescription }
            saving = false
        }
    }
}

// MARK: - Véhicule

/// Le chauffeur donne sa plaque ; StrasDrive remplit la fiche et les photos à la validation.
struct VehicleView: View {
    @State private var state: JSON?
    @State private var plate = ""
    @State private var editing = false
    @State private var busy = false
    @State private var error = ""

    var body: some View {
        Screen("Mon véhicule") {
            ErrorText(message: error)
            if let s = state { content(s) } else if error.isEmpty { ProgressView() }
        }
        .task {
            while !Task.isCancelled {
                do { let latest = try await NativeAPI.shared.call("GET", "/drivers/me/vehicle"); if !busy { state = latest } }
                catch { if state == nil && !Task.isCancelled { self.error = error.localizedDescription } }
                try? await Task.sleep(nanoseconds: 30_000_000_000)
            }
        }
    }

    @ViewBuilder private func content(_ s: JSON) -> some View {
        let car = s.o("current"), request = s.o("request")
        let has = !car.s("plate").isEmpty, status = request.s("status")
        if has {
            Card {
                VStack(alignment: .leading, spacing: 8) {
                    if status == "approved" { VehiclePhotos(vehicle: request) }
                    Text("\(car.s("make")) \(car.s("model"))").font(.system(size: 17, weight: .semibold)).foregroundColor(Theme.text)
                    Text(car.s("plate")).font(.system(size: 14)).foregroundColor(Theme.muted)
                    if status == "approved" { Text(vehicleFacts(request.o("specs"))).font(.system(size: 14)).foregroundColor(Theme.muted) }
                }.frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        if status == "pending" {
            Text("Plaque \(request.s("plate")) en cours de vérification. Vous serez prévenu dès qu’elle est validée." + (has ? " Vous pouvez continuer à rouler avec votre véhicule actuel." : ""))
                .font(.system(size: 15)).foregroundColor(Theme.accent)
        } else if status == "refused" {
            Text("Plaque \(request.s("plate")) refusée : \(request.s("reason"))").font(.system(size: 15)).foregroundColor(Theme.danger)
        }
        if editing || !(has || status == "pending") {
            Field(title: "Plaque d’immatriculation (AB-123-CD)", text: $plate)
            Text("StrasDrive vérifie le véhicule, puis ajoute sa fiche et ses photos.").font(.system(size: 13)).foregroundColor(Theme.muted)
            Button { send() } label: { if busy { ProgressView() } else { Text("Envoyer en vérification") } }
                .buttonStyle(GoldButtonStyle()).disabled(busy || plate.trimmingCharacters(in: .whitespaces).count < 2)
        } else {
            Button(status == "pending" ? "Corriger la plaque" : "Changer de véhicule") { editing = true }.buttonStyle(GoldButtonStyle(filled: false))
        }
    }

    private func send() {
        busy = true; error = ""
        Task {
            do { state = try await NativeAPI.shared.call("POST", "/drivers/me/vehicle", body: ["plate": plate]); plate = ""; editing = false }
            catch { self.error = error.localizedDescription }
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

struct DocumentsView: View {
    @State private var docs: [JSON] = []
    @State private var problem = ""
    @State private var loading = true
    @State private var error = ""
    @State private var editing: DocSpec?

    var body: some View {
        Screen("Mes documents") {
            if loading { ProgressView() }
            ErrorText(message: error)
            if !problem.isEmpty { Card { Text(problem).foregroundColor(Theme.accent).font(.system(size: 14)) } }
            ForEach(driverDocSpecs, id: \.type) { spec in
                let current = docs.first(where: { $0.s("type") == spec.type })
                Card {
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(spec.label).foregroundColor(Theme.text).font(.system(size: 16, weight: .semibold))
                            Spacer()
                            Text(current == nil ? "Manquant" : label(current!.s("status")))
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundColor(current == nil ? Theme.danger : color(current!.s("status")))
                        }
                        if let c = current, !c.s("validUntil").isEmpty {
                            Text("Valable jusqu’au \(c.s("validUntil"))").foregroundColor(Theme.muted).font(.system(size: 13))
                        }
                        if let c = current, !c.s("rejectionReason").isEmpty {
                            Text(c.s("rejectionReason")).foregroundColor(Theme.danger).font(.system(size: 13))
                        }
                        Button { editing = spec } label: { Text(current == nil ? "Envoyer" : "Remplacer") }
                            .buttonStyle(GoldButtonStyle(filled: false))
                    }
                }
            }
        }
        .sheet(item: $editing) { spec in DocumentUploadView(spec: spec) { load() } }
        .onAppear { load() }
    }

    private func load() {
        Task {
            do {
                let res = try await NativeAPI.shared.call("GET", "/drivers/me/documents")
                docs = res.a("documents")
                problem = res.o("compliance").s("problem")
            } catch { self.error = error.localizedDescription }
            loading = false
        }
    }

    private func label(_ s: String) -> String {
        switch s {
        case "approved": return "Validé"
        case "pending": return "En vérification"
        case "rejected": return "Refusé"
        case "expired": return "Expiré"
        default: return s
        }
    }

    private func color(_ s: String) -> Color {
        switch s {
        case "approved": return Theme.ok
        case "rejected", "expired": return Theme.danger
        default: return Theme.accent
        }
    }
}

extension DocSpec: Identifiable { var id: String { type } }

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

struct DocumentUploadView: View {
    let spec: DocSpec
    let onDone: () -> Void
    @EnvironmentObject var session: Session
    @Environment(\.presentationMode) private var presentation
    @State private var file: URL?
    @State private var date = ""
    @State private var number = ""
    @State private var picking = false
    @State private var sending = false
    @State private var error = ""

    var body: some View {
        NavigationView {
            Screen(spec.label) {
                Button { picking = true } label: { Label(file == nil ? "Choisir un fichier (PDF ou photo)" : file!.lastPathComponent, systemImage: "doc.fill") }
                    .buttonStyle(GoldButtonStyle(filled: false))
                if let kind = spec.date {
                    Field(title: kind == "expiry" ? "Date de fin de validité (AAAA-MM-JJ)" : "Date de délivrance (AAAA-MM-JJ)", text: $date)
                }
                if let n = spec.numberLabel { Field(title: n, text: $number) }
                ErrorText(message: error)
                Button { send() } label: { if sending { ProgressView() } else { Text("Envoyer le document") } }
                    .buttonStyle(GoldButtonStyle()).disabled(sending || file == nil)
            }
            .navigationBarItems(trailing: Button("Fermer") { presentation.wrappedValue.dismiss() }.foregroundColor(Theme.accent))
        }
        .accentColor(Theme.accent)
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
                let path = "\(userId)/\(spec.type)-\(Int(Date().timeIntervalSince1970 * 1000)).\(ext.isEmpty ? "jpg" : ext)"
                try await StorageUpload.put(bucket: "driver-documents", path: path, data: data, mime: mime)
                uploadedPath = path
                var body: JSON = ["type": spec.type, "path": path, "fileName": url.lastPathComponent]
                if spec.date != nil { body["date"] = date.trimmingCharacters(in: .whitespaces) }
                if spec.numberLabel != nil { body["number"] = number }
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
        guard let (_, response) = try? await URLSession.shared.data(for: req) else {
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
        _ = try? await URLSession.shared.data(for: req)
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

// MARK: - Données personnelles et suppression du compte

struct PrivacyView: View {
    @EnvironmentObject var session: Session
    @State private var confirm = false
    @State private var error = ""
    @State private var working = false
    @State private var exporting = false

    var body: some View {
        Screen("Données personnelles") {
            Card {
                Text("Vous pouvez demander l’export de vos données depuis le site, ou supprimer définitivement votre compte ici.")
                    .foregroundColor(Theme.muted).font(.system(size: 14))
            }
            Button { exportData() } label: { if exporting { ProgressView() } else { Text("Exporter mes données") } }
                .buttonStyle(GoldButtonStyle(filled: false)).disabled(exporting)
            ErrorText(message: error)
            Button { confirm = true } label: { if working { ProgressView() } else { Text("Supprimer mon compte") } }
                .buttonStyle(GoldButtonStyle(filled: false, danger: true)).disabled(working)
        }
        .alert(isPresented: $confirm) {
            Alert(title: Text("Supprimer le compte ?"),
                  message: Text("Cette action est définitive. Votre compte et vos données personnelles seront effacés."),
                  primaryButton: .destructive(Text("Supprimer")) { delete() },
                  secondaryButton: .cancel(Text("Annuler")))
        }
    }

    private func exportData() {
        exporting = true; error = ""
        Task {
            do {
                var result: JSON = [:]
                var collections: [String: [Any]] = ["rides": [], "walletTransactions": [], "supportRequests": []]
                var seen: [String: Set<String>] = ["rides": [], "walletTransactions": [], "supportRequests": []]
                var page = 0
                while true {
                    var path = "/users/me/export?page=\(page)"
                    if let at = result["exportedAt"] as? String {
                        path += "&until=" + (at.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) ?? at)
                    }
                    let data = try await NativeAPI.shared.call("GET", path)
                    if result.isEmpty { result = data }
                    for key in collections.keys {
                        for row in data.a(key) {
                            let id = row.s("id")
                            if !id.isEmpty { if seen[key]!.contains(id) { continue }; seen[key]!.insert(id) }
                            collections[key]!.append(row)
                        }
                    }
                    if !data.o("pagination").b("hasMore") || page > 400 { break }
                    page += 1
                }
                for (k, v) in collections { result[k] = v }
                result.removeValue(forKey: "pagination")
                let file = try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys])
                let url = FileManager.default.temporaryDirectory.appendingPathComponent("strasdrive-mes-donnees.json")
                try file.write(to: url)
                presentShare([url])
            } catch { self.error = error.localizedDescription }
            exporting = false
        }
    }

    private func delete() {
        working = true; error = ""
        Task {
            do {
                _ = try await NativeAPI.shared.call("POST", "/users/me/deletion-request", body: [:])
                session.signOut()
            } catch { self.error = error.localizedDescription }
            working = false
        }
    }
}

// MARK: - Facture

struct InvoiceButton: View {
    let rideId: String
    @State private var web: WebPage?
    var body: some View {
        Button { WebFallback.open("/rides/\(rideId)") } label: { Text("Voir la facture") }
            .buttonStyle(GoldButtonStyle(filled: false))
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
