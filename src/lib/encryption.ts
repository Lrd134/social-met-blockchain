const databaseName = 'relay-encryption'
const objectStoreName = 'keys'
const legacyKeyPairId = 'local-ecdh-keypair'
const textEncoder = new TextEncoder()

export type StoredGroup = {
  groupId: string
  name: string
  epoch: string
  members: string[]
}

function openKeyDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, 1)

    request.onupgradeneeded = () => {
      request.result.createObjectStore(objectStoreName)
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open the local key store.'))
  })
}

function readKeyPair(database: IDBDatabase, keyPairId: string): Promise<CryptoKeyPair | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(objectStoreName, 'readonly')
    const request = transaction.objectStore(objectStoreName).get(keyPairId)

    request.onsuccess = () => resolve(request.result as CryptoKeyPair | undefined)
    request.onerror = () => reject(request.error ?? new Error('Could not read the local encryption key.'))
  })
}

function readValue<T>(database: IDBDatabase, key: string): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(objectStoreName, 'readonly')
    const request = transaction.objectStore(objectStoreName).get(key)

    request.onsuccess = () => resolve(request.result as T | undefined)
    request.onerror = () => reject(request.error ?? new Error('Could not read local encryption data.'))
  })
}

function saveKeyPair(
  database: IDBDatabase,
  keyPairId: string,
  keyPair: CryptoKeyPair,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(objectStoreName, 'readwrite')
    transaction.objectStore(objectStoreName).put(keyPair, keyPairId)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not save the local encryption key.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Saving the local encryption key was aborted.'))
  })
}

function saveValue(database: IDBDatabase, key: string, value: unknown): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(objectStoreName, 'readwrite')
    transaction.objectStore(objectStoreName).put(value, key)
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not save local encryption data.'))
    transaction.onabort = () => reject(transaction.error ?? new Error('Saving local encryption data was aborted.'))
  })
}

async function getOrCreateKeyPair(
  walletAddress: string,
  preserveLegacyKey = false,
): Promise<CryptoKeyPair> {
  if (!globalThis.crypto?.subtle || !globalThis.indexedDB) {
    throw new Error('Secure browser storage is unavailable in this context.')
  }

  const database = await openKeyDatabase()
  try {
    const keyPairId = `ecdh:${walletAddress.toLowerCase()}`
    let keyPair = await readKeyPair(database, keyPairId)
    if (!keyPair && preserveLegacyKey) {
      keyPair = await readKeyPair(database, legacyKeyPairId)
      if (keyPair) await saveKeyPair(database, keyPairId, keyPair)
    }
    if (!keyPair) {
      keyPair = (await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveBits'],
      )) as CryptoKeyPair
      await saveKeyPair(database, keyPairId, keyPair)
    }

    return keyPair
  } finally {
    database.close()
  }
}

export async function getOrCreateEncryptionPublicKey(
  walletAddress: string,
  preserveLegacyKey = false,
): Promise<Uint8Array> {
  const keyPair = await getOrCreateKeyPair(walletAddress, preserveLegacyKey)
  return new Uint8Array(await crypto.subtle.exportKey('raw', keyPair.publicKey))
}

async function derivePeerKey(
  walletAddress: string,
  peerPublicKeyBytes: Uint8Array,
  context: string,
  preserveLegacyKey = false,
): Promise<CryptoKey> {
  const keyPair = await getOrCreateKeyPair(walletAddress, preserveLegacyKey)
  const peerPublicKey = await crypto.subtle.importKey(
    'raw',
    peerPublicKeyBytes,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const sharedSecret = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPublicKey },
    keyPair.privateKey,
    256,
  )
  const material = await crypto.subtle.importKey('raw', sharedSecret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: textEncoder.encode('relay-message-key-v1'),
      info: textEncoder.encode(context),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptForPeer(
  walletAddress: string,
  peerPublicKey: Uint8Array,
  context: string,
  plaintext: Uint8Array,
  preserveLegacyKey = false,
): Promise<{ nonce: Uint8Array; ciphertext: Uint8Array }> {
  const key = await derivePeerKey(walletAddress, peerPublicKey, context, preserveLegacyKey)
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: textEncoder.encode(context) },
    key,
    plaintext,
  )
  return { nonce, ciphertext: new Uint8Array(ciphertext) }
}

export async function decryptFromPeer(
  walletAddress: string,
  peerPublicKey: Uint8Array,
  context: string,
  payload: { nonce: Uint8Array; ciphertext: Uint8Array },
  preserveLegacyKey = false,
): Promise<Uint8Array> {
  const key = await derivePeerKey(walletAddress, peerPublicKey, context, preserveLegacyKey)
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: payload.nonce, additionalData: textEncoder.encode(context) },
    key,
    payload.ciphertext,
  )
  return new Uint8Array(plaintext)
}

export async function createGroupKey(
  walletAddress: string,
  groupId: string,
  epoch: bigint,
): Promise<Uint8Array> {
  const key = crypto.getRandomValues(new Uint8Array(32))
  await storeGroupKey(walletAddress, groupId, epoch, key)
  return key
}

export async function storeGroupKey(
  walletAddress: string,
  groupId: string,
  epoch: bigint,
  key: Uint8Array,
): Promise<void> {
  if (key.length !== 32) throw new Error('Group keys must be 256 bits.')
  const database = await openKeyDatabase()
  try {
    await saveValue(
      database,
      `group:${walletAddress.toLowerCase()}:${groupId.toLowerCase()}:${epoch}`,
      key,
    )
  } finally {
    database.close()
  }
}

export async function getGroupKey(
  walletAddress: string,
  groupId: string,
  epoch: bigint,
): Promise<Uint8Array | undefined> {
  const database = await openKeyDatabase()
  try {
    return await readValue<Uint8Array>(
      database,
      `group:${walletAddress.toLowerCase()}:${groupId.toLowerCase()}:${epoch}`,
    )
  } finally {
    database.close()
  }
}

export async function getStoredGroups(walletAddress: string): Promise<StoredGroup[]> {
  const database = await openKeyDatabase()
  try {
    return (
      (await readValue<StoredGroup[]>(
        database,
        `groups:${walletAddress.toLowerCase()}`,
      )) ?? []
    )
  } finally {
    database.close()
  }
}

export async function storeGroups(walletAddress: string, groups: StoredGroup[]): Promise<void> {
  const database = await openKeyDatabase()
  try {
    await saveValue(database, `groups:${walletAddress.toLowerCase()}`, groups)
  } finally {
    database.close()
  }
}

export async function encryptWithGroupKey(
  groupKey: Uint8Array,
  groupId: string,
  plaintext: Uint8Array,
): Promise<{ nonce: Uint8Array; ciphertext: Uint8Array }> {
  const key = await crypto.subtle.importKey('raw', groupKey, { name: 'AES-GCM' }, false, ['encrypt'])
  const nonce = crypto.getRandomValues(new Uint8Array(12))
  const context = `relay-group-v1:${groupId.toLowerCase()}`
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: textEncoder.encode(context) },
    key,
    plaintext,
  )
  return { nonce, ciphertext: new Uint8Array(ciphertext) }
}

export async function decryptWithGroupKey(
  groupKey: Uint8Array,
  groupId: string,
  payload: { nonce: Uint8Array; ciphertext: Uint8Array },
): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', groupKey, { name: 'AES-GCM' }, false, ['decrypt'])
  const context = `relay-group-v1:${groupId.toLowerCase()}`
  const plaintext = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: payload.nonce, additionalData: textEncoder.encode(context) },
    key,
    payload.ciphertext,
  )
  return new Uint8Array(plaintext)
}
