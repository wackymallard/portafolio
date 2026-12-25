import Testing
@testable import FitKit

@Suite struct LengthTextTests {
    @Test(arguments: [
        ("35", 35), ("35.5", 35.5), ("35,5", 35.5), ("35½", 35.5), ("35 1/2", 35.5), ("35-1/2", 35.5),
        ("½", 0.5), ("3/8", 0.375), (" 84⅝ ", 84.625), ("35.", 35), ("1,200", 1200),
    ])
    func readsWhatPeopleType(text: String, value: Double) throws {
        let length = try #require(LengthUnit.inches.length(from: text))
        #expect(abs(length - value * 25.4) < 1e-9)
    }

    @Test(arguments: ["", " ", "0", "abc", "1..2", "35 in 4", "/", "99999"])
    func rejectsWhatIsNotALength(text: String) {
        #expect(LengthUnit.inches.length(from: text) == nil)
    }

    @Test(arguments: [
        (35.5, "35½"), (35, "35"), (0.25, "¼"), (35.0625, "35 1/16"), (0.1875, "3/16"), (35.4, "35.4"),
        (84.625, "84⅝"),
    ])
    func writesInchesTheWayATapeShowsThem(value: Double, text: String) throws {
        #expect(LengthUnit.inches.number(value * 25.4) == text)
        // Opening and saving a piece again must not change it.
        let length = try #require(LengthUnit.inches.length(from: text))
        #expect(abs(length - value * 25.4) < 1e-6)
    }

    @Test func writesCentimeters() {
        #expect(LengthUnit.centimeters.text(902) == "90.2 cm")
        #expect(LengthUnit.centimeters.text(2130) == "213 cm")
        #expect(LengthUnit.centimeters.text(Dimensions(width: 2130, depth: 950, height: 835)) == "213 × 95 × 83.5 cm")
    }

    @Test func neverPromisesMoreRoomThanThereIs() {
        #expect(LengthUnit.inches.spare(2.24 * 25.4) == "2⅛ in")
        #expect(LengthUnit.inches.missing(2.24 * 25.4) == "2¼ in")
        #expect(LengthUnit.inches.spare(2 * 25.4) == "2 in")
        #expect(LengthUnit.inches.missing(2 * 25.4) == "2 in")
        #expect(LengthUnit.centimeters.spare(54) == "5 cm")
        #expect(LengthUnit.centimeters.missing(54) == "5.5 cm")
    }

    @Test(arguments: [("84", "84½"), ("84¼", "84½"), ("84.2", "84½"), ("84 3/16", "84½"), ("", "½")])
    func aFractionReplacesTheOneBefore(text: String, result: String) {
        #expect(LengthUnit.settingFraction("½", in: text) == result)
    }
}

@Suite struct SizeParserTests {
    @Test(arguments: [
        "84\" W x 38\" D x 34\" H",
        "84\"Wx38\"Dx34\"H",
        "Overall Dimensions: 34'' H x 84'' W x 38'' D",
        "W84\" x D38\" x H34\"",
        "W84xD38xH34",
        "Width: 84 \" Depth: 38 \" Height: 34 \"",
        "Overall: 84”w × 38”d × 34”h",
        "84 x 38 x 34",
        "84 in. x 38 in. x 34 in.",
        "84\"L x 38\"W x 34\"H",
        "Length 84 in, width 38 in, height 34 in",
        "38\"D x 84\"W x 34\"H",
        "7' W x 38\" D x 34\" H",
        "7' 0\" W x 3' 2\" D x 2' 10\" H",
        "84\" W x 38\" D x 34\" H (213.4 x 96.5 x 86.4 cm)",
        "213.36 x 96.52 x 86.36 cm",
        "Ancho: 213.36 cm Fondo: 96.52 cm Alto: 86.36 cm",
        "2133.6 x 965.2 x 863.6 mm",
        "Overall: 34\" H x 84\" W x 38\" D Seat: 18\" H x 22\" D Weight: 150 lb",
        "34\" H x 84\" W x 38\" D, 18\" seat height",
        "Seat height: 18\" Width: 84\" Depth: 38\" Height: 34\"",
        "Long sofa 84\"W x 38\"D x 34\"H",
        "3-seat sofa, 84 x 38 x 34 in",
        "Sofa (84\" W x 38\" D x 34\" H)",
    ])
    func readsStorePages(text: String) throws {
        let sides = try #require(SizeParser.sides(in: text, unit: .inches))
        let expected = [(sides.width, 84.0), (sides.depth, 38), (sides.height, 34)]
        for (length, value) in expected {
            let length = try #require(length)
            #expect(abs(length - value * 25.4) < 0.01, "\(text)")
        }
    }

    @Test func readsFractions() throws {
        let sides = try #require(SizeParser.sides(
            in: "Width: 89 3/4 \" Depth: 37-3/8\" Height: 32⅝\"", unit: .centimeters
        ))
        #expect(sides == .init(width: 89.75 * 25.4, depth: 37.375 * 25.4, height: 32.625 * 25.4))
    }

    @Test func usesTheAppsUnitWhenNoneIsGiven() {
        #expect(SizeParser.sides(in: "213 x 95 x 83", unit: .centimeters)
            == .init(width: 2130, depth: 950, height: 830))
    }

    @Test func takesTwoSidesWhenThatIsAllThereIs() {
        #expect(SizeParser.sides(in: "3' x 5'", unit: .inches) == .init(width: 36 * 25.4, depth: 60 * 25.4))
    }

    @Test(arguments: ["", "Kivik sofa", "Only 84 inches!", "Model 5021, 150 lb", "https://example.com/p/12345", "10-15 days"])
    func leavesOtherTextAlone(text: String) {
        #expect(SizeParser.sides(in: text, unit: .inches) == nil)
    }
}

@Suite struct WordingTests {
    private let wording = Wording(unit: .inches)
    private let sofa = Dimensions(width: 84 * 25.4, depth: 38 * 25.4, height: 34 * 25.4)

    private func report(doorWidth: Double, spotWidth: Double = 100, kind: Piece.Kind = .sofa) -> (Report, Piece) {
        let spot = Spot(name: "Living room", width: spotWidth * 25.4, depth: 36 * 25.4)
        let home = Household(
            openings: [Opening(name: "Front door", shape: .doorway(width: doorWidth * 25.4, height: 80 * 25.4))],
            spots: [spot]
        )
        let piece = Piece(name: "Sofa", kind: kind, size: sofa, spotID: spot.id)
        return (home.report(for: piece), piece)
    }

    @Test func namesTheDoorThatStopsIt() throws {
        let (report, piece) = report(doorWidth: 32)
        let check = try #require(report.deciding)
        #expect(wording.headline(report) == "Won't fit")
        #expect(wording.reason(check) == "Front door is 2 in too narrow.")
        #expect(wording.badge(check) == "2 in over")
        #expect(wording.detail(check, for: piece).hasPrefix("Needs a doorway at least 34 in wide."))
    }

    @Test func listsEverySideThatIsTooBig() throws {
        let (report, _) = report(doorWidth: 40, spotWidth: 80)
        #expect(try wording.reason(#require(report.deciding)) == "It's 4 in too wide and 2 in too deep for Living room.")
    }

    @Test func onlySaysItFitsOnceEverythingIsChecked() {
        let door = Opening(name: "Front door", shape: .doorway(width: 1000, height: 2000))
        let spot = Spot(name: "Living room", width: 3000)
        let loose = Piece(name: "Sofa", kind: .sofa, size: sofa)
        let placed = Piece(name: "Sofa", kind: .sofa, size: sofa, spotID: spot.id)
        #expect(wording.headline(Household().report(for: loose)) == nil)
        #expect(wording.headline(Household(openings: [door]).report(for: loose)) == "It gets in")
        #expect(wording.headline(Household(spots: [spot]).report(for: placed)) == "It fits the spot")
        #expect(wording.headline(Household(openings: [door], spots: [spot]).report(for: placed)) == "It fits")
    }

    @Test func saysHowToCarryIt() {
        let (report, piece) = report(doorWidth: 36)
        #expect(wording.detail(report.checks[0], for: piece)
            == "Lay it on its back. It takes up 34 in of the 36 in width.")
    }
}
