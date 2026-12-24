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
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            if let from = offer.values["pickup"] { line(Circle(), .white, Text(from)) }
            if let to = offer.values["dropoff"] {
                line(RoundedRectangle(cornerRadius: 2), refuseRed, Text(to) + Text(offer.values["trip"].map { " · \($0)" } ?? "").foregroundColor(soft))
            }
        }
    }
    private func line<S: Shape>(_ shape: S, _ color: Color, _ text: Text) -> some View {
        HStack(spacing: 9) {
            shape.fill(color).frame(width: 8, height: 8)
            text.font(.system(size: 13.5)).foregroundColor(.white).lineLimit(1)
            Spacer(minLength: 0)
        }
    }
}

@available(iOS 16.2, *)
private struct Answers: View {
    let offer: Offer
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
            .frame(maxWidth: .infinity).frame(height: 38).background(Capsule().fill(background))
    }
}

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
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { Mark(size: 40).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) { if ride { Countdown(offer: offer, size: 42).padding(.trailing, 4) } }
                DynamicIslandExpandedRegion(.center) {
                    HStack {
                        if ride { Heading(offer: offer) } else { Text("En ligne").font(.system(size: 15, weight: .bold)).foregroundColor(.white) }
                        Spacer(minLength: 0)
                    }
                }
                DynamicIslandExpandedRegion(.bottom) {
                    if ride {
                        VStack(alignment: .leading, spacing: 8) {
                            Trip(offer: offer)
                            if !offer.over { Answers(offer: offer) }
                        }.padding(.horizontal, 4)
                    }
                }
            } compactLeading: {
                HStack(spacing: 5) {
                    Mark(size: 22)
                    if ride { Text(offer.price).font(.system(size: 13, weight: .bold)).foregroundColor(.white).lineLimit(1) }
                }
            } compactTrailing: {
                if ride { Countdown(offer: offer, size: 22, text: false) }
            } minimal: {
                if ride { Countdown(offer: offer, size: 20, text: false) } else { Mark(size: 20) }
            }
            .keylineTint(.white)
        }
    }
}
