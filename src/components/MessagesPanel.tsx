import type { FormEvent } from 'react'
import type { DirectMessageView, DiscoveredProfile } from '../lib/social-model'

type Props = {
  accountAddress: string
  messages: DirectMessageView[]
  discoveredProfile: DiscoveredProfile | null
  canSendMessage: boolean
  messageText: string
  onMessageTextChange: (value: string) => void
  onSendMessage: (event: FormEvent<HTMLFormElement>) => void
  onRefresh: () => void
  refreshing: boolean
  busy: boolean
  profileName: (address: string) => string
}

function MessagesPanel({
  accountAddress,
  messages,
  discoveredProfile,
  canSendMessage,
  messageText,
  onMessageTextChange,
  onSendMessage,
  onRefresh,
  refreshing,
  busy,
  profileName,
}: Props) {
  return (
    <section className="feed-column">
      <div className="feed-heading">
        <div>
          <span className="eyebrow">PRIVATE CONVERSATIONS</span>
          <h1>Messages</h1>
        </div>
        <button type="button" className="quiet-button" onClick={onRefresh} disabled={refreshing}>
          {refreshing ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      {discoveredProfile && canSendMessage ? (
        <section className="panel composer-panel">
          <h2>Message @{discoveredProfile.username}</h2>
          <form className="stack-form" onSubmit={onSendMessage}>
            <textarea
              maxLength={1000}
              rows={2}
              placeholder="Write an encrypted message…"
              value={messageText}
              onChange={(event) => onMessageTextChange(event.target.value)}
            />
            <div className="form-footer">
              <span>Encrypted in this browser before submission</span>
              <button type="submit" disabled={busy || !messageText.trim()}>
                Send message
              </button>
            </div>
          </form>
        </section>
      ) : discoveredProfile ? (
        <p className="panel subtle-copy">
          Follow @{discoveredProfile.username} or be followed by them before sending an encrypted
          message.
        </p>
      ) : (
        <p className="panel subtle-copy">
          Look up a profile in People to start an encrypted conversation.
        </p>
      )}

      <section className="feed-list" aria-live="polite">
        <h2>Your direct messages</h2>
        {messages.length ? (
          [...messages].reverse().map((message) => (
            <article
              className="panel feed-item"
              key={`${message.transactionHash}:${message.sender}`}
            >
              <div className="feed-item-heading">
                <strong>
                  {message.sender.toLowerCase() === accountAddress.toLowerCase()
                    ? `To @${profileName(message.recipient)}`
                    : `From @${profileName(message.sender)}`}
                </strong>
                <span>{message.encrypted ? 'Encrypted' : 'Legacy plaintext'}</span>
              </div>
              <p>{message.text}</p>
              <code>{message.transactionHash}</code>
            </article>
          ))
        ) : (
          <p className="subtle-copy">No direct messages yet.</p>
        )}
      </section>
    </section>
  )
}

export default MessagesPanel
