// Pinned libraries, VENDORED same-origin under vendor/ (threat memo #1 —
// no CDN at runtime; see VENDORED.md for source URLs + SHA-256 of each file):
//   @noble/ed25519 2.3.0, @noble/hashes 1.8.0, ethers 6.13.4 (UMD, loaded
//   by index.html from vendor/ethers.umd.min.js before this module).
import * as ed from "./vendor/noble-ed25519.esm.js";
import { sha256 } from "./vendor/noble-sha256.esm.js";
import { sha512 } from "./vendor/noble-sha512.esm.js";
import { scrypt } from "./vendor/noble-scrypt.esm.js";
ed.etc.sha512Sync = (...m) => sha512(ed.etc.concatBytes(...m));

const CFG = window.CM_CONFIG || {};
const LOG_URL = (CFG.logServiceUrl || "").replace(/\/$/, "");
// R1-F4: read failover. Reads try the primary log service first, then each
// configured read mirror (the GitHub cm-data copy) — the source actually
// used is shown in the log status. WRITES stay primary-only: a mirror is a
// read role, never a write target.
const LOG_MIRRORS = Array.isArray(CFG.logMirrorUrls) ? CFG.logMirrorUrls.filter(u => typeof u === "string" && u) : [];
let logSource = null; // {kind: "primary"|"mirror", url} of the copy being read
const $ = id => document.getElementById(id);
const log = m => { $("log").textContent += m + "\n"; $("log").scrollTop = 1e9; const n = $("notice"); if (n) { n.textContent = m; n.className = "notice" + (m.startsWith("ERROR") ? " err" : ""); } };
const setStatus = (m, err) => { const s = $("status"); s.textContent = m; s.className = "status" + (err ? " err" : ""); };
const hex = b => [...b].map(x => x.toString(16).padStart(2, "0")).join("");
const unhex = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
const sha256hex = data => hex(sha256(typeof data === "string" ? new TextEncoder().encode(data) : data));

// Canonicalization — THE definition, shared with cm-logd and verify-log.mjs:
// JSON.stringify with object keys sorted recursively (arrays keep order).
function canonical(v) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canonical(v[k])).join(",") + "}";
}
const GENESIS_PREV = sha256hex("cm-log-genesis");

// ---------- identity: key derived from username+password, browser only ----------
// v2 (current, threat memo #2): seed = scrypt(password_utf8,
//   salt = sha256("cm-account-v2:" + username.toLowerCase()),
//   N=131072 (2^17), r=8, p=1, dkLen=32); keypair = Ed25519 from seed.
// v1 (legacy, pre-change test accounts only): salt "cm-account-v1:", N=32768.
// Login tries v2 first and falls back to v1; the UI log says which matched.
// The password and private key NEVER leave the browser; the key lives in
// memory only, exactly like the counter keys below.
let session = null; // {username, pubkey (hex), seed (Uint8Array), keyVersion}
function deriveV(username, password, version) {
  const salt = sha256(new TextEncoder().encode(`cm-account-${version}:` + username.toLowerCase()));
  const seed = scrypt(new TextEncoder().encode(password), salt,
    version === "v2" ? { N: 131072, r: 8, p: 1, dkLen: 32 } : { N: 32768, r: 8, p: 1, dkLen: 32 });
  return { username, seed, pubkey: hex(ed.getPublicKey(seed)), keyVersion: version };
}
function derive(username, password) { return deriveV(username, password, "v2"); }

// ---------- creation-time password gate (threat memo #2) ----------
// Minimum 12 chars + entropy heuristic (character classes, repeats,
// sequences) + the vendored top-10,000 common-password blocklist.
let commonPasswords = null; // Set<string> once loaded; null = not loaded / load failed
let blocklistFailed = false; // R1-F7: the gate must fail CLOSED, never open
async function loadCommonPasswords() {
  if (commonPasswords) return commonPasswords;
  try {
    // Single-file bundle (WS8): the blocklist travels embedded in the page
    // as a text block, since there is no vendor/ directory beside it.
    const embedded = document.getElementById("cm-blocklist");
    const txt = embedded ? embedded.textContent : await (async () => {
      const r = await fetch("vendor/common-passwords-10k.txt");
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text();
    })();
    commonPasswords = new Set(txt.split(/\r?\n/).map(x => x.trim().toLowerCase()).filter(Boolean));
    if (!commonPasswords.size) throw new Error("empty blocklist");
  } catch { blocklistFailed = true; } // R1-F7: no silent empty-set fallback
  return commonPasswords;
}
async function passwordGate(password) {
  if (password.length < 12) return "Password must be at least 12 characters — use a passphrase of several words.";
  const lower = password.toLowerCase();
  const blocklist = await loadCommonPasswords();
  if (!blocklist) return "Couldn't load the password blocklist — account creation is paused rather than run without it. Check your connection and try again.";
  if (blocklist.has(lower)) return "That password is on the list of the 10,000 most common passwords — it would be guessed. Pick another.";
  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(r => r.test(password)).length;
  let score = classes; // 1..4
  if (password.length >= 16) score += 1;
  if (password.length >= 20) score += 1;
  if (/(.)\1{3,}/.test(password)) score -= 2; // 4+ repeats of one char
  let seq = false; // ascending/descending runs of 4+ (abcde, 54321…)
  for (let i = 0; i + 3 < lower.length; i++) {
    const d = [1, 2, 3].map(k => lower.charCodeAt(i + k) - lower.charCodeAt(i + k - 1));
    if (d.every(x => x === 1) || d.every(x => x === -1)) { seq = true; break; }
  }
  if (seq) score -= 2;
  if (new Set(lower).size <= 4) score -= 2; // tiny alphabet
  if (score < 2) return "That password is too guessable (too few character types, repeats, or sequences). Use a longer passphrase mixing words, digits and symbols.";
  return null;
}
function requireSession() { if (!session) throw new Error("Log in first"); return session; }

// ---------- signed record log (served by an untrusted mirror) ----------
let records = [];
let headHash = GENESIS_PREV;
async function fetchLogText() {
  // Primary first (freshest — it is the write endpoint), then read mirrors.
  const attempts = [{ kind: "primary", url: LOG_URL + "/log" }, ...LOG_MIRRORS.map(u => ({ kind: "mirror", url: u }))];
  let lastErr = null;
  for (const a of attempts) {
    try {
      const r = await fetch(a.url);
      if (!r.ok) throw new Error("HTTP " + r.status);
      const txt = await r.text();
      logSource = a;
      return txt;
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("no log source configured");
}
async function loadLog() {
  const el = $("logStatus");
  try {
    const txt = await fetchLogText();
    records = txt.trim() ? txt.trim().split("\n").map(l => JSON.parse(l)) : [];
    // Verify the whole chain client-side: never trust the mirror's word.
    let prev = GENESIS_PREV, bad = 0;
    for (const [i, r] of records.entries()) {
      const core = { seq: r.seq, prevHash: r.prevHash, ts: r.ts, type: r.type, actor: r.actor, pubkey: r.pubkey, payload: r.payload };
      const h = sha256hex(canonical(core));
      if (r.seq !== i || r.prevHash !== prev || r.hash !== h || !ed.verify(unhex(r.sig), unhex(h), unhex(r.pubkey))) bad++;
      prev = r.hash;
    }
    headHash = prev;
    const srcNote = logSource && logSource.kind === "mirror"
      ? ` · source: read mirror ${logSource.url} (primary unreachable — reads fail over, writes stay on the primary)`
      : " · source: primary log service";
    el.textContent = bad
      ? `MISMATCH — Record log: ${records.length} records — ${bad} FAILED verification. Do not trust this copy; try another mirror.${srcNote}`
      : `VERIFIED — Record log: ${records.length} records · chain + signatures verified in this browser · head ${headHash.slice(0, 16)}…${srcNote}`;
    el.className = "status" + (bad ? " err" : "");
    el.dataset.verdict = bad ? "MISMATCH" : "VERIFIED";
    $("footHead").textContent = headHash;
    // R1-F4: when a read mirror served this copy (or the primary /head
    // failed), the proof block shows the locally verified head, not a
    // stale UNREACHABLE from the primary-only probe.
    const pr = $("proofRecords"), ph = $("proofHead");
    if (pr && ph && (logSource.kind === "mirror" || ph.textContent === "UNREACHABLE" || ph.textContent === "—")) {
      pr.textContent = records.length;
      ph.textContent = headHash.slice(0, 16) + "…";
    }
    $("footAnchor").textContent = CFG.anchorContract ? ` · anchor contract ${CFG.anchorContract}` : " · anchor contract: not yet deployed (deploy step)";
  } catch (e) {
    el.textContent = "UNREACHABLE — Record log: every configured source failed (" + e.message + "). Listings/bids are unavailable, but any other mirror can serve the same log.";
    el.className = "status err";
    el.dataset.verdict = "UNREACHABLE";
    records = [];
  }
  renderMarket();
  checkAnchor();
}
async function appendRecord(type, payload) {
  const s = requireSession();
  const attempt = async () => {
    const core = { seq: records.length, prevHash: headHash, ts: Date.now(), type, actor: s.username, pubkey: s.pubkey, payload };
    const hash = sha256hex(canonical(core));
    const rec = { ...core, hash, sig: hex(ed.sign(unhex(hash), s.seed)) };
    const r = await fetch(LOG_URL + "/append", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(rec) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || "append rejected");
    records.push(rec); headHash = hash;
    log(`record appended · ${type} · seq ${rec.seq} · ${hash.slice(0, 16)}…`);
    renderMarket();
    return rec;
  };
  try {
    return await attempt();
  } catch (e) {
    // Stale-head conflict (fix pass 2026-12-11): another account appended
    // first, so our seq/prevHash no longer match the mirror's head. Refetch
    // the log, rebuild local state, and retry the append ONCE. Any other
    // rejection reason — and a second conflict — fails visibly as before.
    if (!/bad seq|prevHash does not match/i.test(e.message || "")) throw e;
    log("The log moved — refreshed and resent.");
    await loadLog();
    return await attempt();
  }
}
const listingById = id => records.find(r => r.payload?.listingId === id && r.type.startsWith("listing_"));
const bidsFor = id => records.filter(r => r.type === "bid" && r.payload.listingId === id);
function effectiveClose(listing, bids) {
  let close = Number(listing.payload.endsAt);
  for (const b of [...bids].sort((a, b) => a.ts - b.ts))
    if (b.ts > close - 120000 && b.ts <= close) close = b.ts + 120000;
  return close;
}
function auctionState(listing) {
  const bids = bidsFor(listing.payload.listingId);
  const high = bids.reduce((m, b) => Math.max(m, Number(b.payload.amountUsd)), 0);
  const winner = bids.length ? bids.reduce((a, b) => (Number(b.payload.amountUsd) > Number(a.payload.amountUsd) ? b : a)) : null;
  const close = effectiveClose(listing, bids);
  return { bids, high, winner, close, closed: Date.now() > close };
}
const settleRecs = id => records.filter(r => (r.type === "settle_choice" || r.type === "settle_confirm") && r.payload.listingId === id);
// Contact field (James's ruling on R2-F3, 2026-12-13): a party to a sale may
// publish their own contact for that sale as a signed sale_contact record.
// Rendering is party-gated in selectListing — the same gate as the F6
// settlement controls; the record itself carries the log's signature/chain
// integrity, so a forged or tampered contact fails verification like any
// other record.
const contactRecs = id => records.filter(r => r.type === "sale_contact" && r.payload.listingId === id);
function counterparty(listing) {
  // Who owes whom a settlement: auction winner / fixed-download buyer vs seller.
  if (listing.type === "listing_auction") {
    const st = auctionState(listing);
    return st.closed && st.winner ? st.winner.actor : null;
  }
  const choice = settleRecs(listing.payload.listingId).find(r => r.type === "settle_choice" && r.actor !== listing.actor);
  return choice ? choice.actor : null;
}

// ---------- account UI ----------
$("btnCreateAccount").onclick = async () => {
  try {
    const u = $("aUser").value.trim(), p = $("aPass").value;
    if (!/^[A-Za-z0-9_-]{3,24}$/.test(u)) throw new Error("Username must be 3–24 chars [a-z0-9_-]");
    if (!p) throw new Error("Password required");
    const gateErr = await passwordGate(p);
    if (gateErr) throw new Error(gateErr);
    session = derive(u, p);
    await appendRecord("account", { username: u, pubkey: session.pubkey, createdAt: Date.now() });
    showSession();
    log(`account created · ${u} · pubkey ${session.pubkey.slice(0, 16)}…`);
  } catch (e) { session = null; log("ERROR create account: " + e.message); }
};
$("btnLogin").onclick = async () => {
  try {
    const u = $("aUser").value.trim(), p = $("aPass").value;
    if (!u || !p) throw new Error("Username and password required");
    await loadLog();
    const acct = records.find(r => r.type === "account" && r.payload.username.toLowerCase() === u.toLowerCase());
    if (!acct) throw new Error("No account record for that username in this log");
    session = deriveV(u, p, "v2");
    if (acct.pubkey !== session.pubkey) {
      const legacy = deriveV(u, p, "v1");
      if (acct.pubkey === legacy.pubkey) { session = legacy; log("password matched your account (older test account)"); }
      else { session = null; throw new Error("Password does not match that account's key"); }
    } else {
      log("password matched your account");
    }
    session.username = acct.payload.username; // display as originally typed
    showSession();
    log(`logged in · ${session.username}`);
  } catch (e) { log("ERROR login: " + e.message); }
};
$("btnLogout").onclick = () => { session = null; $("loggedIn").classList.add("hidden"); $("loggedOut").classList.remove("hidden"); log("logged out · key forgotten"); };
function showSession() {
  $("loggedOut").classList.add("hidden"); $("loggedIn").classList.remove("hidden");
  $("meName").textContent = session.username; $("mePub").textContent = "pubkey " + session.pubkey;
  renderMarket();
}

// ---------- create listing ----------
let downloadBytes = null; // {bytes, sha256, sizeBytes} held in memory until published
let listingPhoto = null; // {sha256} of the optional listing photo, hashed in-browser
$("lType").onchange = () => {
  const t = $("lType").value;
  $("lDurationWrap").classList.toggle("hidden", t !== "listing_auction");
  $("lFileWrap").classList.toggle("hidden", t !== "listing_download");
  $("lPhotoWrap").classList.toggle("hidden", t === "listing_download");
  $("lPriceLabel").textContent = t === "listing_auction" ? "Starting price (USD)" : "Price (USD)";
};
$("lPhoto").addEventListener("change", async ev => {
  const f = ev.target.files[0]; if (!f) { listingPhoto = null; $("lPhotoHash").textContent = ""; return; }
  const bytes = new Uint8Array(await f.arrayBuffer());
  listingPhoto = { sha256: sha256hex(bytes) };
  $("lPhotoHash").textContent = `photo sha256 ${listingPhoto.sha256} · ${bytes.length} bytes`;
});
$("lFile").addEventListener("change", async ev => {
  const f = ev.target.files[0]; if (!f) return;
  const bytes = new Uint8Array(await f.arrayBuffer());
  downloadBytes = { bytes, sha256: sha256hex(bytes), sizeBytes: bytes.length, name: f.name };
  $("lFileHash").textContent = `sha256 ${downloadBytes.sha256} · ${bytes.length} bytes`;
});
$("btnCreateListing").onclick = async () => {
  try {
    requireSession();
    const type = $("lType").value;
    const title = $("lTitle").value.trim(); if (!title) throw new Error("Title required");
    const price = Number($("lPrice").value);
    if (!Number.isFinite(price) || price <= 0) throw new Error("Price must be positive USD");
    const listingId = "lst_" + sha256hex(canonical({ actor: session.username, title, ts: Date.now() })).slice(0, 16);
    const payload = { listingId, title, description: $("lDesc").value.trim() };
    if (type === "listing_fixed") payload.priceUsd = price;
    if (type === "listing_auction") {
      payload.startPriceUsd = price;
      payload.endsAt = Date.now() + Number($("lDuration").value) * 3600000;
    }
    if (type === "listing_download") {
      if (!downloadBytes) throw new Error("Pick the file first so its hash can be registered");
      Object.assign(payload, { priceUsd: price, sha256: downloadBytes.sha256, sizeBytes: downloadBytes.sizeBytes, fileName: downloadBytes.name, locations: [LOG_URL] });
    }
    if (type !== "listing_download" && listingPhoto) {
      // WS9 real-photo registration: hash in the signed payload; the card
      // displays the photo only from a location whose bytes verify.
      payload.photoSha256 = listingPhoto.sha256;
      const photoUrl = $("lPhotoUrl").value.trim();
      if (photoUrl) payload.photoLocations = [photoUrl];
    }
    const rec = await appendRecord(type, payload);
    if (type !== "listing_download" && listingPhoto && !payload.photoLocations)
      log("photo hash registered without a location URL — this listing's card cannot display the photo (the hash still proves it)");
    if (type === "listing_download") {
      // Upload bytes to the mirror, signed by the seller over the file hash.
      const sig = hex(ed.sign(unhex(downloadBytes.sha256), session.seed));
      const r = await fetch(LOG_URL + "/file", { method: "POST", headers: { "x-listing-id": listingId, "x-sig": sig }, body: downloadBytes.bytes });
      const j = await r.json();
      if (!j.ok) throw new Error("file upload rejected: " + j.error);
      log(`download bytes stored by hash · ${downloadBytes.sha256.slice(0, 16)}…`);
    }
    log(`listing published · ${listingId} · seq ${rec.seq}`);
    selectListing(listingId);
  } catch (e) { log("ERROR create listing: " + e.message); }
};

// ---------- market rendering: uniform cards in named groups ----------
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const money = n => "$" + Number(n).toFixed(2);
function fmtCountdown(ms) {
  if (ms <= 0) return "CLOSED";
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}
function cardHtml(r) {
  const p = r.payload;
  let price = "", led = "";
  if (r.type === "listing_fixed") price = money(p.priceUsd);
  if (r.type === "listing_download") price = money(p.priceUsd) + " · download";
  if (r.type === "listing_auction") {
    const st = auctionState(r);
    price = st.bids.length ? `high bid ${money(st.high)}` : `starts ${money(p.startPriceUsd)}`;
    led = `<div class="led">${st.bids.length ? money(st.high) : money(p.startPriceUsd)} · <span class="cd" data-close="${st.close}">${fmtCountdown(st.close - Date.now())}</span></div>`;
  }
  // Photo-first ONLY with a real listing photo: the slot renders when the
  // signed listing carries a photo hash + location, and hydratePhotos()
  // shows the image only after the fetched bytes hash to the registered
  // hash. Never a stock or generated stand-in.
  const photo = (p.photoSha256 && Array.isArray(p.photoLocations) && p.photoLocations.length)
    ? `<div class="photo" data-photo="${p.listingId}"><span class="ph-note">photo — verifying against its registered hash…</span></div>` : "";
  return `<div class="lcard" data-listing="${p.listingId}">${photo}<div class="t">${esc(p.title)}</div>
    <div class="p">${price}</div>${led}<div class="m">seller ${esc(r.actor)} · ${esc(p.description || "")}</div><div class="act">View details →</div></div>`;
}
const photoCache = new Map(); // listingId -> objectURL | "bad"
async function hydratePhotos(scope) {
  for (const node of (scope || document).querySelectorAll("[data-photo]")) {
    const r = listingById(node.dataset.photo);
    if (!r || !r.payload.photoSha256 || !r.payload.photoLocations?.length) { node.remove(); continue; }
    const id = r.payload.listingId;
    if (photoCache.get(id) === "bad") { node.remove(); continue; }
    if (photoCache.has(id)) { node.innerHTML = `<img alt="" src="${photoCache.get(id)}">`; continue; }
    try {
      const resp = await fetch(r.payload.photoLocations[0]);
      if (!resp.ok) throw new Error("HTTP " + resp.status);
      const bytes = new Uint8Array(await resp.arrayBuffer());
      if (sha256hex(bytes) !== r.payload.photoSha256) throw new Error("photo hash mismatch");
      const url = URL.createObjectURL(new Blob([bytes]));
      photoCache.set(id, url);
      node.innerHTML = `<img alt="" src="${url}">`;
    } catch { photoCache.set(id, "bad"); node.remove(); }
  }
}
// WS9 browse state: chip filter (All · Fixed price · Auctions · Downloads
// first; goods categories would join here when listing data carries them)
// + the search field atop the listings home.
const browse = { type: "all", q: "" };
function renderMarket() {
  const pl = $("proofListings");
  if (pl) pl.textContent = records.filter(r => r.type.startsWith("listing_")).length;
  const groups = { listing_fixed: [$("grpFixed"), $("cardFixed")], listing_auction: [$("grpAuction"), $("cardAuction")], listing_download: [$("grpDownload"), $("cardDownload")] };
  const q = browse.q.trim().toLowerCase();
  for (const [t, [el, card]] of Object.entries(groups)) {
    let items = records.filter(r => r.type === t);
    if (q) items = items.filter(r => (r.payload.title + " " + (r.payload.description || "") + " " + r.actor).toLowerCase().includes(q));
    const hidden = (browse.type !== "all" && browse.type !== t) || ((browse.type !== "all" || q) && items.length === 0);
    if (card) card.classList.toggle("hidden", hidden);
    el.innerHTML = items.length ? items.map(cardHtml).join("") : '<div class="sub">None yet.</div>';
  }
  const anyItems = Object.values(groups).some(([el]) => el.querySelector(".lcard"));
  const be = $("browseEmpty"); if (be) be.classList.toggle("hidden", !(browse.q.trim() || browse.type !== "all") || anyItems);
  document.querySelectorAll("[data-listing]").forEach(c => c.onclick = () => selectListing(c.dataset.listing));
  hydratePhotos();
  renderMine();
}
$("q").addEventListener("input", () => { browse.q = $("q").value; renderMarket(); });
$("chips").addEventListener("click", ev => {
  const b = ev.target.closest("[data-filter]"); if (!b) return;
  browse.type = b.dataset.filter;
  document.querySelectorAll("#chips .chip").forEach(c => c.setAttribute("aria-pressed", String(c === b)));
  renderMarket();
});
document.querySelectorAll("[data-nav='mine']").forEach(a => a.addEventListener("click", ev => {
  if (!session) { ev.preventDefault(); $("accountCard").scrollIntoView({ behavior: "smooth" }); log("Log in to see your listings, bids, wins and downloads."); }
}));
setInterval(() => document.querySelectorAll("[data-close]").forEach(el => el.textContent = fmtCountdown(Number(el.dataset.close) - Date.now())), 1000);

function renderMine() {
  if (!session) return;
  const mine = sel => records.filter(sel);
  const TYPE_LABEL = { listing_fixed: "Fixed price", listing_auction: "Auction", listing_download: "Download", bid: "Bid" };
  const line = r => { const t = r.payload.title || listingById(r.payload.listingId)?.payload?.title || r.payload.listingId || ""; const amt = r.type === "bid" ? money(r.payload.amountUsd) : r.payload.priceUsd ? money(r.payload.priceUsd) : r.payload.startPriceUsd ? "from " + money(r.payload.startPriceUsd) : ""; return `<div class="listing"><b>${esc(t)}</b> <span class="mono">${TYPE_LABEL[r.type] || r.type}${amt ? " · " + amt : ""}</span></div>`; };
  const wins = records.filter(r => {
    if (r.type !== "listing_auction") return false;
    const st = auctionState(r);
    return st.closed && st.winner && st.winner.actor === session.username;
  });
  const grants = records.filter(r => r.type === "download_grant" && r.payload.buyer === session.username);
  const fill = (id, items, empty) => { const el = document.querySelector(`#${id} .mine`); if (el) el.innerHTML = items.length ? items.map(line).join("") : `<div class="sub">${empty}</div>`; };
  fill("myListings", mine(r => r.type.startsWith("listing_") && r.actor === session.username), "No listings yet.");
  fill("myBids", mine(r => r.type === "bid" && r.actor === session.username), "No bids yet.");
  fill("myWins", wins, "No wins yet.");
  fill("myDownloads", grants.map(g => listingById(g.payload.listingId)).filter(Boolean), "No downloads yet — win or buy a download listing, then the seller grants it.");
}

// ---------- listing detail: bids, buy, settlement, downloads ----------
let selected = null;
function selectListing(listingId) {
  selected = listingById(listingId);
  if (!selected) return;
  const r = selected, p = r.payload;
  $("detailCard").classList.remove("hidden");
  let html = `<div class="amt">${esc(p.title)}</div><div>${esc(p.description || "")}</div>
    <div class="mono">id ${p.listingId} · seller ${esc(r.actor)} · type ${r.type}</div>`;
  if (p.photoSha256 && Array.isArray(p.photoLocations) && p.photoLocations.length)
    html += `<div class="detail-photo" data-photo="${p.listingId}"><span class="ph-note">photo — verifying against its registered hash…</span></div><div class="mono">photo sha256 ${p.photoSha256}</div>`;
  if (r.type === "listing_auction") {
    const st = auctionState(r);
    html += `<div class="led">${st.bids.length ? money(st.high) : money(p.startPriceUsd)} · <span class="cd" data-close="${st.close}">${fmtCountdown(st.close - Date.now())}</span></div>
      <div class="mono">${st.bids.length} bid(s)${st.closed ? ` · CLOSED · winner ${st.winner ? esc(st.winner.actor) : "none"}` : " · ends " + new Date(st.close).toLocaleString()}</div>`;
    $("bidBox").classList.toggle("hidden", st.closed);
  } else { html += `<div class="amt">${money(p.priceUsd)}</div>`; $("bidBox").classList.add("hidden"); }
  if (r.type === "listing_download") html += `<div class="mono">registered sha256 ${p.sha256} · ${p.sizeBytes} bytes</div>`;
  $("detail").innerHTML = html;
  const cp = counterparty(r);
  const showBuy = r.type !== "listing_auction" && session && session.username !== r.actor && !cp;
  $("btnBuy").classList.toggle("hidden", !showBuy);
  const cta = $("detailCta"); if (cta) cta.classList.toggle("hidden", !!session);
  const inSettle = !!cp || (session && session.username === r.actor && settleRecs(p.listingId).length > 0);
  $("settleBox").classList.toggle("hidden", !inSettle);
  if (inSettle) {
    const recs = settleRecs(p.listingId);
    $("settleInfo").textContent =
      `seller ${r.actor} · buyer ${cp || "—"} · ` +
      recs.map(x => `${x.type} by ${x.actor}${x.type === "settle_choice" ? " (" + x.payload.method + ")" : ""}`).join(" · ") +
      (recs.length ? "" : "no settlement records yet");
    const granted = records.some(x => x.type === "download_grant" && x.payload.listingId === p.listingId);
    $("btnGrant").classList.toggle("hidden", !(r.type === "listing_download" && session && session.username === r.actor && cp && !granted));
    const isParty = !!session && (session.username === r.actor || session.username === cp);
    $("btnSettleChoice").classList.toggle("hidden", !isParty);
    $("btnSettleConfirm").classList.toggle("hidden", !isParty);
    $("settleMethod").disabled = !isParty;
    $("settleNote").disabled = !isParty;
    const sn = $("settleNext");
    if (sn) sn.textContent = isParty ? `Settlement happens directly between you and ${session.username === r.actor ? (cp || "the buyer") : r.actor} — this app only records it and moves no money. Share your contact below so the two of you can arrange the exchange directly. Sign your choice with the method you'll actually use, and sign your confirmation only once the exchange has really happened.` : "Only this sale's buyer and seller can sign here — the history above is public, like every record in the log.";
    // Contact box: parties of THIS sale only, and only once a counterparty
    // exists. The counterparty's latest contact renders here; your own
    // latest contact is shown under the share button. Nobody else — not
    // other users, not logged-out visitors — is ever shown either contact.
    const showContact = isParty && !!cp;
    $("contactBox").classList.toggle("hidden", !showContact);
    if (showContact) {
      const other = session.username === r.actor ? cp : r.actor;
      const crecs = contactRecs(p.listingId);
      const theirs = [...crecs].reverse().find(x => x.actor === other);
      const mine = [...crecs].reverse().find(x => x.actor === session.username);
      $("contactTheirs").innerHTML = theirs
        ? `<div>Reach <b>${esc(other)}</b> at: <b>${esc(theirs.payload.contact)}</b></div>`
        : `<div class="sub">${esc(other)} hasn't shared a contact for this sale yet.</div>`;
      $("contactMine").textContent = mine ? `Your contact for this sale: ${mine.payload.contact} — share again to update it.` : "";
      $("contactInput").value = mine ? mine.payload.contact : "";
    }
  }
  const grantedToMe = session && records.some(x => x.type === "download_grant" && x.payload.listingId === p.listingId && x.payload.buyer === session.username);
  $("dlBox").classList.toggle("hidden", !(r.type === "listing_download" && (grantedToMe || session)));
  if (r.type === "listing_download") {
    const boughtByMe = !!session && cp === session.username;
    $("btnDownload").disabled = !grantedToMe;
    $("dlInfo").textContent = grantedToMe ? `registered sha256: ${p.sha256}` : boughtByMe ? `Bought — waiting for the seller to grant your download. This activates the moment the grant lands in the log. (registered sha256: ${p.sha256})` : `registered sha256: ${p.sha256}`;
  }
  hydratePhotos($("detailCard"));
  $("detailCard").scrollIntoView({ behavior: "smooth" });
}
$("btnBid").onclick = async () => {
  try {
    requireSession();
    const amt = Number($("bidAmt").value);
    const st = auctionState(selected);
    if (st.closed) throw new Error("Auction is closed");
    if (!(amt > st.high) && !(st.bids.length === 0 && amt > Number(selected.payload.startPriceUsd))) throw new Error("Bid must exceed the current high (or the start price)");
    await appendRecord("bid", { listingId: selected.payload.listingId, amountUsd: Math.round(amt * 100) / 100 });
    log(`bid placed · ${money(amt)} on ${selected.payload.listingId}`);
    selectListing(selected.payload.listingId);
  } catch (e) { log("ERROR bid: " + e.message); }
};
$("btnBuy").onclick = async () => {
  try {
    requireSession();
    const method = $("settleMethod").value;
    if (!method) throw new Error("Choose a settlement method in the Settlement section first — buying signs that choice, and nothing is signed until you pick one");
    // Buying = the buyer's signed settlement choice; the seller countersigns
    // theirs, then both confirm. The platform processes no payment.
    await appendRecord("settle_choice", { listingId: selected.payload.listingId, method, note: $("settleNote").value.trim() });
    log("buy recorded as your signed settlement choice — seller must sign theirs, then both confirm");
    selectListing(selected.payload.listingId);
  } catch (e) { log("ERROR buy: " + e.message); }
};
$("btnSettleChoice").onclick = async () => {
  try { requireSession(); const method = $("settleMethod").value; if (!method) throw new Error("Choose a settlement method first — nothing is signed until you pick one"); await appendRecord("settle_choice", { listingId: selected.payload.listingId, method, note: $("settleNote").value.trim() }); selectListing(selected.payload.listingId); }
  catch (e) { log("ERROR settle choice: " + e.message); }
};
$("btnSettleConfirm").onclick = async () => {
  try { await appendRecord("settle_confirm", { listingId: selected.payload.listingId }); log("settlement confirmed by " + session.username); selectListing(selected.payload.listingId); }
  catch (e) { log("ERROR settle confirm: " + e.message); }
};
$("btnContact").onclick = async () => {
  try {
    requireSession();
    const contact = $("contactInput").value.trim();
    if (!contact) throw new Error("Write your contact first — or leave it blank and skip this step; sharing is optional");
    if (contact.length > 200) throw new Error("That contact is too long — keep it under 200 characters");
    await appendRecord("sale_contact", { listingId: selected.payload.listingId, contact });
    log("contact shared for this sale — the app shows it only to the other party of this sale");
    selectListing(selected.payload.listingId);
  } catch (e) { log("ERROR share contact: " + e.message); }
};
$("btnGrant").onclick = async () => {
  try {
    const buyer = counterparty(selected);
    await appendRecord("download_grant", { listingId: selected.payload.listingId, buyer });
    log(`download granted to ${buyer}`);
    selectListing(selected.payload.listingId);
  } catch (e) { log("ERROR grant: " + e.message); }
};
$("btnDownload").onclick = async () => {
  try {
    requireSession();
    const r = await fetch(LOG_URL + "/dl-token", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ listingId: selected.payload.listingId, buyer: session.username }) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error);
    const bytes = new Uint8Array(await (await fetch(LOG_URL + j.url)).arrayBuffer());
    const digest = sha256hex(bytes);
    const match = digest === selected.payload.sha256;
    $("dlInfo").textContent = `downloaded ${bytes.length} bytes · sha256 ${digest} · ${match ? "VERIFIED — this is the registered file" : "MISMATCH — do not trust these bytes"}`;
    if (match) {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([bytes])); a.download = selected.payload.fileName || selected.payload.listingId; a.click();
    }
  } catch (e) { log("ERROR download: " + e.message); }
};
$("dlCheckFile").addEventListener("change", async ev => {
  const f = ev.target.files[0]; if (!f || !selected) return;
  const digest = sha256hex(new Uint8Array(await f.arrayBuffer()));
  $("dlCheckResult").textContent = `sha256 ${digest} → ${digest === selected.payload.sha256 ? "VERIFIED" : "MISMATCH"}`;
});

// ---------- existing counter flows (chain 76141, hardened deployment) ----------
const REG_ABI = [
  "function registerDeposit(string serial, string itemType, uint256 weightGrams, uint256 purityBps, bytes32 photoHash, string counterId) returns (uint256)",
  "function depositCount() view returns (uint256)",
  "function getDeposit(uint256 id) view returns (string serial, string itemType, uint256 weightGrams, uint256 purityBps, bytes32 photoHash, string counterId, address registeredBy, uint256 registeredAt, bool consumed)",
  "event DepositRegistered(uint256 indexed id, string serial, string counterId, address indexed registeredBy)"
];
const TOK_ABI = [
  "function proposeDepositMint(address to, uint256 amount, uint256 depositId) returns (uint256)",
  "function approveMint(uint256 id)",
  "function executeMint(uint256 id)",
  "function balanceOf(address) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function burn(uint256 amount)",
  "event DepositMintProposed(uint256 indexed id, uint256 indexed depositId, address indexed to, uint256 amount)"
];
let provider, registry, token, state = { depositId: null, proposalId: null, photoHash: null };
function wallet(keyId) {
  const k = $(keyId).value.trim();
  if (!k) throw new Error("Missing key: " + keyId);
  return new ethers.Wallet(k, provider);
}
async function init() {
  try {
    provider = new ethers.JsonRpcProvider(CFG.rpcUrl);
    const net = await provider.getNetwork();
    registry = new ethers.Contract(CFG.registry, REG_ABI, provider);
    token = new ethers.Contract(CFG.token, TOK_ABI, provider);
    const supply = await token.totalSupply();
    setStatus(`Connected · chain ${net.chainId} · DUST supply ${ethers.formatEther(supply)} · registry ${CFG.registry.slice(0, 10)}…`);
    await refresh();
  } catch (e) { setStatus("Counter chain connection failed (marketplace log features still work): " + e.message, true); }
}
$("dPhoto").addEventListener("change", async ev => {
  const f = ev.target.files[0]; if (!f) return;
  const buf = await f.arrayBuffer();
  state.photoHash = ethers.sha256(new Uint8Array(buf));
  $("photoHash").textContent = "VERIFIED — photo hashed in this browser · sha256: " + state.photoHash;
});
$("btnDeposit").onclick = async () => {
  try {
    const w = wallet("kCounter");
    const reg = registry.connect(w);
    const photoHash = state.photoHash || ethers.sha256(ethers.toUtf8Bytes("no-photo:" + $("dSerial").value));
    const tx = await reg.registerDeposit($("dSerial").value, $("dType").value, BigInt($("dWeight").value),
      BigInt($("dPurity").value), photoHash, $("dCounter").value);
    const rc = await tx.wait();
    state.depositId = Number(await registry.depositCount()) - 1;
    log(`deposit registered · id ${state.depositId} · tx ${rc.hash}`);
    await refresh();
  } catch (e) { log("ERROR deposit: " + e.message); }
};
$("btnPropose").onclick = async () => {
  try {
    if (state.depositId === null) throw new Error("Register a deposit first");
    const w = wallet("kSigner1");
    const holderAddr = await wallet("kHolder").getAddress();
    const tx = await token.connect(w).proposeDepositMint(holderAddr, ethers.parseEther($("dAmount").value), BigInt(state.depositId));
    const rc = await tx.wait();
    state.proposalId = Number(rc.logs.map(l => { try { return token.interface.parseLog(l); } catch { return null; } })
      .find(p => p && p.name === "DepositMintProposed").args.id);
    log(`mint proposed · proposal ${state.proposalId} · tx ${rc.hash}`);
  } catch (e) { log("ERROR propose: " + e.message); }
};
$("btnApprove").onclick = async () => {
  try {
    if (state.proposalId === null) throw new Error("Propose a mint first");
    for (const k of ["kSigner1", "kSigner2"]) {
      const tx = await token.connect(wallet(k)).approveMint(BigInt(state.proposalId));
      const rc = await tx.wait();
      log(`approved by ${k} · tx ${rc.hash}`);
    }
  } catch (e) { log("ERROR approve: " + e.message); }
};
$("btnExecute").onclick = async () => {
  try {
    const tx = await token.connect(wallet("kSigner1")).executeMint(BigInt(state.proposalId));
    const rc = await tx.wait();
    log(`mint executed · deposit consumed · tx ${rc.hash}`);
    await refresh();
  } catch (e) { log("ERROR execute: " + e.message); }
};
async function refresh() {
  try {
    const n = Number(await registry.depositCount());
    const holderAddr = $("kHolder").value.trim() ? await wallet("kHolder").getAddress() : null;
    let html = "";
    for (let i = 0; i < n; i++) {
      const d = await registry.getDeposit(i);
      html += `<div class="listing"><div class="amt">${esc(d.serial)}</div>
        <div>${esc(d.itemType)} · ${d.weightGrams} g · purity ${d.purityBps} bps · counter ${esc(d.counterId)}</div>
        <div class="mono">deposit ${i} · ${d.consumed ? "backed a mint (consumed)" : "not yet minted against"}</div></div>`;
    }
    if (holderAddr) {
      const bal = await token.balanceOf(holderAddr);
      html += `<div class="listing"><div>Holder balance: <b>${ethers.formatEther(bal)} DUST</b></div><div class="mono">${holderAddr}</div></div>`;
    }
    $("listings").innerHTML = html || '<div class="sub">No deposits yet.</div>';
  } catch (e) { log("ERROR refresh: " + e.message); }
}
$("btnRefresh").onclick = refresh;
$("btnSell").onclick = async () => {
  try {
    const tx = await token.connect(wallet("kHolder")).transfer($("sBuyer").value.trim(), ethers.parseEther($("sAmount").value));
    const rc = await tx.wait();
    log(`sold · transferred ${$("sAmount").value} DUST to buyer · tx ${rc.hash}`);
    await refresh();
  } catch (e) { log("ERROR sell: " + e.message); }
};
$("btnRedeem").onclick = async () => {
  try {
    const tx = await token.connect(wallet("kHolder")).burn(ethers.parseEther($("rAmount").value));
    const rc = await tx.wait();
    log(`redeemed · burned ${$("rAmount").value} DUST · tx ${rc.hash}`);
    await refresh();
  } catch (e) { log("ERROR redeem: " + e.message); }
};
// ---------- live proof block (Butter steal 2): /head from the log mirror ----------
// Independent of loadLog()/init(); every value degrades to "—"/unavailable
// if the mirror is unreachable, and nothing here can break the init flow.
// The Anchor line is owned by checkAnchor() below (R1-F3) — this function
// no longer prints a placeholder anchor status.
async function loadProofHead() {
  try {
    const r = await fetch(LOG_URL + "/head");
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    if ($("proofRecords")) $("proofRecords").textContent = (j.count ?? "—");
    if ($("proofHead")) $("proofHead").textContent = j.hash ? j.hash.slice(0, 16) + "…" : "—";
  } catch (e) {
    // R1-F4: if a read mirror served the log, the locally verified copy is
    // the head source — never claim UNREACHABLE for a head this browser
    // has itself verified.
    if (records.length || headHash !== GENESIS_PREV) {
      if ($("proofRecords")) $("proofRecords").textContent = records.length;
      if ($("proofHead")) $("proofHead").textContent = headHash.slice(0, 16) + "…";
    } else {
      if ($("proofRecords")) $("proofRecords").textContent = "—";
      if ($("proofHead")) $("proofHead").textContent = "UNREACHABLE";
    }
  }
}
// ---------- R1-F3: real Besu anchor check ----------
// Reads the Anchored events of the Anchor contract, filtered to the
// service's anchor account as sender (per R3-1 — the event is
// permissionless, so unfiltered events prove nothing), and compares them
// against the log this copy verified in loadLog(). Verdict ladder:
//   VERIFIED — the served head, or a prefix of the served log, is
//              witnessed on Besu by the anchor account.
//   STALE    — an anchor event whose head is a log head in the read
//              mirror's copy (same seq, same hash — so it is a log anchor,
//              not a bundle anchor) attests a state this copy has not
//              reached: this copy is behind the witnessed state and must
//              never read VERIFIED.
//   UNREACHABLE — the chain RPC did not answer; the chain + signature
//              verdict in the log status stands on its own.
// Deploy-time bundle anchors share this event stream (head = a build's
// index.html SHA-256, see BUILD-INFO.md): a bundle head never equals a
// record hash in any log copy, so it can neither witness coverage nor
// trigger STALE; this copy's own bundle anchor is additionally excluded
// by its build-info hash.
let ownIndexHash = null;
let anchorCheckInFlight = null;
async function checkAnchor() {
  const el = $("proofAnchor");
  if (!el) return;
  if (!CFG.anchorContract || !CFG.anchorSender) { el.textContent = "anchor not configured on this copy"; return; }
  if (anchorCheckInFlight) return anchorCheckInFlight;
  anchorCheckInFlight = (async () => {
    try {
      if (buildInfoReady) { try { await buildInfoReady; } catch { /* own-hash exclusion is best-effort */ } }
      const p = new ethers.JsonRpcProvider(CFG.rpcUrl);
      const iface = new ethers.Interface(["event Anchored(bytes32 indexed head, uint256 seq, uint256 ts)"]);
      const topic = iface.getEvent("Anchored").topicHash;
      const latest = await p.getBlockNumber();
      const found = [];
      // Besu caps eth_getLogs at a 5000-block range on this deployment —
      // scan backwards in 4000-block chunks until enough events are found.
      for (let end = latest; end >= 0 && found.length < 40; end -= 4000) {
        const from = Math.max(0, end - 3999);
        found.unshift(...await p.getLogs({ address: CFG.anchorContract, topics: [topic], fromBlock: from, toBlock: end }));
        if (from === 0) break;
      }
      const kept = [];
      for (const lg of found) {
        const tx = await p.getTransaction(lg.transactionHash);
        if (!tx || tx.from.toLowerCase() !== CFG.anchorSender.toLowerCase()) continue;
        const parsed = iface.parseLog({ topics: lg.topics, data: lg.data });
        // Record hashes are bare hex; event heads are 0x-prefixed — normalize.
        kept.push({ head: String(parsed.args.head).toLowerCase().replace(/^0x/, ""), seq: Number(parsed.args.seq), block: lg.blockNumber });
      }
      kept.sort((a, b) => a.block - b.block);
      const recHashes = new Set(records.map(r => r.hash));
      let coverage = -1;
      for (const ev of kept) {
        const i = records.findIndex(r => r.hash === ev.head);
        if (i > coverage && ev.seq === i) coverage = i;
      }
      // STALE corroboration: the read mirror's copy identifies which
      // anchor events are LOG anchors (head == the mirror's record hash
      // at the same seq). A log anchor beyond the served copy's reach
      // means the served copy is behind the witnessed state.
      let staleSeq = -1;
      if (LOG_MIRRORS.length) {
        try {
          const mt = await (await fetch(LOG_MIRRORS[0])).text();
          const mrecs = mt.trim() ? mt.trim().split("\n").map(l => JSON.parse(l)) : [];
          for (const ev of kept) {
            if (ev.head === (ownIndexHash || "")) continue;
            if (!recHashes.has(ev.head) && ev.seq >= records.length && mrecs[ev.seq] && mrecs[ev.seq].hash === ev.head && ev.seq > staleSeq) staleSeq = ev.seq;
          }
        } catch { /* mirror unfetchable: no STALE determination, coverage only */ }
      }
      const ls = $("logStatus");
      if (staleSeq >= 0) {
        el.textContent = `STALE · Besu witnesses an anchored log head at seq ${staleSeq}, beyond this copy's ${records.length} records — this copy is behind the witnessed state · contract ${CFG.anchorContract}`;
        if (ls && ls.dataset.verdict === "VERIFIED") {
          ls.textContent = ls.textContent.replace(/^VERIFIED —/, "STALE —") + " · anchor check: a newer head is witnessed on Besu than this copy holds";
          ls.className = "status err";
          ls.dataset.verdict = "STALE";
        }
      } else if (coverage >= 0 && coverage === records.length - 1 && records.length) {
        el.textContent = `VERIFIED · served head anchored on Besu · contract ${CFG.anchorContract}`;
      } else if (coverage >= 0) {
        el.textContent = `VERIFIED · anchored on Besu through record ${coverage} — newer records are signed but not yet anchored · contract ${CFG.anchorContract}`;
      } else {
        el.textContent = `no anchor from the anchor account covers this log yet · contract ${CFG.anchorContract}`;
      }
    } catch (e) {
      el.textContent = `UNREACHABLE · anchor check could not reach the chain RPC (${e.message}) · contract ${CFG.anchorContract}`;
    } finally { anchorCheckInFlight = null; }
  })();
  return anchorCheckInFlight;
}
// ---------- build hash footer (threat memo #4, our side) ----------
// build-info.json is generated at deploy time by build/tools/bundle-hash.mjs;
// it is NOT part of this build, so its absence (local testing) degrades to
// "build hash unavailable" and never breaks the page.
let buildInfoReady = null;
async function loadBuildInfo() {
  const el = $("footBuild");
  if (!el) return;
  try {
    const r = await fetch("build-info.json", { cache: "no-store" });
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    ownIndexHash = j.indexHtmlSha256 || null; // R1-F3: excludes this copy's own bundle anchor
    el.textContent = j.indexHtmlSha256 ? j.indexHtmlSha256.slice(0, 12) + "…" : "unavailable";
  } catch { el.textContent = "unavailable"; }
}
buildInfoReady = loadBuildInfo();
loadProofHead();
loadLog();
init();
