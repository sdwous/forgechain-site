// FORGECHAIN site logic — dependency-free.
// All live data comes from authoritative eth_call reads (raw JSON-RPC, batched
// at <=10 calls per request, UI renders before probing finishes). No event-log
// scanning is used anywhere. Wallet actions go through the injected provider.
(function () {
  "use strict";
  const CFG = window.FORGECHAIN_CONFIG;
  const CT = CFG.contracts;
  const $ = (id) => document.getElementById(id);
  const ZERO = "0x0000000000000000000000000000000000000000";

  // ---------------- selectors (from the deployed contracts' ABIs) ----------
  const SEL = {
    totalSupply: "0x18160ddd", balanceOf: "0x70a08231", allowance: "0xdd62ed3e", approve: "0x095ea7b3",
    xpOf: "0x883c00d6", totalXP: "0xaa93bfa8", snapshotted: "0x0f4195b8", snapshotTotalXP: "0xb2a743ce", referrerOf: "0xd21cacdf",
    pricePerToken: "0x7b1b1de6", bnbPriceUSDT: "0xbe45e31a", xpPerUSDT: "0x1b579e5d", minPurchaseUSDT: "0x01f58a2c",
    startTime: "0x78e97925", endTime: "0x3197cbb6", totalTokensSold: "0x63b20117",
    totalRaisedUSDT: "0x2675249b", totalRaisedBNB: "0x7cd7a12c", buyWithUSDT: "0xa7c60160", buyWithBNB: "0x20f1fc61",
    finalized: "0xb3f05b97", claimsOpen: "0xd1a00d50", conversionRate: "0x7ffdf53e", totalClaimedTokens: "0xfcb56f47",
    claimed: "0xc884ef83", claimable: "0x402914f5", claim: "0x4e71d92d",
    getPair: "0xe6a43905", allPairsLength: "0x574f2ba3",
    getReserves: "0x0902f1ac", pairToken0: "0x0dfe1681", pairSwap: "0x2b7f0923",
    hubCheckIn: "0x183ff085", hubClaimJoin: "0xeedfda44", hubClaimPost: "0x87318a53",
    hubCurrentDay: "0x5c9302c9", hubLastCheckin: "0xfe7c21fb", hubLastPost: "0x41f958a6", hubJoinClaimed: "0x85049717"
  };
  const u256 = (n) => BigInt(n).toString(16).padStart(64, "0");
  const addrWord = (a) => a.toLowerCase().replace(/^0x/, "").padStart(64, "0");
  const wordAt = (hex, i) => BigInt("0x" + hex.slice(2 + i * 64, 2 + (i + 1) * 64));
  const boolAt = (hex, i) => wordAt(hex, i) !== 0n;
  const addrAt = (hex, i) => "0x" + hex.slice(2 + i * 64 + 24, 2 + (i + 1) * 64);

  async function rpcBatch(calls) {
    // Split into <=10-call chunks; each chunk tries the RPC list in order.
    const out = new Array(calls.length).fill(null);
    for (let off = 0; off < calls.length; off += 10) {
      const chunk = calls.slice(off, off + 10);
      const body = chunk.map((c, i) => ({ jsonrpc: "2.0", id: i, method: "eth_call", params: [{ to: c.to, data: c.data }, "latest"] }));
      let done = false, lastErr = null;
      for (const url of CFG.rpc) {
        try {
          const ctl = new AbortController();
          const timer = setTimeout(() => ctl.abort(), 20000);
          let r;
          try { r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal }); }
          finally { clearTimeout(timer); }
          if (!r.ok) throw new Error("http " + r.status);
          const j = await r.json();
          const arr = Array.isArray(j) ? j : [j];
          for (const item of arr) if (item && typeof item.id === "number") out[off + item.id] = item.result || null;
          done = true; break;
        } catch (e) { lastErr = e; }
      }
      if (!done) throw lastErr || new Error("all RPCs failed");
    }
    return out;
  }
  async function rpcCall(method, params) {
    for (const url of CFG.rpc) {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 15000);
        let r;
        try { r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: ctl.signal }); }
        finally { clearTimeout(timer); }
        if (!r.ok) continue;
        const j = await r.json();
        if (j && j.result !== undefined) return j.result;
      } catch (e) { /* next */ }
    }
    return null;
  }

  // ---------------- formatting ---------------------------------------------
  const E18 = 10n ** 18n;
  const fmtInt = (n) => Number(n).toLocaleString("en-US");
  function fmtUnits(wei, maxDp) {
    // wei BigInt -> human string with up to maxDp decimals, grouped.
    const neg = wei < 0n; if (neg) wei = -wei;
    const whole = wei / E18; let frac = (wei % E18).toString().padStart(18, "0").slice(0, maxDp || 2);
    frac = frac.replace(/0+$/, "");
    return (neg ? "-" : "") + whole.toLocaleString("en-US") + (frac ? "." + frac : "");
  }
  const fmtTok = (wei) => fmtUnits(wei, 2) + " FORGE";
  const fmtUsdt = (wei) => fmtUnits(wei, 2) + " USDT";
  const fmtDate = (unix) => {
    if (!unix) return "—";
    const d = new Date(Number(unix) * 1000);
    return d.toLocaleString("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) + " UTC";
  };
  function parseAmt(str) {
    // decimal string -> BigInt in 1e18 units; null when invalid.
    if (str === null || str === undefined) return null;
    str = String(str).trim(); if (!str) return null;
    if (!/^\d*(\.\d*)?$/.test(str)) return null;
    const [w, f = ""] = str.split(".");
    if (w === "" && f === "") return null;
    return BigInt(w || "0") * E18 + BigInt((f + "0".repeat(18)).slice(0, 18));
  }
  const short = (a) => a ? a.slice(0, 6) + "…" + a.slice(-4) : "—";

  // ---------------- state ----------------------------------------------------
  const S = {
    supply: null, balPresale: null, balClaim: null,
    totalXP: null, snap: null, snapTotal: null,
    finalized: null, claimsOpen: null, rate: null, claimedTotal: null,
    price: null, bnbPrice: null, xpRate: null, minBuy: null, start: null, end: null,
    sold: null, raisedU: null, raisedB: null,
    pair: null, pairCount: null, res0: null, res1: null, pairToken0: null,
    account: null, acct: null // acct: per-account reads for the connected wallet
  };
  const nowSec = () => Math.floor(Date.now() / 1000);
  const presalePhase = () => {
    if (S.start === null || S.end === null) return "unknown";
    const n = nowSec();
    if (n < Number(S.start)) return "before";
    if (n <= Number(S.end)) return "open";
    return "ended";
  };
  const poolLive = () => !!S.pair && S.pair !== ZERO;

  // ---------------- static renders -------------------------------------------
  (function staticRender() {
    const rows = CFG.allocation.map((a) =>
      `<tr><td>${a.label}</td><td class="num">${a.pct}%</td><td class="num">${fmtInt(a.amount)}</td><td>${a.holder ? "Contract" : "Project wallet"}</td><td class="num" id="allocLive-${a.holder || a.label.replace(/\W+/g, "")}">—</td></tr>`).join("");
    $("allocBody").innerHTML = rows;
    const links = [["Token", CT.token, "lkToken", "adToken"], ["Xp", CT.xpPoints, "lkXp", "adXp"], ["Presale", CT.presale, "lkPresale", "adPresale"], ["Claim", CT.convertClaim, "lkClaim", "adClaim"], ["Dex", CT.miniDex, "lkDex", "adDex"]];
    for (const [, addr, lk, ad] of links) { $(lk).href = CFG.explorer + "/address/" + addr; $(ad).textContent = addr; }
    $("footContracts").innerHTML = links.map(([n, addr]) =>
      `${n}: <a href="${CFG.explorer}/address/${addr}" target="_blank" rel="noopener"><span class="mono">${addr}</span></a>`).join("<br>");
  })();

  // ---------------- tabs -------------------------------------------------------
  function gotoTab(name) {
    document.querySelectorAll("nav.tabs button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    document.querySelectorAll("section.page").forEach((s) => s.classList.toggle("active", s.id === "page-" + name));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  document.querySelectorAll("nav.tabs button").forEach((b) => b.addEventListener("click", () => gotoTab(b.dataset.tab)));
  document.querySelectorAll("[data-goto]").forEach((el) => el.addEventListener("click", (e) => { e.preventDefault(); gotoTab(el.dataset.goto); }));

  // ---------------- renders ----------------------------------------------------
  function render() {
    // header pill
    if (S.supply !== null) { $("netPillText").textContent = "Live · BNB Chain"; $("netPill").className = "pill open"; }
    // overview stats
    if (S.supply !== null) $("stSupply").textContent = fmtInt(S.supply / E18);
    if (S.totalXP !== null) {
      $("stTotalXP").textContent = fmtInt(S.totalXP);
      $("stXpSub").textContent = S.snap ? "snapshot taken — XP frozen" : "season live — XP still being issued";
    }
    if (S.balClaim !== null) $("stConvBucket").textContent = fmtUnits(S.balClaim, 0);
    if (S.balPresale !== null) $("stPresaleBucket").textContent = fmtUnits(S.balPresale, 0);
    const ph = presalePhase();
    if (ph !== "unknown") {
      $("stPresale").textContent = ph === "open" ? "Open now" : ph === "before" ? "Not open yet" : "Ended";
      $("stPresaleSub").textContent = ph === "before" ? "opens " + fmtDate(S.start) : ph === "open" ? "closes " + fmtDate(S.end) : "closed " + fmtDate(S.end);
    }
    if (S.pairCount !== null) {
      $("stPool").textContent = poolLive() ? "Live" : "Not launched";
      $("stPoolSub").textContent = poolLive() ? "FORGE/USDT pair is trading" : "FORGE/USDT pair not created yet";
    }
    // XP & convert status panel
    if (S.totalXP !== null) $("cvTotalXP").textContent = fmtInt(S.totalXP);
    if (S.snap !== null) $("cvSnap").textContent = S.snap ? "Yes" : "No — season still running";
    if (S.snapTotal !== null) $("cvSnapTotal").textContent = S.snap ? fmtInt(S.snapTotal) : "—";
    if (S.finalized !== null) $("cvFinal").textContent = S.finalized ? "Yes" : "No";
    if (S.rate !== null) $("cvRate").textContent = S.finalized ? fmtUnits(S.rate, 4) + " FORGE" : "— (set at finalization)";
    if (S.claimsOpen !== null) $("cvOpen").textContent = S.claimsOpen ? "Open" : "Closed";
    if (S.claimedTotal !== null) $("cvClaimedTotal").textContent = fmtTok(S.claimedTotal);
    if (S.snap !== null && S.finalized !== null) {
      $("cvExplainer").textContent = !S.snap
        ? "Season status: XP is still being issued and no snapshot has been taken yet. Conversion opens only after the snapshot freezes XP and the rate is finalized — this panel reads every stage live from the contracts."
        : !S.finalized
          ? "The snapshot is in. Conversion is not finalized yet — once it is, the FORGE-per-XP rate appears here and claims can open."
          : S.claimsOpen
            ? "Conversion is finalized and claims are open. Connect the wallet that holds XP and claim once."
            : "Conversion is finalized, but claims are not open yet.";
    }
    // presale panel
    if (ph !== "unknown") {
      $("psStatus").innerHTML = ph === "open" ? "<span class='ok'>● Open now</span>" : ph === "before" ? "<span class='warn'>● Not open yet</span>" : "<span class='bad'>● Ended</span>";
      $("psStatusNote").textContent = ph === "before"
        ? "The presale window stored in the contract has not started. Buying is disabled on this page and the contract itself rejects purchases before the window — the buttons activate automatically when the window opens."
        : ph === "open"
          ? "The presale is live. Purchases are settled by the Presale contract in one transaction."
          : "The presale window has ended. Purchases are closed.";
    }
    if (S.start !== null) $("psStart").textContent = fmtDate(S.start);
    if (S.end !== null) $("psEnd").textContent = fmtDate(S.end);
    if (S.price !== null) $("psPrice").textContent = fmtUsdt(S.price) + " per FORGE";
    if (S.bnbPrice !== null) $("psBnbPrice").textContent = fmtUsdt(S.bnbPrice) + " per BNB";
    if (S.xpRate !== null) $("psXpRate").textContent = S.xpRate.toString() + " XP per 1 USDT";
    if (S.minBuy !== null) $("psMin").textContent = fmtUsdt(S.minBuy) + " of value";
    if (S.sold !== null) $("psSold").textContent = fmtTok(S.sold);
    if (S.raisedU !== null && S.raisedB !== null) $("psRaised").textContent = fmtUsdt(S.raisedU) + " · " + fmtUnits(S.raisedB, 4) + " BNB";
    if (S.balPresale !== null) {
      $("psBucket").textContent = fmtTok(S.balPresale);
      const soldN = S.sold ? Number(S.sold / E18) : 0;
      $("psBar").style.width = Math.min(100, (soldN / 300000000) * 100).toFixed(2) + "%";
      $("psBarLabel").textContent = fmtInt(soldN) + " of 300,000,000 FORGE sold from the presale bucket";
    }
    // tokenomics live params
    if (S.price !== null) $("tkPrice").textContent = fmtUsdt(S.price) + " per FORGE";
    if (S.xpRate !== null) $("tkXpRate").textContent = S.xpRate.toString() + " XP per 1 USDT";
    if (S.minBuy !== null) $("tkMin").textContent = fmtUsdt(S.minBuy);
    if (S.balClaim !== null) { const el = $("allocLive-convertClaim"); if (el) el.textContent = fmtUnits(S.balClaim, 0); }
    if (S.balPresale !== null) { const el = $("allocLive-presale"); if (el) el.textContent = fmtUnits(S.balPresale, 0); }
    // swap panel
    if (S.pairCount !== null) {
      $("swPairCount").textContent = S.pairCount.toString();
      if (poolLive()) {
        $("swPair").innerHTML = "<a href='" + CFG.explorer + "/address/" + S.pair + "' target='_blank' rel='noopener'><span class='mono'>" + short(S.pair) + "</span></a>";
        if (S.res0 !== null && S.pairToken0) {
          const forgeIs0 = S.pairToken0.toLowerCase() === CT.token.toLowerCase();
          const rForge = forgeIs0 ? S.res0 : S.res1, rUsdt = forgeIs0 ? S.res1 : S.res0;
          $("swResForge").textContent = fmtTok(rForge);
          $("swResUsdt").textContent = fmtUsdt(rUsdt);
          if (rForge > 0n) $("swPrice").textContent = fmtUnits((rUsdt * E18) / rForge, 6) + " USDT per FORGE";
          $("swNote").textContent = "The pool is live. Quotes below use the live reserves.";
        }
      } else {
        $("swPair").textContent = "Not created yet";
        $("swResForge").textContent = "—"; $("swResUsdt").textContent = "—"; $("swPrice").textContent = "—";
        $("swNote").textContent = "The FORGE/USDT pool has not been launched yet. It will be seeded manually on MiniDEX from the 200,000,000 FORGE liquidity reserve (20% of supply). Until the pair exists, swapping is disabled — this panel reads the factory directly, so it switches on by itself the moment the pool is created.";
      }
    }
    updateBuyButtons(); updateClaimButton(); updateSwapQuote(); updateSwapButtons();
  }

  // ---------------- chain refresh ----------------------------------------------
  async function refresh() {
    // The three read groups run CONCURRENTLY and each paints as it lands, so
    // first live values appear after a single batch latency even on slow
    // networks. A group that fails on every RPC keeps its previous values.
    let anyFail = false;
    const g1 = (async () => {
      const r1 = await rpcBatch([
        { to: CT.token, data: SEL.totalSupply },
        { to: CT.token, data: SEL.balanceOf + addrWord(CT.presale) },
        { to: CT.token, data: SEL.balanceOf + addrWord(CT.convertClaim) },
        { to: CT.xpPoints, data: SEL.totalXP },
        { to: CT.xpPoints, data: SEL.snapshotted },
        { to: CT.xpPoints, data: SEL.snapshotTotalXP },
        { to: CT.convertClaim, data: SEL.finalized },
        { to: CT.convertClaim, data: SEL.claimsOpen },
        { to: CT.convertClaim, data: SEL.conversionRate },
        { to: CT.convertClaim, data: SEL.totalClaimedTokens }
      ]);
      if (r1[0]) S.supply = wordAt(r1[0], 0);
      if (r1[1]) S.balPresale = wordAt(r1[1], 0);
      if (r1[2]) S.balClaim = wordAt(r1[2], 0);
      if (r1[3]) S.totalXP = wordAt(r1[3], 0);
      if (r1[4]) S.snap = boolAt(r1[4], 0);
      if (r1[5]) S.snapTotal = wordAt(r1[5], 0);
      if (r1[6]) S.finalized = boolAt(r1[6], 0);
      if (r1[7]) S.claimsOpen = boolAt(r1[7], 0);
      if (r1[8]) S.rate = wordAt(r1[8], 0);
      if (r1[9]) S.claimedTotal = wordAt(r1[9], 0);
      render();
    })();
    const g2 = (async () => {
      const r2 = await rpcBatch([
        { to: CT.presale, data: SEL.pricePerToken },
        { to: CT.presale, data: SEL.bnbPriceUSDT },
        { to: CT.presale, data: SEL.xpPerUSDT },
        { to: CT.presale, data: SEL.minPurchaseUSDT },
        { to: CT.presale, data: SEL.startTime },
        { to: CT.presale, data: SEL.endTime },
        { to: CT.presale, data: SEL.totalTokensSold },
        { to: CT.presale, data: SEL.totalRaisedUSDT },
        { to: CT.presale, data: SEL.totalRaisedBNB },
        { to: CT.miniDex, data: SEL.getPair + addrWord(CT.token) + addrWord(CT.usdt) }
      ]);
      if (r2[0]) S.price = wordAt(r2[0], 0);
      if (r2[1]) S.bnbPrice = wordAt(r2[1], 0);
      if (r2[2]) S.xpRate = wordAt(r2[2], 0);
      if (r2[3]) S.minBuy = wordAt(r2[3], 0);
      if (r2[4]) S.start = wordAt(r2[4], 0);
      if (r2[5]) S.end = wordAt(r2[5], 0);
      if (r2[6]) S.sold = wordAt(r2[6], 0);
      if (r2[7]) S.raisedU = wordAt(r2[7], 0);
      if (r2[8]) S.raisedB = wordAt(r2[8], 0);
      if (r2[9]) S.pair = addrAt(r2[9], 0);
      render();
      const r3 = await rpcBatch([{ to: CT.miniDex, data: SEL.allPairsLength }]);
      if (r3[0]) S.pairCount = wordAt(r3[0], 0);
      if (poolLive()) {
        const r4 = await rpcBatch([
          { to: S.pair, data: SEL.getReserves },
          { to: S.pair, data: SEL.pairToken0 }
        ]);
        if (r4[0]) { S.res0 = wordAt(r4[0], 0); S.res1 = wordAt(r4[0], 1); }
        if (r4[1]) S.pairToken0 = addrAt(r4[1], 0);
      }
      render();
    })();
    const settled = await Promise.allSettled([g1, g2]);
    anyFail = settled.some((x) => x.status === "rejected");
    if (anyFail && S.supply === null) {
      $("netPillText").textContent = "Chain read failed — retrying";
      $("netPill").className = "pill closed";
    }
  }

  // ---------------- address / account reads --------------------------------------
  async function readAddress(addr) {
    const res = await rpcBatch([
      { to: CT.xpPoints, data: SEL.xpOf + addrWord(addr) },
      { to: CT.token, data: SEL.balanceOf + addrWord(addr) },
      { to: CT.xpPoints, data: SEL.referrerOf + addrWord(addr) },
      { to: CT.convertClaim, data: SEL.claimed + addrWord(addr) },
      { to: CT.convertClaim, data: SEL.claimable + addrWord(addr) }
    ]);
    return {
      xp: res[0] ? wordAt(res[0], 0) : null,
      forge: res[1] ? wordAt(res[1], 0) : null,
      ref: res[2] ? addrAt(res[2], 0) : null,
      claimed: res[3] ? boolAt(res[3], 0) : null,
      claimable: res[4] ? wordAt(res[4], 0) : null
    };
  }
  function paintAddress(a, label) {
    $("xpBal").textContent = a.xp !== null ? fmtInt(a.xp) + " XP" : "—";
    $("xpForgeBal").textContent = a.forge !== null ? fmtTok(a.forge) : "—";
    $("xpRef").textContent = a.ref ? (a.ref === ZERO ? "None registered" : short(a.ref)) : "—";
    $("xpClaimed").textContent = a.claimed === null ? "—" : a.claimed ? "Yes" : "No";
    $("xpClaimable").textContent = a.claimable !== null ? fmtTok(a.claimable) : "—";
    $("xpMsg").textContent = label || "";
  }
  $("btnCheckXp").addEventListener("click", async () => {
    const addr = $("xpAddr").value.trim();
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) { $("xpMsg").innerHTML = "<span class='warn'>Enter a valid 0x address (42 characters).</span>"; return; }
    $("xpMsg").textContent = "Reading " + short(addr) + " from the contracts…";
    try { paintAddress(await readAddress(addr), "Live values for " + short(addr) + "."); }
    catch (e) { $("xpMsg").innerHTML = "<span class='bad'>Read failed — the RPCs did not answer. Try again.</span>"; }
  });
  $("btnUseWallet").addEventListener("click", () => {
    if (!S.account) { $("xpMsg").innerHTML = "<span class='warn'>Connect your wallet first.</span>"; return; }
    $("xpAddr").value = S.account;
    $("btnCheckXp").click();
  });

  // ---------------- wallet ---------------------------------------------------------
  let provider = null;
  async function connect() {
    if (!window.ethereum) {
      const m = "No wallet found. Open this page in a wallet browser (e.g. Binance Wallet or MetaMask) to connect.";
      $("buyMsg").innerHTML = "<span class='warn'>" + m + "</span>";
      $("claimMsg").innerHTML = "<span class='warn'>" + m + "</span>";
      return;
    }
    provider = window.ethereum;
    try {
      const accs = await provider.request({ method: "eth_requestAccounts" });
      S.account = accs[0];
      const chain = await provider.request({ method: "eth_chainId" });
      if (parseInt(chain, 16) !== CFG.chainId) {
        try { await provider.request({ method: "wallet_switchEthereumChain", params: [{ chainId: "0x" + CFG.chainId.toString(16) }] }); }
        catch (e) {
          try {
            await provider.request({ method: "wallet_addEthereumChain", params: [{ chainId: "0x38", chainName: "BNB Chain", nativeCurrency: { name: "BNB", symbol: "BNB", decimals: 18 }, rpcUrls: ["https://bsc-dataseed.binance.org"], blockExplorerUrls: ["https://bscscan.com"] }] });
          } catch (e2) { /* user can switch manually */ }
        }
      }
      $("btnConnectTop").textContent = short(S.account);
      $("xpAddr").value = S.account;
      S.acct = await readAddress(S.account);
      paintAddress(S.acct, "Showing your connected wallet.");
      updateClaimButton(); updateBuyButtons(); updateSwapButtons(); paintCheckin(); paintJoinClaim(); paintPostClaim(); readHub();
    } catch (e) {
      $("claimMsg").innerHTML = "<span class='warn'>Wallet connection was rejected.</span>";
    }
  }
  $("btnConnectTop").addEventListener("click", connect);
  if (window.ethereum && window.ethereum.on) window.ethereum.on("accountsChanged", () => location.reload());

  async function sendTx(to, data, valueWei) {
    const tx = { from: S.account, to, data, value: "0x" + (valueWei || 0n).toString(16) };
    return provider.request({ method: "eth_sendTransaction", params: [tx] });
  }
  async function waitReceipt(hash) {
    for (let i = 0; i < 40; i++) {
      const r = await rpcCall("eth_getTransactionReceipt", [hash]);
      if (r) return r;
      await new Promise((res) => setTimeout(res, 3000));
    }
    return null;
  }
  const txLink = (h) => "Tx: <a href='" + CFG.explorer + "/tx/" + h + "' target='_blank' rel='noopener'>" + h.slice(0, 18) + "…</a>";

  // ---------------- presale buying --------------------------------------------
  function quotes() {
    if (S.price === null || S.price === 0n) return;
    const u = parseAmt($("buyUsdt").value);
    if (u !== null && u > 0n) {
      const tokens = (u * E18) / S.price;
      const xp = S.xpRate !== null ? (u * S.xpRate) / E18 : 0n;
      $("usdtQuote").textContent = "You receive: " + fmtTok(tokens) + " · earns " + fmtInt(xp) + " XP";
    } else $("usdtQuote").textContent = "You receive: —";
    const b = parseAmt($("buyBnb").value);
    if (b !== null && b > 0n && S.bnbPrice) {
      const usdtValue = (b * S.bnbPrice) / E18;
      const tokens = (usdtValue * E18) / S.price;
      const xp = S.xpRate !== null ? (usdtValue * S.xpRate) / E18 : 0n;
      $("bnbQuote").textContent = "You receive: " + fmtTok(tokens) + " (≈ " + fmtUsdt(usdtValue) + " of value) · earns " + fmtInt(xp) + " XP";
    } else $("bnbQuote").textContent = "You receive: —";
  }
  $("buyUsdt").addEventListener("input", quotes);
  $("buyBnb").addEventListener("input", quotes);

  function updateBuyButtons() {
    const open = presalePhase() === "open" && !!S.account;
    $("btnBuyUsdt").disabled = !open;
    $("btnBuyBnb").disabled = !open;
    if (presalePhase() !== "open" && presalePhase() !== "unknown") {
      $("buyMsg").innerHTML = S.account ? "" : "Connect your wallet to buy — buying activates when the presale window opens.";
    }
  }
  $("btnBuyUsdt").addEventListener("click", async () => {
    if (!provider) return connect();
    const amt = parseAmt($("buyUsdt").value);
    if (amt === null || amt <= 0n) { $("buyMsg").innerHTML = "<span class='warn'>Enter a USDT amount first.</span>"; return; }
    if (S.minBuy !== null && amt < S.minBuy) { $("buyMsg").innerHTML = "<span class='warn'>Below the minimum purchase of " + fmtUsdt(S.minBuy) + ".</span>"; return; }
    try {
      // allowance check (read via public RPC)
      const al = await rpcBatch([{ to: CT.usdt, data: SEL.allowance + addrWord(S.account) + addrWord(CT.presale) }]);
      const allowance = al[0] ? wordAt(al[0], 0) : 0n;
      if (allowance < amt) {
        $("buyMsg").textContent = "Step 1 of 2: confirm the USDT approval in your wallet…";
        const ah = await sendTx(CT.usdt, SEL.approve + addrWord(CT.presale) + u256(amt), 0n);
        const ar = await waitReceipt(ah);
        if (!ar || ar.status !== "0x1") { $("buyMsg").innerHTML = "<span class='bad'>Approval did not confirm. Buy cancelled.</span>"; return; }
      }
      $("buyMsg").textContent = "Confirm the purchase in your wallet…";
      const h = await sendTx(CT.presale, SEL.buyWithUSDT + u256(amt), 0n);
      $("buyMsg").innerHTML = "Purchase submitted. " + txLink(h);
      const r = await waitReceipt(h);
      $("buyMsg").innerHTML = (r && r.status === "0x1")
        ? "<span class='ok'>Purchase confirmed — FORGE is in your wallet.</span> " + txLink(h)
        : "<span class='warn'>Submitted, confirmation still pending.</span> " + txLink(h);
      setTimeout(() => { refresh(); }, 2000);
    } catch (e) { $("buyMsg").innerHTML = "<span class='bad'>Purchase failed or was rejected in the wallet.</span>"; }
  });
  $("btnBuyBnb").addEventListener("click", async () => {
    if (!provider) return connect();
    const amt = parseAmt($("buyBnb").value);
    if (amt === null || amt <= 0n) { $("buyMsg").innerHTML = "<span class='warn'>Enter a BNB amount first.</span>"; return; }
    if (S.minBuy !== null && S.bnbPrice) {
      const usdtValue = (amt * S.bnbPrice) / E18;
      if (usdtValue < S.minBuy) { $("buyMsg").innerHTML = "<span class='warn'>Below the minimum purchase of " + fmtUsdt(S.minBuy) + " of value.</span>"; return; }
    }
    try {
      $("buyMsg").textContent = "Confirm the purchase in your wallet…";
      const h = await sendTx(CT.presale, SEL.buyWithBNB, amt);
      $("buyMsg").innerHTML = "Purchase submitted. " + txLink(h);
      const r = await waitReceipt(h);
      $("buyMsg").innerHTML = (r && r.status === "0x1")
        ? "<span class='ok'>Purchase confirmed — FORGE is in your wallet.</span> " + txLink(h)
        : "<span class='warn'>Submitted, confirmation still pending.</span> " + txLink(h);
      setTimeout(() => { refresh(); }, 2000);
    } catch (e) { $("buyMsg").innerHTML = "<span class='bad'>Purchase failed or was rejected in the wallet.</span>"; }
  });

  // ---------------- claim ---------------------------------------------------------
  function updateClaimButton() {
    const a = S.acct;
    const can = !!S.account && S.finalized && S.claimsOpen && a && !a.claimed && a.claimable !== null && a.claimable > 0n;
    $("btnClaim").disabled = !can;
    $("claimHint").textContent = !S.account
      ? "Connect the wallet that holds the XP to claim."
      : !S.finalized
        ? "Conversion is not finalized yet — claiming activates after the snapshot and finalization."
        : !S.claimsOpen
          ? "Claims are not open yet."
          : a && a.claimed
            ? "This wallet has already claimed its conversion."
            : a && a.claimable !== null && a.claimable > 0n
              ? "You can claim " + fmtTok(a.claimable) + "."
              : "This wallet has no claimable FORGE (no XP, or already claimed).";
  }
  $("btnClaim").addEventListener("click", async () => {
    if (!provider) return connect();
    try {
      $("claimMsg").textContent = "Confirm the claim in your wallet…";
      const h = await sendTx(CT.convertClaim, SEL.claim, 0n);
      $("claimMsg").innerHTML = "Claim submitted. " + txLink(h);
      const r = await waitReceipt(h);
      if (r && r.status === "0x1") {
        $("claimMsg").innerHTML = "<span class='ok'>Claim confirmed — FORGE is in your wallet.</span> " + txLink(h);
        S.acct = await readAddress(S.account); paintAddress(S.acct, "Showing your connected wallet."); updateClaimButton(); refresh();
      } else $("claimMsg").innerHTML = "<span class='warn'>Submitted, confirmation still pending.</span> " + txLink(h);
    } catch (e) { $("claimMsg").innerHTML = "<span class='bad'>Claim failed or was rejected. The contract only allows one claim per wallet, after finalization, while claims are open.</span>"; }
  });

  // ---------------- swap ------------------------------------------------------------
  let swapDir = "usdt-forge"; // or "forge-usdt"
  function swapTokens() {
    const forgeIs0 = S.pairToken0 && S.pairToken0.toLowerCase() === CT.token.toLowerCase();
    const rForge = forgeIs0 ? S.res0 : S.res1, rUsdt = forgeIs0 ? S.res1 : S.res0;
    return swapDir === "usdt-forge" ? { inToken: CT.usdt, rIn: rUsdt, rOut: rForge, inName: "USDT", outName: "FORGE" }
                                    : { inToken: CT.token, rIn: rForge, rOut: rUsdt, inName: "FORGE", outName: "USDT" };
  }
  function updateSwapQuote() {
    if (!poolLive() || S.res0 === null) { $("swapQuote").textContent = "Estimated out: —"; return; }
    const amt = parseAmt($("swapIn").value);
    if (amt === null || amt <= 0n) { $("swapQuote").textContent = "Estimated out: —"; return; }
    const t = swapTokens();
    if (!t.rIn || t.rOut === null) { $("swapQuote").textContent = "Estimated out: —"; return; }
    const out = (amt * 997n * t.rOut) / (t.rIn * 1000n + amt * 997n);
    $("swapQuote").textContent = "Estimated out: " + fmtUnits(out, 4) + " " + t.outName + " (after 0.3% fee)";
    return out;
  }
  function updateSwapButtons() {
    const can = poolLive() && !!S.account;
    $("btnSwap").disabled = !can;
    $("dirUsdtForge").className = swapDir === "usdt-forge" ? "primary" : "";
    $("dirForgeUsdt").className = swapDir === "forge-usdt" ? "primary" : "";
  }
  $("dirUsdtForge").addEventListener("click", () => { swapDir = "usdt-forge"; updateSwapQuote(); updateSwapButtons(); });
  $("dirForgeUsdt").addEventListener("click", () => { swapDir = "forge-usdt"; updateSwapQuote(); updateSwapButtons(); });
  $("swapIn").addEventListener("input", updateSwapQuote);
  $("btnSwap").addEventListener("click", async () => {
    if (!provider) return connect();
    const amt = parseAmt($("swapIn").value);
    if (amt === null || amt <= 0n) { $("swapMsg").innerHTML = "<span class='warn'>Enter an amount first.</span>"; return; }
    const t = swapTokens();
    try {
      const al = await rpcBatch([{ to: t.inToken, data: SEL.allowance + addrWord(S.account) + addrWord(S.pair) }]);
      const allowance = al[0] ? wordAt(al[0], 0) : 0n;
      if (allowance < amt) {
        $("swapMsg").textContent = "Step 1 of 2: confirm the " + t.inName + " approval in your wallet…";
        const ah = await sendTx(t.inToken, SEL.approve + addrWord(S.pair) + u256(amt), 0n);
        const ar = await waitReceipt(ah);
        if (!ar || ar.status !== "0x1") { $("swapMsg").innerHTML = "<span class='bad'>Approval did not confirm. Swap cancelled.</span>"; return; }
      }
      $("swapMsg").textContent = "Confirm the swap in your wallet…";
      const h = await sendTx(S.pair, SEL.pairSwap + u256(amt) + addrWord(t.inToken) + addrWord(S.account), 0n);
      $("swapMsg").innerHTML = "Swap submitted. " + txLink(h);
      const r = await waitReceipt(h);
      $("swapMsg").innerHTML = (r && r.status === "0x1") ? "<span class='ok'>Swap confirmed.</span> " + txLink(h) : "<span class='warn'>Submitted, confirmation still pending.</span> " + txLink(h);
      setTimeout(() => { refresh(); }, 2000);
    } catch (e) { $("swapMsg").innerHTML = "<span class='bad'>Swap failed or was rejected in the wallet.</span>"; }
  });

  // ---------------- missions (MissionsHub, on-chain) ---------------------------
  // All three missions are real calls to the MissionsHub contract. The hub
  // enforces the rules itself (check-in + post: once per WIB calendar day;
  // join: once per wallet) and records each claim on-chain in the user's own
  // transaction. XP is then credited to XPPoints automatically a few minutes
  // later — button states below are painted from live hub reads, never from
  // local storage, so they are correct on any device.
  let hubDay = null, hubLastIn = null, hubLastPost = null, hubJoined = null;
  const todayStr = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const wibDateStr = (dayIdx) => {
    // Day index counts WIB days: day = (ts + 7h) / 86400, so the WIB calendar
    // date of a day index is the UTC date of (day*86400 - 7h).
    const d = new Date(Number(dayIdx) * 86400000 - 7 * 3600 * 1000);
    return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  };
  async function readHub() {
    if (!S.account || !CT.missionsHub) return;
    try {
      const r = await rpcBatch([
        { to: CT.missionsHub, data: SEL.hubCurrentDay },
        { to: CT.missionsHub, data: SEL.hubLastCheckin + addrWord(S.account) },
        { to: CT.missionsHub, data: SEL.hubLastPost + addrWord(S.account) },
        { to: CT.missionsHub, data: SEL.hubJoinClaimed + addrWord(S.account) }
      ]);
      if (r[0]) hubDay = wordAt(r[0], 0);
      if (r[1]) hubLastIn = wordAt(r[1], 0);
      if (r[2]) hubLastPost = wordAt(r[2], 0);
      if (r[3]) hubJoined = boolAt(r[3], 0);
    } catch (e) { /* keep last known state */ }
    paintCheckin(); paintJoinClaim(); paintPostClaim();
  }
  function paintCheckin() {
    $("msToday").textContent = hubDay !== null ? wibDateStr(hubDay) + " (WIB)" : todayStr();
    if (!S.account) {
      $("msWallet").textContent = "Not connected";
      $("msStatus").textContent = "Connect your wallet to check in";
      $("btnCheckin").disabled = false;
      $("btnCheckin").textContent = "Check in today";
      return;
    }
    $("msWallet").textContent = short(S.account);
    if (hubDay !== null && hubLastIn === hubDay) {
      $("msStatus").textContent = "Checked in today — +10 XP recorded on-chain, credit lands in your XP balance within a few minutes";
      $("btnCheckin").disabled = true;
      $("btnCheckin").textContent = "Checked in ✓";
    } else {
      $("msStatus").textContent = "Not checked in yet today";
      $("btnCheckin").disabled = false;
      $("btnCheckin").textContent = "Check in today";
    }
  }
  function paintJoinClaim() {
    const b = $("btnJoinClaim");
    if (!b) return;
    if (hubJoined === true) { b.disabled = true; b.textContent = "Claimed ✓"; }
    else { b.disabled = false; b.textContent = "Claim +50 XP"; }
  }
  const postClaimKey = () => "forgechain.postclaim." + (S.account || "").toLowerCase();
  function paintPostClaim() {
    // The pasted link is remembered locally as a convenience only; the claim
    // gate itself is the hub contract's per-day record.
    if (S.account) {
      try {
        const rec = JSON.parse(localStorage.getItem(postClaimKey()) || "null");
        if (rec && rec.date === todayStr() && !$("postLink").value) $("postLink").value = rec.link || "";
      } catch (e) { /* storage unavailable */ }
    }
    if (hubDay !== null && hubLastPost === hubDay) {
      $("btnPostClaim").disabled = true;
      $("btnPostClaim").textContent = "Claimed ✓";
    } else {
      $("btnPostClaim").disabled = false;
      $("btnPostClaim").textContent = "Claim +100 XP";
    }
  }
  async function missionClaim(sel, msgId, okText) {
    if (!S.account) await connect();
    if (!S.account) { $(msgId).innerHTML = "<span class='warn'>Connect your wallet first to claim.</span>"; return; }
    try {
      $(msgId).textContent = "Confirm the claim in your wallet…";
      const h = await sendTx(CT.missionsHub, sel, 0n);
      $(msgId).innerHTML = "Claim submitted. " + txLink(h);
      const r = await waitReceipt(h);
      if (r && r.status === "0x1") $(msgId).innerHTML = "<span class='ok'>" + okText + "</span> " + txLink(h);
      else if (r) $(msgId).innerHTML = "<span class='bad'>The claim transaction did not confirm — nothing was recorded, and you can try again.</span> " + txLink(h);
      else $(msgId).innerHTML = "<span class='warn'>Submitted, confirmation still pending.</span> " + txLink(h);
    } catch (e) {
      $(msgId).innerHTML = "<span class='bad'>Claim failed or was rejected in the wallet. If you already claimed this mission, the button above already shows it — states are read live from the contract.</span>";
    }
    readHub();
    setTimeout(() => { refresh(); }, 3000);
  }
  $("btnCheckin").addEventListener("click", () =>
    missionClaim(SEL.hubCheckIn, "msMsg", "Check-in confirmed on-chain — +10 XP will land in your XP balance within a few minutes."));
  $("btnJoinClaim").addEventListener("click", () =>
    missionClaim(SEL.hubClaimJoin, "joinMsg", "Join bonus confirmed on-chain — +50 XP will land in your XP balance within a few minutes."));
  $("btnPostClaim").addEventListener("click", async () => {
    if (!S.account) await connect();
    if (!S.account) { $("postMsg").innerHTML = "<span class='warn'>Connect your wallet first to claim.</span>"; return; }
    const link = $("postLink").value.trim();
    if (!/^https?:\/\/\S+$/i.test(link)) { $("postMsg").innerHTML = "<span class='warn'>Paste the link to your public post first.</span>"; return; }
    try { localStorage.setItem(postClaimKey(), JSON.stringify({ date: todayStr(), link })); } catch (e) { /* convenience only */ }
    await missionClaim(SEL.hubClaimPost, "postMsg", "Post claim confirmed on-chain — +100 XP will land in your XP balance within a few minutes.");
  });
  setInterval(() => { if (S.account) readHub(); }, 30000);

  // ---------------- boot --------------------------------------------------------------
  render();
  quotes();
  paintCheckin();
  paintJoinClaim();
  paintPostClaim();
  refresh();
  setInterval(refresh, 30000);
})();
