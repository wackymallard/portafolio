import FitKit
import SwiftUI

/// A row for typing one measurement in the unit the person uses.
struct LengthField: View {
    let label: String
    var prompt = "0"
    /// In millimetres. Nil while the field is empty or doesn't make sense.
    @Binding var length: Double?

    @Environment(\.lengthUnit) private var unit
    @Environment(\.lengthFocus) private var focus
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
            if let focus {
                field.focused(focus, equals: label)
            } else {
                field
            }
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

    private var field: some View {
        TextField(label, text: $text, prompt: Text(prompt))
            .keyboardType(.decimalPad)
            .multilineTextAlignment(.trailing)
            .foregroundStyle(text.isEmpty || length != nil ? Color.primary : Color(.wontFit))
            .focusedValue(\.lengthText, $text)
            // Without this, VoiceOver only reads the prompt.
            .accessibilityLabel(label)
    }
}

/// The label of the length field being typed in, shared by the fields of one form.
private struct LengthFocusKey: EnvironmentKey {
    static var defaultValue: FocusState<String?>.Binding? { nil }
}

extension EnvironmentValues {
    fileprivate var lengthFocus: FocusState<String?>.Binding? {
        get { self[LengthFocusKey.self] }
        set { self[LengthFocusKey.self] = newValue }
    }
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
    /// Adds tape measure fractions and a Next or Done button above the keyboard for the length fields inside.
    /// - Parameter order: The labels of the fields that Next goes through.
    func lengthKeyboard(order: [String]) -> some View {
        modifier(LengthKeyboard(order: order))
    }
}

private struct LengthKeyboard: ViewModifier {
    let order: [String]

    @FocusState private var focus: String?
    @FocusedBinding(\.lengthText) private var text
    @Environment(\.lengthUnit) private var unit

    /// Nil on the last field, and on fields that aren't part of the order.
    private var next: String? {
        guard let focus, let index = order.firstIndex(of: focus) else { return nil }
        return order.dropFirst(index + 1).first
    }

    func body(content: Content) -> some View {
        content
            .environment(\.lengthFocus, $focus)
            .scrollDismissesKeyboard(.interactively)
            .safeAreaInset(edge: .bottom) {
                if text != nil { keys }
            }
    }

    // Not a keyboard toolbar: that doesn't fit its buttons to the screen, so the outer ones get cut off.
    private var keys: some View {
        HStack(spacing: 0) {
            if unit == .inches {
                ForEach(Fractions.eighths, id: \.self) { fraction in
                    Button {
                        text = LengthUnit.settingFraction(fraction, in: text ?? "")
                    } label: {
                        Text(String(fraction))
                            .font(.title3)
                            .frame(maxWidth: .infinity, minHeight: 44)
                            .contentShape(.rect)
                    }
                }
            }
            Button {
                focus = next
            } label: {
                Text(next == nil ? "Done" : "Next")
                    .fontWeight(.semibold)
                    .frame(minWidth: 72, minHeight: 44)
                    .contentShape(.rect)
            }
        }
        .buttonStyle(.plain)
        .lineLimit(1)
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .padding(.leading, unit == .inches ? 8 : 0)
        .background(.regularMaterial, in: .capsule)
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.horizontal, 8)
        .padding(.bottom, 6)
    }
}
