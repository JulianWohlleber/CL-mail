import SwiftUI
import AppKit

// App state + the keyboard-driven actions. Mirrors the Electron "superhuman"
// keymap (the only preset live at runtime) and its focus rules.
@MainActor
final class AppModel: ObservableObject {
    // Data
    @Published var accounts = MockData.accounts
    @Published var folders = MockData.folders
    @Published var inbox: [MailThread] = MockData.threads
    @Published var archived: [MailThread] = []
    @Published var trashed: [MailThread] = []

    // Selection / focus
    @Published var selectedFolderRole: FolderRole = .inbox
    @Published var selectedThreadID: MailThread.ID?

    // Search
    @Published var searchText = ""
    @Published var searchFocused = false
    @Published var focusSearchToken = 0     // bump → view focuses the field
    @Published var blurSearchToken = 0      // bump → view blurs the field

    // Ephemeral UI
    @Published var toast: Toast?
    @Published var shortcutsHelpOpen = false

    // g-sequence state
    private var pendingGUntil: Date?

    struct Toast: Equatable { let text: String; let undoLabel: String? }

    // MARK: Derived

    var visibleThreads: [MailThread] {
        let base: [MailThread]
        switch selectedFolderRole {
        case .inbox:   base = inbox
        case .archive: base = archived
        case .trash:   base = trashed
        case .starred: base = inbox.filter { $0.starred }
        default:       base = []
        }
        guard !searchText.isEmpty else { return base }
        let q = searchText.lowercased()
        return base.filter {
            $0.senderName.lowercased().contains(q) ||
            $0.subject.lowercased().contains(q) ||
            $0.snippet.lowercased().contains(q)
        }
    }

    var selectedThread: MailThread? {
        guard let id = selectedThreadID else { return nil }
        return (inbox + archived + trashed).first { $0.id == id }
    }

    var inboxUnread: Int { inbox.filter { $0.unread }.count }

    func unreadCount(for folder: MailFolder) -> Int {
        switch folder.role {
        case .inbox: return inboxUnread
        default:     return folder.unread
        }
    }

    // MARK: Navigation

    func selectFolder(_ role: FolderRole) {
        selectedFolderRole = role
        selectedThreadID = visibleThreads.first?.id
    }

    func select(_ id: MailThread.ID?) {
        selectedThreadID = id
        if let id, let idx = inbox.firstIndex(where: { $0.id == id }) {
            inbox[idx].unread = false   // selecting auto-marks read (mail.store.ts)
        }
    }

    private func moveCursor(_ delta: Int) {
        let list = visibleThreads
        guard !list.isEmpty else { return }
        guard let id = selectedThreadID, let i = list.firstIndex(where: { $0.id == id }) else {
            select(list.first?.id); return
        }
        let ni = max(0, min(list.count - 1, i + delta))
        select(list[ni].id)
    }

    // MARK: Thread actions

    func toggleStar() {
        guard let id = selectedThreadID, let i = inbox.firstIndex(where: { $0.id == id }) else { return }
        inbox[i].starred.toggle()
    }

    func toggleRead() {
        guard let id = selectedThreadID, let i = inbox.firstIndex(where: { $0.id == id }) else { return }
        inbox[i].unread.toggle()
    }

    func markRead() {
        guard let id = selectedThreadID, let i = inbox.firstIndex(where: { $0.id == id }) else { return }
        inbox[i].unread = false
    }

    func archiveSelected() { move(to: &archived, verb: "Archived") }
    func trashSelected()   { move(to: &trashed, verb: "Trashed") }

    private func move(to dest: inout [MailThread], verb: String) {
        guard let id = selectedThreadID, let i = inbox.firstIndex(where: { $0.id == id }) else { return }
        let removed = inbox.remove(at: i)
        dest.insert(removed, at: 0)
        // advance cursor to the next thread in the (now shorter) inbox
        let list = visibleThreads
        selectedThreadID = list.indices.contains(i) ? list[i].id : list.last?.id
        showToast(Toast(text: "\(verb) \u{201C}\(removed.subject)\u{201D}", undoLabel: "Undo"))
    }

    private func showToast(_ t: Toast) {
        toast = t
        let stamp = t
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) { [weak self] in
            if self?.toast == stamp { self?.toast = nil }
        }
    }

    // MARK: Compose (stubs surfaced via toast for the scaffold)

    func compose()   { showToast(Toast(text: "Compose — new message", undoLabel: nil)) }
    func reply()     { if selectedThread != nil { showToast(Toast(text: "Reply", undoLabel: nil)) } }
    func replyAll()  { if selectedThread != nil { showToast(Toast(text: "Reply all", undoLabel: nil)) } }
    func forward()   { if selectedThread != nil { showToast(Toast(text: "Forward", undoLabel: nil)) } }
    func moveToFolder() { if selectedThread != nil { showToast(Toast(text: "Move to folder…", undoLabel: nil)) } }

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

        // While typing in the search field, only Escape leaves; everything else types.
        if searchFocused {
            if code == 53 { escape(); return true }
            return false
        }

        // Cmd-combos that belong to the menu / system fall through to the OS.
        if cmd { return false }

        // g-sequence completion (500 ms window).
        if let until = pendingGUntil {
            pendingGUntil = nil
            if Date() < until, let role = gRole(key) { selectFolder(role); return true }
        }

        switch code {
        case 125: moveCursor(1); return true         // ↓
        case 126: moveCursor(-1); return true        // ↑
        case 36:  return true                         // Enter — open (no-op: already open)
        case 53:  escape(); return true               // Esc
        case 51:  trashSelected(); return true        // Delete/Backspace
        default: break
        }

        // Shifted intent (superhuman keymap declares Shift+I / Shift+R).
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
        case "c": compose(); return true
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
