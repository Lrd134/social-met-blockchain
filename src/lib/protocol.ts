export type EncryptedPayload = {
  nonce: Uint8Array
  ciphertext: Uint8Array
}

export type PrivateMessage = {
  text: string
  sentAtUnixMs: bigint
}

type ProtoField = {
  number: number
  wireType: number
  value: bigint | Uint8Array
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

function encodeVarint(value: bigint): Uint8Array {
  if (value < 0n) throw new Error('Protobuf varints must be non-negative.')
  const bytes: number[] = []
  let remaining = value
  do {
    let byte = Number(remaining & 0x7fn)
    remaining >>= 7n
    if (remaining > 0n) byte |= 0x80
    bytes.push(byte)
  } while (remaining > 0n)
  return Uint8Array.from(bytes)
}

function encodeBytesField(fieldNumber: number, value: Uint8Array): Uint8Array {
  return concatenate([
    encodeVarint(BigInt((fieldNumber << 3) | 2)),
    encodeVarint(BigInt(value.length)),
    value,
  ])
}

function encodeStringField(fieldNumber: number, value: string): Uint8Array {
  return encodeBytesField(fieldNumber, new TextEncoder().encode(value))
}

function encodeVarintField(fieldNumber: number, value: bigint): Uint8Array {
  return concatenate([encodeVarint(BigInt(fieldNumber << 3)), encodeVarint(value)])
}

export function encodeEncryptedPayload(payload: EncryptedPayload): Uint8Array {
  if (payload.nonce.length !== 12) throw new Error('AES-GCM nonces must be 12 bytes.')
  return concatenate([
    encodeBytesField(1, payload.nonce),
    encodeBytesField(2, payload.ciphertext),
  ])
}

export function decodeEncryptedPayload(data: Uint8Array): EncryptedPayload {
  const fields = decodeFields(data)
  const nonce = bytesField(fields, 1)
  if (nonce.length !== 12) throw new Error('Invalid AES-GCM nonce length.')
  return { nonce, ciphertext: bytesField(fields, 2) }
}

export function encodePrivatePackage(value: PrivateMessage): Uint8Array {
  return concatenate([
    encodeVarintField(1, 1n),
    encodeStringField(2, value.text),
    encodeVarintField(3, value.sentAtUnixMs),
  ])
}

export function decodePrivatePackage(data: Uint8Array): PrivateMessage {
  const fields = decodeFields(data)
  if (varintField(fields, 1) !== 1n) throw new Error('Unsupported private-message package type.')
  return {
    text: stringField(fields, 2),
    sentAtUnixMs: varintField(fields, 3),
  }
}

function readVarint(data: Uint8Array, start: number): { value: bigint; next: number } {
  let value = 0n
  let shift = 0n
  let offset = start
  while (offset < data.length && shift < 70n) {
    const byte = data[offset]
    offset += 1
    value |= BigInt(byte & 0x7f) << shift
    if ((byte & 0x80) === 0) return { value, next: offset }
    shift += 7n
  }
  throw new Error('Malformed Protobuf varint.')
}

function decodeFields(data: Uint8Array): ProtoField[] {
  const fields: ProtoField[] = []
  let offset = 0
  while (offset < data.length) {
    const tag = readVarint(data, offset)
    offset = tag.next
    const number = Number(tag.value >> 3n)
    const wireType = Number(tag.value & 7n)
    if (number === 0) throw new Error('Malformed Protobuf field number.')
    if (wireType === 0) {
      const field = readVarint(data, offset)
      fields.push({ number, wireType, value: field.value })
      offset = field.next
      continue
    }
    if (wireType === 2) {
      const length = readVarint(data, offset)
      offset = length.next
      if (length.value > BigInt(data.length - offset)) {
        throw new Error('Malformed Protobuf field length.')
      }
      const end = offset + Number(length.value)
      fields.push({ number, wireType, value: data.slice(offset, end) })
      offset = end
      continue
    }
    const skippedBytes = wireType === 1 ? 8 : wireType === 5 ? 4 : -1
    if (skippedBytes < 0 || offset + skippedBytes > data.length) {
      throw new Error('Unsupported or malformed Protobuf wire type.')
    }
    offset += skippedBytes
  }
  return fields
}

function bytesField(fields: ProtoField[], number: number): Uint8Array {
  const field = fields.find((candidate) => candidate.number === number)
  if (!field || !(field.value instanceof Uint8Array)) {
    throw new Error(`Missing Protobuf bytes field ${number}.`)
  }
  return field.value
}

function stringField(fields: ProtoField[], number: number): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(bytesField(fields, number))
}

function varintField(fields: ProtoField[], number: number): bigint {
  const field = fields.find((candidate) => candidate.number === number)
  if (!field || typeof field.value !== 'bigint') {
    throw new Error(`Missing Protobuf varint field ${number}.`)
  }
  return field.value
}
