import { hash, validateAndParseAddress, type ProviderInterface } from 'starknet'

export type ProfileEvent = {
  address: string
  username: string
  bio: string
  publicKey: Uint8Array
}

export type SocialEvent = {
  type: 'followed' | 'unfollowed'
  first: string
  second: string
  transactionHash: string
  blockNumber: number
  transactionIndex: number
}

export type PublicPostEvent = {
  author: string
  content: string
  transactionHash: string
  blockNumber: number
  transactionIndex: number
}

export type PostCommentEvent = {
  postHash: string
  author: string
  content: string
  transactionHash: string
}

export type PostCommentPage = {
  comments: PostCommentEvent[]
  continuationToken?: string
}

export type DirectMessageEvent = {
  sender: string
  recipient: string
  encrypted: boolean
  package: Uint8Array
  transactionHash: string
}

type StarknetEvent = {
  keys: string[]
  data: string[]
  transaction_hash: string
  block_number?: number
  transaction_index?: number
}

function concatenate(parts: Uint8Array[]): Uint8Array {
  const length = parts.reduce((total, part) => total + part.length, 0)
  const result = new Uint8Array(length)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

function bytesFromHex(hex: string): Uint8Array {
  const result = new Uint8Array(hex.length / 2)
  for (let index = 0; index < result.length; index += 1) {
    result[index] = Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16)
  }
  return result
}

function decodeByteArrayAt(data: string[], start: number): { bytes: Uint8Array; next: number } {
  if (start >= data.length) throw new Error('Malformed event: missing Cairo ByteArray.')
  const fullWordCount = Number(BigInt(data[start]))
  if (
    !Number.isSafeInteger(fullWordCount) ||
    fullWordCount < 0 ||
    start + fullWordCount + 2 >= data.length
  ) {
    throw new Error('Malformed event: invalid Cairo ByteArray word count.')
  }

  const fullWords = data.slice(start + 1, start + 1 + fullWordCount).map((word) => {
    const hex = BigInt(word).toString(16)
    if (hex.length > 62) throw new Error('Malformed event: Cairo ByteArray word is too large.')
    return bytesFromHex(hex.padStart(62, '0'))
  })
  const pendingIndex = start + 1 + fullWordCount
  const pendingWord = BigInt(data[pendingIndex])
  const pendingHex = pendingWord.toString(16)
  const pendingLength = Number(BigInt(data[pendingIndex + 1]))
  if (!Number.isInteger(pendingLength) || pendingLength < 0 || pendingLength > 30) {
    throw new Error('Malformed event: invalid pending ByteArray length.')
  }
  if (
    (pendingLength === 0 && pendingWord !== 0n) ||
    (pendingLength > 0 && pendingHex.length > pendingLength * 2)
  ) {
    throw new Error('Malformed event: invalid pending ByteArray word.')
  }
  const pending =
    pendingLength === 0
      ? new Uint8Array()
      : bytesFromHex(pendingHex.padStart(pendingLength * 2, '0'))
  return {
    bytes: concatenate([...fullWords, pending]),
    next: pendingIndex + 2,
  }
}

function decodeByteArray(data: string[]): Uint8Array {
  const decoded = decodeByteArrayAt(data, 0)
  if (decoded.next !== data.length) throw new Error('Malformed event: unexpected trailing data.')
  return decoded.bytes
}

function selector(name: string): string {
  return hash.getSelectorFromName(name)
}

async function getEventPages(
  provider: ProviderInterface,
  contractAddress: string,
  eventName: string,
  keyFilters: string[][] = [],
  fromBlock = 0,
): Promise<StarknetEvent[]> {
  const events: StarknetEvent[] = []
  let continuationToken: string | undefined
  do {
    const page = await provider.getEvents({
      from_block: { block_number: fromBlock },
      to_block: 'latest',
      address: validateAndParseAddress(contractAddress),
      keys: [[selector(eventName)], ...keyFilters],
      chunk_size: 100,
      ...(continuationToken ? { continuation_token: continuationToken } : {}),
    })
    events.push(...page.events)
    continuationToken = page.continuation_token
  } while (continuationToken)
  return events
}

function deduplicate(events: StarknetEvent[]): StarknetEvent[] {
  const unique = new Map<string, StarknetEvent>()
  for (const event of events) {
    unique.set(
      `${event.transaction_hash}:${event.keys.join(':')}:${event.data.join(':')}`,
      event,
    )
  }
  return [...unique.values()]
}

function addressKey(event: StarknetEvent, index: number): string {
  return validateAndParseAddress(event.keys[index])
}

export async function loadProfiles(
  provider: ProviderInterface,
  contractAddress: string,
): Promise<ProfileEvent[]> {
  const [registered, changedNames, updatedBios, updatedKeys] = await Promise.all([
    getEventPages(provider, contractAddress, 'UsernameRegistered'),
    getEventPages(provider, contractAddress, 'UsernameChanged'),
    getEventPages(provider, contractAddress, 'BioUpdated'),
    getEventPages(provider, contractAddress, 'EncryptionPublicKeyUpdated'),
  ])
  const profiles = new Map<string, ProfileEvent>()
  for (const event of registered) {
    if (event.keys.length !== 3) throw new Error('Malformed username registration event.')
    const username = decodeByteArrayAt(event.data, 0)
    const publicKey = decodeByteArrayAt(event.data, username.next)
    if (publicKey.next !== event.data.length) {
      throw new Error('Malformed username registration event data.')
    }
    const address = addressKey(event, 1)
    profiles.set(address, {
      address,
      username: new TextDecoder('utf-8', { fatal: true }).decode(username.bytes),
      bio: '',
      publicKey: publicKey.bytes,
    })
  }
  for (const event of changedNames) {
    if (event.keys.length !== 4) throw new Error('Malformed username change event.')
    const profile = profiles.get(addressKey(event, 1))
    if (profile) {
      profile.username = new TextDecoder('utf-8', { fatal: true }).decode(decodeByteArray(event.data))
    }
  }
  for (const event of updatedBios) {
    if (event.keys.length !== 2) throw new Error('Malformed profile bio event.')
    const profile = profiles.get(addressKey(event, 1))
    if (profile) {
      profile.bio = new TextDecoder('utf-8', { fatal: true }).decode(decodeByteArray(event.data))
    }
  }
  for (const event of updatedKeys) {
    if (event.keys.length !== 2) throw new Error('Malformed encryption-key update event.')
    const address = addressKey(event, 1)
    const profile = profiles.get(address)
    if (!profile) continue
    profile.publicKey = decodeByteArray(event.data)
  }
  return [...profiles.values()]
}

export async function loadSocialEvents(
  provider: ProviderInterface,
  contractAddress: string,
): Promise<SocialEvent[]> {
  const eventNames = [
    'UserFollowed',
    'UserUnfollowed',
  ] as const
  const pages = await Promise.all(
    eventNames.map((name) => getEventPages(provider, contractAddress, name)),
  )
  const result: SocialEvent[] = []
  for (const [index, name] of eventNames.entries()) {
    for (const event of deduplicate(pages[index])) {
      if (event.keys.length !== 3) throw new Error(`Malformed ${name} event.`)
      const first = addressKey(event, 1)
      const second = addressKey(event, 2)
      const type = name === 'UserFollowed' ? 'followed' : 'unfollowed'
      result.push({
        type,
        first,
        second,
        transactionHash: event.transaction_hash,
        blockNumber: event.block_number ?? 0,
        transactionIndex: event.transaction_index ?? 0,
      })
    }
  }
  return result.sort(
    (left, right) =>
      left.blockNumber - right.blockNumber ||
      left.transactionIndex - right.transactionIndex,
  )
}

export async function loadPublicPosts(
  provider: ProviderInterface,
  contractAddress: string,
  fromBlock = 0,
): Promise<PublicPostEvent[]> {
  const events = await getEventPages(
    provider,
    contractAddress,
    'PublicPostPosted',
    [],
    fromBlock,
  )
  return events
    .map((event) => {
      if (event.keys.length !== 2) throw new Error('Malformed public post event.')
      return {
        author: addressKey(event, 1),
        content: new TextDecoder('utf-8', { fatal: true }).decode(decodeByteArray(event.data)),
        transactionHash: event.transaction_hash,
        blockNumber: event.block_number ?? 0,
        transactionIndex: event.transaction_index ?? 0,
      }
    })
    .sort(
      (left, right) =>
        left.blockNumber - right.blockNumber ||
        left.transactionIndex - right.transactionIndex,
    )
}

export async function loadPostCommentPage(
  provider: ProviderInterface,
  contractAddress: string,
  postTransactionHash: string,
  continuationToken?: string,
): Promise<PostCommentPage> {
  const postHash = `0x${BigInt(postTransactionHash).toString(16)}`
  const page = await provider.getEvents({
    from_block: { block_number: 0 },
    to_block: 'latest',
    address: validateAndParseAddress(contractAddress),
    keys: [[selector('PostCommentPosted')], [postHash]],
    chunk_size: 20,
    ...(continuationToken ? { continuation_token: continuationToken } : {}),
  })
  const comments = page.events.map((event) => {
    if (event.keys.length !== 3) throw new Error('Malformed post comment event.')
    return {
      postHash: BigInt(event.keys[1]).toString(),
      author: addressKey(event, 2),
      content: new TextDecoder('utf-8', { fatal: true }).decode(decodeByteArray(event.data)),
      transactionHash: event.transaction_hash,
    }
  })
  return {
    comments,
    continuationToken: page.continuation_token,
  }
}

export async function loadDirectMessages(
  provider: ProviderInterface,
  contractAddress: string,
  accountAddress: string,
): Promise<DirectMessageEvent[]> {
  const account = validateAndParseAddress(accountAddress)
  const events = deduplicate([
    ...(await getEventPages(provider, contractAddress, 'DirectMessagePosted', [[account]])),
    ...(await getEventPages(provider, contractAddress, 'DirectMessagePosted', [[], [account]])),
  ]).sort(
    (left, right) =>
      (left.block_number ?? 0) - (right.block_number ?? 0) ||
      (left.transaction_index ?? 0) - (right.transaction_index ?? 0),
  )
  return events.map((event) => {
    if (event.keys.length !== 3 || event.data.length < 2) {
      throw new Error('Malformed direct message event.')
    }
    return {
      sender: addressKey(event, 1),
      recipient: addressKey(event, 2),
      encrypted: BigInt(event.data[0]) !== 0n,
      package: decodeByteArray(event.data.slice(1)),
      transactionHash: event.transaction_hash,
    }
  })
}
