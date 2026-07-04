import { useState } from "react";
import { ethers } from "ethers";
import axios from "axios";
import contractData from "./CropInsurance.json";
import "./App.css";

const CONTRACT_ADDRESS = "0x423bdBA1ef567D64A7Ed29562020617f0F40B6bF";
const CONTRACT_ABI = contractData.abi;
const BACKEND_URL = "https://crop-insurance-backend-dr08.onrender.com";

function Stepper({ step }) {
  const steps = ["Upload", "AI Analysis", "File Claim"];
  return (
    <div className="stepper">
      {steps.map((label, i) => {
        const num = i + 1;
        const isDone = step > num;
        const isActive = step === num;
        return (
          <div key={i} className={`step ${isActive ? "active-step" : ""} ${isDone ? "done-step" : ""}`} style={{ flex: i < steps.length - 1 ? "1" : "none" }}>
            <div className={`step-circle ${isDone ? "done" : isActive ? "active" : ""}`}>
              {isDone ? "✓" : num}
            </div>
            <span className="step-label">{label}</span>
            {i < steps.length - 1 && <div className={`step-connector ${isDone ? "done" : ""}`} />}
          </div>
        );
      })}
    </div>
  );
}

function SeverityValue({ value }) {
  const cls = value === "Severe" ? "severity-severe"
    : value === "Moderate" ? "severity-moderate"
    : value === "Mild" ? "severity-mild"
    : "severity-none";
  return <span className={`report-value ${cls}`}>{value}</span>;
}

export default function App() {
  const [account, setAccount] = useState(null);
  const [contract, setContract] = useState(null);
  const [activeTab, setActiveTab] = useState("farmer");
  const isInsurer = account && contract && account.toLowerCase() === "0x23189a2b5e6809b38f2e69e8daeef3b31dc6bd6e".toLowerCase();

  // Registration
  const [isRegistered, setIsRegistered] = useState(false);
  const [regName, setRegName] = useState("");
  const [regLocation, setRegLocation] = useState("");
  const [regLandSize, setRegLandSize] = useState("");
  const [registering, setRegistering] = useState(false);

  // Farmer
  const [imageFiles, setImageFiles] = useState([]);
  const [imagePreviews, setImagePreviews] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [report, setReport] = useState(null);
  const [reportHash, setReportHash] = useState(null);
  const [ipfsHash, setIpfsHash] = useState(null);
  const [cropValue, setCropValue] = useState("1.0");
  const [filingClaim, setFilingClaim] = useState(false);
  const [claimId, setClaimId] = useState(null);
  const [txHash, setTxHash] = useState(null);
  const [farmerClaims, setFarmerClaims] = useState([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // Insurer
  const [claims, setClaims] = useState([]);
  const [loadingClaims, setLoadingClaims] = useState(false);
  const [processingClaim, setProcessingClaim] = useState(null);
  const [claimFilter, setClaimFilter] = useState("all");

  const currentStep = claimId ? 4 : report ? 3 : imageFiles.length > 0 ? 2 : 1;

  async function checkRegistration(contractInstance, userAccount) {
    try {
      const registered = await contractInstance.isRegistered(userAccount);
      setIsRegistered(registered);
    } catch (e) { console.error(e); }
  }

  async function connectWallet() {
    if (!window.ethereum) { alert("Please install MetaMask!"); return; }
    try {
      const provider = new ethers.BrowserProvider(window.ethereum);
      const accounts = await provider.send("eth_requestAccounts", []);
      const signer = await provider.getSigner();
      const contractInstance = new ethers.Contract(CONTRACT_ADDRESS, CONTRACT_ABI, signer);
      setAccount(accounts[0]);
      setContract(contractInstance);
      await checkRegistration(contractInstance, accounts[0]);
    } catch (e) { console.error(e); }
  }

  async function registerFarmer() {
    if (!contract || !regName || !regLocation || !regLandSize) return;
    setRegistering(true);
    try {
      const landSizeInt = Math.round(parseFloat(regLandSize) * 100);
      const tx = await contract.registerFarmer(regName, regLocation, landSizeInt);
      await tx.wait();
      setIsRegistered(true);
    } catch (e) {
      console.error(e);
      alert("Registration failed. " + e.message);
    } finally { setRegistering(false); }
  }

  function handleImageSelect(e) {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    setImageFiles(files);
    setImagePreviews(files.map(f => URL.createObjectURL(f)));
    setReport(null); setReportHash(null); setIpfsHash(null);
    setClaimId(null); setTxHash(null);
  }

  async function analyzeImage() {
    if (!imageFiles.length) return;
    setAnalyzing(true);
    try {
      const fd = new FormData();
      imageFiles.forEach(f => fd.append("images", f));
      const res = await axios.post(`${BACKEND_URL}/analyze`, fd, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      if (res.data.rejected) { alert(`⚠️ ${res.data.reason}`); return; }
      setReport(res.data.report);
      setReportHash(res.data.reportHash);
      setIpfsHash(res.data.ipfsHash);
    } catch (e) {
      console.error(e);
      const errorMsg = e.response?.data?.error || "Failed to analyze. Make sure backend is running.";
      alert(`❌ ${errorMsg}`);
    } finally { setAnalyzing(false); }
  }

  async function fileClaim() {
    if (!contract || !report || !reportHash || !ipfsHash) return;
    setFilingClaim(true);
    try {
      const tx = await contract.fileClaim(ipfsHash, reportHash, ethers.parseEther(cropValue.toString()));
      const receipt = await tx.wait();
      setTxHash(receipt.hash);
      const count = await contract.claimCount();
      setClaimId(count.toString());
    } catch (e) {
      console.error(e);
      alert("Failed to file claim.");
    } finally { setFilingClaim(false); }
  }

  async function loadFarmerHistory() {
    if (!contract || !account) return;
    setLoadingHistory(true);
    try {
      const count = await contract.claimCount();
      const myClaims = [];
      for (let i = 1; i <= Number(count); i++) {
        const c = await contract.getClaim(i);
        if (c.farmer.toLowerCase() === account.toLowerCase()) {
          myClaims.push({
            id: i,
            ipfsHash: c.reportIPFSHash,
            cropValue: ethers.formatEther(c.cropValue),
            status: Number(c.status),
            timestamp: new Date(Number(c.timestamp) * 1000).toLocaleDateString("en-GB", {
              day: "numeric", month: "short", year: "numeric"
            }),
          });
        }
      }
      setFarmerClaims(myClaims);
      setShowHistory(true);
    } catch (e) { console.error(e); }
    finally { setLoadingHistory(false); }
  }

  async function loadClaims() {
    if (!contract) return;
    setLoadingClaims(true);
    try {
      const count = await contract.claimCount();
      const list = [];
      for (let i = 1; i <= Number(count); i++) {
        const c = await contract.getClaim(i);
        list.push({
          id: i,
          farmer: c.farmer,
          ipfsHash: c.reportIPFSHash,
          cropValue: ethers.formatEther(c.cropValue),
          status: Number(c.status),
          timestamp: new Date(Number(c.timestamp) * 1000).toLocaleDateString("en-GB", {
            day: "numeric", month: "short", year: "numeric"
          }),
        });
      }
      setClaims(list);
    } catch (e) { console.error(e); alert("Failed to load claims."); }
    finally { setLoadingClaims(false); }
  }

  async function approveClaim(id, cropVal) {
    setProcessingClaim(id);
    try {
      const tx = await contract.approveClaim(id, { value: ethers.parseEther(cropVal) });
      await tx.wait();
      await loadClaims();
    } catch (e) { console.error(e); alert("Failed to approve. Are you the insurer?"); }
    finally { setProcessingClaim(null); }
  }

  async function rejectClaim(id) {
    setProcessingClaim(id);
    try {
      const tx = await contract.rejectClaim(id);
      await tx.wait();
      await loadClaims();
    } catch (e) { console.error(e); alert("Failed to reject claim."); }
    finally { setProcessingClaim(null); }
  }

  const statusBadge = (s) => {
    if (s === 0) return <span className="badge badge-pending">⏳ Pending</span>;
    if (s === 1) return <span className="badge badge-approved">✅ Approved</span>;
    return <span className="badge badge-rejected">❌ Rejected</span>;
  };

  const inputStyle = {
    width: "100%", padding: "10px 14px", borderRadius: "var(--radius-sm)",
    border: "1px solid var(--border)", background: "var(--surface-2)",
    color: "var(--text)", fontSize: 14, fontFamily: "inherit", outline: "none"
  };

  const labelStyle = {
    display: "block", fontSize: 12, fontWeight: 600,
    color: "var(--text-3)", textTransform: "uppercase",
    letterSpacing: "0.5px", marginBottom: 6
  };

  return (
    <div className="app">

      {/* ── HEADER ── */}
      <header className="header">
        <div className="header-brand">
          <span className="brand-icon">🌾</span>
          <h1>Crop Insurance</h1>
        </div>
        {!account
          ? <button className="btn-connect" onClick={connectWallet}>Connect Wallet</button>
          : <div className="wallet-badge"><div className="wallet-dot" />{account.slice(0, 6)}…{account.slice(-4)}</div>
        }
      </header>

      {/* ── LANDING (not connected) ── */}
      {!account ? (
        <div className="page-body" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", minHeight: "60vh", textAlign: "center" }}>
          <div style={{ fontSize: 56, marginBottom: 20 }}>🌾</div>
          <h2 style={{ fontSize: 24, fontWeight: 700, marginBottom: 10, letterSpacing: "-0.5px" }}>AI-Powered Crop Insurance</h2>
          <p style={{ color: "var(--text-2)", fontSize: 15, maxWidth: 360, marginBottom: 28, lineHeight: 1.7 }}>
            Upload a photo of your crop. Get an instant AI diagnosis. File a blockchain-verified insurance claim in seconds.
          </p>
          <button className="btn-connect" style={{ padding: "12px 28px", fontSize: 15 }} onClick={connectWallet}>
            Connect Wallet to Get Started
          </button>
        </div>

      ) : (
        <div className="page-body">

          {/* ── TABS ── */}
          <div className="tab-bar">
            <button className={`tab-btn ${activeTab === "farmer" ? "tab-active" : ""}`} onClick={() => setActiveTab("farmer")}>
              🧑‍🌾 Farmer
            </button>
            {isInsurer && (
              <button className={`tab-btn ${activeTab === "insurer" ? "tab-active" : ""}`}
                onClick={() => { setActiveTab("insurer"); loadClaims(); }}>
                🏦 Insurer
              </button>
            )}
          </div>

          {/* ── FARMER TAB ── */}
          {activeTab === "farmer" && (
            <>
              {/* REGISTRATION GATE */}
              {!isRegistered ? (
                <div className="card animate-fade-up">
                  <div className="card-title">
                    <div className="card-icon">📝</div>
                    Register as a Farmer
                  </div>
                  <p style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 16 }}>
                    Register once before filing insurance claims. Your details are stored on-chain.
                  </p>
                  <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                    <div>
                      <label style={labelStyle}>Full Name</label>
                      <input type="text" value={regName} onChange={(e) => setRegName(e.target.value)} placeholder="e.g. Ravi Kumar" style={inputStyle} />
                    </div>
                    <div>
                      <label style={labelStyle}>Location / Village</label>
                      <input type="text" value={regLocation} onChange={(e) => setRegLocation(e.target.value)} placeholder="e.g. Indore, MP" style={inputStyle} />
                    </div>
                    <div>
                      <label style={labelStyle}>Land Size (acres)</label>
                      <input type="number" value={regLandSize} onChange={(e) => setRegLandSize(e.target.value)} placeholder="e.g. 2.5" style={inputStyle} />
                    </div>
                  </div>
                  <button
                    className="btn-primary"
                    onClick={registerFarmer}
                    disabled={registering || !regName || !regLocation || !regLandSize}
                  >
                    {registering ? <><div className="spinner" /> Registering…</> : "✅ Register as Farmer"}
                  </button>
                </div>

              ) : (
                <>
                  <Stepper step={currentStep} />

                  {/* Step 1: Upload */}
                  <div className="card animate-fade-up">
                    <div className="card-title">
                      <div className="card-icon">📷</div>
                      Upload Crop Image
                    </div>
                    <div className="upload-zone">
                      <input type="file" accept="image/*" multiple onChange={handleImageSelect} />
                      {imagePreviews.length === 0 ? (
                        <>
                          <div className="upload-icon">🖼️</div>
                          <div className="upload-text">Click to upload or drag & drop</div>
                          <div className="upload-hint">Up to 3 images — JPG, PNG, WEBP</div>
                        </>
                      ) : (
                        <div style={{ display: "grid", gridTemplateColumns: `repeat(${imagePreviews.length}, 1fr)`, gap: 8 }}>
                          {imagePreviews.map((src, i) => (
                            <div key={i} className="preview-wrap">
                              <img src={src} alt={`crop ${i + 1}`} className="preview-image" />
                              <div className="preview-filename">{imageFiles[i]?.name}</div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {imageFiles.length > 0 && !report && (
                      <div style={{ marginTop: 16 }}>
                        <label style={labelStyle}>Crop Value (ETH)</label>
                        <input
                          type="number" min="0.01" max="10" step="0.1"
                          value={cropValue} onChange={(e) => setCropValue(e.target.value)}
                          placeholder="e.g. 1.0" style={inputStyle}
                        />
                        <div style={{ fontSize: 11, color: "var(--text-3)", marginTop: 4 }}>Max 10 ETH per claim</div>
                      </div>
                    )}

                    {imageFiles.length > 0 && !report && (
                      <button className="btn-primary" onClick={analyzeImage} disabled={analyzing}>
                        {analyzing
                          ? <><div className="spinner" /> Analyzing {imageFiles.length} image{imageFiles.length > 1 ? "s" : ""}…</>
                          : `🔬 Analyze ${imageFiles.length} Image${imageFiles.length > 1 ? "s" : ""}`}
                      </button>
                    )}
                  </div>

                  {/* Step 2: Report */}
                  {report && (
                    <div className="card animate-fade-up-1">
                      <div className="card-title">
                        <div className="card-icon">📋</div>
                        AI Diagnosis Report
                      </div>
                      <div className="report-grid">
                        <div className="report-item">
                          <label>Disease</label>
                          <div className="report-value">{report.disease}</div>
                        </div>
                        <div className="report-item">
                          <label>Severity</label>
                          <SeverityValue value={report.severity} />
                        </div>
                        <div className="report-item">
                          <label>Confidence</label>
                          <div className="report-value">{(report.confidence * 100).toFixed(0)}%</div>
                        </div>
                        <div className="report-item">
                          <label>Affected Area</label>
                          <div className="report-value">{report.affectedArea}</div>
                        </div>
                        <div className="report-item full-width">
                          <label>Recommendation</label>
                          <div className="report-value" style={{ fontSize: 13, fontWeight: 400, lineHeight: 1.6 }}>{report.recommendation}</div>
                        </div>
                        <div className="report-item full-width">
                          <label>Compensation</label>
                          {report.compensationEligible
                            ? <span className="eligible-yes">✅ Eligible</span>
                            : <span className="eligible-no">❌ Not Eligible</span>}
                        </div>
                      </div>
                      <div className="hash-row">
                        <span className="hash-label">IPFS</span>
                        <span className="hash-value">{ipfsHash}</span>
                      </div>
                      <div className="hash-row">
                        <span className="hash-label">Hash</span>
                        <span className="hash-value">{reportHash}</span>
                      </div>
                      {!claimId && (
                        <button className="btn-primary" onClick={fileClaim} disabled={filingClaim}>
                          {filingClaim ? <><div className="spinner" /> Filing On-Chain…</> : "⛓️ File Insurance Claim"}
                        </button>
                      )}
                    </div>
                  )}

                  {/* Step 3: Success */}
                  {claimId && (
                    <div className="success-card animate-fade-up-2">
                      <div className="success-icon">🎉</div>
                      <div className="success-title">Claim Filed Successfully</div>
                      <div className="success-sub">Your claim has been recorded on the blockchain</div>
                      <div className="claim-number">Claim #{claimId}</div>
                      <div className="tx-hash">Tx: {txHash}</div>
                    </div>
                  )}

                  {/* Claim History */}
                  <div style={{ marginTop: 16 }}>
                    <button
                      className="btn-refresh"
                      style={{ width: "100%", justifyContent: "center" }}
                      onClick={loadFarmerHistory}
                      disabled={loadingHistory}
                    >
                      {loadingHistory ? "Loading…" : "📋 View My Claim History"}
                    </button>
                  </div>

                  {showHistory && (
                    <div className="card animate-fade-up" style={{ marginTop: 16 }}>
                      <div className="card-title">
                        <div className="card-icon">📋</div>
                        My Claims
                      </div>
                      {farmerClaims.length === 0 ? (
                        <div className="empty-state">
                          <div className="empty-icon">📭</div>
                          <p>You haven't filed any claims yet.</p>
                        </div>
                      ) : (
                        farmerClaims.map((claim) => (
                          <div key={claim.id} className="claim-card" style={{ marginTop: 12 }}>
                            <div className="claim-top">
                              <div>
                                <div className="claim-id-text">Claim #{claim.id}</div>
                                <div className="claim-date">{claim.timestamp}</div>
                              </div>
                              {statusBadge(claim.status)}
                            </div>
                            <div className="claim-details">
                              <div className="claim-detail-item">
                                <label>Crop Value</label>
                                <span>{claim.cropValue} ETH</span>
                              </div>
                            </div>
                            <a className="ipfs-link" href={`https://gateway.pinata.cloud/ipfs/${claim.ipfsHash}`} target="_blank" rel="noreferrer">
                              📄 View AI Report ↗
                            </a>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {/* ── INSURER TAB ── */}
          {activeTab === "insurer" && (
            <>
              <div className="insurer-toolbar animate-fade-up">
                <div className="insurer-title">All Claims</div>
                <button className="btn-refresh" onClick={loadClaims} disabled={loadingClaims}>
                  {loadingClaims
                    ? <><div className="spinner" style={{ borderTopColor: "var(--text-2)", borderColor: "var(--border)" }} /> Loading</>
                    : "↻ Refresh"}
                </button>
              </div>

              {/* Filter Bar */}
              <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                {["all", "pending", "approved", "rejected"].map((f) => (
                  <button key={f} onClick={() => setClaimFilter(f)} style={{
                    padding: "6px 14px", borderRadius: "var(--radius-full)",
                    border: "1px solid var(--border)",
                    background: claimFilter === f ? "var(--text)" : "var(--surface)",
                    color: claimFilter === f ? "white" : "var(--text-2)",
                    fontSize: 13, fontWeight: 500, cursor: "pointer",
                    fontFamily: "inherit", transition: "all 0.2s", textTransform: "capitalize"
                  }}>
                    {f === "all" ? "All" : f === "pending" ? "⏳ Pending" : f === "approved" ? "✅ Approved" : "❌ Rejected"}
                  </button>
                ))}
              </div>

              {loadingClaims && (
                <div className="card">
                  <div className="skeleton" style={{ width: "40%", height: 12 }} />
                  <div className="skeleton" style={{ width: "70%", height: 12 }} />
                  <div className="skeleton" style={{ width: "55%", height: 12 }} />
                </div>
              )}

              {!loadingClaims && claims.length === 0 && (
                <div className="empty-state animate-fade-up">
                  <div className="empty-icon">📭</div>
                  <p>No claims yet. Farmers will appear here once they file.</p>
                </div>
              )}

              {claims
                .filter(c =>
                  claimFilter === "all" ? true :
                  claimFilter === "pending" ? c.status === 0 :
                  claimFilter === "approved" ? c.status === 1 : c.status === 2
                )
                .map((claim, idx) => (
                  <div key={claim.id} className="claim-card" style={{ animationDelay: `${idx * 0.05}s` }}>
                    <div className="claim-top">
                      <div>
                        <div className="claim-id-text">Claim #{claim.id}</div>
                        <div className="claim-date">{claim.timestamp}</div>
                      </div>
                      {statusBadge(claim.status)}
                    </div>
                    <div className="claim-details">
                      <div className="claim-detail-item">
                        <label>Farmer</label>
                        <span>{claim.farmer.slice(0, 8)}…{claim.farmer.slice(-6)}</span>
                      </div>
                      <div className="claim-detail-item">
                        <label>Crop Value</label>
                        <span>{claim.cropValue} ETH</span>
                      </div>
                    </div>
                    <a className="ipfs-link" href={`https://gateway.pinata.cloud/ipfs/${claim.ipfsHash}`} target="_blank" rel="noreferrer">
                      📄 View AI Report on IPFS ↗
                    </a>
                    {claim.status === 0 && (
                      <div className="claim-actions">
                        <button className="btn-approve" onClick={() => approveClaim(claim.id, claim.cropValue)} disabled={processingClaim === claim.id}>
                          {processingClaim === claim.id
                            ? <><div className="spinner" style={{ borderTopColor: "currentColor", borderColor: "rgba(0,0,0,0.1)", width: 13, height: 13 }} /> Processing</>
                            : "✅ Approve & Pay"}
                        </button>
                        <button className="btn-reject" onClick={() => rejectClaim(claim.id)} disabled={processingClaim === claim.id}>
                          {processingClaim === claim.id ? "Processing…" : "❌ Reject"}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
            </>
          )}

        </div>
      )}
    </div>
  );
}