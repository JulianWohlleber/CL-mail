import Foundation

// Demo data (no real correspondence) — seeds the store on first run so the
// native shell visibly matches the Electron app before any account is added.
// Replaced/augmented by the sync engine (Step 2).

enum MockData {
    static let accounts: [Account] = [
        Account(id: "acc-1", email: "lucas@design-space.studio"),
        Account(id: "acc-2", email: "hello@design-space.studio"),
        Account(id: "acc-3", email: "payments@studio.co"),
        Account(id: "acc-4", email: "accounts@studio.co")
    ]

    static let folders: [MailFolder] = [
        MailFolder(id: "inbox",     role: .inbox,   name: "Inbox"),
        MailFolder(id: "sent",      role: .sent,    name: "Sent"),
        MailFolder(id: "drafts",    role: .drafts,  name: "Drafts"),
        MailFolder(id: "archive",   role: .archive, name: "Archive", unread: 2),
        MailFolder(id: "spam",      role: .spam,    name: "Spam"),
        MailFolder(id: "trash",     role: .trash,   name: "Trash"),
        MailFolder(id: "documents", role: .custom,  name: "Documents")
    ]

    static let threads: [MailThread] = [
        MailThread(
            id: "t-1",
            senderName: "Alice Bergström",
            subject: "Re: Q3 review",
            snippet: "Morning — are you around this week to…",
            date: "6 Jul",
            unread: true,
            hasAttachment: true,
            messages: [
                Message(
                    id: "m-1",
                    fromName: "Alice Bergström",
                    fromEmail: "alice@example.com",
                    to: "lucas@design-space.studio",
                    date: "Mon, 6 Jul 2026, 09:17",
                    body: """
                    Morning Lucas,

                    Hope all's well! Are you around this week? Curious how the \
                    v2 pass is going — happy to jump on a quick call if easier.

                    Let me know if you need anything else from my side.

                    Thanks,
                    Alice
                    """
                )
            ]
        ),
        MailThread(
            id: "t-2",
            senderName: "Jonas Weber",
            subject: "Onepager with the study added",
            snippet: "Hi Lucas — you're clear to publish, I've…",
            date: "2 Jul",
            messages: [
                Message(id: "m-2", fromName: "Jonas Weber", fromEmail: "jonas@example.com",
                        to: "lucas@design-space.studio", date: "2 Jul 2026",
                        body: "Hi Lucas — you're clear to publish, I've added the study to the onepager.")
            ]
        ),
        MailThread(
            id: "t-3",
            senderName: "Sofia Lindqvist",
            subject: "Fwd: partner intro",
            snippet: "Could you take a quick look at this when…",
            date: "26 Jun",
            starred: true,
            messages: [
                Message(id: "m-3", fromName: "Sofia Lindqvist", fromEmail: "sofia@example.com",
                        to: "lucas@design-space.studio", date: "26 Jun 2026",
                        body: "Could you take a quick look at this when you get a moment?")
            ]
        ),
        MailThread(
            id: "t-4",
            senderName: "Product Team",
            subject: "We're updating our Privacy Policy",
            snippet: "We're writing to let you know about…",
            date: "24 Jun",
            unread: true,
            messages: [
                Message(id: "m-4", fromName: "Product Team", fromEmail: "team@example.com",
                        to: "lucas@design-space.studio", date: "24 Jun 2026",
                        body: "We're writing to let you know about some changes to our Privacy Policy.")
            ]
        ),
        MailThread(
            id: "t-5",
            senderName: "You",
            subject: "Re: Link to the deck",
            snippet: "Just shared it — thanks for the nudge…",
            date: "20 Jun",
            replied: true,
            messageCount: 5,
            messages: [
                Message(id: "m-5", fromName: "You", fromEmail: "lucas@design-space.studio",
                        to: "sam@example.com", date: "20 Jun 2026",
                        body: "Just shared it — thanks for the nudge.")
            ]
        )
    ]
}
