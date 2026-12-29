(() => {
  "use strict";

  const STORAGE_KEY = "club_election_ballot_v1";

  const BALLOT_CONFIG = [
    {
      id: "cat1",
      rowsContainerId: "ballotRows1",
      tallyBodyId: "tallyBody1",
      chipId: "chipCategory1",
      paperId: "ballotPaper1",
      stubSerialId: "stubSerial1",
      roman: "I",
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
      stubSerialId: "stubSerial2",
      roman: "II",
      roleLabel: "Vice President & Joint Secretary",
      candidates: [
        { id: "pranav", name: "Pranav" },
        { id: "anas", name: "Anas" },
        { id: "vishnu", name: "Vishnu" },
        { id: "arun_e", name: "Arun E" },
      ],
    },
  ];

  function createEmptyState() {
    const votes = {};
    BALLOT_CONFIG.forEach((cat) => {
      votes[cat.id] = {};
      cat.candidates.forEach((cand) => {
        votes[cat.id][cand.id] = 0;
      });
    });
    return {
      totalBallots: 0,
      votes,
      voters: [],
      soundEnabled: true,
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyState();
      const parsed = JSON.parse(raw);
      const base = createEmptyState();
      if (typeof parsed.totalBallots === "number" && parsed.totalBallots >= 0) {
        base.totalBallots = Math.floor(parsed.totalBallots);
      }
      if (typeof parsed.soundEnabled === "boolean") {
        base.soundEnabled = parsed.soundEnabled;
      }
      if (Array.isArray(parsed.voters)) {
        base.voters = parsed.voters
          .filter((v) => v && typeof v.name === "string" && typeof v.phoneNorm === "string")
          .map((v, i) => ({
            serial: typeof v.serial === "number" ? v.serial : i + 1,
            name: v.name,
            phone: typeof v.phone === "string" ? v.phone : v.phoneNorm,
            phoneNorm: v.phoneNorm,
            timestamp: typeof v.timestamp === "string" ? v.timestamp : "",
          }));
      }
      BALLOT_CONFIG.forEach((cat) => {
        cat.candidates.forEach((cand) => {
          const val = parsed?.votes?.[cat.id]?.[cand.id];
          if (typeof val === "number" && val >= 0) {
            base.votes[cat.id][cand.id] = Math.floor(val);
          }
        });
      });
      return base;
    } catch {
      return createEmptyState();
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in restricted browsing modes
    }
  }

  let state = loadState();
  let currentVoter = null; // { name, phone, phoneNorm }
  let currentSelection = { cat1: null, cat2: null };
  let isDropping = false;
  let toastTimer = null;
  let audioCtx = null;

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

  function findVoterByPhone(phoneNorm) {
    return state.voters.find((v) => v.phoneNorm === phoneNorm) || null;
  }

  // Classic Indian ballot rubber-stamp seal SVG (crossed-arrow pinwheel inside notched circular seal)
  function createSealSvg() {
    return `
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="45" fill="none" stroke="currentColor" stroke-width="3.6" stroke-dasharray="10 3 16 2.5 8 2.5" />
        <circle cx="50" cy="50" r="37" fill="none" stroke="currentColor" stroke-width="1.8" />
        <circle cx="50" cy="50" r="24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-dasharray="5 3" />
        <!-- Classic four-way circular ballot rubber-stamp seal -->
        <g fill="currentColor" transform="translate(50 50)">
          <!-- Four arrowed arms aligned at 0, 90, 180, 270 deg -->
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
        <!-- Tiny stamped labels around ring -->
        <text x="50" y="22" text-anchor="middle" font-family="Courier New, monospace" font-size="7.2" font-weight="bold" letter-spacing="1.6" fill="currentColor">VOTED</text>
        <text x="50" y="83" text-anchor="middle" font-family="Courier New, monospace" font-size="6.6" font-weight="bold" letter-spacing="1.4" fill="currentColor">SEAL</text>
      </svg>
    `;
  }

  // Synthesize a tactile rubber-stamp "thud" sound offline via Web Audio API
  function ensureAudio() {
    if (!state.soundEnabled) return null;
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

    // Low woody table thud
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

    // Subtle crisp paper slap noise burst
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

    // Two soft paper-slide swooshes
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

  function handleVoterVerify(e) {
    e.preventDefault();
    if (isDropping) return;

    hideGateAlert();

    const nameInput = document.getElementById("voterNameInput");
    const phoneInput = document.getElementById("voterPhoneInput");
    const name = nameInput.value.trim().replace(/\s+/g, " ");
    const phoneNorm = normalizePhone(phoneInput.value);

    if (name.length < 2) {
      nameInput.classList.add("input-error");
      showGateAlert("REQUIRED", "Please enter the voter's full name.");
      playRejectSound();
      nameInput.focus();
      return;
    }

    if (phoneNorm.length < 10) {
      phoneInput.classList.add("input-error");
      showGateAlert("INVALID", "Please enter a valid phone number (at least 10 digits).");
      playRejectSound();
      phoneInput.focus();
      return;
    }

    const existing = findVoterByPhone(phoneNorm);
    if (existing) {
      phoneInput.classList.add("input-error");
      const when = existing.timestamp ? ` at ${formatTime(existing.timestamp)}` : "";
      showGateAlert(
        "ALREADY VOTED",
        `Phone ${formatDisplayPhone(phoneNorm)} already cast a vote (as "${existing.name}"${when}). Multiple votes are not allowed.`
      );
      playRejectSound();
      phoneInput.select();
      return;
    }

    // Verified! Issue fresh blank ballots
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
  }

  function resetCurrentVoter(focusName = true) {
    if (isDropping) return;
    currentVoter = null;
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

    // Clear previous seal in this ballot paper (strictly 1 vote per category)
    container.querySelectorAll(".candidate-row").forEach((r) => {
      r.classList.remove("selected");
      r.setAttribute("aria-checked", "false");
      r.querySelectorAll(".seal-mark, .ink-puff").forEach((el) => el.remove());
    });

    currentSelection[catId] = candId;
    rowEl.classList.add("selected");
    rowEl.setAttribute("aria-checked", "true");

    const markCell = rowEl.querySelector(".cell-mark");

    // Natural slight random offset & tilt so every stamp feels hand-pressed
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

    // Paper thud micro-shake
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
    const nextSerial = formatSerial(state.totalBallots + 1);
    document.getElementById("currentVoterNo").textContent = nextSerial;
    document.getElementById("stubSerial1").textContent = nextSerial;
    document.getElementById("stubSerial2").textContent = nextSerial;
    document.getElementById("navTotalBallots").textContent = String(state.totalBallots);

    const isVerified = Boolean(currentVoter);
    const has1 = Boolean(currentSelection.cat1);
    const has2 = Boolean(currentSelection.cat2);
    const bothReady = isVerified && has1 && has2;

    // Toggle verification gate vs ballots
    const gate = document.getElementById("voterGate");
    const strip = document.getElementById("verifiedStrip");
    const desk = document.getElementById("ballotDesk");
    const dropZone = document.getElementById("dropZone");

    gate.hidden = isVerified;
    strip.hidden = !isVerified;
    desk.classList.toggle("ballot-locked", !isVerified);
    desk.setAttribute("aria-hidden", String(!isVerified));
    dropZone.hidden = !isVerified;

    if (isVerified) {
      document.getElementById("verifiedVoterName").textContent = currentVoter.name;
      document.getElementById("verifiedVoterPhone").textContent = currentVoter.phone;
    }

    document.getElementById("chipVerified").classList.toggle("verified-ok", isVerified);
    document.getElementById("chipCategory1").classList.toggle("stamped", has1);
    document.getElementById("chipCategory2").classList.toggle("stamped", has2);

    const statusInstruction = document.getElementById("statusInstruction");
    if (!isVerified) {
      statusInstruction.innerHTML =
        "Verify voter <strong>name &amp; phone number</strong> first to issue ballot papers.";
    } else {
      statusInstruction.innerHTML =
        "Stamp <strong>1 seal</strong> on each ballot paper below (2 votes total).";
    }

    const castBtn = document.getElementById("castBallotBtn");
    const clearBtn = document.getElementById("clearCurrentBtn");
    const hint = document.getElementById("dropHint");

    castBtn.disabled = !bothReady || isDropping;
    clearBtn.disabled = (!has1 && !has2) || isDropping;

    if (bothReady) {
      hint.textContent = "Both votes stamped! Click Drop Ballot in Box to cast your vote.";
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

  function castCurrentBallot() {
    if (isDropping) return;
    if (!currentVoter || !currentSelection.cat1 || !currentSelection.cat2) return;

    // Defense-in-depth duplicate check before recording vote
    if (findVoterByPhone(currentVoter.phoneNorm)) {
      resetCurrentVoter(false);
      showGateAlert("ALREADY VOTED", "This phone number has already cast a vote.");
      playRejectSound();
      return;
    }

    isDropping = true;
    updateBoothUI();

    const p1 = document.getElementById("ballotPaper1");
    const p2 = document.getElementById("ballotPaper2");
    const desk = document.getElementById("ballotDesk");

    // Step 1: Stamp "CAST" counter-seal across both papers
    p1.classList.add("show-cast");
    p2.classList.add("show-cast");
    playStampSound();

    // Commit vote counts separately from voter register (secret ballot)
    state.votes.cat1[currentSelection.cat1] += 1;
    state.votes.cat2[currentSelection.cat2] += 1;
    state.totalBallots += 1;
    const castSerialNum = state.totalBallots;
    const castNumber = formatSerial(castSerialNum);
    const castVoterName = currentVoter.name;

    state.voters.push({
      serial: castSerialNum,
      name: currentVoter.name,
      phone: currentVoter.phone,
      phoneNorm: currentVoter.phoneNorm,
      timestamp: new Date().toISOString(),
    });

    saveState();
    renderTallySheet();

    // Step 2: Slide both papers down into the ballot box slot
    setTimeout(() => {
      desk.classList.add("dropping");
      playBallotDropSound();
    }, 340);

    // Step 3: Return to voter verification register for next person
    setTimeout(() => {
      p1.classList.remove("show-cast");
      p2.classList.remove("show-cast");
      desk.classList.remove("dropping");

      currentSelection = { cat1: null, cat2: null };
      currentVoter = null;
      document.querySelectorAll(".candidate-row").forEach((r) => {
        r.classList.remove("selected");
        r.setAttribute("aria-checked", "false");
        r.querySelectorAll(".seal-mark, .ink-puff").forEach((el) => el.remove());
      });

      document.getElementById("voterNameInput").value = "";
      document.getElementById("voterPhoneInput").value = "";
      hideGateAlert();

      isDropping = false;
      updateBoothUI();
      document.getElementById("voterNameInput").focus();
      showToast(`Ballot #${castNumber} cast by ${castVoterName}. Ready for next voter.`);
    }, 980);
  }

  function renderVoterRegister(filterQuery = "") {
    const body = document.getElementById("voterListBody");
    const emptyEl = document.getElementById("voterListEmpty");
    const countBadge = document.getElementById("voterListCount");

    countBadge.textContent = String(state.voters.length);
    body.innerHTML = "";

    const q = filterQuery.trim().toLowerCase();
    const qDigits = normalizePhone(filterQuery);

    const filtered = state.voters.filter((v) => {
      if (!q) return true;
      if (v.name.toLowerCase().includes(q)) return true;
      if (v.phone.toLowerCase().includes(q)) return true;
      if (qDigits && v.phoneNorm.includes(qDigits)) return true;
      return false;
    });

    if (filtered.length === 0) {
      emptyEl.hidden = false;
      emptyEl.textContent =
        state.voters.length === 0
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
    document.getElementById("totalBallotsCast").textContent = String(state.totalBallots);
    document.getElementById("navTotalBallots").textContent = String(state.totalBallots);

    BALLOT_CONFIG.forEach((cat) => {
      const tbody = document.getElementById(cat.tallyBodyId);
      tbody.innerHTML = "";

      cat.candidates.forEach((cand, idx) => {
        const count = state.votes[cat.id][cand.id] || 0;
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

  function showToast(message) {
    const banner = document.getElementById("toastBanner");
    document.getElementById("toastText").textContent = message;
    banner.classList.add("visible");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      banner.classList.remove("visible");
    }, 2900);
  }

  function switchView(viewName) {
    const isVote = viewName === "vote";
    document.getElementById("voteView").classList.toggle("active", isVote);
    document.getElementById("resultsView").classList.toggle("active", !isVote);
    document.getElementById("tabVoteBtn").classList.toggle("active", isVote);
    document.getElementById("tabResultsBtn").classList.toggle("active", !isVote);

    if (!isVote) {
      renderTallySheet();
    }
  }

  function updateSoundButton() {
    const btn = document.getElementById("soundToggleBtn");
    const label = document.getElementById("soundLabel");
    const icon = document.getElementById("soundIcon");
    btn.setAttribute("aria-pressed", String(state.soundEnabled));
    label.textContent = state.soundEnabled ? "Sound On" : "Muted";
    icon.innerHTML = state.soundEnabled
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
    document.getElementById("resetBallotCount").textContent = String(state.totalBallots);
    const modal = document.getElementById("resetModal");
    modal.hidden = false;
    modal.setAttribute("aria-hidden", "false");
  }

  function closeResetModal() {
    const modal = document.getElementById("resetModal");
    modal.hidden = true;
    modal.setAttribute("aria-hidden", "true");
  }

  function confirmReset() {
    const keepSound = state.soundEnabled;
    state = createEmptyState();
    state.soundEnabled = keepSound;
    currentVoter = null;
    saveState();
    document.getElementById("voterNameInput").value = "";
    document.getElementById("voterPhoneInput").value = "";
    document.getElementById("voterSearchInput").value = "";
    hideGateAlert();
    clearCurrentBallots();
    renderTallySheet();
    closeResetModal();
    document.getElementById("voterNameInput").focus();
    showToast("All votes and voter register erased. Restarted from #0001.");
  }

  function bindEvents() {
    document.getElementById("tabVoteBtn").addEventListener("click", () => switchView("vote"));
    document.getElementById("tabResultsBtn").addEventListener("click", () => switchView("results"));
    document.getElementById("backToVoteBtn").addEventListener("click", () => switchView("vote"));
    document.getElementById("printTallyBtn").addEventListener("click", () => window.print());

    document.getElementById("voterForm").addEventListener("submit", handleVoterVerify);
    document.getElementById("changeVoterBtn").addEventListener("click", () => resetCurrentVoter(true));
    document.getElementById("voterNameInput").addEventListener("input", hideGateAlert);
    document.getElementById("voterPhoneInput").addEventListener("input", hideGateAlert);
    document.getElementById("voterSearchInput").addEventListener("input", (e) => {
      renderVoterRegister(e.target.value);
    });

    document.getElementById("clearCurrentBtn").addEventListener("click", clearCurrentBallots);
    document.getElementById("castBallotBtn").addEventListener("click", castCurrentBallot);

    document.getElementById("soundToggleBtn").addEventListener("click", () => {
      state.soundEnabled = !state.soundEnabled;
      saveState();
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
  renderTallySheet();
  updateSoundButton();
  updateBoothUI();
  bindEvents();
})();
