import type { FormEvent } from 'react'
import type { ProviderInterface } from 'starknet'
import type { ProfileEvent } from '../lib/devnet-events'
import type { UsernameAvailability } from '../lib/username'
import UsernameAvailabilityField from './UsernameAvailabilityField'

type Props = {
  profile: ProfileEvent
  editing: boolean
  onStartEditing: () => void
  onCancelEditing: () => void
  username: string
  onUsernameChange: (value: string) => void
  onUsernameAvailabilityChange: (availability: UsernameAvailability) => void
  provider: ProviderInterface | null
  contractAddress: string
  accountAddress: string
  bio: string
  onBioChange: (value: string) => void
  onSave: (event: FormEvent<HTMLFormElement>) => void
  canSave: boolean
  busy: boolean
}

function ProfileEditor({
  profile,
  editing,
  onStartEditing,
  onCancelEditing,
  username,
  onUsernameChange,
  onUsernameAvailabilityChange,
  provider,
  contractAddress,
  accountAddress,
  bio,
  onBioChange,
  onSave,
  canSave,
  busy,
}: Props) {
  return (
    <section className="panel profile-card">
      <div className="panel-heading compact">
        <span className="eyebrow">YOUR PROFILE</span>
        {!editing ? (
          <button type="button" className="quiet-button" onClick={onStartEditing} disabled={busy}>
            Edit profile
          </button>
        ) : null}
      </div>
      {editing ? (
        <form className="stack-form" onSubmit={onSave}>
          <UsernameAvailabilityField
            value={username}
            onChange={onUsernameChange}
            onAvailabilityChange={onUsernameAvailabilityChange}
            provider={provider}
            contractAddress={contractAddress}
            accountAddress={accountAddress}
          />
          <label>
            Bio/about
            <textarea
              maxLength={160}
              rows={3}
              value={bio}
              onChange={(event) => onBioChange(event.target.value)}
              placeholder="A short public bio"
            />
          </label>
          <p className="subtle-copy">
            Changing your username releases the old handle for others to claim. Usernames preserve
            capitalization but are matched without regard to case. Bio text is public permanently.
          </p>
          <div className="form-footer">
            <span>{new TextEncoder().encode(bio).length}/160 bytes · public on-chain</span>
            <div className="button-row">
              <button type="button" className="quiet-button" onClick={onCancelEditing} disabled={busy}>
                Cancel
              </button>
              <button type="submit" disabled={busy || !canSave}>
                {busy ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </form>
      ) : (
        <>
          <h1>@{profile.username}</h1>
          <p className="profile-bio">{profile.bio || 'No bio added.'}</p>
        </>
      )}
    </section>
  )
}

export default ProfileEditor
