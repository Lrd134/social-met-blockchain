const explorerBase =
  (import.meta.env.VITE_SEPOLIA_EXPLORER_URL?.trim() || 'https://sepolia.voyager.online').replace(
    /\/+$/,
    '',
  )

export function sepoliaTransactionUrl(transactionHash: string): string {
  return `${explorerBase}/tx/${encodeURIComponent(transactionHash)}`
}

export function sepoliaAddressUrl(address: string): string {
  return `${explorerBase}/contract/${encodeURIComponent(address)}`
}
