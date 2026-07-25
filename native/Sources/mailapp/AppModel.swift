import SwiftUI
import AppKit

// App state + the keyboard-driven actions, backed by the GRDB store.
// Mirrors the Electron "superhuman" keymap (the only preset live at runtime)
// and its focus rules.
@MainActor
final class AppModel: ObservableObject {
    let store: MailStore

    // Data (current view)
    @Published var accounts: [Account] = []
    @Published var folders: [MailFolder] = []
    @Published var threads: [MailThread] = []
    @Published var inboxUnreadCount = 0

    // Selection / focus
    @Published var selectedFolderRole: FolderRole = .inbox
    @Published var selectedThreadID: String?

    // Search
    @Published var searchText = "" { didSet { if oldValue != searchText { reload() } } }
    @Published var searchFocused = false
    @Published var focusSearchToken = 0
    @Published var blurSearchToken = 0

    // Ephemeral UI
    @Published var toast: Toast?
    @Published var shortcutsHelpOpen = false

    private var pendingGUntil: Date?

    struct Toast: Equatable { let text: String; let undoLabel: String? }

    init() {
        let s: MailStore
        if let disk = try? MailStore.makeDefault() {
            s = disk
        } else {
            s = try! MailStore.inMemory()
        }
        store = s
        try? store.seedIfEmpty(accounts: MockData.accounts,
                               folders: MockData.folders,
                               threads: MockData.threads)
        accounts = (try? store.accounts()) ?? []
        folders = (try? store.folders()) ?? []
        reload()
        selectedThreadID = threads.first?.id
    }

    // MARK: Loading

    func reload() {
        threads = (try? store.threads(role: selectedFolderRole, search: searchText)) ?? []
        inboxUnreadCount = (try? store.unreadCount(role: .inbox)) ?? 0
    }

    // MARK: Derived

    var visibleThreads: [MailThread] { threads }

    var selectedThread: MailThread? {
        guard let id = selectedThreadID else { return nil }
        return threads.first { $0.id == id }
    }

    var inboxUnread: Int { inboxUnreadCount }

    func unreadCount(for folder: MailFolder) -> Int {
        folder.role == .inbox ? inboxUnreadCount : folder.unread
    }

    // MARK: Navigation

    func selectFolder(_ role: FolderRole) {
        selectedFolderRole = role
        reload()
        selectedThreadID = threads.first?.id
    }

    func select(_ id: String?) {
        selectedThreadID = id
        if let id, let t = threads.first(where: { $0.id == id }), t.unread {
            try? store.setUnread(id, false)   // selecting auto-marks read (mail.store.ts)
            reload()
            selectedThreadID = id
        }
    }

    private func moveCursor(_ delta: Int) {
        guard !threads.isEmpty else { return }
        guard let id = selectedThreadID, let i = threads.firstIndex(where: { $0.id == id }) else {
            select(threads.first?.id); return
        }
        select(threads[max(0, min(threads.count - 1, i + delta))].id)
    }

    // MARK: Thread actions

    func toggleStar() {
        guard let id = selectedThreadID, let t = threads.first(where: { $0.id == id }) else { return }
        try? store.setStarred(id, !t.starred)
        reloadKeepingSelection()
    }

    func toggleRead() {
        guard let id = selectedThreadID, let t = threads.first(where: { $0.id == id }) else { return }
        try? store.setUnread(id, !t.unread)
        reloadKeepingSelection()
    }

    func markRead() {
        guard let id = selectedThreadID else { return }
        try? store.setUnread(id, false)
        reloadKeepingSelection()
    }

    func archiveSelected() { moveOut(to: .archive, verb: "Archived") }
    func trashSelected()   { moveOut(to: .trash, verb: "Trashed") }

    private func moveOut(to role: FolderRole, verb: String) {
        guard let id = selectedThreadID, let idx = threads.firstIndex(where: { $0.id == id }) else { return }
        let subject = threads[idx].subject
        try? store.move(id, toRole: role)
        reload()
        selectedThreadID = threads.indices.contains(idx) ? threads[idx].id : threads.last?.id
        showToast(Toast(text: "\(verb) \u{201C}\(subject)\u{201D}", undoLabel: "Undo"))
    }

    private func reloadKeepingSelection() {
        let id = selectedThreadID
        reload()
        selectedThreadID = threads.contains(where: { $0.id == id }) ? id : threads.first?.id
    }

    private func showToast(_ t: Toast) {
        toast = t
        let stamp = t
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
            if self?.toast == stamp { self?.toast = nil }
        }
    }

    // MARK: Sync

    @Published var syncing = false

    /// Runs a full sync through the given transport, then refreshes the UI.
    /// The real IMAP transport + account config replace MockTransport in the
    /// "Add account" flow; this demo proves the transport → store → UI pipeline.
    func runSync(transport: MailTransport, config: MailServerConfig, password: String) {
        guard !syncing else { return }
        syncing = true
        let account = accounts.first ?? Account(id: "acc-1", email: config.email)
        let store = self.store
        Task { @MainActor in
            do {
                let n = try await SyncService(store: store, transport: transport)
                    .sync(account: account, config: config, password: password)
                reload()
                showToast(Toast(text: "Synced \(n) message\(n == 1 ? "" : "s")", undoLabel: nil))
            } catch {
                showToast(Toast(text: "Sync failed", undoLabel: nil))
            }
            syncing = false
        }
    }

    func syncDemo() {
        let cfg = MailServerConfig(email: accounts.first?.email ?? "demo@local",
                                   imapHost: "mock", smtpHost: "mock")
        runSync(transport: MockTransport(), config: cfg, password: "demo")
    }

    // MARK: Accounts

    @Published var showAddAccount = false

    /// Persist a real account (server config in the DB, password in the Keychain —
    /// the user typed it into the sheet) and kick off a live sync.
    func addAccount(email: String, imapHost: String, imapPort: Int,
                    smtpHost: String, smtpPort: Int, password: String) {
        let id = "acc-" + UUID().uuidString.prefix(8).lowercased()
        let account = Account(id: id, email: email)
        let cfg = MailServerConfig(email: email, imapHost: imapHost, imapPort: imapPort,
                                   smtpHost: smtpHost, smtpPort: smtpPort)
        do {
            try Keychain.setPassword(password, account: email)
            try store.upsertAccount(account, config: cfg)
        } catch {
            showToast(Toast(text: "Couldn't save account", undoLabel: nil)); return
        }
        accounts = (try? store.accounts()) ?? []
        showAddAccount = false
        syncReal(account: account)
    }

    /// Sync a real account over IMAP using its stored config + Keychain password.
    func syncReal(account: Account) {
        guard let cfg = try? store.config(for: account.id) else {
            showToast(Toast(text: "No server settings for \(account.email)", undoLabel: nil)); return
        }
        guard let password = Keychain.password(account: account.email) else {
            showToast(Toast(text: "No saved password for \(account.email)", undoLabel: nil)); return
        }
        runSync(transport: IMAPTransport(), config: cfg, password: password)
    }

    // MARK: Compose + send

    @Published var compose: ComposeDraft?

    struct ComposeDraft: Identifiable {
        let id = UUID()
        var to: String
        var subject: String
        var body: String
    }

    private var primaryFrom: String { accounts.first?.email ?? "" }

    func openCompose() {
        compose = ComposeDraft(to: "", subject: "", body: "")
    }
    func reply()    { openReply(all: false) }
    func replyAll() { openReply(all: true) }
    private func openReply(all: Bool) {
        guard let thread = selectedThread else { return }
        let msg = Composer.reply(to: thread, from: primaryFrom, all: all)
        compose = ComposeDraft(to: msg.to.joined(separator: ", "), subject: msg.subject, body: msg.body)
    }
    func forward() {
        guard let thread = selectedThread else { return }
        let msg = Composer.forward(thread, from: primaryFrom)
        compose = ComposeDraft(to: "", subject: msg.subject, body: msg.body)
    }
    func moveToFolder() { if selectedThread != nil { showToast(Toast(text: "Move to folder…", undoLabel: nil)) } }

    /// Build an OutgoingMessage from the edited draft and send it via SMTP, using
    /// the first account's stored config + Keychain password.
    func sendCompose(to: String, subject: String, body: String) {
        let recipients = to.split(separator: ",")
            .map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        compose = nil
        guard let account = accounts.first, let cfg = try? store.config(for: account.id) else {
            showToast(Toast(text: "Add a real account to send", undoLabel: nil)); return
        }
        guard let password = Keychain.password(account: account.email) else {
            showToast(Toast(text: "No saved password", undoLabel: nil)); return
        }
        let msg = OutgoingMessage(from: account.email, to: recipients, subject: subject, body: body)
        Task { @MainActor in
            do {
                try await SMTPSender().send(msg, config: cfg, password: password)
                showToast(Toast(text: "Sent", undoLabel: nil))
            } catch {
                showToast(Toast(text: "Send failed", undoLabel: nil))
            }
        }
    }

    // MARK: Escape chain (App.tsx ui.escape)

    func escape() {
        if shortcutsHelpOpen { shortcutsHelpOpen = false; return }
        if searchFocused { blurSearchToken += 1; return }
        if !searchText.isEmpty { searchText = ""; return }
        selectedThreadID = nil
    }

    // MARK: Key dispatch — returns true if the event was consumed.

    func handleKey(_ e: NSEvent) -> Bool {
        let key = e.charactersIgnoringModifiers ?? ""
        let flags = e.modifierFlags.intersection(.deviceIndependentFlagsMask)
        let cmd = flags.contains(.command)
        let code = e.keyCode

        if searchFocused {
            if code == 53 { escape(); return true }
            return false
        }
        if cmd { return false }

        if let until = pendingGUntil {
            pendingGUntil = nil
            if Date() < until, let role = gRole(key) { selectFolder(role); return true }
        }

        switch code {
        case 125: moveCursor(1); return true
        case 126: moveCursor(-1); return true
        case 36:  return true
        case 53:  escape(); return true
        case 51:  trashSelected(); return true
        default: break
        }

        if key == "I" { markRead(); return true }
        if key == "R" { replyAll(); return true }

        switch key {
        case "j": moveCursor(1); return true
        case "k": moveCursor(-1); return true
        case "e": archiveSelected(); return true
        case "#": trashSelected(); return true
        case "s": toggleStar(); return true
        case "u": toggleRead(); return true
        case "m": moveToFolder(); return true
        case "c": openCompose(); return true
        case "r": reply(); return true
        case "f": forward(); return true
        case "/": focusSearchToken += 1; return true
        case "?": shortcutsHelpOpen.toggle(); return true
        case "g": pendingGUntil = Date().addingTimeInterval(0.5); return true
        default: return false
        }
    }

    private func gRole(_ key: String) -> FolderRole? {
        switch key {
        case "i": return .inbox
        case "s": return .sent
        case "d": return .drafts
        case "a": return .archive
        case "t": return .trash
        case "r": return .starred
        default:  return nil
        }
    }
}
