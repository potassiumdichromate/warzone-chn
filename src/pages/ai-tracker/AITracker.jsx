import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import './AITracker.css';

const API_BASE = 'https://ai-warzone.onrender.com';

// ── Utility ──────────────────────────────────────────────────────────────────
const fmt = (addr) => addr ? `${addr.slice(0, 6)}...${addr.slice(-4)}` : '—';
const fmtDate = (d) => d ? new Date(d).toLocaleString() : '—';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiFetch(path, method = 'GET') {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || res.statusText);
  }
  return res.json();
}

// ── Sub-components ────────────────────────────────────────────────────────────

function NeuralGrid() {
  return (
    <div className="neural-grid" aria-hidden>
      {Array.from({ length: 36 }).map((_, i) => (
        <div key={i} className="neural-node" style={{ animationDelay: `${(i * 0.15) % 3}s` }} />
      ))}
    </div>
  );
}

function ScanLine() {
  return <div className="scan-line" aria-hidden />;
}

function StatusBadge({ status }) {
  const map = {
    none:     { label: 'NO MODEL',  cls: 'badge-none'     },
    training: { label: 'TRAINING',  cls: 'badge-training' },
    ready:    { label: 'READY',     cls: 'badge-ready'    },
    error:    { label: 'ERROR',     cls: 'badge-error'    },
  };
  const { label, cls } = map[status] || map.none;
  return <span className={`status-badge ${cls}`}>{label}</span>;
}

function StorageBadge({ type, onChain }) {
  if (onChain) return <span className="storage-badge badge-onchain">ON 0G CHAIN</span>;
  if (type === 'local') return <span className="storage-badge badge-local">LOCAL DB</span>;
  return <span className="storage-badge badge-none">—</span>;
}

function HealthIndicator({ health }) {
  if (!health) return (
    <div className="health-dot health-unknown" title="Checking…">
      <span className="dot-pulse" />
      <span>Connecting…</span>
    </div>
  );
  const ok = health.status === 'ok' && health.db?.state === 'connected';
  return (
    <div className={`health-dot ${ok ? 'health-ok' : 'health-err'}`} title={ok ? 'Server online' : 'Server issue'}>
      <span className="dot-pulse" />
      <span>{ok ? 'ONLINE' : 'DEGRADED'}</span>
    </div>
  );
}

function ProgressBar({ value, max = 500 }) {
  const pct = Math.min(100, Math.round((value / max) * 100));
  return (
    <div className="progress-wrap">
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${pct}%` }} />
        <div className="progress-glow" style={{ left: `${pct}%` }} />
      </div>
      <span className="progress-label">{value} / {max} samples ({pct}%)</span>
    </div>
  );
}

function Spinner() {
  return <div className="ai-spinner"><div /><div /><div /></div>;
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function AITracker() {
  const navigate = useNavigate();

  // Auto-read wallet from localStorage
  const localWallet = localStorage.getItem('walletAddress') || '';
  const [walletInput, setWalletInput] = useState(localWallet);
  const [activeWallet, setActiveWallet] = useState(localWallet);

  const [health, setHealth]         = useState(null);
  const [status, setStatus]         = useState(null);
  const [storage, setStorage]       = useState(null);
  const [backendWallet, setBWallet] = useState(null);
  const [allModels, setAllModels]   = useState(null);

  const [loadingStatus,  setLoadingStatus]  = useState(false);
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [loadingBW,      setLoadingBW]      = useState(false);
  const [loadingAll,     setLoadingAll]     = useState(false);

  const [actionMsg,  setActionMsg]  = useState(null);   // { type: 'ok'|'err', text }
  const [verifyMsg,  setVerifyMsg]  = useState(null);
  const pollRef = useRef(null);

  // ── Health ────────────────────────────────────────────────────────────────
  const fetchHealth = useCallback(async () => {
    try { setHealth(await apiFetch('/health')); }
    catch { setHealth({ status: 'err' }); }
  }, []);

  // ── Backend Wallet ────────────────────────────────────────────────────────
  const fetchBackendWallet = useCallback(async () => {
    setLoadingBW(true);
    try { setBWallet(await apiFetch('/0g/wallet')); }
    catch (e) { setBWallet({ error: e.message }); }
    finally { setLoadingBW(false); }
  }, []);

  // ── All Models ────────────────────────────────────────────────────────────
  const fetchAllModels = useCallback(async () => {
    setLoadingAll(true);
    try { setAllModels(await apiFetch('/0g/all')); }
    catch (e) { setAllModels({ error: e.message }); }
    finally { setLoadingAll(false); }
  }, []);

  // ── Per-Wallet status + storage ──────────────────────────────────────────
  const fetchWalletData = useCallback(async (wallet) => {
    if (!wallet) return;
    setLoadingStatus(true);
    setLoadingStorage(true);
    try {
      const [s, st] = await Promise.all([
        apiFetch(`/behavior/status/${wallet}`).catch(e => ({ error: e.message })),
        apiFetch(`/0g/status/${wallet}`).catch(e => ({ error: e.message })),
      ]);
      setStatus(s);
      setStorage(st);
    } finally {
      setLoadingStatus(false);
      setLoadingStorage(false);
    }
  }, []);

  // ── Polling while training ────────────────────────────────────────────────
  useEffect(() => {
    if (pollRef.current) clearInterval(pollRef.current);
    if (status?.modelStatus === 'training' && activeWallet) {
      pollRef.current = setInterval(() => fetchWalletData(activeWallet), 5000);
    }
    return () => clearInterval(pollRef.current);
  }, [status?.modelStatus, activeWallet, fetchWalletData]);

  // ── Initial load ──────────────────────────────────────────────────────────
  useEffect(() => {
    fetchHealth();
    fetchBackendWallet();
    fetchAllModels();
    const healthInt = setInterval(fetchHealth, 30000);
    return () => clearInterval(healthInt);
  }, [fetchHealth, fetchBackendWallet, fetchAllModels]);

  useEffect(() => {
    if (activeWallet) fetchWalletData(activeWallet);
  }, [activeWallet, fetchWalletData]);

  // ── Actions ───────────────────────────────────────────────────────────────
  const showMsg = (type, text) => {
    setActionMsg({ type, text });
    setTimeout(() => setActionMsg(null), 5000);
  };

  const handleLookup = (e) => {
    e.preventDefault();
    const w = walletInput.trim();
    if (!w) return;
    setActiveWallet(w);
    setStatus(null);
    setStorage(null);
    setVerifyMsg(null);
  };

  const handleRetrain = async () => {
    try {
      const res = await apiFetch(`/behavior/retrain/${activeWallet}`, 'POST');
      if (res.error) throw new Error(res.error);
      showMsg('ok', res.message || 'Retraining started!');
      await sleep(1000);
      fetchWalletData(activeWallet);
    } catch (e) {
      showMsg('err', e.message);
    }
  };

  const handlePushTo0G = async () => {
    try {
      const res = await apiFetch(`/0g/push/${activeWallet}`, 'POST');
      if (res.error) throw new Error(res.error);
      showMsg('ok', res.message || 'Pushed to 0G!');
      await sleep(1000);
      fetchWalletData(activeWallet);
      fetchAllModels();
    } catch (e) {
      showMsg('err', e.message);
    }
  };

  const handleVerify = async () => {
    setVerifyMsg({ loading: true });
    try {
      const res = await apiFetch(`/0g/verify/${activeWallet}`, 'POST');
      setVerifyMsg(res);
    } catch (e) {
      setVerifyMsg({ error: e.message });
    }
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <div className="ait-root">
      <NeuralGrid />
      <ScanLine />

      {/* ── Header ── */}
      <header className="ait-header">
        <button className="ait-back" onClick={() => navigate('/dashboard')}>
          ← BACK
        </button>

        <div className="ait-brand">
          <div className="ait-logo-ring">
            <span className="ait-logo-inner">AI</span>
          </div>
          <div>
            <h1 className="ait-title">WARZONE AI</h1>
            <p className="ait-subtitle">AUTONOMOUS AGENT TRACKER</p>
          </div>
        </div>

        <HealthIndicator health={health} />
      </header>

      <div className="ait-body">

        {/* ── Wallet Lookup ── */}
        <section className="ait-section">
          <div className="section-label">
            <span className="section-icon">⬡</span> AGENT LOOKUP
          </div>
          <form className="wallet-form" onSubmit={handleLookup}>
            <div className="wallet-input-wrap">
              <span className="wallet-prefix">0x</span>
              <input
                className="wallet-input"
                type="text"
                placeholder="Enter wallet address or use auto-detected…"
                value={walletInput}
                onChange={e => setWalletInput(e.target.value)}
                spellCheck={false}
              />
              {localWallet && walletInput !== localWallet && (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => setWalletInput(localWallet)}
                  title="Use my wallet"
                >
                  MY WALLET
                </button>
              )}
            </div>
            <button className="btn-primary" type="submit">
              <span className="btn-scan-icon">◎</span> SCAN AGENT
            </button>
          </form>
          {localWallet && (
            <p className="auto-detect-note">
              ✦ Auto-detected from session: <code>{fmt(localWallet)}</code>
            </p>
          )}
        </section>

        {/* Action message toast */}
        {actionMsg && (
          <div className={`action-toast ${actionMsg.type === 'ok' ? 'toast-ok' : 'toast-err'}`}>
            {actionMsg.type === 'ok' ? '✓' : '✗'} {actionMsg.text}
          </div>
        )}

        {activeWallet && (
          <div className="wallet-cards-grid">

            {/* ── Status Card ── */}
            <div className="ait-card card-status">
              <div className="card-header">
                <span className="card-icon">◈</span>
                <span className="card-title">NEURAL TRAINING STATUS</span>
                {status && !status.error && <StatusBadge status={status.modelStatus} />}
              </div>

              {loadingStatus && !status ? (
                <div className="card-loading"><Spinner /> <span>Loading agent data…</span></div>
              ) : status?.error ? (
                <div className="card-error">⚠ {status.error}</div>
              ) : status ? (
                <>
                  <div className="card-wallet-addr">
                    <span className="info-label">AGENT WALLET</span>
                    <span className="info-value mono">{activeWallet}</span>
                  </div>

                  <div className="card-section-label">TRAINING DATA</div>
                  <ProgressBar value={status.sampleCount || 0} max={500} />

                  {status.samplesNeeded > 0 && (
                    <p className="needs-more">
                      ⟳ Need <strong>{status.samplesNeeded}</strong> more samples to auto-trigger training
                    </p>
                  )}

                  <div className="info-grid">
                    <div className="info-item">
                      <span className="info-label">SAMPLES COLLECTED</span>
                      <span className="info-value">{(status.sampleCount || 0).toLocaleString()}</span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">READY TO TRAIN</span>
                      <span className={`info-value ${status.readyToTrain ? 'val-green' : 'val-dim'}`}>
                        {status.readyToTrain ? 'YES' : 'NO'}
                      </span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">TRAINED AT</span>
                      <span className="info-value">{fmtDate(status.trainedAt)}</span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">MODEL STATUS</span>
                      <StatusBadge status={status.modelStatus} />
                    </div>
                  </div>

                  {status.errorMsg && (
                    <div className="error-msg-box">
                      <span className="error-icon">⚠</span>
                      <span>{status.errorMsg}</span>
                    </div>
                  )}

                  {status.modelStatus === 'training' && (
                    <div className="training-anim">
                      <div className="training-bars">
                        {Array.from({ length: 12 }).map((_, i) => (
                          <div key={i} className="training-bar" style={{ animationDelay: `${i * 0.1}s` }} />
                        ))}
                      </div>
                      <span className="training-label">Neural network training in progress…</span>
                    </div>
                  )}

                  <div className="card-actions">
                    {(status.modelStatus === 'none' || status.modelStatus === 'error' || status.modelStatus === 'ready') && (
                      <button
                        className={`btn-action ${status.modelStatus === 'error' ? 'btn-retry' : 'btn-retrain'}`}
                        onClick={handleRetrain}
                        disabled={!status.readyToTrain && status.sampleCount < 10}
                      >
                        {status.modelStatus === 'error' ? '↺ RETRY TRAINING' : '⚡ RETRAIN MODEL'}
                      </button>
                    )}
                    <button
                      className="btn-action btn-refresh"
                      onClick={() => fetchWalletData(activeWallet)}
                    >
                      ↻ REFRESH
                    </button>
                  </div>
                </>
              ) : null}
            </div>

            {/* ── Storage Card ── */}
            <div className="ait-card card-storage">
              <div className="card-header">
                <span className="card-icon">◬</span>
                <span className="card-title">DECENTRALIZED STORAGE</span>
                {storage && !storage.error && (
                  <StorageBadge type={storage.storageType} onChain={storage.onZeroG} />
                )}
              </div>

              {loadingStorage && !storage ? (
                <div className="card-loading"><Spinner /> <span>Loading storage data…</span></div>
              ) : storage?.error ? (
                <div className="card-error">⚠ {storage.error}</div>
              ) : storage ? (
                <>
                  <div className="info-grid">
                    <div className="info-item">
                      <span className="info-label">NETWORK</span>
                      <span className="info-value">0G Mainnet (Chain 16661)</span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">STORAGE TYPE</span>
                      <StorageBadge type={storage.storageType} onChain={storage.onZeroG} />
                    </div>
                    <div className="info-item">
                      <span className="info-label">ON-CHAIN VERIFIED</span>
                      <span className={`info-value ${storage.onZeroG ? 'val-green' : 'val-dim'}`}>
                        {storage.onZeroG ? '✓ YES' : '✗ NO'}
                      </span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">TRAINED AT</span>
                      <span className="info-value">{fmtDate(storage.trainedAt)}</span>
                    </div>
                  </div>

                  {storage.fileHash && (
                    <div className="hash-box">
                      <span className="info-label">FILE HASH (0G)</span>
                      <span className="mono hash-val">{storage.fileHash}</span>
                    </div>
                  )}

                  {storage.onZeroG && storage.explorerUrl && (
                    <div className="link-row">
                      <a className="link-chip" href={storage.explorerUrl} target="_blank" rel="noreferrer">
                        ◎ View on 0G Explorer
                      </a>
                      {storage.downloadUrl && (
                        <a className="link-chip" href={storage.downloadUrl} target="_blank" rel="noreferrer">
                          ↓ Download Model
                        </a>
                      )}
                      {storage.indexerCheckUrl && (
                        <a className="link-chip" href={storage.indexerCheckUrl} target="_blank" rel="noreferrer">
                          ⬡ Indexer Check
                        </a>
                      )}
                    </div>
                  )}

                  {storage.localNote && (
                    <div className="local-note">
                      <span className="local-note-icon">ℹ</span>
                      <span>{storage.localNote}</span>
                    </div>
                  )}

                  {/* Verify result */}
                  {verifyMsg && (
                    <div className={`verify-result ${verifyMsg.loading ? 'verify-loading' : verifyMsg.verified ? 'verify-ok' : 'verify-fail'}`}>
                      {verifyMsg.loading ? (
                        <><Spinner /> <span>Verifying on 0G indexer…</span></>
                      ) : verifyMsg.error ? (
                        <><span>✗ Error: {verifyMsg.error}</span></>
                      ) : verifyMsg.verified ? (
                        <>
                          <span>✓ Confirmed on 0G Storage</span>
                          {verifyMsg.explorerUrl && (
                            <a href={verifyMsg.explorerUrl} target="_blank" rel="noreferrer" className="link-chip">View</a>
                          )}
                        </>
                      ) : (
                        <span>✗ {verifyMsg.reason || 'Not found on 0G yet'}</span>
                      )}
                    </div>
                  )}

                  <div className="card-actions">
                    {!storage.onZeroG && storage.modelStatus !== 'none' && storage.storageType === 'local' && (
                      <button className="btn-action btn-push" onClick={handlePushTo0G}>
                        ⬡ PUSH TO 0G CHAIN
                      </button>
                    )}
                    <button className="btn-action btn-verify" onClick={handleVerify}>
                      ◎ VERIFY ON 0G
                    </button>
                  </div>
                </>
              ) : null}
            </div>

          </div>
        )}

        {/* ── Backend 0G Wallet + Health Row ── */}
        <div className="bottom-cards-grid">

          {/* Backend Wallet */}
          <div className="ait-card card-bwallet">
            <div className="card-header">
              <span className="card-icon">◈</span>
              <span className="card-title">BACKEND 0G WALLET</span>
              {backendWallet && !backendWallet.error && (
                <span className={`status-badge ${backendWallet.funded ? 'badge-ready' : 'badge-error'}`}>
                  {backendWallet.funded ? 'FUNDED' : 'UNFUNDED'}
                </span>
              )}
            </div>

            {loadingBW ? (
              <div className="card-loading"><Spinner /> <span>Loading wallet…</span></div>
            ) : backendWallet?.error ? (
              <div className="card-error">⚠ {backendWallet.error}</div>
            ) : backendWallet ? (
              <>
                <div className="info-grid">
                  <div className="info-item info-item-full">
                    <span className="info-label">WALLET ADDRESS</span>
                    <span className="info-value mono">{backendWallet.address}</span>
                  </div>
                  <div className="info-item">
                    <span className="info-label">A0GI BALANCE</span>
                    <span className={`info-value bal-value ${parseFloat(backendWallet.balanceEth) > 0 ? 'val-green' : 'val-red'}`}>
                      {backendWallet.balanceEth} A0GI
                    </span>
                  </div>
                  <div className="info-item">
                    <span className="info-label">NETWORK</span>
                    <span className="info-value">{backendWallet.network}</span>
                  </div>
                </div>

                <div className={`tip-box ${backendWallet.funded ? 'tip-ok' : 'tip-warn'}`}>
                  {backendWallet.tip}
                </div>

                {!backendWallet.funded && (
                  <a
                    className="btn-action btn-bridge"
                    href="https://bridge.0g.ai"
                    target="_blank"
                    rel="noreferrer"
                  >
                    ⬡ BRIDGE A0GI TOKENS
                  </a>
                )}
              </>
            ) : null}
          </div>

          {/* Server Health */}
          <div className="ait-card card-health">
            <div className="card-header">
              <span className="card-icon">◎</span>
              <span className="card-title">SERVER HEALTH</span>
            </div>
            {health ? (
              <>
                <div className={`health-status-big ${health.status === 'ok' ? 'hok' : 'herr'}`}>
                  <div className="health-ring">
                    <span>{health.status === 'ok' ? '✓' : '✗'}</span>
                  </div>
                  <span className="health-status-label">
                    {health.status === 'ok' ? 'ALL SYSTEMS OPERATIONAL' : 'SYSTEM ISSUE DETECTED'}
                  </span>
                </div>
                {health.db && (
                  <div className="info-grid">
                    <div className="info-item">
                      <span className="info-label">DB STATE</span>
                      <span className={`info-value ${health.db.state === 'connected' ? 'val-green' : 'val-red'}`}>
                        {health.db.state?.toUpperCase()}
                      </span>
                    </div>
                    <div className="info-item">
                      <span className="info-label">DB NAME</span>
                      <span className="info-value">{health.db.name}</span>
                    </div>
                    <div className="info-item info-item-full">
                      <span className="info-label">HOST</span>
                      <span className="info-value mono">{health.db.host}</span>
                    </div>
                    <div className="info-item info-item-full">
                      <span className="info-label">SERVER TIME</span>
                      <span className="info-value">{fmtDate(health.time)}</span>
                    </div>
                  </div>
                )}
              </>
            ) : (
              <div className="card-loading"><Spinner /> <span>Checking server…</span></div>
            )}
          </div>

        </div>

        {/* ── Global Leaderboard ── */}
        <section className="ait-card card-leaderboard">
          <div className="card-header">
            <span className="card-icon">⬡</span>
            <span className="card-title">GLOBAL AI AGENT LEADERBOARD</span>
            {allModels && !allModels.error && (
              <div className="lb-stats">
                <span className="lb-stat"><span className="lb-stat-val">{allModels.totalModels}</span> TOTAL</span>
                <span className="lb-stat onchain-stat"><span className="lb-stat-val">{allModels.onZeroG}</span> ON-CHAIN</span>
                <span className="lb-stat local-stat"><span className="lb-stat-val">{allModels.localOnly}</span> LOCAL</span>
              </div>
            )}
            <button className="btn-ghost" onClick={fetchAllModels} title="Refresh leaderboard">↻</button>
          </div>

          {loadingAll && !allModels ? (
            <div className="card-loading"><Spinner /> <span>Loading agent registry…</span></div>
          ) : allModels?.error ? (
            <div className="card-error">⚠ {allModels.error}</div>
          ) : allModels?.models?.length === 0 ? (
            <div className="lb-empty">No trained agents found. Be the first!</div>
          ) : allModels ? (
            <div className="lb-table-wrap">
              <table className="lb-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>AGENT WALLET</th>
                    <th>SAMPLES</th>
                    <th>TRAINED AT</th>
                    <th>STORAGE</th>
                    <th>0G LINK</th>
                  </tr>
                </thead>
                <tbody>
                  {(allModels.models || []).map((m, i) => (
                    <tr
                      key={m.wallet}
                      className={`lb-row ${m.wallet === activeWallet ? 'lb-row-active' : ''}`}
                      onClick={() => { setWalletInput(m.wallet); setActiveWallet(m.wallet); }}
                      style={{ cursor: 'pointer' }}
                      title="Click to inspect this agent"
                    >
                      <td className="lb-rank">
                        {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}
                      </td>
                      <td className="lb-wallet mono">
                        {fmt(m.wallet)}
                        {m.wallet === activeWallet && <span className="you-tag">YOU</span>}
                      </td>
                      <td className="lb-samples">{(m.sampleCount || 0).toLocaleString()}</td>
                      <td className="lb-date">{fmtDate(m.trainedAt)}</td>
                      <td>
                        <StorageBadge type={m.storageType} onChain={m.onZeroG} />
                      </td>
                      <td>
                        {m.explorerUrl ? (
                          <a
                            className="link-chip"
                            href={m.explorerUrl}
                            target="_blank"
                            rel="noreferrer"
                            onClick={e => e.stopPropagation()}
                          >
                            ◎ View
                          </a>
                        ) : (
                          <span className="val-dim">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        <footer className="ait-footer">
          <span>WARZONE AI · Autonomous Agent Tracker</span>
          <span>Backend: {API_BASE}</span>
          <span>0G Mainnet · Chain ID 16661</span>
        </footer>

      </div>
    </div>
  );
}
