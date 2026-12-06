import type { FormEvent } from 'react'
import type { ProviderInterface } from 'starknet'
import type { UsernameAvailability } from '../lib/username'
import UsernameAvailabilityField from './UsernameAvailabilityField'

type Props = {
  username: string
  onUsernameChange: (value: string) => void
  onUsernameAvailabilityChange: (availability: UsernameAvailability) => void
  provider: ProviderInterface | null
  contractAddress: string
  bio: string
  onBioChange: (value: string) => void
  accountAddress: string
  canRegister: boolean
  busy: boolean
  onSubmit: (event: FormEvent<HTMLFormElement>) => void
}

function ProfileSetup({
  username,
  onUsernameChange,
  onUsernameAvailabilityChange,
  provider,
  contractAddress,
  bio,
  onBioChange,
  accountAddress,
  canRegister,
  busy,
  onSubmit,
}: Props) {
  return (
    <section className="panel profile-setup">
      <div className="panel-heading">
        <div>
          <span className="eyebrow">FIRST STEP</span>
          <h1>Choose a username</h1>
        </div>
        <span className="address-chip">{`${accountAddress.slice(0, 7)}…${accountAddress.slice(-5)}`}</span>
      </div>
      <p className="subtle-copy">
        Usernames preserve your chosen capitalization and are matched without regard to case.
        You can change yours later; the previous handle will be released for others to claim.
        Avoid real names, contact details, and anything that identifies you.
      </p>
      <form onSubmit={onSubmit} className="stack-form">
        <UsernameAvailabilityField
          value={username}
          onChange={onUsernameChange}
          onAvailabilityChange={onUsernameAvailabilityChange}
          provider={provider}
          contractAddress={contractAddress}
          accountAddress={accountAddress}
        />
        <label>
          Bio/about (optional)
          <textarea
            maxLength={160}
            rows={3}
            placeholder="A short public bio"
            value={bio}
            onChange={(event) => onBioChange(event.target.value)}
          />
        </label>
        <p className="subtle-copy">{new TextEncoder().encode(bio).length}/160 bytes · public on-chain</p>
        <button type="submit" disabled={busy || !canRegister}>
          {busy ? 'Registering…' : 'Register profile'}
        </button>
      </form>
      <p className="subtle-copy key-disclaimer">
        A P-256 encryption key is generated and stored in this browser. It is not backed up or
        recoverable if this browser storage is lost.
      </p>
    </section>
  )
}

export default ProfileSetup
