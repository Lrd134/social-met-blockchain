import type { FormEvent } from 'react'
import type { ProfileEvent } from '../lib/devnet-events'
import type { DiscoveredProfile } from '../lib/social-model'

type Props = {
  rankedUsers: Array<{ profile: ProfileEvent; followerCount: number }>
  discoverUsername: string
  onDiscoverUsernameChange: (value: string) => void
  onLookup: (event: FormEvent<HTMLFormElement>) => void
  discoveredProfile: DiscoveredProfile | null
  isFollowingDiscovered: boolean
  onFollow: () => void
  followers: Set<string>
  following: Set<string>
  busy: boolean
  profileName: (address: string) => string
}

function PeoplePanel({
  rankedUsers,
  discoverUsername,
  onDiscoverUsernameChange,
  onLookup,
  discoveredProfile,
  isFollowingDiscovered,
  onFollow,
  followers,
  following,
  busy,
  profileName,
}: Props) {
  return (
    <section className="people-page">
      <section className="panel people-directory">
        <div className="panel-heading compact">
          <div>
            <span className="eyebrow">USER DIRECTORY</span>
            <h2>All users, ranked by followers</h2>
          </div>
          <span className="count-badge">{rankedUsers.length}</span>
        </div>
        {rankedUsers.map(({ profile, followerCount }, index) => (
          <div className="ranked-user-row" key={profile.address}>
            <span className="rank-place">{index + 1}</span>
            <div className="ranked-user-details">
              <strong>@{profile.username}</strong>
              {profile.bio ? <p>{profile.bio}</p> : null}
            </div>
            <span className="count-badge">
              {followerCount} {followerCount === 1 ? 'follower' : 'followers'}
            </span>
          </div>
        ))}
        {!rankedUsers.length ? <p className="subtle-copy">No profiles found yet.</p> : null}
      </section>

      <section className="panel">
        <span className="eyebrow">FIND PEOPLE</span>
        <form className="stack-form" onSubmit={onLookup}>
          <label>
            Username
            <input
              autoComplete="off"
              placeholder="Search username"
              value={discoverUsername}
              onChange={(event) => onDiscoverUsernameChange(event.target.value)}
            />
          </label>
          <button type="submit" disabled={!discoverUsername.trim()}>Look up profile</button>
        </form>
        {discoveredProfile ? (
          <div className="discovered-card">
            <strong>@{discoveredProfile.username}</strong>
            <code>{discoveredProfile.address}</code>
            <div className="button-row">
              <button type="button" onClick={onFollow} disabled={busy}>
                {isFollowingDiscovered ? 'Unfollow' : 'Follow'}
              </button>
            </div>
            {!isFollowingDiscovered ? (
              <p className="subtle-copy">
                Following this profile or being followed by them enables encrypted messages.
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      <section className="panel">
        <div className="panel-heading compact">
          <span className="eyebrow">FOLLOWING</span>
          <span className="count-badge">{following.size}</span>
        </div>
        {[...following].map((address) => (
          <div className="list-row" key={address}>
            <span>{profileName(address)}</span>
          </div>
        ))}
        {!following.size ? <p className="subtle-copy">You are not following anyone yet.</p> : null}
      </section>

      <section className="panel">
        <div className="panel-heading compact">
          <span className="eyebrow">FOLLOWERS</span>
          <span className="count-badge">{followers.size}</span>
        </div>
        {[...followers].map((address) => (
          <div className="list-row" key={address}>
            <span>{profileName(address)}</span>
          </div>
        ))}
        {!followers.size ? <p className="subtle-copy">No followers yet.</p> : null}
      </section>
    </section>
  )
}

export default PeoplePanel
