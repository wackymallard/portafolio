public enum ItemCategory: String, CaseIterable, Sendable {
    case electronics, appliances, tools, furniture, vehicle, other

    public var title: String {
        switch self {
        case .electronics: "Electronics"
        case .appliances: "Appliances"
        case .tools: "Tools"
        case .furniture: "Furniture"
        case .vehicle: "Vehicle"
        case .other: "Other"
        }
    }

    /// A first guess from the item's name, or nil if nothing in it is familiar.
    public static func guess(from name: String) -> ItemCategory? {
        let words = Phrase(name)
        return hints.first { hint in hint.words.contains { words.contains($0) } }?.category
    }

    // Checked in order, so "drill battery" is a tool before "battery" can make it a car part.
    private static let hints: [(category: ItemCategory, words: [String])] = [
        (.tools, [
            "DRILL", "SAW", "MOWER", "TRIMMER", "SANDER", "WRENCH", "IMPACT DRIVER", "COMPRESSOR", "GENERATOR",
            "DEWALT", "MILWAUKEE", "MAKITA", "RYOBI", "TALADRO", "SIERRA", "PODADORA", "TOOL",
        ]),
        (.appliances, [
            "VACUUM", "VAC", "WASHER", "DRYER", "DISHWASHER", "REFRIGERATOR", "FRIDGE", "FREEZER", "OVEN", "MICROWAVE",
            "BLENDER", "MIXER", "TOASTER", "KETTLE", "AIR FRYER", "COFFEE", "ESPRESSO", "HEATER", "FAN", "IRON",
            "DYSON", "ROOMBA", "LAVADORA", "SECADORA", "NEVERA", "REFRIGERADOR", "HORNO", "MICROONDAS", "LICUADORA",
            "ASPIRADORA", "CAFETERA", "LAVAVAJILLAS", "FRIGORIFICO",
        ]),
        (.electronics, [
            "TV", "OLED", "QLED", "LAPTOP", "MACBOOK", "IPHONE", "IPAD", "AIRPODS", "WATCH", "PHONE", "GALAXY", "TABLET",
            "MONITOR", "CAMERA", "HEADPHONES", "HEADPHONE", "HEADSET", "EARBUDS", "SPEAKER", "SOUNDBAR", "ROUTER",
            "PRINTER", "KEYBOARD", "MOUSE", "SSD", "CONSOLE", "PLAYSTATION", "XBOX", "NINTENDO", "KINDLE", "CHARGER",
            "SONY", "BOSE", "TELEVISOR", "PORTATIL", "AURICULARES", "AUDIFONOS", "CELULAR", "MOVIL", "CAMARA",
        ]),
        (.furniture, [
            "SOFA", "COUCH", "MATTRESS", "CHAIR", "DESK", "TABLE", "BED", "DRESSER", "BOOKCASE", "COLCHON", "SILLA",
            "MESA", "ESCRITORIO", "CAMA",
        ]),
        (.vehicle, ["TIRE", "TIRES", "CAR BATTERY", "AUTO BATTERY", "BRAKE", "BICYCLE", "BIKE", "SCOOTER", "LLANTA", "NEUMATICO"]),
    ]
}
