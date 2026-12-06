import { CairoByteArray, validateAndParseAddress, type ProviderInterface } from 'starknet'

export type UsernameAvailability = {
  username: string
  status: 'idle' | 'checking' | 'available' | 'taken' | 'invalid' | 'error'
  message?: string
}

export function isValidUsername(username: string): boolean {
  return /^[A-Za-z0-9_]{3,24}$/.test(username)
}

export async function resolveUsername(
  provider: ProviderInterface,
  contractAddress: string,
  username: string,
): Promise<string> {
  const response = await provider.callContract({
    contractAddress,
    entrypoint: 'resolve_username',
    calldata: new CairoByteArray(username).toApiRequest(),
  })
  if (!response[0]) throw new Error('The contract returned no username lookup result.')
  return validateAndParseAddress(response[0])
}
