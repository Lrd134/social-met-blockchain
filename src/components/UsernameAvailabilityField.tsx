import { useEffect, useState } from 'react'
import type { ProviderInterface } from 'starknet'
import { isValidUsername, resolveUsername, type UsernameAvailability } from '../lib/username'

type Props = {
  value: string
  onChange: (value: string) => void
  onAvailabilityChange: (availability: UsernameAvailability) => void
  provider: ProviderInterface | null
  contractAddress: string
  accountAddress: string
}

function UsernameAvailabilityField({
  value,
  onChange,
  onAvailabilityChange,
  provider,
  contractAddress,
  accountAddress,
}: Props) {
  const username = value.trim()
  const [availability, setAvailability] = useState<UsernameAvailability>({
    username: '',
    status: 'idle',
  })

  useEffect(() => {
    if (!username || !isValidUsername(username) || !provider || !contractAddress) return

    let cancelled = false
    const timer = window.setTimeout(async () => {
      const checking: UsernameAvailability = { username, status: 'checking' }
      setAvailability(checking)
      onAvailabilityChange(checking)
      try {
        const owner = await resolveUsername(provider, contractAddress, username)
        if (cancelled) return
        const isCurrentAccount =
          BigInt(owner) !== 0n && BigInt(owner) === BigInt(accountAddress)
        const result: UsernameAvailability = {
          username,
          status: BigInt(owner) === 0n || isCurrentAccount ? 'available' : 'taken',
        }
        setAvailability(result)
        onAvailabilityChange(result)
      } catch (error) {
        if (cancelled) return
        const result: UsernameAvailability = {
          username,
          status: 'error',
          message: error instanceof Error ? error.message : 'Availability check failed.',
        }
        setAvailability(result)
        onAvailabilityChange(result)
      }
    }, 450)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [accountAddress, contractAddress, onAvailabilityChange, provider, username])

  const visibleAvailability =
    availability.username === username
      ? availability
      : {
          username,
          status: !username ? 'idle' : isValidUsername(username) ? 'checking' : 'invalid',
        } satisfies UsernameAvailability

  const statusText = {
    idle: '',
    checking: 'Checking username availability…',
    available: 'Username is available.',
    taken: 'That username is already taken.',
    invalid: 'Use 3–24 ASCII letters, numbers, or underscores.',
    error: `Could not check availability: ${visibleAvailability.message ?? 'Unknown error'}`,
  }[visibleAvailability.status]

  const handleChange = (nextValue: string) => {
    const nextUsername = nextValue.trim()
    const nextAvailability: UsernameAvailability = {
      username: nextUsername,
      status: !nextUsername ? 'idle' : isValidUsername(nextUsername) ? 'checking' : 'invalid',
    }
    setAvailability(nextAvailability)
    onAvailabilityChange(nextAvailability)
    onChange(nextValue)
  }

  return (
    <div className="username-field">
      <label>
        Username
        <input
          autoComplete="off"
          maxLength={24}
          value={value}
          onChange={(event) => handleChange(event.target.value)}
        />
      </label>
      {statusText ? (
        <p className={`availability-status ${visibleAvailability.status}`} aria-live="polite">
          {statusText}
        </p>
      ) : null}
    </div>
  )
}

export default UsernameAvailabilityField
