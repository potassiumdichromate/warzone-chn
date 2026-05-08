import { useCallback, useEffect, useRef, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useWallets } from '@privy-io/react-auth';
import { useWallet } from '../../contexts/WalletContext';
import * as api from '../../api/zerog';
import './OGDashboard.css';

const STAGE_LABELS = {
  stored: '0G Storage',
  anchored: 'Chain Anchor',
  finalized: 'DA Finality',
  validated: 'TEE Compute',
};

function ts() {
  return new Date().toLocaleTimeString('en-US', { hour12: false });
}

function short(s, n = 10) {
  if (!s) return '—';
  return s.length > n * 2 + 3 ? `${s.slice(0, n)}...${s.slice(-6)}` : s;
}

function formatBytes(n) {
  if (!n) return '0 B';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

const OG_JWT_KEY = 'og_warrior_jwt';

export default function OGDashboard() {
  const navigate = useNavigate();
  const { address, isConnected, disconnect } = useWallet();
  const { wallets } = useWallets();

  const activeWallet = wallets[0];
  const walletAddress = useMemo(() => {
    return address || activeWallet?.address || '';
  }, [address, activeWallet?.address]);

  const [jwt, setJwt] = useState(() => localStorage.getItem(OG_JWT_KEY) || null);
  const [authLoading, setAuthLoading] = useState(false);
  const [logs, setLogs] = useState([]);
  const [dashData, setDashData] = useState(null);
  const [networkData, setNetworkData] = useState(null);
  const [activityData, setActivityData] = useState(null);
  const [loadResult, setLoadResult] = useState(null);
  const [loadingDash, setLoadingDash] = useState(false);
  const [notification, setNotification] = useState(null);
  const [integrityData, setIntegrityData] = useState(null);
  const [integrityLoading, setIntegrityLoading] = useState(false);

  const logEndRef = useRef(null);

  useEffect(() => {
    if (!isConnected) navigate('/');
  }, [isConnected, navigate]);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [logs]);

  useEffect(() => {
    if (!notification) return;
    const id = setTimeout(() => setNotification(null), 4000);
    return () => clearTimeout(id);
  }, [notification]);

  function log(level, msg) {
    setLogs(prev => [...prev, { time: ts(), level, msg }]);
    if (level === 'error') setNotification({ msg, type: 'error' });
    if (level === 'success') setNotification({ msg, type: 'success' });
  }

  // ── Auto-auth on mount if no JWT ───────────────────────────────────────────
  useEffect(() => {
    if (!jwt && walletAddress && activeWallet) {
      authenticate();
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress, activeWallet]);

  // ── Fetch dashboard when JWT is available ─────────────────────────────────
  useEffect(() => {
    if (jwt) fetchDashboard(jwt);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jwt]);

  const authenticate = useCallback(async () => {
    if (!walletAddress || !activeWallet) {
      log('error', 'No wallet connected. Please connect a wallet first.');
      return;
    }
    try {
      setAuthLoading(true);
      log('info', `Requesting authentication nonce for ${short(walletAddress)}`);

      const { message, nonce } = await api.getNonce(walletAddress);
      log('success', 'Nonce received. Sign the message in your wallet...');

      const provider =
        typeof activeWallet.getEthereumProvider === 'function'
          ? await activeWallet.getEthereumProvider()
          : window.ethereum;

      if (!provider?.request) throw new Error('No wallet provider available.');

      const signature = await provider.request({
        method: 'personal_sign',
        params: [message, walletAddress],
      });

      log('info', 'Signature obtained. Exchanging for session token...');
      const { token } = await api.login(walletAddress, signature, nonce);
      localStorage.setItem(OG_JWT_KEY, token);
      setJwt(token);
      log('success', 'Authentication complete. Session valid for 7 days.');
      setNotification({ msg: 'Authenticated with 0G network.', type: 'success' });
    } catch (err) {
      log('error', `Authentication failed: ${err.message}`);
    } finally {
      setAuthLoading(false);
    }
  }, [walletAddress, activeWallet]);

  const fetchDashboard = useCallback(async (token) => {
    setLoadingDash(true);
    log('info', 'Loading 0G network data...');
    try {
      const [dash, net, act] = await Promise.all([
        api.getDashboard(token),
        api.getNetworkStatus(),
        api.getActivity(token),
      ]);
      setDashData(dash);
      setNetworkData(net);
      setActivityData(act);
      log('success', 'Dashboard data loaded successfully.');
    } catch (err) {
      log('warn', `Dashboard fetch failed: ${err.message}`);
    } finally {
      setLoadingDash(false);
    }
  }, []);

  const testLoad = useCallback(async () => {
    if (!jwt) return;
    try {
      log('info', 'Fetching latest save from 0G Storage...');
      const { buffer, rootHash, saveIndex, daStatus, checksum } = await api.loadBinary(jwt);
      const size = formatBytes(buffer.byteLength);
      setLoadResult(`${size} received — Save #${saveIndex} — DA: ${daStatus} — Hash: ${short(rootHash, 12)}`);
      log('success', `Loaded Save #${saveIndex} | ${size} | DA: ${daStatus} | Checksum: ${short(checksum, 8)}`);
      setNotification({ msg: `Loaded Save #${saveIndex} from 0G Storage.`, type: 'success' });
    } catch (err) {
      log('error', `Load failed: ${err.message}`);
    }
  }, [jwt]);

  const runIntegrityCheck = useCallback(async () => {
    if (!walletAddress) return;
    setIntegrityLoading(true);
    try {
      log('info', 'Running integrity check across all verification layers...');
      const d = await api.verify(walletAddress);
      setIntegrityData(d);
      log(
        d.allPassed ? 'success' : 'warn',
        d.allPassed ? 'All integrity layers passed.' : 'Some layers failed — see details below.'
      );
    } catch (err) {
      log('error', `Integrity check failed: ${err.message}`);
    } finally {
      setIntegrityLoading(false);
    }
  }, [walletAddress]);

  const handleDisconnect = useCallback(async () => {
    localStorage.removeItem(OG_JWT_KEY);
    ['walletConnected', 'walletAddress', 'token'].forEach(k => localStorage.removeItem(k));
    try { await disconnect(); } catch {}
    navigate('/');
  }, [disconnect, navigate]);

  if (!isConnected) return null;

  return (
    <div className="og-wrapper">
      {/* Toast notification */}
      {notification && (
        <div className={`og-toast og-toast-${notification.type}`}>{notification.msg}</div>
      )}

      {/* Header */}
      <header className="og-header">
        <div className="og-header-left">
          <div className="og-brand-icon">W</div>
          <div>
            <div className="og-brand-text">WARZONE WARRIORS</div>
            <div className="og-header-sub">0G Network Dashboard</div>
          </div>
        </div>
        <div className="og-header-right">
          {walletAddress && (
            <span className="og-wallet-chip">{short(walletAddress, 8)}</span>
          )}
          <span className={`og-status-pill ${jwt ? 'og-pill-ok' : authLoading ? 'og-pill-auth' : 'og-pill-warn'}`}>
            {authLoading ? 'Signing...' : jwt ? 'Authenticated' : 'No Session'}
          </span>
          <button className="og-btn-back" onClick={() => navigate('/dashboard')}>
            ← Back
          </button>
          <button className="og-btn-logout" onClick={handleDisconnect}>
            Logout
          </button>
        </div>
      </header>

      {/* Auth banner when not authenticated */}
      {!jwt && !authLoading && (
        <div className="og-auth-banner">
          <div className="og-auth-banner-text">
            <h3>0G Network Authentication Required</h3>
            <p>Sign a message with your wallet to authenticate. This generates a 7-day session token for the 0G network.</p>
          </div>
          <button
            className="og-btn-auth"
            onClick={authenticate}
            disabled={authLoading || !walletAddress}
          >
            {authLoading ? 'Signing...' : 'Authenticate with Wallet'}
          </button>
        </div>
      )}
      {!jwt && authLoading && (
        <div className="og-auth-banner">
          <div className="og-auth-banner-text">
            <h3>Check your wallet</h3>
            <p>A signature request has been sent to your wallet. Please approve it to continue.</p>
          </div>
        </div>
      )}

      {/* Body */}
      <div className="og-body">

        {/* LEFT COLUMN */}
        <div className="og-left">

          {/* Auth Details */}
          <section className="og-card">
            <h2 className="og-card-title">Session Status</h2>
            <p className="og-card-sub">
              Your wallet session with the 0G network. Re-authenticate if the token expires.
            </p>
            <div className="og-auth-fields">
              <div className="og-field-row">
                <span className="og-field-label">Wallet</span>
                <span className="og-mono">{walletAddress || '—'}</span>
              </div>
              <div className="og-field-row">
                <span className="og-field-label">Session Status</span>
                <span className={jwt ? 'og-text-ok' : 'og-text-warn'}>
                  {jwt ? 'Active — expires in 7 days' : 'Not authenticated'}
                </span>
              </div>
            </div>
            {jwt && (
              <button className="og-btn-secondary" onClick={authenticate} disabled={authLoading}>
                {authLoading ? 'Signing...' : 'Re-authenticate'}
              </button>
            )}
          </section>

          {/* Load Test */}
          <section className="og-card">
            <h2 className="og-card-title">Load Latest Save</h2>
            <p className="og-card-sub">
              Fetch and verify your latest game save from 0G decentralized storage.
            </p>
            <button className="og-btn-primary" onClick={testLoad} disabled={!jwt}>
              Fetch Latest Save
            </button>
            {!jwt && (
              <p style={{ marginTop: 8, fontSize: 11, color: '#6b7280' }}>Authenticate first to enable.</p>
            )}
            {loadResult && (
              <div className="og-load-result">{loadResult}</div>
            )}
          </section>

          {/* Metadata Inspector */}
          <section className="og-card">
            <div className="og-card-title-row">
              <h2 className="og-card-title">Save Integrity Check</h2>
            </div>
            <p className="og-card-sub">
              Verify your save across all layers: database record, DA finalization, checksum, and TEE compute.
            </p>
            <button
              className="og-btn-secondary"
              onClick={runIntegrityCheck}
              disabled={!walletAddress || integrityLoading}
            >
              {integrityLoading ? 'Checking...' : 'Run Integrity Check'}
            </button>
            {integrityData && (
              <div style={{ marginTop: 14 }}>
                <div className="og-divider" />
                <div className="og-integrity-row">
                  <span>Save Index</span>
                  <span className="og-mono">#{integrityData.saveIndex}</span>
                </div>
                {Object.entries(integrityData.layers || {}).map(([key, passed]) => (
                  <div className="og-integrity-row" key={key}>
                    <span>{key.replace(/([A-Z])/g, ' $1').trim()}</span>
                    <span className={passed ? 'og-text-ok' : 'og-text-err'}>
                      {passed ? '✓ Passed' : '✗ Failed'}
                    </span>
                  </div>
                ))}
                <div className="og-integrity-row" style={{ borderBottom: 'none', marginTop: 4 }}>
                  <span style={{ fontWeight: 700 }}>Overall</span>
                  <span className={integrityData.allPassed ? 'og-text-ok' : 'og-text-warn'}>
                    {integrityData.allPassed ? '✓ All layers passed' : '⚠ Some layers pending'}
                  </span>
                </div>
              </div>
            )}
          </section>

          {/* Log Output */}
          <section className="og-card">
            <div className="og-log-header">
              <h2 className="og-card-title">Activity Log</h2>
              <button className="og-btn-ghost" onClick={() => setLogs([])}>Clear</button>
            </div>
            <div className="og-log-panel">
              {logs.length === 0 && <div className="og-log-empty">No log entries yet.</div>}
              {logs.map((e, i) => (
                <div key={i} className={`og-log-entry og-log-${e.level}`}>
                  <span className="og-log-time">[{e.time}]</span>
                  <span className="og-log-level">[{e.level.toUpperCase()}]</span>
                  <span className="og-log-msg">{e.msg}</span>
                </div>
              ))}
              <div ref={logEndRef} />
            </div>
          </section>

        </div>

        {/* RIGHT COLUMN */}
        <div className="og-right">

          {/* Network Status */}
          <section className="og-card">
            <div className="og-card-title-row">
              <h2 className="og-card-title">Network Status</h2>
              <button
                className="og-btn-ghost"
                onClick={() => api.getNetworkStatus().then(setNetworkData).catch(() => {})}
              >
                Refresh
              </button>
            </div>
            {networkData ? (
              <div>
                <div className="og-net-overall">
                  Overall:{' '}
                  <span className={
                    networkData.overall === 'healthy' ? 'og-text-ok' :
                    networkData.overall === 'minor issues' ? 'og-text-warn' : 'og-text-err'
                  }>
                    {networkData.overall}
                  </span>
                </div>
                <table className="og-net-table">
                  <tbody>
                    {Object.entries(networkData.services || {}).map(([key, svc]) => (
                      <tr key={key}>
                        <td className="og-net-name">{svc.label || key}</td>
                        <td>
                          <span className={`og-net-badge ${
                            svc.status === 'online'      ? 'og-ns-ok'   :
                            svc.status === 'configured'  ? 'og-ns-cfg'  :
                            svc.status === 'connecting'  ? 'og-ns-conn' : 'og-ns-err'
                          }`}>
                            {svc.status}
                          </span>
                        </td>
                        <td className="og-net-latency">
                          {svc.latencyMs ? `${svc.latencyMs}ms` : ''}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="og-empty-state">
                <strong>Awaiting Authentication</strong>
                Network status loads after you authenticate with your wallet.
              </div>
            )}
          </section>

          {/* Trust Score */}
          {dashData && (
            <section className="og-card">
              <h2 className="og-card-title">Trust Score</h2>
              <div className="og-trust-row">
                <span className="og-trust-num">{dashData.trustScore?.score ?? '—'}</span>
                <span className={`og-trust-badge og-trust-${(dashData.trustScore?.label || '').toLowerCase()}`}>
                  {dashData.trustScore?.label || '—'}
                </span>
              </div>
              <p className="og-card-sub" style={{ marginTop: 4 }}>
                {dashData.trustScore?.description}
              </p>
              <div className="og-stats-grid">
                <div className="og-stat-item">
                  <div className="og-stat-value">{dashData.summary?.totalSaves ?? 0}</div>
                  <div className="og-stat-label">Total Saves</div>
                </div>
                <div className="og-stat-item">
                  <div className="og-stat-value">{dashData.summary?.finalizedSaves ?? 0}</div>
                  <div className="og-stat-label">DA Finalized</div>
                </div>
                <div className="og-stat-item">
                  <div className="og-stat-value">{dashData.summary?.anchoredSaves ?? 0}</div>
                  <div className="og-stat-label">Anchored</div>
                </div>
                <div className="og-stat-item">
                  <div className="og-stat-value">{dashData.summary?.totalDataStored ?? '0 B'}</div>
                  <div className="og-stat-label">Data Stored</div>
                </div>
              </div>

              {dashData.latestSave && (
                <div>
                  <div className="og-divider" />
                  <div className="og-save-header">
                    Latest Save — Index #{dashData.latestSave.saveIndex}
                  </div>
                  <div className="og-result-row">
                    <span>Root Hash</span>
                    <span>{short(dashData.latestSave.rootHash, 12)}</span>
                  </div>
                  <div className="og-result-row">
                    <span>Coins</span>
                    <span>{dashData.latestSave.coinSnapshot}</span>
                  </div>
                  <div className="og-result-row">
                    <span>Size</span>
                    <span>{dashData.latestSave.fileSize}</span>
                  </div>
                  <div className="og-pipeline-mini">
                    {Object.entries(dashData.latestSave.pipeline || {}).map(([k, v]) => (
                      <div key={k} className={`og-mini-stage ${v.done ? 'og-mini-done' : 'og-mini-pending'}`}>
                        <div className="og-mini-dot" />
                        <span>{STAGE_LABELS[k] || k}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {loadingDash && (
                <p style={{ fontSize: 11, color: '#6b7280', marginTop: 8 }}>Refreshing...</p>
              )}
              <button
                className="og-btn-secondary"
                style={{ marginTop: 12 }}
                onClick={() => jwt && fetchDashboard(jwt)}
                disabled={!jwt || loadingDash}
              >
                Refresh Stats
              </button>
            </section>
          )}

          {/* Activity Feed */}
          {activityData?.events?.length > 0 && (
            <section className="og-card">
              <h2 className="og-card-title">Activity Feed</h2>
              <div className="og-activity-list">
                {activityData.events.slice(0, 10).map(ev => (
                  <div key={ev.id} className="og-activity-item">
                    <div className="og-activity-top">
                      <span className={`og-act-type og-act-${ev.status}`}>{ev.type}</span>
                      <span className="og-activity-time">
                        {new Date(ev.timestamp).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="og-activity-title">{ev.title}</div>
                    {ev.explorerUrl && (
                      <a
                        href={ev.explorerUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="og-act-link"
                      >
                        View on explorer →
                      </a>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Empty right column when no data yet */}
          {!dashData && !networkData && jwt && (
            <div className="og-empty-state" style={{ padding: '40px 0' }}>
              <strong>Loading 0G Data</strong>
              Fetching your network stats and save history...
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
