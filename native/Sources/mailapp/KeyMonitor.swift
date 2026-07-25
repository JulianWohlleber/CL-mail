import SwiftUI
import AppKit

// Installs a single app-local key monitor and routes every key press through
// AppModel.handleKey. Returning nil consumes the event; returning it lets it
// through (so typing in the search field still works — the model decides).
struct KeyMonitorView: NSViewRepresentable {
    let model: AppModel

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    func makeNSView(context: Context) -> NSView {
        context.coordinator.start()
        return NSView()
    }

    func updateNSView(_ nsView: NSView, context: Context) {}

    static func dismantleNSView(_ nsView: NSView, coordinator: Coordinator) {
        coordinator.stop()
    }

    final class Coordinator {
        private let model: AppModel
        private var monitor: Any?
        init(model: AppModel) { self.model = model }

        func start() {
            monitor = NSEvent.addLocalMonitorForEvents(matching: .keyDown) { [model] event in
                MainActor.assumeIsolated {
                    model.handleKey(event) ? nil : event
                }
            }
        }

        func stop() {
            if let m = monitor { NSEvent.removeMonitor(m); monitor = nil }
        }
    }
}

// Reproduces the Electron window chrome: frameless hidden title bar, draggable
// by the background, warm-paper backdrop. Traffic lights sit at the default
// inset (~top-left), matching the app's hiddenInset style.
struct WindowConfigurator: NSViewRepresentable {
    func makeNSView(context: Context) -> NSView {
        let v = NSView()
        DispatchQueue.main.async { [weak v] in
            guard let window = v?.window else { return }
            window.titlebarAppearsTransparent = true
            window.titleVisibility = .hidden
            window.isMovableByWindowBackground = true
            window.backgroundColor = NSColor(name: nil, dynamicProvider: { ap in
                ap.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
                    ? NSColor(hex: 0x1A1A1A) : NSColor(hex: 0xFAFAF8)
            })
        }
        return v
    }
    func updateNSView(_ nsView: NSView, context: Context) {}
}
