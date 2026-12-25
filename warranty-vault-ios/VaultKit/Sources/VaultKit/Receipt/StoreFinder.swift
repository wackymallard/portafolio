/// Works out which store a receipt is from.
enum StoreFinder {
    static func store(in lines: [Line]) -> String? {
        // The store is named before the first price; product names come after it.
        let header = lines.prefix { $0.amounts.isEmpty }.prefix(10)
        for line in header {
            if let match = known.first(where: { line.phrase.contains($0.phrase) }) { return match.name }
        }
        // Emailed receipts and slips with a logo often only name the store in a web address.
        let joined = lines.map { $0.text.folded.filter { !$0.isWhitespace } }
        for (phrase, name) in known {
            let site = phrase.filter { $0 != " " } + ".COM"
            if joined.contains(where: { $0.contains(site) }) { return name }
        }

        // Otherwise the store is usually the largest text near the top.
        let candidates = header.prefix(6).filter(isPlausible)
        let tallest = candidates.map(\.height).max() ?? 0
        guard let line = candidates.first(where: { $0.height >= tallest * 0.9 }) else { return nil }
        let name = ProductName.clean(line.text)
        return name.isEmpty ? nil : name
    }

    private static func isPlausible(_ line: Line) -> Bool {
        let visible = line.text.count { !$0.isWhitespace }
        return line.dates.isEmpty
            && line.phrase.words.count <= 6
            && line.text.letterCount >= 3
            && Double(line.text.letterCount) >= 0.6 * Double(visible)
            && !line.text.contains("@")
            && !line.text.contains(":")
            && !line.phrase.containsAny(notStores)
    }

    private static let notStores = [
        "RECEIPT", "INVOICE", "WELCOME", "THANK", "THANKS", "COPY", "ORDER", "TICKET", "CASHIER", "REGISTER", "TEL",
        "PHONE", "WWW", "HTTP", "HTTPS", "CUSTOMER", "SOLD TO", "BILL TO", "STREET", "AVE", "AVENUE", "BLVD", "ROAD",
        "SUITE", "HWY", "YOUR", "SAVE MONEY", "OPEN",
        "RECIBO", "FACTURA", "BIENVENIDO", "BIENVENIDOS", "GRACIAS", "CLIENTE", "CALLE", "AVENIDA", "COL", "RFC",
        "CIF", "NIF", "CAJA", "CAJERO", "SUCURSAL",
    ]

    private static let known: [(phrase: String, name: String)] = [
        ("BEST BUY", "Best Buy"), ("BESTBUY", "Best Buy"), ("WALMART", "Walmart"), ("WAL MART", "Walmart"),
        ("COSTCO", "Costco"), ("SAM S CLUB", "Sam’s Club"), ("SAMS CLUB", "Sam’s Club"), ("TARGET", "Target"),
        ("HOME DEPOT", "The Home Depot"), ("HOMEDEPOT", "The Home Depot"), ("LOWE S", "Lowe’s"), ("LOWES", "Lowe’s"),
        ("AMAZON", "Amazon"), ("APPLE STORE", "Apple"), ("APPLE", "Apple"), ("IKEA", "IKEA"), ("MICRO CENTER", "Micro Center"),
        ("NEWEGG", "Newegg"), ("STAPLES", "Staples"), ("OFFICE DEPOT", "Office Depot"), ("ACE HARDWARE", "Ace Hardware"),
        ("HARBOR FREIGHT", "Harbor Freight"), ("MACY S", "Macy’s"), ("MACYS", "Macy’s"), ("KOHL S", "Kohl’s"),
        ("BH PHOTO", "B&H"), ("B H PHOTO", "B&H"), ("GAMESTOP", "GameStop"), ("WAYFAIR", "Wayfair"), ("REI", "REI"),
        ("CURRYS", "Currys"), ("ARGOS", "Argos"), ("JOHN LEWIS", "John Lewis"),
        ("EL CORTE INGLES", "El Corte Inglés"), ("MEDIAMARKT", "MediaMarkt"), ("MEDIA MARKT", "MediaMarkt"),
        ("FNAC", "Fnac"), ("CARREFOUR", "Carrefour"), ("PCCOMPONENTES", "PcComponentes"), ("LEROY MERLIN", "Leroy Merlin"),
        ("LIVERPOOL", "Liverpool"), ("PALACIO DE HIERRO", "El Palacio de Hierro"), ("COPPEL", "Coppel"),
        ("ELEKTRA", "Elektra"), ("SORIANA", "Soriana"), ("SANBORNS", "Sanborns"), ("STEREN", "Steren"),
        ("MERCADO LIBRE", "Mercado Libre"),
    ]
}
