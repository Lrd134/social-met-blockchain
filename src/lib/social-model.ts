import {
  type DirectMessageEvent,
  type ProfileEvent,
  type SocialEvent,
} from './devnet-events'
import { decodePrivatePackage } from './protocol'

export type DiscoveredProfile = ProfileEvent
export type DirectMessageView = DirectMessageEvent & { text: string }

export function normalizedAddress(address: string): string {
  return address.toLowerCase()
}

export function shortAddress(address: string): string {
  return `${address.slice(0, 7)}…${address.slice(-5)}`
}

export function messageContext(first: string, second: string): string {
  const [left, right] = [normalizedAddress(first), normalizedAddress(second)].sort()
  return `relay-dm-v1:${left}:${right}`
}

function chronological(events: SocialEvent[]): SocialEvent[] {
  return [...events].sort(
    (left, right) =>
      left.blockNumber - right.blockNumber ||
      left.transactionIndex - right.transactionIndex,
  )
}

export function isFollowing(
  events: SocialEvent[],
  accountAddress: string,
  targetAddress: string,
): boolean {
  const account = normalizedAddress(accountAddress)
  const target = normalizedAddress(targetAddress)
  const matchingEvents = chronological(events).filter(
    (event) =>
      (event.type === 'followed' || event.type === 'unfollowed') &&
      normalizedAddress(event.first) === account &&
      normalizedAddress(event.second) === target,
  )
  const latest = matchingEvents[matchingEvents.length - 1]
  return latest?.type === 'followed'
}

function getFollowRelation(
  events: SocialEvent[],
  accountAddress: string,
  incoming: boolean,
): Set<string> {
  const account = normalizedAddress(accountAddress)
  const users = new Set<string>()
  for (const event of chronological(events)) {
    if (event.type !== 'followed' && event.type !== 'unfollowed') continue
    const first = normalizedAddress(event.first)
    const second = normalizedAddress(event.second)
    if (incoming ? second !== account : first !== account) continue
    const other = incoming ? first : second
    if (event.type === 'followed') users.add(other)
    else users.delete(other)
  }
  return users
}

export function getFollowing(events: SocialEvent[], accountAddress: string): Set<string> {
  return getFollowRelation(events, accountAddress, false)
}

export function getFollowers(events: SocialEvent[], accountAddress: string): Set<string> {
  return getFollowRelation(events, accountAddress, true)
}

export function profileName(address: string, profiles: ProfileEvent[]): string {
  return profiles.find((profile) => normalizedAddress(profile.address) === normalizedAddress(address))
    ?.username ?? shortAddress(address)
}

export function decodeMessageText(bytes: Uint8Array): string {
  return decodePrivatePackage(bytes).text
}
