import Foundation
import CoreText

// Registers the bundled iA Writer fonts (OFL 1.1, see Resources/Fonts/LICENSE-*.md)
// at launch so Font.custom(...) resolves by PostScript name regardless of what the
// user has installed system-wide. The Electron app relies on a local install and
// silently falls back to San Francisco when the fonts are absent — bundling avoids
// that and makes the native app render identically on any Mac.
enum Fonts {
    static func registerBundled() {
        for ext in ["ttf", "otf"] {
            let urls = Bundle.main.urls(forResourcesWithExtension: ext, subdirectory: nil) ?? []
            for url in urls where url.lastPathComponent.hasPrefix("iAWriter") {
                var error: Unmanaged<CFError>?
                if !CTFontManagerRegisterFontsForURL(url as CFURL, .process, &error) {
                    // Already-registered is fine; anything else we just log.
                    if let e = error?.takeUnretainedValue() {
                        let code = CFErrorGetCode(e)
                        if code != CTFontManagerError.alreadyRegistered.rawValue {
                            NSLog("Font register failed: \(url.lastPathComponent) — \(e)")
                        }
                    }
                }
            }
        }
    }
}
