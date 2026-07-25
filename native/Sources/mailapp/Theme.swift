import SwiftUI
import AppKit

// The mail_ design system, ported 1:1 from the Electron renderer tokens
// (src/renderer/src/styles/tokens/*). Warm paper/ink, iA Writer type.

extension NSColor {
    convenience init(hex: UInt32) {
        self.init(
            srgbRed: CGFloat((hex >> 16) & 0xff) / 255,
            green: CGFloat((hex >> 8) & 0xff) / 255,
            blue: CGFloat(hex & 0xff) / 255,
            alpha: 1
        )
    }
}

extension Color {
    /// Resolves light/dark automatically, matching the CSS `.dark` class toggle.
    static func dyn(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(nsColor: NSColor(name: nil, dynamicProvider: { appearance in
            let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            return NSColor(hex: isDark ? dark : light)
        }))
    }

    /// A single RGB at different light/dark alphas (for accent-subtle, which is
    /// built from the *light* accent RGB in both themes — a faithful quirk).
    static func dynAlpha(_ rgb: UInt32, _ lightA: CGFloat, _ darkA: CGFloat) -> Color {
        Color(nsColor: NSColor(name: nil, dynamicProvider: { appearance in
            let isDark = appearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
            return NSColor(
                srgbRed: CGFloat((rgb >> 16) & 0xff) / 255,
                green: CGFloat((rgb >> 8) & 0xff) / 255,
                blue: CGFloat(rgb & 0xff) / 255,
                alpha: isDark ? darkA : lightA
            )
        }))
    }
}

enum Palette {
    // Surfaces
    static let paper        = Color.dyn(0xFAFAF8, 0x1A1A1A)   // window / list / reading
    static let paperRaised  = Color.dyn(0xF0F0EC, 0x242422)   // hover / collapsed card
    static let paperSunken  = Color.dyn(0xEEEEE9, 0x141412)   // sidebar
    static let paperOverlay = Color.dyn(0xFFFFFF, 0x2A2A28)   // popovers / toast
    // Ink
    static let ink          = Color.dyn(0x1A1A1A, 0xE8E8E4)
    static let inkSecondary = Color.dyn(0x4A4A48, 0xB0B0AA)
    static let inkTertiary  = Color.dyn(0x8A8A86, 0x787874)
    static let inkFaint     = Color.dyn(0xC4C4BE, 0x484844)
    // Accent + lines
    static let accent       = Color.dyn(0x2B3FA0, 0x7B8FD4)
    static let accentSubtle = Color.dynAlpha(0x2B3FA0, 0.08, 0.12)
    static let border       = Color.dyn(0xE5E5E0, 0x333330)
    static let borderStrong = Color.dyn(0xD4D4CE, 0x444440)
    static let star         = Color(nsColor: NSColor(hex: 0xF1C40F))
    // The rendered-email "light island" — pure white in both themes, with
    // hard-coded dark ink inside (email HTML assumes white). This is intentional.
    static let emailCanvas    = Color(nsColor: NSColor(hex: 0xFFFFFF))
    static let onEmailInk      = Color(nsColor: NSColor(hex: 0x1A1A1A))
    static let onEmailSecondary = Color(nsColor: NSColor(hex: 0x4A4A48))
    static let onEmailTertiary  = Color(nsColor: NSColor(hex: 0x8A8A86))
}

// iA Writer Duo (UI/prose) + Mono (metadata/dates/counts/kbd), bundled under OFL.
// Only Regular (400) and Bold (700) faces exist; the Electron app resolves CSS
// weight 500→Regular and 600→Bold, so we map any bold-ish weight to the Bold face.
enum Typo {
    // Electron resolves CSS 500→Regular (400) and 600→Bold (700). So .medium maps
    // to the Regular face; .semibold and heavier map to Bold.
    private static func isBold(_ w: Font.Weight) -> Bool {
        w == .semibold || w == .bold || w == .heavy || w == .black
    }
    static func duo(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .custom(isBold(weight) ? "iAWriterDuoS-Bold" : "iAWriterDuoS-Regular", size: size)
    }
    static func duoItalic(_ size: CGFloat) -> Font {
        .custom("iAWriterDuoS-Italic", size: size)
    }
    static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font {
        .custom(isBold(weight) ? "iAWriterMonoS-Bold" : "iAWriterMonoS-Regular", size: size)
    }
}
