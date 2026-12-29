(() => {
  "use strict";

  const ADMIN_TOKEN_KEY = "club_election_admin_token";
  const SOUND_KEY = "club_election_sound_on";

  const BALLOT_CONFIG = [
    {
      id: "cat1",
      rowsContainerId: "ballotRows1",
      tallyBodyId: "tallyBody1",
      chipId: "chipCategory1",
      paperId: "ballotPaper1",
      roleLabel: "President & Secretary",
      candidates: [
        { id: "seheer", name: "Seheer" },
        { id: "abid", name: "Abid" },
        { id: "manikandan", name: "Manikandan" },
        { id: "arjun_pp", name: "Arjun PP" },
      ],
    },
    {
      id: "cat2",
      rowsContainerId: "ballotRows2",
      tallyBodyId: "tallyBody2",
      chipId: "chipCategory2",
      paperId: "ballotPaper2",
      roleLabel: "Vice President & Joint Secretary",
      candidates: [
        { id: "pranav", name: "Pranav" },
        { id: "anas", name: "Anas" },
        { id: "vishnu", name: "Vishnu" },
        { id: "arun_e", name: "Arun E" },
      ],
    },
  ];

  let soundEnabled = true;
  try {
    const savedSound = localStorage.getItem(SOUND_KEY);
    if (savedSound === "false") soundEnabled = false;
  } catch {
    // Ignore storage errors
  }

  let adminToken = "";
  try {
    adminToken = sessionStorage.getItem(ADMIN_TOKEN_KEY) || "";
  } catch {
    adminToken = "";
  }

  let adminData = {
    totalBallots: 0,
    votes: { cat1: {}, cat2: {} },
    voters: [],
  };

  let currentVoter = null; // { name, phone, phoneNorm }
  let currentSelection = { cat1: null, cat2: null };
  let isDropping = false;
  let isVerifying = false;
  let voteCompleted = false;
  let toastTimer = null;
  let audioCtx = null;

  function setAdminToken(token) {
    adminToken = token || "";
    try {
      if (adminToken) {
        sessionStorage.setItem(ADMIN_TOKEN_KEY, adminToken);
      } else {
        sessionStorage.removeItem(ADMIN_TOKEN_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }

  function normalizePhone(raw) {
    const digits = String(raw || "").replace(/\D/g, "");
    if (digits.length === 12 && digits.startsWith("91")) {
      return digits.slice(2);
    }
    if (digits.length === 11 && digits.startsWith("0")) {
      return digits.slice(1);
    }
    return digits;
  }

  function formatDisplayPhone(normDigits) {
    if (normDigits.length === 10) {
      return `${normDigits.slice(0, 5)} ${normDigits.slice(5)}`;
    }
    return normDigits;
  }

  function formatTime(isoString) {
    if (!isoString) return "—";
    try {
      return new Date(isoString).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      });
    } catch {
      return "—";
    }
  }

  async function apiRequest(url, options = {}) {
    const headers = Object.assign({ "Content-Type": "application/json" }, options.headers || {});
    if (adminToken && options.auth) {
      headers.Authorization = `Bearer ${adminToken}`;
    }

    let response;
    try {
      response = await fetch(url, {
        method: options.method || "GET",
        headers,
        body: options.body ? JSON.stringify(options.body) : undefined,
        cache: "no-store",
      });
    } catch {
      const err = new Error("Cannot reach election server. Please check your internet connection.");
      err.status = 0;
      throw err;
    }

    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }

    if (!response.ok) {
      const err = new Error(payload.error || `Request failed (${response.status})`);
      err.status = response.status;
      throw err;
    }
    return payload;
  }

  // Classic four-way circular ballot rubber-stamp seal
  function createSealSvg() {
    return `
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" stroke-width="3.6" stroke-dasharray="10 3 16 2.5 8 2.5" />
        <circle cx="50" cy="50" r="37" fill="none" stroke="currentColor" stroke-width="1.8" />
        <circle cx="50" cy="50" r="24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 3" />
        <g fill="currentColor" transform="translate(50 50)">
          <g transform="rotate(0)">
            <rect x="-2.1" y="-17.5" width="4.2" height="17.5" />
            <polygon points="0,-24 -6.8,-14 6.8,-14" />
          </g>
          <g transform="rotate(90)">
            <rect x="-2.1" y="-17.5" width="4.2" height="17.5" />
            <polygon points="0,-24 -6.8,-14 6.8,-14" />
          </g>
          <g transform="rotate(180)">
            <rect x="-2.1" y="-17.5" width="4.2" height="17.5" />
            <polygon points="0,-24 -6.8,-14 6.8,-14" />
          </g>
          <g transform="rotate(270)">
            <rect x="-2.1" y="-17.5" width="4.2" height="17.5" />
            <polygon points="0,-24 -6.8,-14 6.8,-14" />
          </g>
          <circle cx="0" cy="0" r="5" />
        </g>
        <text x="50" y="22" text-anchor="middle" font-family="Courier New, monospace" font-size="7.2" font-weight="bold" letter-spacing="1.6" fill="currentColor">VOTED</text>
        <text x="50" y="83" text-anchor="middle" font-family="Courier New, monospace" font-size="6.6" font-weight="bold" letter-spacing="1.4" fill="currentColor">SEAL</text>
      </svg>
    `;
  }

  // Synthesize tactile rubber-stamp sounds offline via Web Audio API
  function ensureAudio() {
    if (!soundEnabled) return null;
    try {
      if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) audioCtx = new AudioContextClass();
      }
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume();
      }
      return audioCtx;
    } catch {
      return null;
    }
  }

  function playStampSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.085);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);

    const bufferSize = Math.floor(ctx.sampleRate * 0.045);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.25));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 950;
    filter.Q.value = 0.8;

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.16, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);
  }

  function playRejectSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.12].forEach((offset) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(160, now + offset);
      osc.frequency.exponentialRampToValueAtTime(110, now + offset + 0.09);
      g.gain.setValueAtTime(0.08, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.11);
    });
  }

  function playBallotDropSound() {
    const ctx = ensureAudio();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.1].forEach((offset) => {
      const len = Math.floor(ctx.sampleRate * 0.18);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        ch[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.setValueAtTime(1400, now + offset);
      filter.frequency.exponentialRampToValueAtTime(320, now + offset + 0.18);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.12, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.18);

      src.connect(filter);
      filter.connect(g);
      g.connect(ctx.destination);
      src.start(now + offset);
    });
  }

  function formatSerial(num) {
    return String(num).padStart(4, "0");
  }

  function renderBallotRows() {
    BALLOT_CONFIG.forEach((cat) => {
      const container = document.getElementById(cat.rowsContainerId);
      container.innerHTML = "";

      cat.candidates.forEach((cand, idx) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "candidate-row";
        btn.dataset.category = cat.id;
        btn.dataset.candidate = cand.id;
        btn.setAttribute("role", "radio");
        btn.setAttribute("aria-checked", "false");
        btn.setAttribute("aria-label", `${cand.name} for ${cat.roleLabel}`);

        btn.innerHTML = `
          <span class="cell-sl">${idx + 1}</span>
          <span class="cell-name">
            <span class="cand-name">${cand.name}</span>
          </span>
          <span class="cell-mark">
            <span class="mark-placeholder">Stamp Here</span>
          </span>
        `;

        btn.addEventListener("click", () => handleStampClick(cat.id, cand.id, btn));
        container.appendChild(btn);
      });
    });
  }

  function showGateAlert(stampLabel, message) {
    const alertBox = document.getElementById("gateAlert");
    document.getElementById("gateAlertStamp").textContent = stampLabel;
    document.getElementById("gateAlertMsg").textContent = message;
    alertBox.hidden = false;
    alertBox.style.animation = "none";
    void alertBox.offsetWidth;
    alertBox.style.animation = "";
  }

  function hideGateAlert() {
    document.getElementById("gateAlert").hidden = true;
    document.getElementById("voterNameInput").classList.remove("input-error");
    document.getElementById("voterPhoneInput").classList.remove("input-error");
  }

  function showAdminAlert(message) {
    const box = document.getElementById("adminAlert");
    document.getElementById("adminAlertMsg").textContent = message;
    box.hidden = false;
  }

  function hideAdminAlert() {
    document.getElementById("adminAlert").hidden = true;
  }

  async function handleVoterVerify(e) {
    e.preventDefault();
    if (isDropping || isVerifying) return;

    hideGateAlert();

    const nameInput = document.getElementById("voterNameInput");
    const phoneInput = document.getElementById("voterPhoneInput");
    const verifyBtn = document.getElementById("verifyVoterBtn");
    const name = nameInput.value.trim().replace(/\s+/g, " ");
    const phoneNorm = normalizePhone(phoneInput.value);

    if (name.length < 2) {
      nameInput.classList.add("input-error");
      showGateAlert("REQUIRED", "Please enter your full name.");
      playRejectSound();
      nameInput.focus();
      return;
    }

    if (phoneNorm.length < 10 || phoneNorm.length > 15) {
      phoneInput.classList.add("input-error");
      showGateAlert("INVALID", "Please enter a valid phone number (at least 10 digits).");
      playRejectSound();
      phoneInput.focus();
      return;
    }

    isVerifying = true;
    verifyBtn.disabled = true;
    verifyBtn.textContent = "Checking...";

    try {
      const data = await apiRequest("/api/check-phone", {
        method: "POST",
        body: { phone: phoneNorm },
      });

      if (data.alreadyVoted) {
        phoneInput.classList.add("input-error");
        showGateAlert(
          "ALREADY VOTED",
          `Phone ${formatDisplayPhone(phoneNorm)} has already cast a vote. Multiple votes are not allowed.`
        );
        playRejectSound();
        phoneInput.select();
        return;
      }

      voteCompleted = false;
      currentVoter = {
        name,
        phone: formatDisplayPhone(phoneNorm),
        phoneNorm,
      };
      clearCurrentBallots();
      playStampSound();

      const desk = document.getElementById("ballotDesk");
      desk.classList.remove("fresh-in");
      void desk.offsetWidth;
      desk.classList.add("fresh-in");

      updateBoothUI();
    } catch (err) {
      showGateAlert("ERROR", err.message || "Could not verify phone number right now.");
      playRejectSound();
    } finally {
      isVerifying = false;
      verifyBtn.disabled = false;
      verifyBtn.textContent = "Verify & Issue Ballots";
    }
  }

  function resetCurrentVoter(focusName = true) {
    if (isDropping) return;
    currentVoter = null;
    voteCompleted = false;
    clearCurrentBallots();
    hideGateAlert();
    updateBoothUI();
    if (focusName) {
      document.getElementById("voterNameInput").focus();
    }
  }

  function handleStampClick(catId, candId, rowEl) {
    if (isDropping || !currentVoter) return;

    const catConfig = BALLOT_CONFIG.find((c) => c.id === catId);
    const container = document.getElementById(catConfig.rowsContainerId);

    container.querySelectorAll(".candidate-row").forEach((r) => {
      r.classList.remove("selected");
      r.setAttribute("aria-checked", "false");
      r.querySelectorAll(".seal-mark, .ink-puff").forEach((el) => el.remove());
    });

    currentSelection[catId] = candId;
    rowEl.classList.add("selected");
    rowEl.setAttribute("aria-checked", "true");

    const markCell = rowEl.querySelector(".cell-mark");
    const rot = (Math.random() * 24 - 12).toFixed(1);
    const ox = (Math.random() * 8 - 4).toFixed(1);
    const oy = (Math.random() * 6 - 3).toFixed(1);

    const puff = document.createElement("span");
    puff.className = "ink-puff";
    markCell.appendChild(puff);
    puff.addEventListener("animationend", () => puff.remove());

    const seal = document.createElement("span");
    seal.className = "seal-mark";
    seal.style.setProperty("--rot", `${rot}deg`);
    seal.style.setProperty("--ox", `${ox}px`);
    seal.style.setProperty("--oy", `${oy}px`);
    seal.innerHTML = createSealSvg();
    markCell.appendChild(seal);

    const paperEl = document.getElementById(catConfig.paperId);
    paperEl.classList.remove("stamp-thud");
    void paperEl.offsetWidth;
    paperEl.classList.add("stamp-thud");

    playStampSound();
    updateBoothUI();
  }

  function clearCurrentBallots() {
    if (isDropping) return;
    currentSelection = { cat1: null, cat2: null };
    document.querySelectorAll(".candidate-row").forEach((r) => {
      r.classList.remove("selected");
      r.setAttribute("aria-checked", "false");
      r.querySelectorAll(".seal-mark, .ink-puff").forEach((el) => el.remove());
    });
    updateBoothUI();
  }

  function updateBoothUI() {
    const isVerified = Boolean(currentVoter);
    const has1 = Boolean(currentSelection.cat1);
    const has2 = Boolean(currentSelection.cat2);
    const bothReady = isVerified && has1 && has2;

    const gate = document.getElementById("voterGate");
    const thankCard = document.getElementById("thankYouCard");
    const strip = document.getElementById("verifiedStrip");
    const desk = document.getElementById("ballotDesk");
    const dropZone = document.getElementById("dropZone");

    gate.hidden = isVerified || voteCompleted;
    thankCard.hidden = !voteCompleted;
    strip.hidden = !isVerified;
    desk.classList.toggle("ballot-locked", !isVerified);
    desk.setAttribute("aria-hidden", String(!isVerified));
    dropZone.hidden = !isVerified;

    if (isVerified) {
      document.getElementById("verifiedVoterName").textContent = currentVoter.name;
      document.getElementById("verifiedVoterPhone").textContent = currentVoter.phone;
    }

    document.getElementById("chipVerified").classList.toggle("verified-ok", isVerified || voteCompleted);
    document.getElementById("chipCategory1").classList.toggle("stamped", has1 || voteCompleted);
    document.getElementById("chipCategory2").classList.toggle("stamped", has2 || voteCompleted);

    const statusInstruction = document.getElementById("statusInstruction");
    if (voteCompleted) {
      statusInstruction.innerHTML = "Your <strong>2 votes</strong> have been securely recorded.";
    } else if (!isVerified) {
      statusInstruction.innerHTML =
        "Verify your <strong>name &amp; phone number</strong> first to receive your ballot papers.";
    } else {
      statusInstruction.innerHTML =
        "Stamp <strong>1 seal</strong> on each ballot paper below (2 votes total).";
    }

    const castBtn = document.getElementById("castBallotBtn");
    const clearBtn = document.getElementById("clearCurrentBtn");
    const hint = document.getElementById("dropHint");

    castBtn.disabled = !bothReady || isDropping;
    clearBtn.disabled = (!has1 && !has2) || isDropping;

    if (isDropping) {
      hint.textContent = "Recording your ballot securely...";
      hint.classList.add("ready");
    } else if (bothReady) {
      hint.textContent = "Both votes stamped! Click Drop Ballot in Box to submit.";
      hint.classList.add("ready");
    } else if (has1 && !has2) {
      hint.textContent = "1 of 2 votes stamped — now stamp Ballot II (Vice President & Joint Secretary).";
      hint.classList.remove("ready");
    } else if (!has1 && has2) {
      hint.textContent = "1 of 2 votes stamped — now stamp Ballot I (President & Secretary).";
      hint.classList.remove("ready");
    } else {
      hint.textContent = "Select one candidate in both ballot papers to cast your votes.";
      hint.classList.remove("ready");
    }
  }

  async function castCurrentBallot() {
    if (isDropping) return;
    if (!currentVoter || !currentSelection.cat1 || !currentSelection.cat2) return;

    isDropping = true;
    updateBoothUI();

    const p1 = document.getElementById("ballotPaper1");
    const p2 = document.getElementById("ballotPaper2");
    const desk = document.getElementById("ballotDesk");
    const submittedVoterName = currentVoter.name;

    try {
      await apiRequest("/api/vote", {
        method: "POST",
        body: {
          name: currentVoter.name,
          phone: currentVoter.phoneNorm,
          cat1: currentSelection.cat1,
          cat2: currentSelection.cat2,
        },
      });

      // Server confirmed & saved atomically! Play stamp + ballot drop animation
      p1.classList.add("show-cast");
      p2.classList.add("show-cast");
      playStampSound();

      setTimeout(() => {
        desk.classList.add("dropping");
        playBallotDropSound();
      }, 340);

      setTimeout(() => {
        p1.classList.remove("show-cast");
        p2.classList.remove("show-cast");
        desk.classList.remove("dropping");

        currentSelection = { cat1: null, cat2: null };
        currentVoter = null;
        voteCompleted = true;
        document.querySelectorAll(".candidate-row").forEach((r) => {
          r.classList.remove("selected");
          r.setAttribute("aria-checked", "false");
          r.querySelectorAll(".seal-mark, .ink-puff").forEach((el) => el.remove());
        });

        document.getElementById("voterNameInput").value = "";
        document.getElementById("voterPhoneInput").value = "";
        document.getElementById("thankVoterName").textContent = submittedVoterName;
        hideGateAlert();

        isDropping = false;
        updateBoothUI();
        showToast("Vote cast successfully!");
      }, 980);
    } catch (err) {
      isDropping = false;
      playRejectSound();

      if (err.status === 409) {
        currentVoter = null;
        voteCompleted = false;
        clearCurrentBallots();
        showGateAlert(
          "ALREADY VOTED",
          err.message || "This phone number has already cast a vote. Multiple votes are not allowed."
        );
      } else {
        showToast(err.message || "Could not submit ballot. Please try again.");
      }
      updateBoothUI();
    }
  }

  function renderVoterRegister(filterQuery = "") {
    const body = document.getElementById("voterListBody");
    const emptyEl = document.getElementById("voterListEmpty");
    const countBadge = document.getElementById("voterListCount");

    const voters = adminData.voters || [];
    countBadge.textContent = String(voters.length);
    body.innerHTML = "";

    const q = filterQuery.trim().toLowerCase();
    const qDigits = normalizePhone(filterQuery);

    const filtered = voters.filter((v) => {
      if (!q) return true;
      if (v.name.toLowerCase().includes(q)) return true;
      if (v.phone.toLowerCase().includes(q)) return true;
      if (qDigits && v.phoneNorm.includes(qDigits)) return true;
      return false;
    });

    if (filtered.length === 0) {
      emptyEl.hidden = false;
      emptyEl.textContent =
        voters.length === 0
          ? "No voters have cast a ballot yet."
          : "No voters match your search.";
      return;
    }

    emptyEl.hidden = true;
    filtered.forEach((v) => {
      const tr = document.createElement("tr");

      const tdNo = document.createElement("td");
      tdNo.className = "td-no";
      tdNo.textContent = formatSerial(v.serial);

      const tdName = document.createElement("td");
      tdName.className = "td-name";
      tdName.textContent = v.name;

      const tdPhone = document.createElement("td");
      tdPhone.className = "td-phone";
      tdPhone.textContent = v.phone;

      const tdTime = document.createElement("td");
      tdTime.className = "td-time";
      tdTime.textContent = formatTime(v.timestamp);

      tr.appendChild(tdNo);
      tr.appendChild(tdName);
      tr.appendChild(tdPhone);
      tr.appendChild(tdTime);
      body.appendChild(tr);
    });
  }

  function renderTallySheet() {
    document.getElementById("totalBallotsCast").textContent = String(adminData.totalBallots || 0);

    BALLOT_CONFIG.forEach((cat) => {
      const tbody = document.getElementById(cat.tallyBodyId);
      tbody.innerHTML = "";

      cat.candidates.forEach((cand, idx) => {
        const count = adminData.votes?.[cat.id]?.[cand.id] || 0;
        const tr = document.createElement("tr");
        tr.innerHTML = `
          <td class="td-no">${idx + 1}</td>
          <td class="td-name">${cand.name}</td>
          <td class="td-votes"><span class="vote-number">${count}</span></td>
        `;
        tbody.appendChild(tr);
      });
    });

    const searchInput = document.getElementById("voterSearchInput");
    renderVoterRegister(searchInput ? searchInput.value : "");
  }

  function updateAdminUI() {
    const loggedIn = Boolean(adminToken);
    document.getElementById("adminLoginCard").hidden = loggedIn;
    document.getElementById("tallySheet").hidden = !loggedIn;
  }

  async function loadAdminResults(showSpinnerToast = false) {
    if (!adminToken) {
      updateAdminUI();
      return;
    }

    const refreshBtn = document.getElementById("refreshResultsBtn");
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Loading...";

    try {
      const data = await apiRequest("/api/admin/results", {
        method: "GET",
        auth: true,
      });
      adminData = data;
      updateAdminUI();
      renderTallySheet();
      if (showSpinnerToast) showToast("Live totals refreshed from database.");
    } catch (err) {
      if (err.status === 401) {
        setAdminToken("");
        updateAdminUI();
        showAdminAlert("Your admin session expired. Please sign in again.");
      } else {
        showToast(err.message || "Failed to load results.");
      }
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = "Refresh Live";
    }
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    hideAdminAlert();

    const pwInput = document.getElementById("adminPasswordInput");
    const loginBtn = document.getElementById("adminLoginBtn");
    const password = pwInput.value;

    if (!password) {
      showAdminAlert("Please enter the admin password.");
      pwInput.focus();
      return;
    }

    loginBtn.disabled = true;
    loginBtn.textContent = "Signing in...";

    try {
      const res = await apiRequest("/api/admin/login", {
        method: "POST",
        body: { password },
      });
      setAdminToken(res.token);
      pwInput.value = "";
      updateAdminUI();
      await loadAdminResults(false);
    } catch (err) {
      showAdminAlert(err.message || "Incorrect admin password.");
      playRejectSound();
      pwInput.select();
    } finally {
      loginBtn.disabled = false;
      loginBtn.textContent = "Unlock Results";
    }
  }

  function handleAdminLogout() {
    setAdminToken("");
    adminData = { totalBallots: 0, votes: { cat1: {}, cat2: {} }, voters: [] };
    document.getElementById("voterSearchInput").value = "";
    hideAdminAlert();
    updateAdminUI();
    showToast("Admin results locked.");
  }

  function showToast(message) {
    const banner = document.getElementById("toastBanner");
    document.getElementById("toastText").textContent = message;
    banner.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      banner.classList.remove("visible");
    }, 3100);
  }

  function switchView(viewName) {
    const isVote = viewName === "vote";
    document.getElementById("voteView").classList.toggle("active", isVote);
    document.getElementById("resultsView").classList.toggle("active", !isVote);
    document.getElementById("tabVoteBtn").classList.toggle("active", isVote);
    document.getElementById("tabResultsBtn").classList.toggle("active", !isVote);

    if (!isVote) {
      updateAdminUI();
      if (adminToken) {
        loadAdminResults(false);
      } else {
        setTimeout(() => document.getElementById("adminPasswordInput").focus(), 50);
      }
    }
  }

  function updateSoundButton() {
    const btn = document.getElementById("soundToggleBtn");
    const label = document.getElementById("soundLabel");
    const icon = document.getElementById("soundIcon");
    btn.setAttribute("aria-pressed", String(soundEnabled));
    label.textContent = soundEnabled ? "Sound On" : "Muted";
    icon.innerHTML = soundEnabled
      ? `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
           <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
           <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
           <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
         </svg>`
      : `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
           <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
           <line x1="23" y1="9" x2="17" y2="15"></line>
           <line x1="17" y1="9" x2="23" y2="15"></line>
         </svg>`;
  }

  function openResetModal() {
    if (!adminToken) return;
    document.getElementById("resetBallotCount").textContent = String(adminData.totalBallots || 0);
    const modal = document.getElementById("resetModal");
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
  }

  function closeResetModal() {
    const modal = document.getElementById("resetModal");
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  async function confirmReset() {
    if (!adminToken) return;
    const btn = document.getElementById("confirmResetBtn");
    btn.disabled = true;
    btn.textContent = "Resetting...";

    try {
      await apiRequest("/api/admin/reset", {
        method: "POST",
        auth: true,
      });
      adminData = { totalBallots: 0, votes: { cat1: {}, cat2: {} }, voters: [] };
      document.getElementById("voterSearchInput").value = "";
      renderTallySheet();
      closeResetModal();
      showToast("All votes and voter register erased from database.");
    } catch (err) {
      closeResetModal();
      if (err.status === 401) {
        setAdminToken("");
        updateAdminUI();
        showAdminAlert("Admin session expired. Please sign in again.");
      } else {
        showToast(err.message || "Failed to reset election.");
      }
    } finally {
      btn.disabled = false;
      btn.textContent = "Yes, Erase All Votes";
    }
  }

  function bindEvents() {
    document.getElementById("tabVoteBtn").addEventListener("click", () => switchView("vote"));
    document.getElementById("tabResultsBtn").addEventListener("click", () => switchView("results"));
    document.getElementById("backToVoteBtn").addEventListener("click", () => switchView("vote"));
    document.getElementById("printTallyBtn").addEventListener("click", () => window.print());
    document.getElementById("refreshResultsBtn").addEventListener("click", () => loadAdminResults(true));
    document.getElementById("adminLogoutBtn").addEventListener("click", handleAdminLogout);

    document.getElementById("adminLoginForm").addEventListener("submit", handleAdminLogin);
    document.getElementById("adminPasswordInput").addEventListener("input", hideAdminAlert);

    document.getElementById("voterForm").addEventListener("submit", handleVoterVerify);
    document.getElementById("changeVoterBtn").addEventListener("click", () => resetCurrentVoter(true));
    document.getElementById("nextVoterBtn").addEventListener("click", () => resetCurrentVoter(true));
    document.getElementById("voterNameInput").addEventListener("input", hideGateAlert);
    document.getElementById("voterPhoneInput").addEventListener("input", hideGateAlert);
    document.getElementById("voterSearchInput").addEventListener("input", (e) => {
      renderVoterRegister(e.target.value);
    });

    document.getElementById("clearCurrentBtn").addEventListener("click", clearCurrentBallots);
    document.getElementById("castBallotBtn").addEventListener("click", castCurrentBallot);

    document.getElementById("soundToggleBtn").addEventListener("click", () => {
      soundEnabled = !soundEnabled;
      try {
        localStorage.setItem(SOUND_KEY, String(soundEnabled));
      } catch {
        // Ignore storage errors
      }
      updateSoundButton();
    });

    document.getElementById("openResetBtn").addEventListener("click", openResetModal);
    document.getElementById("cancelResetBtn").addEventListener("click", closeResetModal);
    document.getElementById("confirmResetBtn").addEventListener("click", confirmReset);

    document.getElementById("resetModal").addEventListener("click", (e) => {
      if (e.target.id === "resetModal") closeResetModal();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeResetModal();
    });
  }

  // Initialize
  renderBallotRows();
  updateSoundButton();
  updateBoothUI();
  updateAdminUI();
  bindEvents();
})();
