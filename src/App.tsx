import { CairoByteArray, RpcProvider, validateAndParseAddress } from 'starknet'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createStore } from '@starknet-io/get-starknet-core'
import {
  StandardConnect,
  StandardDisconnect,
  StandardEvents,
  StarknetWalletApi,
  type WalletWithStarknetFeatures,
} from '@starknet-io/get-starknet-wallet-standard/features'
import {
  decryptFromPeer,
  encryptForPeer,
  getOrCreateEncryptionPublicKey,
} from './lib/encryption'
import {
  decodeEncryptedPayload,
  encodeEncryptedPayload,
  encodePrivatePackage,
} from './lib/protocol'
import {
  loadDirectMessages,
  loadAccountProfile,
  loadPostCommentPage,
  loadProfiles,
  loadSocialEvents,
  loadPublicPosts,
  DEFAULT_SEPOLIA_CONTRACT_DEPLOYMENT_BLOCK,
  type ProfileEvent,
  type PostCommentEvent,
  type PublicPostEvent,
  type PostCommentPage,
  type SocialEvent,
} from './lib/devnet-events'
import {
  decodeMessageText,
  getFollowers,
  getFollowing,
  isFollowing,
  messageContext,
  normalizedAddress,
  profileName,
  shortAddress,
  type DirectMessageView,
  type DiscoveredProfile,
} from './lib/social-model'
import {
  isValidUsername,
  resolveUsername,
  type UsernameAvailability,
} from './lib/username'
import { sepoliaAddressUrl, sepoliaTransactionUrl } from './lib/explorer'
import ProfileSetup from './components/ProfileSetup'
import PeoplePanel from './components/PeoplePanel'
import ProfileEditor from './components/ProfileEditor'
import MessagesPanel from './components/MessagesPanel'
import SocialFeed from './components/SocialFeed'
import './App.css'

type AppPage = 'profile' | 'people' | 'feed' | 'messages'

type ContractCall = {
  contractAddress: string
  entrypoint: string
  calldata: string[]
}

type AccountRegistrationStatus = {
  address: string
  status: 'checking' | 'registered' | 'unregistered' | 'error'
  error?: string
}

const NOTIFICATION_TIMEOUT_MS = 30_000
const WALLET_CONNECT_TIMEOUT_MS = 60_000
const SEPOLIA_CHAIN_ID = '0x534e5f5345504f4c4941'
const walletStore = createStore({ eip1193Adapters: [] })

function App() {
  const rpcUrl = import.meta.env.VITE_SEPOLIA_RPC_URL?.trim()
  const configuredDeploymentBlock = import.meta.env.VITE_SEPOLIA_CONTRACT_DEPLOYMENT_BLOCK?.trim()
  const contractDeploymentBlock = configuredDeploymentBlock
    ? Number(configuredDeploymentBlock)
    : DEFAULT_SEPOLIA_CONTRACT_DEPLOYMENT_BLOCK
  const provider = useMemo(
    () => (rpcUrl ? new RpcProvider({ nodeUrl: rpcUrl }) : null),
    [rpcUrl],
  )
  const [wallets, setWallets] = useState<WalletWithStarknetFeatures[]>([])
  const [connectedWallet, setConnectedWallet] = useState<WalletWithStarknetFeatures | null>(null)
  const [accountAddress, setAccountAddress] = useState('')
  const [chainId, setChainId] = useState('')
  const [isConnecting, setIsConnecting] = useState(false)
  const isConnected = connectedWallet !== null && accountAddress !== ''
  const isSepoliaWallet = chainId.toLowerCase() === SEPOLIA_CHAIN_ID
  const [activePage, setActivePage] = useState<AppPage>('profile')
  const [menuOpen, setMenuOpen] = useState(false)
  const [connectOpen, setConnectOpen] = useState(false)
  const [postDetailOpen, setPostDetailOpen] = useState(false)
  const [connectionMessage, setConnectionMessage] = useState('')
  const [contractConfigError, setContractConfigError] = useState('')
  const [contractAddress, setContractAddress] = useState('')
  const [profiles, setProfiles] = useState<ProfileEvent[]>([])
  const [accountRegistrationStatus, setAccountRegistrationStatus] =
    useState<AccountRegistrationStatus | null>(null)
  const [profileCheckAttempt, setProfileCheckAttempt] = useState(0)
  const [publicPosts, setPublicPosts] = useState<PublicPostEvent[]>([])
  const [socialEvents, setSocialEvents] = useState<SocialEvent[]>([])
  const [messages, setMessages] = useState<DirectMessageView[]>([])
  const lastPublicPostBlockRef = useRef(-1)
  const pollingPublicPostsRef = useRef(false)
  const connectAttemptRef = useRef(0)
  const accountProfileRef = useRef<{ address: string; profile: ProfileEvent } | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [transactionHash, setTransactionHash] = useState('')
  const [profileUsername, setProfileUsername] = useState('')
  const [profileBio, setProfileBio] = useState('')
  const [profileUsernameAvailability, setProfileUsernameAvailability] =
    useState<UsernameAvailability>({ username: '', status: 'idle' })
  const [editingProfile, setEditingProfile] = useState(false)
  const [editingUsername, setEditingUsername] = useState('')
  const [editingBio, setEditingBio] = useState('')
  const [editingUsernameAvailability, setEditingUsernameAvailability] =
    useState<UsernameAvailability>({ username: '', status: 'idle' })
  const [discoverUsername, setDiscoverUsername] = useState('')
  const [discoveredProfile, setDiscoveredProfile] = useState<DiscoveredProfile | null>(null)
  const [publicPostText, setPublicPostText] = useState('')
  const [messageText, setMessageText] = useState('')

  useEffect(() => {
    const unsubscribe = walletStore.subscribe((discoveredWallets) =>
      setWallets([...discoveredWallets]),
    )
    setWallets(walletStore.getWallets())
    return unsubscribe
  }, [])

  const refreshAvailableWallets = useCallback(() => {
    walletStore._refreshInjectedWallets()
    setWallets(walletStore.getWallets())
  }, [])

  useEffect(() => {
    window.addEventListener('focus', refreshAvailableWallets)
    return () => window.removeEventListener('focus', refreshAvailableWallets)
  }, [refreshAvailableWallets])

  const resetWalletConnect = useCallback(() => {
    connectAttemptRef.current += 1
    setIsConnecting(false)
    setConnectOpen(false)
  }, [])

  useEffect(() => {
    const handlePageHide = () => {
      connectAttemptRef.current += 1
    }
    const handlePageShow = () => {
      resetWalletConnect()
      refreshAvailableWallets()
    }
    window.addEventListener('pagehide', handlePageHide)
    window.addEventListener('pageshow', handlePageShow)
    return () => {
      window.removeEventListener('pagehide', handlePageHide)
      window.removeEventListener('pageshow', handlePageShow)
    }
  }, [refreshAvailableWallets, resetWalletConnect])

  useEffect(() => {
    if (!connectedWallet) return
    return connectedWallet.features[StandardEvents].on('change', ({ accounts }) => {
      const walletAccount = accounts?.[0]
      if (!walletAccount) {
        setConnectedWallet(null)
        setAccountAddress('')
        setChainId('')
        return
      }
      setAccountAddress(walletAccount.address)
      setChainId(
        walletAccount.chains
          .find((chain) => chain.startsWith('starknet:'))
          ?.slice('starknet:'.length) ?? '',
      )
    })
  }, [connectedWallet])

  useEffect(() => {
    if (!connectionMessage) return
    const timeoutId = window.setTimeout(
      () => setConnectionMessage(''),
      NOTIFICATION_TIMEOUT_MS,
    )
    return () => window.clearTimeout(timeoutId)
  }, [connectionMessage])

  useEffect(() => {
    if (!error) return
    const timeoutId = window.setTimeout(() => setError(''), NOTIFICATION_TIMEOUT_MS)
    return () => window.clearTimeout(timeoutId)
  }, [error])

  useEffect(() => {
    if (!notice) return
    const timeoutId = window.setTimeout(() => {
      setNotice('')
      setTransactionHash('')
    }, NOTIFICATION_TIMEOUT_MS)
    return () => window.clearTimeout(timeoutId)
  }, [notice, transactionHash])

  useEffect(() => {
    const configuredContract = import.meta.env.VITE_SEPOLIA_CONTRACT_ADDRESS?.trim()
    if (!rpcUrl || !configuredContract) {
      const missingVariables = [
        !rpcUrl ? 'VITE_SEPOLIA_RPC_URL' : '',
        !configuredContract ? 'VITE_SEPOLIA_CONTRACT_ADDRESS' : '',
      ].filter(Boolean)
      setContractConfigError(`Configure ${missingVariables.join(' and ')} before using the app.`)
      return
    }
    if (!Number.isSafeInteger(contractDeploymentBlock) || contractDeploymentBlock < 0) {
      setContractConfigError('Invalid Sepolia contract deployment block.')
      return
    }
    try {
      setContractAddress(validateAndParseAddress(configuredContract))
      setContractConfigError('')
    } catch (configurationError) {
      setContractConfigError(
        configurationError instanceof Error
          ? `Invalid Sepolia contract address: ${configurationError.message}`
          : 'Invalid Sepolia contract address.',
      )
    }
  }, [contractDeploymentBlock, rpcUrl])

  useEffect(() => {
    if (!isConnected || !accountAddress) {
      setConnectionMessage('')
      return
    }
    if (!isSepoliaWallet) {
      setConnectionMessage('Switch your wallet to Starknet Sepolia to continue.')
      return
    }
    setConnectionMessage(`Connected to Sepolia as ${shortAddress(accountAddress)}.`)
  }, [accountAddress, isConnected, isSepoliaWallet])

  useEffect(() => {
    if (isConnected && isSepoliaWallet) return
    setProfiles([])
    setAccountRegistrationStatus(null)
    accountProfileRef.current = null
    setPublicPosts([])
    setSocialEvents([])
    setMessages([])
    setDiscoveredProfile(null)
    lastPublicPostBlockRef.current = -1
  }, [isConnected, isSepoliaWallet])

  useEffect(() => {
    if (!isConnected || !isSepoliaWallet || !provider || !contractAddress || !accountAddress) {
      return
    }
    let cancelled = false
    const registrationAddress = normalizedAddress(accountAddress)
    setAccountRegistrationStatus({ address: registrationAddress, status: 'checking' })
    void loadAccountProfile(provider, contractAddress, accountAddress)
      .then((accountProfile) => {
        if (cancelled) return
        accountProfileRef.current = accountProfile
          ? { address: registrationAddress, profile: accountProfile }
          : null
        setAccountRegistrationStatus({
          address: registrationAddress,
          status: accountProfile ? 'registered' : 'unregistered',
        })
        setActivePage(accountProfile ? 'feed' : 'profile')
        if (accountProfile) {
          setProfiles((current) => {
            const merged = new Map(
              current.map((profile) => [normalizedAddress(profile.address), profile]),
            )
            merged.set(registrationAddress, accountProfile)
            return [...merged.values()]
          })
        }
      })
      .catch((profileCheckError: unknown) => {
        if (cancelled) return
        const message =
          profileCheckError instanceof Error
            ? profileCheckError.message
            : 'Could not verify this wallet’s profile.'
        setAccountRegistrationStatus({
          address: registrationAddress,
          status: 'error',
          error: message,
        })
        setError(message)
      })
    return () => {
      cancelled = true
    }
  }, [accountAddress, contractAddress, isConnected, isSepoliaWallet, profileCheckAttempt, provider])

  const currentProfile = useMemo(
    () =>
      profiles.find(
        (profile) =>
          accountAddress && normalizedAddress(profile.address) === normalizedAddress(accountAddress),
      ) ?? null,
    [accountAddress, profiles],
  )
  const currentAccountRegistrationStatus =
    accountRegistrationStatus?.address === normalizedAddress(accountAddress)
      ? accountRegistrationStatus
      : null
  useEffect(() => {
    if (!currentProfile) return
    setEditingUsername(currentProfile.username)
    setEditingBio(currentProfile.bio)
    setEditingUsernameAvailability({ username: currentProfile.username, status: 'idle' })
    setEditingProfile(false)
  }, [currentProfile])
  const following = useMemo(
    () => (accountAddress ? getFollowing(socialEvents, accountAddress) : new Set<string>()),
    [accountAddress, socialEvents],
  )
  const followers = useMemo(
    () => (accountAddress ? getFollowers(socialEvents, accountAddress) : new Set<string>()),
    [accountAddress, socialEvents],
  )
  const rankedUsers = useMemo(
    () =>
      profiles
        .map((profile) => ({
          profile,
          followerCount: getFollowers(socialEvents, profile.address).size,
        }))
        .sort(
          (left, right) =>
            right.followerCount - left.followerCount ||
            left.profile.username.localeCompare(right.profile.username, undefined, {
              sensitivity: 'base',
            }),
        ),
    [profiles, socialEvents],
  )
  const canRegisterProfile =
    currentAccountRegistrationStatus?.status === 'unregistered' &&
    profileUsernameAvailability.username === profileUsername.trim() &&
    profileUsernameAvailability.status === 'available'
  const canSaveProfile =
    editingUsernameAvailability.username === editingUsername.trim() &&
    editingUsernameAvailability.status === 'available'
  const nameForAddress = (address: string) => profileName(address, profiles)
  const canSendFollowerMessage =
    discoveredProfile !== null &&
    (isFollowing(socialEvents, accountAddress, discoveredProfile.address) ||
      isFollowing(socialEvents, discoveredProfile.address, accountAddress))

  const refreshData = useCallback(async () => {
    if (
      !isConnected ||
      !isSepoliaWallet ||
      !provider ||
      !contractAddress ||
      !accountAddress
    ) {
      return
    }
    setRefreshing(true)
    setError('')
    try {
      if (!Number.isSafeInteger(contractDeploymentBlock) || contractDeploymentBlock < 0) {
        throw new Error('Invalid contract deployment block configuration.')
      }
      const pollStartBlock = await provider.getBlockNumber()
      const eventRange = { fromBlock: contractDeploymentBlock, toBlock: pollStartBlock }
      const [loadedProfiles, loadedPublicPosts, loadedSocial, loadedMessages] = await Promise.all([
        loadProfiles(provider, contractAddress, {
          ...eventRange,
          onProgress: (partialProfiles) =>
            setProfiles((current) => {
              const merged = new Map(
                current.map((profile) => [normalizedAddress(profile.address), profile]),
              )
              for (const profile of partialProfiles) {
                merged.set(normalizedAddress(profile.address), profile)
              }
              return [...merged.values()]
            }),
        }),
        loadPublicPosts(provider, contractAddress, {
          ...eventRange,
          onProgress: (partialPosts) =>
            setPublicPosts((current) => {
              const merged = new Map(
                current.map((post) => [post.transactionHash, post]),
              )
              for (const post of partialPosts) merged.set(post.transactionHash, post)
              return [...merged.values()].sort(
                (left, right) =>
                  left.blockNumber - right.blockNumber ||
                  left.transactionIndex - right.transactionIndex,
              )
            }),
        }),
        loadSocialEvents(provider, contractAddress, {
          ...eventRange,
          onProgress: (partialEvents) =>
            setSocialEvents((current) => {
              const merged = new Map(
                current.map((event) => [
                  `${event.transactionHash}:${event.type}:${event.first}:${event.second}`,
                  event,
                ]),
              )
              for (const event of partialEvents) {
                merged.set(
                  `${event.transactionHash}:${event.type}:${event.first}:${event.second}`,
                  event,
                )
              }
              return [...merged.values()].sort(
                (left, right) =>
                  left.blockNumber - right.blockNumber ||
                  left.transactionIndex - right.transactionIndex,
              )
            }),
        }),
        loadDirectMessages(provider, contractAddress, accountAddress, eventRange),
      ])
      const knownProfiles = new Map(
        loadedProfiles.map((profile) => [normalizedAddress(profile.address), profile]),
      )
      const decodedMessages = await Promise.all(
        loadedMessages.map(async (event): Promise<DirectMessageView> => {
          try {
            if (!event.encrypted) {
              return { ...event, text: decodeMessageText(event.package) }
            }
            const peerAddress =
              normalizedAddress(event.sender) === normalizedAddress(accountAddress)
                ? event.recipient
                : event.sender
            const peer = knownProfiles.get(normalizedAddress(peerAddress))
            if (!peer) throw new Error('The peer encryption key is unavailable.')
            const encryptedPayload = decodeEncryptedPayload(event.package)
            const plaintext = await decryptFromPeer(
              accountAddress,
              peer.publicKey,
              messageContext(event.sender, event.recipient),
              encryptedPayload,
            )
            return { ...event, text: decodeMessageText(plaintext) }
          } catch (decodeError) {
            return {
              ...event,
              text: decodeError instanceof Error ? `Unable to decrypt: ${decodeError.message}` : 'Unable to decrypt message.',
            }
          }
        }),
      )
      const mergedProfiles = new Map(
        loadedProfiles.map((profile) => [normalizedAddress(profile.address), profile]),
      )
      const currentAccountProfile = accountProfileRef.current
      if (currentAccountProfile?.address === normalizedAddress(accountAddress)) {
        mergedProfiles.set(currentAccountProfile.address, currentAccountProfile.profile)
      }
      setProfiles([...mergedProfiles.values()])
      setPublicPosts(loadedPublicPosts)
      setSocialEvents(loadedSocial)
      setMessages(decodedMessages)
      lastPublicPostBlockRef.current = pollStartBlock
    } catch (refreshError) {
      const message =
        refreshError instanceof Error ? refreshError.message : 'Could not load social data.'
      setError(message)
    } finally {
      setRefreshing(false)
    }
  }, [
    accountAddress,
    contractAddress,
    contractDeploymentBlock,
    isConnected,
    isSepoliaWallet,
    provider,
  ])

  const retryProfileCheck = () => {
    setError('')
    setAccountRegistrationStatus({
      address: normalizedAddress(accountAddress),
      status: 'checking',
    })
    setProfileCheckAttempt((attempt) => attempt + 1)
  }

  const refreshNewPublicPosts = useCallback(async () => {
    if (
      !isConnected ||
      !isSepoliaWallet ||
      !provider ||
      !contractAddress ||
      lastPublicPostBlockRef.current < 0 ||
      pollingPublicPostsRef.current
    ) {
      return
    }

    pollingPublicPostsRef.current = true
    try {
      const latestBlock = await provider.getBlockNumber()
      const chainReset = latestBlock < lastPublicPostBlockRef.current
      const fromBlock = chainReset ? contractDeploymentBlock : lastPublicPostBlockRef.current
      const newPosts = await loadPublicPosts(provider, contractAddress, {
        fromBlock,
        toBlock: latestBlock,
      })
      setPublicPosts((current) => {
        const existingPosts = chainReset ? [] : current
        const knownHashes = new Set(existingPosts.map((post) => post.transactionHash))
        const uniqueNewPosts = newPosts.filter((post) => !knownHashes.has(post.transactionHash))
        if (!uniqueNewPosts.length && !chainReset) return current
        return [...existingPosts, ...uniqueNewPosts].sort(
          (left, right) =>
            left.blockNumber - right.blockNumber ||
            left.transactionIndex - right.transactionIndex,
        )
      })
      lastPublicPostBlockRef.current = latestBlock
    } catch (pollError) {
      setError(pollError instanceof Error ? pollError.message : 'Could not check for new posts.')
    } finally {
      pollingPublicPostsRef.current = false
    }
  }, [contractAddress, contractDeploymentBlock, isConnected, isSepoliaWallet, provider])

  useEffect(() => {
    void refreshData()
  }, [refreshData])

  useEffect(() => {
    if (
      activePage !== 'feed' ||
      !isConnected ||
      !isSepoliaWallet ||
      !provider ||
      !contractAddress
    ) {
      return
    }
    void refreshNewPublicPosts()
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refreshNewPublicPosts()
    }, 10_000)
    return () => window.clearInterval(intervalId)
  }, [
    activePage,
    contractAddress,
    isConnected,
    isSepoliaWallet,
    provider,
    refreshNewPublicPosts,
  ])

  const connectWallet = async (connector: (typeof wallets)[number]) => {
    const attempt = ++connectAttemptRef.current
    let timeoutId: number | undefined
    setIsConnecting(true)
    setError('')
    setConnectionMessage('')
    try {
      const { accounts } = await Promise.race([
        connector.features[StandardConnect].connect({ silent: false }),
        new Promise<never>((_, reject) => {
          timeoutId = window.setTimeout(
            () => reject(new Error('Wallet connection timed out. Close its prompt and try again.')),
            WALLET_CONNECT_TIMEOUT_MS,
          )
        }),
      ])
      if (attempt !== connectAttemptRef.current) return
      const walletAccount = accounts[0]
      if (!walletAccount) throw new Error('The wallet did not authorize a connection.')
      setConnectedWallet(connector)
      setAccountAddress(walletAccount.address)
      setChainId(
        walletAccount.chains
          .find((chain) => chain.startsWith('starknet:'))
          ?.slice('starknet:'.length) ?? '',
      )
      setConnectOpen(false)
    } catch (connectError) {
      if (attempt !== connectAttemptRef.current) return
      setConnectionMessage(
        connectError instanceof Error ? connectError.message : 'Could not connect this wallet.',
      )
    } finally {
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
      if (attempt === connectAttemptRef.current) setIsConnecting(false)
    }
  }

  const disconnectWallet = async () => {
    setError('')
    if (!connectedWallet) return
    try {
      await connectedWallet.features[StandardDisconnect].disconnect()
      setConnectedWallet(null)
      setAccountAddress('')
      setChainId('')
      setMenuOpen(false)
    } catch (disconnectError) {
      setError(
        disconnectError instanceof Error
          ? disconnectError.message
          : 'Could not disconnect the wallet.',
      )
    }
  }

  const switchWalletToSepolia = async () => {
    setError('')
    if (!connectedWallet) return
    try {
      await connectedWallet.features[StarknetWalletApi].request({
        type: 'wallet_switchStarknetChain',
        params: { chainId: SEPOLIA_CHAIN_ID },
      })
      const switchedChainId = await connectedWallet.features[StarknetWalletApi].request({
        type: 'wallet_requestChainId',
      })
      setChainId(switchedChainId)
    } catch (switchError) {
      setConnectionMessage(
        switchError instanceof Error
          ? switchError.message
          : 'Could not switch the wallet to Starknet Sepolia.',
      )
    }
  }

  const openWalletConnect = () => {
    refreshAvailableWallets()
    setConnectOpen(true)
  }

  const transact = async (
    calls: ContractCall[],
    successMessage: string,
  ): Promise<string | null> => {
    if (!isConnected || !accountAddress || !connectedWallet) {
      setError('Connect a Starknet wallet before submitting a transaction.')
      return null
    }
    if (!isSepoliaWallet) {
      setError('Switch your wallet to Starknet Sepolia before submitting a transaction.')
      return null
    }
    if (contractConfigError || !contractAddress || !provider) {
      setError(contractConfigError || 'Sepolia RPC and contract configuration are required.')
      return null
    }
    setBusy(true)
    setError('')
    setNotice('')
    setTransactionHash('')
    try {
      const result = await connectedWallet.features[StarknetWalletApi].request({
        type: 'wallet_addInvokeTransaction',
        params: {
          calls: calls.map((call) => ({
            contract_address: call.contractAddress,
            entry_point: call.entrypoint,
            calldata: call.calldata,
          })),
        },
      })
      const submittedTransactionHash = result.transaction_hash
      setTransactionHash(submittedTransactionHash)
      const receipt = await provider.waitForTransaction(submittedTransactionHash)
      if ('execution_status' in receipt && receipt.execution_status === 'REVERTED') {
        throw new Error('The Sepolia network reverted the transaction.')
      }
      setNotice(successMessage)
      await refreshData()
      return submittedTransactionHash
    } catch (transactionError) {
      setError(
        transactionError instanceof Error ? transactionError.message : 'The transaction failed.',
      )
      return null
    } finally {
      setBusy(false)
    }
  }

  const registerProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const username = profileUsername.trim()
    const bio = profileBio.trim()
    if (!isValidUsername(username)) {
      setError('Usernames must be 3–24 characters: letters, numbers, and underscores.')
      return
    }
    if (!canRegisterProfile) {
      setError('Wait for a successful username availability check before registering.')
      return
    }
    if (new TextEncoder().encode(bio).length > 160) {
      setError('Profile bios must be no more than 160 UTF-8 bytes.')
      return
    }
    try {
      if (!provider) throw new Error('Sepolia RPC is unavailable to verify the profile.')
      const existingProfile = await loadAccountProfile(provider, contractAddress, accountAddress)
      if (existingProfile) {
        const registrationAddress = normalizedAddress(accountAddress)
        accountProfileRef.current = {
          address: registrationAddress,
          profile: existingProfile,
        }
        setProfiles((current) => {
          const merged = new Map(
            current.map((profile) => [normalizedAddress(profile.address), profile]),
          )
          merged.set(registrationAddress, existingProfile)
          return [...merged.values()]
        })
        setAccountRegistrationStatus({ address: registrationAddress, status: 'registered' })
        setError('')
        setNotice('This wallet already has a profile. Opening the feed.')
        setActivePage('feed')
        return
      }
      const publicKey = await getOrCreateEncryptionPublicKey(accountAddress)
      const calls: ContractCall[] = [
        {
          contractAddress,
          entrypoint: 'register_username',
          calldata: [
            ...new CairoByteArray(username).toApiRequest(),
            ...new CairoByteArray(publicKey).toApiRequest(),
          ],
        },
      ]
      if (bio) {
        calls.push({
          contractAddress,
          entrypoint: 'set_bio',
          calldata: new CairoByteArray(bio).toApiRequest(),
        })
      }
      const transactionHash = await transact(
        calls,
        'Registration transaction confirmed; verifying profile…',
      )
      if (!transactionHash) return
      if (!provider) throw new Error('Sepolia RPC is unavailable to verify the profile.')
      const usernameHash = await provider.callContract({
        contractAddress,
        entrypoint: 'username_hash_of',
        calldata: [accountAddress],
      })
      if (!usernameHash[0]) throw new Error('The contract returned no registration status.')
      if (BigInt(usernameHash[0]) === 0n) {
        setNotice('')
        setError(
          'The transaction was accepted, but this account is not registered on the configured contract. Check this site’s contract address.',
        )
        return
      }
      setNotice(`Registered @${username}.`)
      setActivePage('feed')
    } catch (registrationError) {
      setNotice('')
      setError(registrationError instanceof Error ? registrationError.message : 'Could not register profile.')
    }
  }

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!currentProfile) return
    const username = editingUsername.trim()
    const bio = editingBio.trim()
    if (!isValidUsername(username)) {
      setError('Usernames must be 3–24 characters: letters, numbers, and underscores.')
      return
    }
    if (!canSaveProfile) {
      setError('Wait for a successful username availability check before saving.')
      return
    }
    if (new TextEncoder().encode(bio).length > 160) {
      setError('Profile bios must be no more than 160 UTF-8 bytes.')
      return
    }
    const calls: ContractCall[] = []
    if (username !== currentProfile.username) {
      calls.push({
        contractAddress,
        entrypoint: 'change_username',
        calldata: new CairoByteArray(username).toApiRequest(),
      })
    }
    if (bio !== currentProfile.bio) {
      calls.push({
        contractAddress,
        entrypoint: 'set_bio',
        calldata: new CairoByteArray(bio).toApiRequest(),
      })
    }
    if (!calls.length) {
      setError('There are no profile changes to save.')
      return
    }
    const succeeded = await transact(calls, 'Profile updated.')
    if (succeeded) setEditingProfile(false)
  }

  const findProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setDiscoveredProfile(null)
    setError('')
    setNotice('')
    const username = discoverUsername.trim()
    if (!/^[A-Za-z0-9_]{3,24}$/.test(username)) {
      setError('Enter a username using 3–24 letters, numbers, or underscores.')
      return
    }
    if (!provider || !contractAddress) {
      setError('Wait for the Sepolia connection and contract configuration before looking up profiles.')
      return
    }
    try {
      const address = await resolveUsername(provider, contractAddress, username)
      if (BigInt(address) === 0n) {
        setError(`No profile is registered as @${username}.`)
        return
      }
      if (normalizedAddress(address) === normalizedAddress(accountAddress)) {
        setError('That is your own profile.')
        return
      }
      const profile = profiles.find(
        (candidate) => normalizedAddress(candidate.address) === normalizedAddress(address),
      )
      if (!profile) {
        throw new Error('Profile events are not available yet. Refresh and try again.')
      }
      setDiscoveredProfile(profile)
    } catch (lookupError) {
      setError(lookupError instanceof Error ? lookupError.message : 'Could not look up that profile.')
    }
  }

  const followProfile = async (profile: DiscoveredProfile) => {
    const following = isFollowing(socialEvents, accountAddress, profile.address)
    await transact(
      [
        {
          contractAddress,
          entrypoint: following ? 'unfollow_user' : 'follow_user',
          calldata: [profile.address],
        },
      ],
      following ? `Unfollowed @${profile.username}.` : `Following @${profile.username}.`,
    )
  }

  const submitPublicPost = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = publicPostText.trim()
    const byteLength = new TextEncoder().encode(content).length
    if (!content || byteLength > 280) {
      setError('Public posts must be between 1 and 280 UTF-8 bytes.')
      return
    }
    const succeeded = await transact(
      [
        {
          contractAddress,
          entrypoint: 'post_public',
          calldata: new CairoByteArray(content).toApiRequest(),
        },
      ],
      'Public post published on-chain.',
    )
    if (succeeded) setPublicPostText('')
  }

  const submitPostComment = async (
    postTransactionHash: string,
    text: string,
  ): Promise<PostCommentEvent | null> => {
    const content = text.trim()
    if (!content || new TextEncoder().encode(content).length > 280) {
      setError('Comments must be between 1 and 280 UTF-8 bytes.')
      return null
    }
    const postHash = BigInt(postTransactionHash).toString()
    const transactionHash = await transact(
      [
        {
          contractAddress,
          entrypoint: 'post_comment',
          calldata: [postHash, ...new CairoByteArray(content).toApiRequest()],
        },
      ],
      'Comment posted on-chain.',
    )
    return transactionHash
      ? {
          postHash,
          author: accountAddress,
          content,
          transactionHash,
        }
      : null
  }

  const loadComments = (
    postTransactionHash: string,
    continuationToken?: string,
  ): Promise<PostCommentPage> => {
    if (!provider || !contractAddress) {
      throw new Error('Connect to Starknet Sepolia to load comments.')
    }
    return loadPostCommentPage(
      provider,
      contractAddress,
      postTransactionHash,
      continuationToken,
      contractDeploymentBlock,
    )
  }

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!discoveredProfile) {
      setError('Look up a profile before sending a message.')
      return
    }
    const text = messageText.trim()
    if (!text || new TextEncoder().encode(text).length > 1000) {
      setError('Messages must be between 1 and 1,000 UTF-8 bytes.')
      return
    }
    try {
      const plaintext = encodePrivatePackage({
        text,
        sentAtUnixMs: BigInt(Date.now()),
      })
      if (
        !isFollowing(socialEvents, accountAddress, discoveredProfile.address) &&
        !isFollowing(socialEvents, discoveredProfile.address, accountAddress)
      ) {
        setError('Follow this profile or wait for them to follow you before sending a message.')
        return
      }
      const encryptedPayload = await encryptForPeer(
        accountAddress,
        discoveredProfile.publicKey,
        messageContext(accountAddress, discoveredProfile.address),
        plaintext,
      )
      const messagePackage = encodeEncryptedPayload(encryptedPayload)
      const succeeded = await transact(
        [
          {
            contractAddress,
            entrypoint: 'post_message',
            calldata: [
              discoveredProfile.address,
              ...new CairoByteArray(messagePackage).toApiRequest(),
            ],
          },
        ],
        `Encrypted message sent to @${discoveredProfile.username}.`,
      )
      if (succeeded) setMessageText('')
    } catch (messageError) {
      setError(messageError instanceof Error ? messageError.message : 'Could not send the message.')
    }
  }

  const handlePostDetailChange = (isOpen: boolean) => {
    setPostDetailOpen(isOpen)
    if (isOpen) {
      setError('')
      setNotice('')
      setTransactionHash('')
    }
  }

  return (
    <main className="social-shell">
      {!postDetailOpen ? (
      <header className="social-header">
        <div className="social-brand">
          <span className="brand-mark">S</span>
          <span>
            <strong>Squabbl</strong>
            <small>on Starknet Sepolia</small>
          </span>
        </div>
        {isConnected && currentProfile ? (
          <div className="header-menu">
            <button
              type="button"
              className="menu-toggle"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span />
              <span />
              <span />
            </button>
            {menuOpen ? (
              <div className="app-menu">
                <nav aria-label="Main navigation">
                  {([
                    ['profile', 'Profile'],
                    ['people', 'People'],
                    ['feed', 'Feed'],
                    ['messages', 'Messages'],
                  ] as const).map(([page, label]) => (
                    <button
                      type="button"
                      key={page}
                      className={activePage === page ? 'menu-item active' : 'menu-item'}
                      aria-current={activePage === page ? 'page' : undefined}
                      onClick={() => {
                        setActivePage(page)
                        setMenuOpen(false)
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </nav>
                <div className="menu-account">
                  <span className="wallet-network-label">
                    {isSepoliaWallet ? 'STARKNET SEPOLIA' : 'WRONG NETWORK'}
                  </span>
                  <code>{shortAddress(accountAddress)}</code>
                  {!isSepoliaWallet ? (
                    <button
                      type="button"
                      onClick={() => void switchWalletToSepolia()}
                      disabled={busy}
                    >
                      Switch to Sepolia
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void disconnectWallet()}
                    disabled={busy}
                  >
                    Disconnect wallet
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="wallet-controls">
            {isConnected ? (
              <>
                <span className="wallet-address">
                  {shortAddress(accountAddress)} · {isSepoliaWallet ? 'Sepolia' : 'Wrong network'}
                </span>
                {!isSepoliaWallet ? (
                  <button
                    type="button"
                    onClick={() => void switchWalletToSepolia()}
                    disabled={busy}
                  >
                    Switch to Sepolia
                  </button>
                ) : null}
                <button type="button" onClick={() => void disconnectWallet()} disabled={busy}>
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                className="wallet-connect-button"
                onClick={openWalletConnect}
                disabled={isConnecting || busy}
              >
                {isConnecting ? 'Connecting…' : 'Connect wallet'}
              </button>
            )}
          </div>
        )}
      </header>
      ) : null}

      {connectOpen ? (
        <div
          className="wallet-modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
              if (event.target === event.currentTarget) resetWalletConnect()
          }}
        >
          <section
            className="wallet-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="wallet-modal-title"
          >
            <div className="wallet-modal-heading">
              <div>
                <span className="wallet-network-label">STARKNET SEPOLIA</span>
                <h2 id="wallet-modal-title">Connect a wallet</h2>
              </div>
              <button
                type="button"
                className="wallet-modal-close"
                aria-label="Close wallet dialog"
                onClick={resetWalletConnect}
              >
                ×
              </button>
            </div>
            <p>
              Connect through a Starknet wallet and approve each transaction there. Squabbl will
              never ask for your private key.
            </p>
            {wallets.length ? (
              <div className="wallet-options">
                {wallets.map((connector) => (
                  <button
                    type="button"
                    className="wallet-option"
                    key={connector.name}
                    onClick={() => void connectWallet(connector)}
                    disabled={isConnecting}
                  >
                    <span>{connector.name}</span>
                    <span>{isConnecting ? 'Waiting for approval…' : 'Connect'}</span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="wallet-unavailable">
                No compatible browser wallet was detected. Install a Starknet wallet, then refresh
                this page.
              </p>
            )}
            <div className="wallet-install-links">
              <a href="https://ready.co/" target="_blank" rel="noreferrer">
                Get Ready
              </a>
              <a href="https://braavos.app/" target="_blank" rel="noreferrer">
                Get Braavos
              </a>
            </div>
          </section>
        </div>
      ) : null}

      {postDetailOpen ? (
        <p className="post-detail-disclaimer" role="note">
          Posts and replies are public, permanent on-chain transactions. Each entry shows its
          transaction hash.
        </p>
      ) : (
        <section className="privacy-banner" role="note">
          <strong>On-chain content is public and permanent.</strong>
          <span>
            Public posts are plaintext. Direct messages are encrypted in this browser before
            submission, but sender and recipient addresses, follow relationships, and activity remain
            visible. Encryption keys are stored locally and are not recoverable if browser storage is
            lost.
          </span>
        </section>
      )}

      {!postDetailOpen && connectionMessage ? (
        <p className="status-message">{connectionMessage}</p>
      ) : null}
      {!postDetailOpen && contractConfigError ? (
        <p className="form-error" role="alert">{contractConfigError}</p>
      ) : null}
      {!postDetailOpen && error ? <p className="form-error" role="alert">{error}</p> : null}
      {!postDetailOpen && notice ? (
        <p className="form-success" role="status">
          {notice}
          {transactionHash ? (
            <a href={sepoliaTransactionUrl(transactionHash)} target="_blank" rel="noreferrer">
              View transaction on Voyager
            </a>
          ) : null}
        </p>
      ) : null}

      {!isConnected ? (
        <section className="empty-card">
          <h1>Connect to Starknet Sepolia</h1>
          <p>
            Use Ready or Braavos to connect. Your wallet keeps your keys and asks you to approve
            every transaction.
          </p>
          <button
            type="button"
            className="wallet-connect-button"
            onClick={openWalletConnect}
          >
            Connect wallet
          </button>
        </section>
      ) : !isSepoliaWallet ? (
        <section className="empty-card">
          <h1>Switch to Starknet Sepolia</h1>
          <p>Squabbl is configured for Sepolia. Confirm the network switch in your wallet.</p>
          <button type="button" onClick={() => void switchWalletToSepolia()}>
            Switch to Sepolia
          </button>
        </section>
      ) : !currentProfile &&
        provider &&
        contractAddress &&
        (currentAccountRegistrationStatus === null ||
          currentAccountRegistrationStatus.status === 'checking' ||
          currentAccountRegistrationStatus.status === 'registered') ? (
        <section className="empty-card" aria-live="polite">
          <h1>Checking your profile</h1>
          <p>Verifying this wallet’s registration on Starknet Sepolia…</p>
        </section>
      ) : !currentProfile && currentAccountRegistrationStatus?.status === 'error' ? (
        <section className="empty-card">
          <h1>Could not verify your profile</h1>
          <p>
            {currentAccountRegistrationStatus.error ??
              'Check your connection before trying to register.'}
          </p>
          <button type="button" onClick={retryProfileCheck}>
            Retry
          </button>
        </section>
      ) : !currentProfile ? (
        <ProfileSetup
          username={profileUsername}
          onUsernameChange={setProfileUsername}
          onUsernameAvailabilityChange={setProfileUsernameAvailability}
          provider={provider}
          contractAddress={contractAddress}
          bio={profileBio}
          onBioChange={setProfileBio}
          accountAddress={accountAddress}
          canRegister={canRegisterProfile}
          busy={busy}
          onSubmit={(event) => void registerProfile(event)}
        />
      ) : (
        <section className="page-content">
          {activePage === 'profile' ? (
            <div className="profile-page">
              <ProfileEditor
                profile={currentProfile}
                accountAddress={accountAddress}
                provider={provider}
                contractAddress={contractAddress}
                editing={editingProfile}
                onStartEditing={() => {
                  setEditingUsername(currentProfile.username)
                  setEditingBio(currentProfile.bio)
                  setEditingUsernameAvailability({
                    username: currentProfile.username,
                    status: 'checking',
                  })
                  setEditingProfile(true)
                }}
                onCancelEditing={() => {
                  setEditingUsername(currentProfile.username)
                  setEditingBio(currentProfile.bio)
                  setEditingUsernameAvailability({
                    username: currentProfile.username,
                    status: 'idle',
                  })
                  setEditingProfile(false)
                }}
                username={editingUsername}
                onUsernameChange={setEditingUsername}
                onUsernameAvailabilityChange={setEditingUsernameAvailability}
                bio={editingBio}
                onBioChange={setEditingBio}
                onSave={(event) => void saveProfile(event)}
                canSave={canSaveProfile}
                busy={busy}
              />
            </div>
          ) : activePage === 'people' ? (
            <PeoplePanel
              rankedUsers={rankedUsers}
              discoverUsername={discoverUsername}
              onDiscoverUsernameChange={setDiscoverUsername}
              onLookup={(event) => void findProfile(event)}
              discoveredProfile={discoveredProfile}
              isFollowingDiscovered={
                discoveredProfile
                  ? isFollowing(socialEvents, accountAddress, discoveredProfile.address)
                  : false
              }
              onFollow={() => {
                if (discoveredProfile) void followProfile(discoveredProfile)
              }}
              followers={followers}
              following={following}
              busy={busy}
              profileName={nameForAddress}
            />
          ) : activePage === 'feed' ? (
            <SocialFeed
              publicPosts={publicPosts}
              onLoadComments={loadComments}
              onSubmitComment={submitPostComment}
              onPostDetailChange={handlePostDetailChange}
              detailError={error}
              detailNotice={notice}
              detailTransactionHash={transactionHash}
              publicPostText={publicPostText}
              onPublicPostTextChange={setPublicPostText}
              onSubmitPublicPost={(event) => void submitPublicPost(event)}
              onRefresh={() => void refreshData()}
              refreshing={refreshing}
              busy={busy}
              profileName={nameForAddress}
            />
          ) : (
            <MessagesPanel
              accountAddress={accountAddress}
              messages={messages}
              discoveredProfile={discoveredProfile}
              canSendMessage={canSendFollowerMessage}
              messageText={messageText}
              onMessageTextChange={setMessageText}
              onSendMessage={(event) => void sendMessage(event)}
              onRefresh={() => void refreshData()}
              refreshing={refreshing}
              busy={busy}
              profileName={nameForAddress}
            />
          )}
        </section>
      )}
      <footer className="social-footer">
        <span>Starknet Sepolia testnet</span>
        {contractAddress ? (
          <a href={sepoliaAddressUrl(contractAddress)} target="_blank" rel="noreferrer">
            Contract on Voyager
          </a>
        ) : null}
        <span>Event history is read directly from RPC; a production deployment needs an indexer.</span>
      </footer>
    </main>
  )
}

export default App
