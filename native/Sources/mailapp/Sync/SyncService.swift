import Foundation

// Orchestrates a sync: connect → list folders → fetch envelopes + bodies →
// upsert into the store. Transport-agnostic (works with MockTransport or the
// real IMAP client). Returns the number of messages written.
struct SyncService {
    let store: MailStore
    let transport: MailTransport

    @discardableResult
    func sync(account: Account, config: MailServerConfig, password: String,
              perFolderLimit: Int = 50) async throws -> Int {
        try await transport.connect(config, password: password)
        defer { Task { await transport.disconnect() } }

        var written = 0
        let folders = try await transport.listFolders()
        for folder in folders {
            // Only persist into folders we model locally.
            guard let folderId = try store.folderId(for: folder.role) else { continue }

            let envelopes = try await transport.fetchEnvelopes(mailbox: folder.name, limit: perFolderLimit)
            guard !envelopes.isEmpty else { continue }

            var threads: [MailThread] = []
            threads.reserveCapacity(envelopes.count)
            for env in envelopes {
                let body = try await transport.fetchBody(mailbox: folder.name, uid: env.uid)
                threads.append(MailMapper.thread(from: env, body: body,
                                                 account: account, mailbox: folder.name))
            }
            try store.upsert(threads: threads, folderId: folderId)
            written += threads.count
        }
        return written
    }
}
