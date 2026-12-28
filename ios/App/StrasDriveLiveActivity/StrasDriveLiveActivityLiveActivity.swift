import ActivityKit
import AppIntents
import SwiftUI
import WidgetKit

/// Course proposée au chauffeur : gain, approche, trajet, chrono, Refuser et Accepter.
@available(iOS 16.2, *)
private struct Offer {
    let id: String
    let values: [String: String]
    /// Le délai pour répondre est passé.
    let over: Bool
    init(_ context: ActivityViewContext<GenericAttributes>) {
        id = context.attributes.id; values = context.state.values; over = context.isStale || values["expiresAt"] == nil
    }
    var price: String { values["price"] ?? "Nouvelle course" }
    var end: Date { Date(timeIntervalSince1970: Double(values["expiresAt"] ?? "") ?? 0) }
    /// Début et fin du chrono, toujours dans le bon ordre.
    var span: ClosedRange<Date> {
        let start = Date(timeIntervalSince1970: Double(values["startedAt"] ?? "") ?? 0)
        return start < end ? start...end : end.addingTimeInterval(-15)...end
    }
    /// « 1 min · 0,0 km » : l'approche, écrite à côté du départ dans la Dynamic Island.
    var away: String? {
        values["approach"]?.replacingOccurrences(of: "Client à ", with: "").replacingOccurrences(of: "Client dans ", with: "")
            .replacingOccurrences(of: ", après votre course", with: "")
    }
    var accept: URL { URL(string: "strasdrive://offer/accept?ride=\(id)") ?? URL(string: "strasdrive://offer")! }
}

private let soft = Color(red: 0.64, green: 0.66, blue: 0.71)
private let refuseRed = Color(red: 1, green: 0.42, blue: 0.42)
private let button = Color(red: 0.165, green: 0.165, blue: 0.18)

@available(iOS 16.2, *)
private struct Mark: View {
    var size: CGFloat = 42
    var body: some View { Image("Marque").resizable().scaledToFit().frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: size * 0.24)) }
}

@available(iOS 16.2, *)
private struct Countdown: View {
    let offer: Offer
    var size: CGFloat = 46
    var text = true
    var body: some View {
        ZStack {
            if offer.over { Circle().stroke(Color.white.opacity(0.2), lineWidth: 3) }
            else {
                ProgressView(timerInterval: offer.span, countsDown: true, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                    .progressViewStyle(.circular).tint(.white)
                if text {
                    Text(timerInterval: offer.span, countsDown: true, showsHours: false)
                        .font(.system(size: 12.5, weight: .bold)).monospacedDigit().foregroundColor(.white)
                        .multilineTextAlignment(.center).lineLimit(1).minimumScaleFactor(0.7).padding(6)
                }
            }
        }.frame(width: size, height: size)
    }
}

@available(iOS 16.2, *)
private struct Heading: View {
    let offer: Offer
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(offer.price).font(.system(size: 22, weight: .heavy)).foregroundColor(.white)
            Text(offer.over ? "Course terminée" : offer.values["approach"] ?? "Nouvelle course").font(.system(size: 13)).foregroundColor(soft)
        }.lineLimit(1).minimumScaleFactor(0.7)
    }
}

@available(iOS 16.2, *)
private struct Trip: View {
    let offer: Offer
    /// Dynamic Island : l'approche se lit à côté du départ.
    var approach = false
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            if let from = offer.values["pickup"] { line(Circle(), .white, from, approach ? offer.away : nil) }
            if let to = offer.values["dropoff"] {
                line(RoundedRectangle(cornerRadius: 2), refuseRed, to, offer.values["trip"])
            }
        }
    }
    private func line<S: Shape>(_ shape: S, _ color: Color, _ text: String, _ detail: String?) -> some View {
        HStack(spacing: 0) {
            shape.fill(color).frame(width: 8, height: 8).padding(.trailing, 9)
            Text(text).font(.system(size: 13.5)).foregroundColor(.white).lineLimit(1)
            // La durée reste entière ; seule une adresse trop longue est coupée.
            if let detail = detail { Text(" · " + detail).font(.system(size: 13.5)).foregroundColor(soft).lineLimit(1).fixedSize() }
            Spacer(minLength: 0)
        }.frame(height: 17)
    }
}

@available(iOS 16.2, *)
private struct Answers: View {
    let offer: Offer
    var height: CGFloat = 38
    var body: some View {
        HStack(spacing: 10) {
            if #available(iOS 17.0, *) {
                Button(intent: RefuseOfferIntent(rideId: offer.id)) { label("Refuser", refuseRed, button) }.buttonStyle(.plain)
            }
            // Accepter ouvre l'app : elle vérifie la course, puis lance la navigation.
            Link(destination: offer.accept) { label("Accepter", .black, .white) }
        }
    }
    private func label(_ text: String, _ color: Color, _ background: Color) -> some View {
        Text(text).font(.system(size: 15.5, weight: .bold)).foregroundColor(color)
            .frame(maxWidth: .infinity).frame(height: height).background(Capsule().fill(background))
    }
}

/// Course du client, « le grand chiffre » : minutes, code, puis heure d'arrivée. Les textes viennent tout prêts du serveur.
@available(iOS 16.2, *)
private struct RiderTrip {
    let values: [String: String]
    init(_ context: ActivityViewContext<GenericAttributes>) { values = context.state.values }
    func text(_ key: String) -> String { values[key] ?? "" }
    var arrived: Bool { text("state") == "arrived" }
    /// Fin de l'attente gratuite, tant qu'elle n'est pas passée.
    var free: ClosedRange<Date>? {
        guard let end = Double(text("freeUntil")).map({ Date(timeIntervalSince1970: $0) }), end > Date() else { return nil }
        return Date()...end
    }
}

@available(iOS 16.2, *)
private struct RiderBlock: View {
    let trip: RiderTrip
    /// Écran verrouillé : tout le monde peut le voir, le code n'y est donc jamais écrit.
    var locked = false
    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(trip.text("title")).font(.system(size: 17, weight: .bold)).foregroundColor(.white)
                if let free = trip.free {
                    HStack(spacing: 4) {
                        Text("Attente gratuite")
                        Text(timerInterval: free, countsDown: true, showsHours: false).monospacedDigit().frame(width: 40, alignment: .leading)
                    }.font(.system(size: 13.5)).foregroundColor(soft)
                } else if !trip.text("sub").isEmpty {
                    Text(trip.text("sub")).font(.system(size: 13.5)).foregroundColor(soft)
                }
                if !trip.text("plate").isEmpty {
                    Text(trip.text("plate")).font(.system(size: 13, weight: .heavy)).foregroundColor(.black)
                        .padding(.horizontal, 7).padding(.vertical, 3).background(RoundedRectangle(cornerRadius: 5).fill(Color.white))
                }
            }.lineLimit(1).minimumScaleFactor(0.75)
            Spacer(minLength: 6)
            if locked && trip.arrived {
                VStack(alignment: .trailing, spacing: 2) {
                    Image(systemName: "lock.fill").font(.system(size: 20, weight: .bold)).foregroundColor(.white)
                    Text("Code dans l’app").font(.system(size: 13)).foregroundColor(soft)
                }
            } else if !trip.text("big").isEmpty {
                VStack(alignment: .trailing, spacing: -2) {
                    Text(trip.text("big")).font(.system(size: trip.text("big").count > 2 ? 32 : 42, weight: .heavy)).monospacedDigit().foregroundColor(.white)
                    Text(trip.text("unit")).font(.system(size: 13.5)).foregroundColor(soft)
                }.lineLimit(1).fixedSize()
            }
        }
    }
}

/// Trois affichages possibles : offre au chauffeur, chauffeur en ligne, course du client.
@available(iOS 16.2, *)
private func isRider(_ context: ActivityViewContext<GenericAttributes>) -> Bool { context.attributes.staticValues["type"] == "rider_ride" }

@available(iOS 16.2, *)
struct StrasDriveLiveActivityLiveActivity: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: GenericAttributes.self) { context in
            // Écran verrouillé, et bannière des iPhone sans Dynamic Island.
            let offer = Offer(context)
            if context.attributes.staticValues["type"] == "driver_offer" {
                VStack(alignment: .leading, spacing: 7) {
                    HStack(spacing: 12) { Mark(); Heading(offer: offer); Spacer(minLength: 6); Countdown(offer: offer) }
                    Trip(offer: offer)
                    if !offer.over { Answers(offer: offer) }
                }
                .padding(.horizontal, 15).padding(.vertical, 11)
                .activityBackgroundTint(Color(red: 0.055, green: 0.055, blue: 0.063)).activitySystemActionForegroundColor(.white)
            } else if isRider(context) {
                RiderBlock(trip: RiderTrip(context), locked: true)
                    .padding(.horizontal, 18).padding(.vertical, 14)
                    .activityBackgroundTint(Color.black).activitySystemActionForegroundColor(.white)
            } else {
                HStack(spacing: 12) {
                    Mark(size: 26)
                    Text("StrasDrive").font(.system(size: 15, weight: .bold)).foregroundColor(.white)
                    Spacer()
                    Text("En ligne").font(.system(size: 13, weight: .medium)).foregroundColor(soft)
                }
                .padding(.horizontal, 16).padding(.vertical, 12)
                .activityBackgroundTint(Color(red: 0.055, green: 0.055, blue: 0.063))
            }
        } dynamicIsland: { context in
            let offer = Offer(context)
            let ride = context.attributes.staticValues["type"] == "driver_offer"
            let rider = isRider(context), trip = RiderTrip(context)
            return DynamicIsland {
                // iOS coupe tout ce qui dépasse 160 points de haut : rien sous la caméra, le gain reste à côté du logo.
                DynamicIslandExpandedRegion(.leading) {
                    if !rider { HStack(spacing: 6) {
                        Mark(size: 28)
                        Text(ride ? offer.price : "En ligne").font(.system(size: ride ? 20 : 15, weight: .heavy)).foregroundColor(.white)
                            .lineLimit(1).minimumScaleFactor(0.6)
                    }.frame(height: 36).padding(.leading, 4) }
                }
                DynamicIslandExpandedRegion(.trailing) { if ride { Countdown(offer: offer, size: 36).padding(.trailing, 4) } }
                DynamicIslandExpandedRegion(.bottom) {
                    if rider { RiderBlock(trip: trip).padding(.horizontal, 6).padding(.bottom, 4) }
                    if ride {
                        VStack(alignment: .leading, spacing: 8) {
                            Trip(offer: offer, approach: true)
                            if offer.over { Text("Course terminée").font(.system(size: 13)).foregroundColor(soft) } else { Answers(offer: offer, height: 32) }
                        }.padding(.horizontal, 4)
                    }
                }
            } compactLeading: {
                HStack(spacing: 5) {
                    if rider { Image(systemName: "car.fill").font(.system(size: 14, weight: .semibold)).foregroundColor(.white).padding(.leading, 3) } else { Mark(size: 22) }
                    if ride { Text(offer.price).font(.system(size: 13, weight: .bold)).foregroundColor(.white).lineLimit(1) }
                }
            } compactTrailing: {
                if ride { Countdown(offer: offer, size: 22, text: false) }
                if rider { Text(trip.text("short")).font(.system(size: 14, weight: .bold)).monospacedDigit().foregroundColor(.white).lineLimit(1) }
            } minimal: {
                if rider { Image(systemName: "car.fill").font(.system(size: 12, weight: .semibold)).foregroundColor(.white) }
                else if ride { Countdown(offer: offer, size: 20, text: false) } else { Mark(size: 20) }
            }
            .keylineTint(.white)
        }
    }
}
