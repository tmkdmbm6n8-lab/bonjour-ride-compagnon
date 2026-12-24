import ActivityKit
import AppIntents
import Foundation

@available(iOS 16.2, *)
public struct GenericAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var values: [String: String]
        public init(values: [String: String]) { self.values = values }
    }
    public var id: String
    public var staticValues: [String: String]
    public init(id: String, staticValues: [String: String]) { self.id = id; self.staticValues = staticValues }
}

/// Réponse donnée depuis la Dynamic Island ou l'écran verrouillé. L'app remplit l'action au lancement.
enum OfferAnswer {
    static var refuse: ((String) async -> Void)?
}

/// Bouton « Refuser » : exécuté par l'app en arrière-plan, sans l'ouvrir.
@available(iOS 17.0, *)
struct RefuseOfferIntent: LiveActivityIntent {
    static var title: LocalizedStringResource = "Refuser la course"
    static var isDiscoverable: Bool = false

    @Parameter(title: "Course") var rideId: String

    init() {}
    init(rideId: String) { self.rideId = rideId }

    func perform() async throws -> some IntentResult {
        let id = rideId
        for activity in Activity<GenericAttributes>.activities where activity.attributes.id == id {
            await activity.end(nil, dismissalPolicy: .immediate)
        }
        await OfferAnswer.refuse?(id)
        return .result()
    }
}
