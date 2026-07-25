import SwiftUI

@main
struct MailApp: App {
    @StateObject private var model = AppModel()

    init() { Fonts.registerBundled() }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .frame(minWidth: 900, minHeight: 600)
                .background(WindowConfigurator())
                .background(KeyMonitorView(model: model))
        }
        .windowStyle(.hiddenTitleBar)
        .defaultSize(width: 1240, height: 840)
        .commands {
            CommandMenu("Mailbox") {
                Button("New Message") { model.openCompose() }
                    .keyboardShortcut("n", modifiers: [.command])
                Button("Add Account…") { model.showAddAccount = true }
                    .keyboardShortcut("n", modifiers: [.command, .shift])
                Divider()
                Button("Sync (Demo)") { model.syncDemo() }
                    .keyboardShortcut("s", modifiers: [.command, .shift])
            }
        }
    }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        VStack(spacing: 0) {
            TitleStrip()
            HDivider()
            HStack(spacing: 0) {
                SidebarView().frame(width: 220)
                VDivider()
                ThreadListView().frame(width: 380)
                VDivider()
                ReadingPaneView().frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(Palette.paper)
        .overlay(alignment: .bottom) {
            if let toast = model.toast {
                ToastView(toast: toast)
                    .transition(.move(edge: .bottom).combined(with: .opacity))
            }
        }
        .overlay {
            if model.shortcutsHelpOpen {
                ShortcutsHelpOverlay { model.shortcutsHelpOpen = false }
            }
        }
        .sheet(isPresented: $model.showAddAccount) {
            AddAccountView().environmentObject(model)
        }
        .sheet(item: $model.compose) { draft in
            ComposeView(draft: draft).environmentObject(model)
        }
        .animation(.easeOut(duration: 0.18), value: model.toast)
    }
}

// The frameless 52px drag strip. Left inset (80) clears the traffic lights;
// content is bottom-aligned, with a hairline underneath.
struct TitleStrip: View {
    var body: some View {
        HStack {
            Text("mail_")
                .font(Typo.duo(14, .bold))
                .foregroundStyle(Palette.ink)
            Spacer()
        }
        .padding(.leading, 80)
        .padding(.trailing, 16)
        .padding(.bottom, 8)
        .frame(height: 52, alignment: .bottom)
        .frame(maxWidth: .infinity)
        .background(Palette.paper)
    }
}
