import FitKit
import SwiftUI

/// A row for typing one measurement in the unit the person uses.
struct LengthField: View {
    let label: String
    var prompt = "0"
    /// In millimetres. Nil while the field is empty or doesn't make sense.
    @Binding var length: Double?

    @Environment(\.lengthUnit) private var unit
    @State private var text = ""

    init(_ label: String, prompt: String = "0", length: Binding<Double?>) {
        self.label = label
        self.prompt = prompt
        _length = length
    }

    var body: some View {
        HStack {
            Text(label)
                .accessibilityHidden(true)
            TextField(label, text: $text, prompt: Text(prompt))
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .foregroundStyle(text.isEmpty || length != nil ? Color.primary : Color(.wontFit))
                .focusedValue(\.lengthText, $text)
            Text(unit.symbol)
                .foregroundStyle(.secondary)
                .accessibilityHidden(true)
        }
        .onChange(of: text) {
            // What the field shows can be rounded. Leave the length alone until someone types.
            if text != shown { length = unit.length(from: text) }
        }
        .onChange(of: length, initial: true) {
            // Filled in from outside, by opening a saved item or pasting a size.
            if length != unit.length(from: text) { text = shown }
        }
    }
}

extension LengthField {
    private var shown: String { length.map(unit.number) ?? "" }
}

private struct LengthTextKey: FocusedValueKey {
    typealias Value = Binding<String>
}

extension FocusedValues {
    fileprivate var lengthText: Binding<String>? {
        get { self[LengthTextKey.self] }
        set { self[LengthTextKey.self] = newValue }
    }
}

extension View {
    /// Adds tape measure fractions and a Done button above the keyboard for the length fields inside.
    func lengthKeyboard() -> some View {
        modifier(LengthKeyboard())
    }
}

private struct LengthKeyboard: ViewModifier {
    @FocusedBinding(\.lengthText) private var text
    @Environment(\.lengthUnit) private var unit

    func body(content: Content) -> some View {
        content
            .scrollDismissesKeyboard(.interactively)
            .toolbar {
                ToolbarItemGroup(placement: .keyboard) {
                    if text != nil {
                        if unit == .inches {
                            ForEach(Fractions.eighths, id: \.self) { fraction in
                                Button(String(fraction)) {
                                    text = LengthUnit.settingFraction(fraction, in: text ?? "")
                                }
                                .font(.title3)
                            }
                        }
                        Spacer()
                        Button("Done") {
                            UIApplication.shared.sendAction(
                                #selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil
                            )
                        }
                        .fontWeight(.semibold)
                    }
                }
            }
    }
}
