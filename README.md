# 🌾 Crop Insurance DApp

An AI-powered decentralized crop insurance platform built on Ethereum. Farmers upload crop photos, get instant AI disease diagnosis, and file blockchain-verified insurance claims. Insurers verify and release compensation automatically via smart contracts.

## 🌐 Live Demo
- **Frontend:** https://crop-insurance-dapp.vercel.app
- **Contract:** https://sepolia.etherscan.io/address/0x423bdBA1ef567D64A7Ed29562020617f0F40B6bF

## 🏗️ Architecture
Farmer uploads crop image
↓
Gemini AI detects disease + severity + confidence
↓
Report pinned to IPFS (Pinata) — permanent, decentralized
↓
SHA-256 hash + IPFS hash stored on Ethereum smart contract
↓
Insurer reviews AI report, approves claim
↓
Smart contract auto-transfers ETH to farmer's wallet

## ✨ Features

- 🤖 **AI Crop Disease Detection** — Gemini 2.5 Flash vision model analyzes crop images
- 🔗 **Blockchain Verified Claims** — Every claim stored immutably on-chain
- 📦 **Decentralized Storage** — Full reports pinned to IPFS via Pinata
- 👨‍🌾 **Farmer Registration** — On-chain KYC before claims can be filed
- 🏦 **Insurer Dashboard** — Review, filter, approve or reject claims
- 🔒 **Role Separation** — Insurer tab only visible to contract owner
- 📷 **Multi-image Analysis** — Upload up to 3 photos for better accuracy
- ⚡ **Auto-reject Low Confidence** — Claims rejected if AI confidence < 70%
- 📋 **Claim History** — Farmers can track all their past claims

## 🛡️ Security

- `ReentrancyGuard` — prevents reentrancy attacks on ETH transfers
- `Ownable` — only contract deployer can approve/reject claims
- Checks-Effects-Interactions pattern
- Max claim amount cap (10 ETH)
- Max 5 claims per farmer
- 30-day cooldown between claims
- File type + size validation on backend
- Rate limiting (20 req / 15 min per IP)
- CORS locked to frontend origin

## 🛠️ Tech Stack

| Layer | Tech |
|-------|------|
| Smart Contract | Solidity + Hardhat + OpenZeppelin |
| Blockchain | Ethereum (Hardhat local / Sepolia testnet) |
| AI | Google Gemini 2.5 Flash |
| Decentralized Storage | IPFS via Pinata |
| Backend | Node.js + Express |
| Frontend | React + Vite |
| Wallet | MetaMask + Ethers.js |

## 🚀 Getting Started

### Prerequisites
- Node.js v18+
- MetaMask browser extension
- Gemini API key (free tier)
- Pinata account (free tier)

### 1. Clone & Install

```bash
git clone https://github.com/anaydev29/crop-insurance-dapp.git
cd crop-insurance-dapp
npm install
npm install @openzeppelin/contracts
```

### 2. Start Local Blockchain

```bash
npx hardhat node
```

### 3. Deploy Contract

```bash
npx hardhat ignition deploy ignition/modules/CropInsurance.js --network localhost
```

### 4. Backend Setup

```bash
cd backend
npm install
```

Create `backend/.env`:
GEMINI_API_KEY=your_gemini_api_key
PINATA_JWT=your_pinata_jwt
PORT=5000

```bash
node server.js
```

### 5. Frontend Setup

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`

### 6. Connect MetaMask
- Add network: `http://127.0.0.1:8545`, Chain ID `31337`
- Import Hardhat Account #0 private key (shown in node terminal)

## 🧪 Tests

```bash
npx hardhat test
```

13 tests covering registration, claims, security, and edge cases.

## 📁 Project Structure
crop-insurance-dapp/
├── contracts/
│   └── CropInsurance.sol      # Main smart contract
├── test/
│   └── CropInsurance.js       # 13 test cases
├── ignition/modules/
│   └── CropInsurance.js       # Deploy script
├── backend/
│   └── server.js              # Express + Gemini + IPFS
└── frontend/
└── src/
├── App.jsx            # Main React app
└── App.css            # Styles

## 📜 License

MIT
