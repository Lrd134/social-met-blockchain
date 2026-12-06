# Squabbl frontend

## Starknet Sepolia

Create `.env` with:

```dotenv
VITE_SEPOLIA_RPC_URL=https://your-sepolia-rpc
VITE_SEPOLIA_CONTRACT_ADDRESS=0x...
VITE_SEPOLIA_CONTRACT_DEPLOYMENT_BLOCK=19213676
VITE_SEPOLIA_EXPLORER_URL=https://sepolia.voyager.online
```

`VITE_SEPOLIA_RPC_URL` and other `VITE_` values are included in the browser bundle. Use a public
RPC endpoint or a provider credential restricted for browser use; never put a private key or an
unrestricted secret in this file. `.env` files are ignored by Git.

Event history loads in 500-block ranges from the latest block back to the contract deployment
block. All ranges and event pages are loaded; the range size is not a history limit. Update the
deployment block alongside the contract address when deploying a new contract.

The configured contract must already be deployed to Sepolia and include the app's current
entrypoints and events. Connect using a Starknet browser wallet such as Ready or Braavos. The wallet
keeps the signing keys and prompts for each transaction; Squabbl never requests a private key.
Transactions and the contract are linked to Voyager.

Install dependencies and run the frontend:

```sh
npm install
npm run dev
```

Use Node.js 22 or newer for the installed Starknet.js and wallet-standard dependencies.

## GitHub Pages

The repository's Pages workflow deploys on pushes to `main`. Enable **Settings → Pages → Build
and deployment → GitHub Actions**. The workflow uses a public no-key Sepolia RPC endpoint and
supplies the deployed contract address and Voyager explorer URL.
# social-met-blockchain
# social-met-blockchain
# social-met-blockchain
