const BASE = "https://zerog-zerodash.onrender.com";

async function req(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, options);
  if (!res.ok) {
    let err = {};
    try { err = await res.json(); } catch {}
    throw new Error(err?.detail || err?.error || err?.message || `HTTP ${res.status}`);
  }
  return res.json();
}

export function getNonce(wallet) {
  return req(`/auth/nonce?wallet=${wallet}`);
}

export function login(wallet, signature, nonce) {
  return req("/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wallet, signature, nonce }),
  });
}

export async function loadBinary(jwt) {
  const res = await fetch(`${BASE}/player/load/binary`, {
    headers: { Authorization: `Bearer ${jwt}` },
  });
  if (!res.ok) {
    let err = {};
    try { err = await res.json(); } catch {}
    throw new Error(err?.error || `HTTP ${res.status}`);
  }
  const rootHash  = res.headers.get("X-Root-Hash") || "";
  const saveIndex = res.headers.get("X-Save-Index") || "";
  const daStatus  = res.headers.get("X-Da-Status") || "";
  const checksum  = res.headers.get("X-Checksum-Sha256") || "";
  const buffer    = await res.arrayBuffer();
  return { buffer, rootHash, saveIndex, daStatus, checksum };
}

export function getMetadata(wallet) {
  return req(`/player/save/metadata?wallet=${wallet}`);
}

export function verify(wallet) {
  return req(`/player/verify?wallet=${wallet}`);
}

export function getDashboard(jwt) {
  return req("/0g/dashboard", { headers: { Authorization: `Bearer ${jwt}` } });
}

export function getActivity(jwt, page = 1) {
  return req(`/0g/activity?page=${page}&limit=20`, { headers: { Authorization: `Bearer ${jwt}` } });
}

export function getNetworkStatus() {
  return req("/0g/network");
}
