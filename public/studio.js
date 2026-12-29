/* ==========================================================================
   YapUp — Studio Wizard Controller (Yap -> Review -> Post)
   ========================================================================== */
(function () {
  const $ = (id) => document.getElementById(id);
  const statusEl = $("status");
  if (!statusEl || !$("recordBtn")) return;

  const ui = window.YapUI;
  const RING_CIRCUMFERENCE = 314;
  const CHAR_RING = 56.5;

  // Built-in Tanglish sample so "Load sample Tanglish idea" ALWAYS works,
  // even when a real Sarvam API key is configured on production.
  const SAMPLE_TANGLISH_TRANSCRIPT =
    "Naan daily content post pannanumnu ninaikkiren, aana idea varra nerathula naan bike ottitu iruppen illa gym la iruppen. Veetukku vandhu ukkandhu type pannum podhu andha idea voda energyye poyidum. Adhaan voice note la pesitta, adhuve post aayidanum.";

  let currentStep = 1;
  let maxUnlockedStep = 1;
  let outputLanguage = "mine";
  let spokenLanguage = "unknown";
  let currentAudio = null;
  let audioUrl = null;
  let currentRate = 1;
  let recorder = null;
  let includeRecorder = null;
  let chunks = [];
  let timerId = null;
  let startedAt = 0;
  let audioCtx = null;
  let rafId = null;

  const waveBars = Array.from(document.querySelectorAll("#waveform span"));

  const mood = (name, message) => ui?.setMascotMood(name, message);

  function setStatus(message, kind = "") {
    if (kind === "error") mood("idle", "Oops, let's try again 🙈");
    statusEl.textContent = message;
    statusEl.classList.remove("error", "success");
    if (kind) statusEl.classList.add(kind);
  }

  function goToStep(step, { unlock = false } = {}) {
    if (unlock && step > maxUnlockedStep) maxUnlockedStep = step;
    if (step > maxUnlockedStep) return;
    currentStep = step;

    document.querySelectorAll(".wizard-step").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.step) === step);
    });

    document.querySelectorAll("[data-step-pill]").forEach((pill) => {
      const n = Number(pill.dataset.stepPill);
      pill.classList.toggle("active", n === step);
      pill.classList.toggle("done", n < step || (n <= maxUnlockedStep && n !== step));
      pill.setAttribute("aria-selected", String(n === step));
      pill.disabled = n > maxUnlockedStep;
    });

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Clickable stepper & Back buttons
  document.querySelectorAll("[data-step-pill]").forEach((pill) => {
    pill.addEventListener("click", () => goToStep(Number(pill.dataset.stepPill)));
  });
  document.querySelectorAll("[data-goto-step]").forEach((btn) => {
    btn.addEventListener("click", () => goToStep(Number(btn.dataset.gotoStep)));
  });

  // Pre-select language from query string (?lang=ta-IN)
  const params = new URLSearchParams(window.location.search);
  const presetLang = params.get("lang");
  if (presetLang && $("spokenLanguage")) {
    $("spokenLanguage").value = presetLang;
    spokenLanguage = presetLang;
  }

  function getSelectedPlatforms() {
    return {
      x: Boolean($("pickX")?.checked),
      linkedin: Boolean($("pickLinkedin")?.checked),
      instagram: Boolean($("pickInstagram")?.checked),
    };
  }

  function syncPlatformCardsUI() {
    document.querySelectorAll("[data-check-card]").forEach((card) => {
      const input = card.querySelector('input[type="checkbox"]');
      card.classList.toggle("checked", Boolean(input?.checked));
    });
    const igChecked = Boolean($("pickInstagram")?.checked);
    const igWrap = $("igFormatWrap");
    if (igWrap) {
      igWrap.style.opacity = igChecked ? "1" : "0.45";
      if ($("igFormat")) $("igFormat").disabled = !igChecked;
    }
  }

  ["pickX", "pickLinkedin", "pickInstagram"].forEach((id) => {
    $(id)?.addEventListener("change", syncPlatformCardsUI);
  });
  syncPlatformCardsUI();

  function updateRecordRing(secs) {
    const ring = $("ringFill");
    if (!ring) return;
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - Math.min(1, secs / 30)));
  }

  function updateXMeter() {
    const len = ($("textX")?.textContent || "").length;
    if ($("countX")) $("countX").textContent = `${len}/280`;
    if ($("charMeterX")) {
      $("charMeterX").classList.toggle("over", len > 280);
      $("charMeterX").classList.toggle("warn", len > 240 && len <= 280);
    }
    if ($("charRingFill")) {
      $("charRingFill").style.strokeDashoffset = String(CHAR_RING * (1 - Math.min(1, len / 280)));
    }
  }

  function syncInstagramLabel() {
    const val = $("igFormat")?.value || "reel";
    if ($("igSubLabel")) {
      $("igSubLabel").textContent = val === "carousel" ? "Carousel slides" : "20 second reel script";
    }
  }

  // Health check for demo banner
  fetch("/api/health")
    .then((r) => r.json())
    .then((h) => {
      if (h.demoMode) $("demoBadge")?.classList.add("show");
    })
    .catch(() => {});

  // Tone chips
  document.querySelectorAll("[data-tone]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const phrase = chip.dataset.tone;
      const box = $("include");
      if (!box) return;
      const active = chip.classList.toggle("active");
      const current = box.value.trim();
      if (active) {
        if (!current.toLowerCase().includes(phrase.toLowerCase())) {
          box.value = current ? `${current}. ${phrase}` : phrase;
        }
      } else {
        box.value = current
          .replace(new RegExp(`\\.?\\s*${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "gi"), "")
          .replace(/^[.\s]+|[.\s]+$/g, "")
          .trim();
      }
    });
  });

  // Live waveform
  function startWaveform(stream) {
    const wave = $("waveform");
    wave?.classList.remove("idle");
    wave?.classList.add("active");
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      audioCtx = new AudioContext();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tick = () => {
        analyser.getByteFrequencyData(data);
        waveBars.forEach((bar, i) => {
          const v = data[i % data.length] || 0;
          bar.style.height = `${Math.max(7, Math.round((v / 255) * 42))}px`;
        });
        rafId = requestAnimationFrame(tick);
      };
      tick();
    } catch {}
  }

  function stopWaveform() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = null;
    if (audioCtx) {
      audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    const wave = $("waveform");
    wave?.classList.remove("active");
    wave?.classList.add("idle");
    waveBars.forEach((b) => (b.style.height = ""));
  }

  async function transcribe(blob, filename) {
    setStatus("Listening to your voice note...");
    mood("thinking", "Writing down what you said...");
    const res = await fetch("/api/transcribe", {
      method: "POST",
      headers: {
        "content-type": blob.type || "audio/webm",
        "x-filename": filename,
        "x-language": $("spokenLanguage")?.value || "unknown",
      },
      body: blob,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Transcription failed (HTTP ${res.status}).`);
    $("transcript").value = data.transcript;
    if (data.language_code) spokenLanguage = data.language_code;
    mood("idle", "Got it! Check the words ✍️");
    goToStep(2, { unlock: true });
    setStatus(
      data.demo
        ? "Sample transcript loaded. Review it, pick platforms, and generate drafts."
        : "Transcript ready. Review it, pick platforms, and generate drafts.",
      "success"
    );
  }

  // Record button
  $("recordBtn").addEventListener("click", async () => {
    if (recorder && recorder.state === "recording") {
      recorder.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        clearInterval(timerId);
        stopWaveform();
        stream.getTracks().forEach((t) => t.stop());
        $("recordBtn").classList.remove("recording");
        $("recIconMic").style.display = "";
        $("recIconStop").style.display = "none";
        $("recBadge").classList.remove("recording");
        $("recBadge").innerHTML = '<span class="dot"></span> Ready';
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const ext = blob.type.includes("mp4") || blob.type.includes("aac") ? "m4a" : "webm";
        try {
          await transcribe(blob, `voice-note.${ext}`);
        } catch (e) {
          setStatus(e.message, "error");
        }
      };

      recorder.start();
      startedAt = Date.now();
      updateRecordRing(0);
      $("timer").textContent = "0:00 / 0:30";
      $("recordBtn").classList.add("recording");
      $("recIconMic").style.display = "none";
      $("recIconStop").style.display = "";
      $("recBadge").classList.add("recording");
      $("recBadge").innerHTML = '<span class="dot"></span> Listening';
      setStatus("Recording. Speak your idea, one clear point is enough.");
      mood("listening", "I'm all ears 👂");
      startWaveform(stream);

      timerId = setInterval(() => {
        const elapsed = (Date.now() - startedAt) / 1000;
        const secs = Math.min(30, Math.floor(elapsed));
        $("timer").textContent = `0:${String(secs).padStart(2, "0")} / 0:30`;
        updateRecordRing(Math.min(30, elapsed));
        if (secs >= 30 && recorder && recorder.state === "recording") recorder.stop();
      }, 150);
    } catch {
      setStatus("Microphone permission was blocked. Allow it, or upload an audio clip.", "error");
      ui?.toast("Allow mic access or upload audio", "error");
    }
  });

  // Upload & Drag-and-drop audio
  $("upload")?.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      await transcribe(file, file.name);
    } catch (err) {
      setStatus(err.message, "error");
    }
    e.target.value = "";
  });

  const recBox = $("recorderBox");
  if (recBox) {
    ["dragenter", "dragover"].forEach((evt) =>
      recBox.addEventListener(evt, (e) => {
        e.preventDefault();
        recBox.classList.add("dragover");
      })
    );
    ["dragleave", "drop"].forEach((evt) =>
      recBox.addEventListener(evt, (e) => {
        e.preventDefault();
        recBox.classList.remove("dragover");
      })
    );
    recBox.addEventListener("drop", async (e) => {
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      try {
        await transcribe(file, file.name);
      } catch (err) {
        setStatus(err.message, "error");
      }
    });
  }

  // Load sample Tanglish idea (instant client-side, always works!)
  $("sampleBtn")?.addEventListener("click", () => {
    $("transcript").value = SAMPLE_TANGLISH_TRANSCRIPT;
    spokenLanguage = "ta-IN";
    if ($("spokenLanguage")) $("spokenLanguage").value = "ta-IN";
    goToStep(2, { unlock: true });
    mood("idle", "Nice idea! Pick your platforms 👇");
    setStatus("Sample Tanglish idea loaded. Edit it or pick platforms, then generate drafts.", "success");
    ui?.toast("Sample Tanglish idea loaded", "success");
  });

  // Type it instead -> jump to Step 2
  $("typeInsteadBtn")?.addEventListener("click", () => {
    goToStep(2, { unlock: true });
    setStatus("Type your idea below, pick your platforms, and hit Make my drafts.");
    setTimeout(() => $("transcript")?.focus(), 200);
  });

  // Output language toggle
  for (const [id, lang] of [
    ["langTanglish", "mine"],
    ["langEnglish", "english"],
  ]) {
    $(id)?.addEventListener("click", () => {
      outputLanguage = lang;
      $("langTanglish").classList.toggle("active", lang === "mine");
      $("langEnglish").classList.toggle("active", lang === "english");
    });
  }

  $("igFormat")?.addEventListener("change", syncInstagramLabel);

  function displayDrafts(data, platforms = getSelectedPlatforms()) {
    $("textX").textContent = data.x || "";
    $("textLinkedin").textContent = data.linkedin || "";
    $("textInstagramCaption").textContent = data.instagram_caption || "";
    $("textInstagramReel").textContent = data.instagram_reel_script || "";
    updateXMeter();
    syncInstagramLabel();

    $("cardX").classList.toggle("show", Boolean(platforms.x));
    $("cardLinkedin").classList.toggle("show", Boolean(platforms.linkedin));
    $("cardInstagram").classList.toggle("show", Boolean(platforms.instagram));

    goToStep(3, { unlock: true });
    mood("ready", "Your drafts are ready! 🎉");
  }

  // Generate drafts
  $("generateBtn").addEventListener("click", async () => {
    const transcript = $("transcript").value.trim();
    if (!transcript) {
      setStatus("Speak or type your idea first.", "error");
      ui?.toast("Add your idea first!", "error");
      return;
    }
    const platforms = getSelectedPlatforms();
    if (!platforms.x && !platforms.linkedin && !platforms.instagram) {
      setStatus("Select at least one platform (X, LinkedIn, or Instagram).", "error");
      ui?.toast("Pick at least 1 platform", "error");
      return;
    }

    const btn = $("generateBtn");
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Writing your drafts...";
    setStatus("Generating drafts for your selected platforms...");
    mood("thinking", "Hmm, let me write... 💭");

    try {
      const igFormat = $("igFormat")?.value || "reel";
      const includeParts = [];
      if ($("include").value.trim()) includeParts.push($("include").value.trim());
      if (platforms.instagram) includeParts.push(`Instagram format: ${igFormat}`);

      const res = await fetch("/api/drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transcript, outputLanguage, include: includeParts.join(" ") }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Draft generation failed (HTTP ${res.status}).`);

      displayDrafts(data, platforms);

      const history = ui?.readHistory() || [];
      history.unshift({
        at: new Date().toISOString(),
        transcript,
        x: data.x,
        linkedin: data.linkedin,
        instagram_caption: data.instagram_caption,
        instagram_reel_script: data.instagram_reel_script,
        platforms,
      });
      ui?.writeHistory(history);
      ui?.updateHistoryBadges();

      const count = [platforms.x, platforms.linkedin, platforms.instagram].filter(Boolean).length;
      ui?.toast(`${count} draft${count > 1 ? "s" : ""} ready!`, "success");
      setStatus(
        data.demo
          ? "Sample drafts shown. Add a Sarvam key for live AI drafts."
          : "Drafts ready. Edit inline, listen, copy, or post.",
        "success"
      );
    } catch (e) {
      setStatus(e.message, "error");
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  });

  // New idea reset
  $("newIdeaBtn")?.addEventListener("click", () => {
    stopAudio();
    $("transcript").value = "";
    $("include").value = "";
    $("timer").textContent = "0:00 / 0:30";
    updateRecordRing(0);
    document.querySelectorAll("[data-tone]").forEach((c) => c.classList.remove("active"));
    maxUnlockedStep = 1;
    goToStep(1, { unlock: true });
    mood("idle", "Tap the mic to yap! 🎙️");
    setStatus("");
  });

  // Load saved draft from History drawer
  document.addEventListener("yapup:loadHistory", (e) => {
    const item = e.detail;
    if (!item) return;
    $("transcript").value = item.transcript || "";
    const platforms = item.platforms || { x: true, linkedin: Boolean(item.linkedin), instagram: Boolean(item.instagram_caption) };
    $("pickX").checked = Boolean(platforms.x);
    $("pickLinkedin").checked = Boolean(platforms.linkedin);
    $("pickInstagram").checked = Boolean(platforms.instagram);
    syncPlatformCardsUI();
    displayDrafts(item, platforms);
    setStatus("Loaded saved draft from history.", "success");
  });

  // Inline X char meter
  $("textX")?.addEventListener("input", updateXMeter);

  // Copy buttons
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = $(btn.dataset.copy)?.textContent?.trim() || "";
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        const orig = btn.innerHTML;
        btn.textContent = "Copied ✓";
        ui?.toast("Copied to clipboard", "success");
        setTimeout(() => {
          btn.innerHTML = orig;
        }, 1500);
      } catch {
        ui?.toast("Could not copy. Select text manually.", "error");
      }
    });
  });

  // Direct Share
  $("shareX")?.addEventListener("click", () => {
    const text = $("textX").textContent.trim();
    if (!text) return;
    window.open(`https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
  });
  $("shareLinkedin")?.addEventListener("click", async () => {
    const text = $("textLinkedin").textContent.trim();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      ui?.toast("Copied! Paste into LinkedIn composer", "success");
    } catch {}
    window.open("https://www.linkedin.com/feed/?shareActive=true", "_blank", "noopener,noreferrer");
  });
  $("shareIg")?.addEventListener("click", async () => {
    const cap = $("textInstagramCaption").textContent.trim();
    if (!cap) return;
    try {
      await navigator.clipboard.writeText(cap);
      ui?.toast("Caption copied! Opening Instagram", "success");
    } catch {}
    window.open("https://www.instagram.com/", "_blank", "noopener,noreferrer");
  });

  // Upgraded Voice Preview Player (SVG Play / Pause / Stop icons)
  const playerBar = $("playerBar");
  const playerWave = $("playerWave");
  const playerFill = $("playerFill");
  const playerLabel = $("playerLabel");
  const pauseBtn = $("pauseBtn");
  const iconPause = $("iconPause");
  const iconPlay = $("iconPlay");

  function setPlayingIcon(isPlaying) {
    if (iconPause) iconPause.style.display = isPlaying ? "" : "none";
    if (iconPlay) iconPlay.style.display = isPlaying ? "none" : "";
    if (pauseBtn) pauseBtn.setAttribute("aria-label", isPlaying ? "Pause" : "Resume");
    playerWave?.classList.toggle("paused", !isPlaying);
  }

  function stopAudio() {
    if ($("mascotStage")?.dataset.mood === "talking") mood("idle", "Sounds good? Post it! 🚀");
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    }
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    playerBar?.classList.remove("show");
    setPlayingIcon(false);
    if (playerFill) playerFill.style.width = "0%";
  }

  document.querySelectorAll("[data-listen]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = ($(btn.dataset.listen)?.textContent || "").replace(/https?:\/\/\S+/g, "link attached").trim();
      if (!text) return;
      const label = btn.dataset.label || "Voice preview";
      btn.disabled = true;
      setStatus("Preparing voice preview...");

      try {
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            text,
            languageCode: btn.dataset.lang === "en-IN" ? "en-IN" : spokenLanguage !== "unknown" ? spokenLanguage : "ta-IN",
          }),
        });
        if (res.ok) {
          if (audioUrl) URL.revokeObjectURL(audioUrl);
          audioUrl = URL.createObjectURL(await res.blob());
          stopAudio();
          currentAudio = new Audio(audioUrl);
          currentAudio.playbackRate = currentRate;
          currentAudio.addEventListener("timeupdate", () => {
            if (!currentAudio?.duration) return;
            playerFill.style.width = `${Math.min(100, (currentAudio.currentTime / currentAudio.duration) * 100)}%`;
          });
          currentAudio.addEventListener("ended", stopAudio);
          playerLabel.textContent = label;
          setPlayingIcon(true);
          playerBar.classList.add("show");
          await currentAudio.play();
          mood("talking", "Reading it out 🔊");
          setStatus("Playing voice preview.", "success");
        } else {
          const data = await res.json().catch(() => ({}));
          if (data.demo && "speechSynthesis" in window) {
            stopAudio();
            const utter = new SpeechSynthesisUtterance(text);
            utter.lang = btn.dataset.lang || "ta-IN";
            utter.rate = currentRate;
            utter.onend = stopAudio;
            speechSynthesis.speak(utter);
            mood("talking", "Reading it out 🔊");
            setStatus("Demo mode: reading with your browser voice.");
            ui?.toast("Playing browser voice preview");
          } else {
            throw new Error(data.error || "Voice preview failed.");
          }
        }
      } catch (e) {
        setStatus(e.message, "error");
      } finally {
        btn.disabled = false;
      }
    });
  });

  pauseBtn?.addEventListener("click", () => {
    if (!currentAudio) return;
    if (currentAudio.paused) {
      currentAudio.play();
      mood("talking", "Reading it out 🔊");
      setPlayingIcon(true);
    } else {
      currentAudio.pause();
      mood("idle", "Paused ⏸️");
      setPlayingIcon(false);
    }
  });

  $("stopBtn")?.addEventListener("click", stopAudio);

  document.querySelectorAll(".speedBtn").forEach((b) => {
    b.addEventListener("click", () => {
      currentRate = parseFloat(b.dataset.speed) || 1;
      document.querySelectorAll(".speedBtn").forEach((x) => x.classList.toggle("active", x === b));
      if (currentAudio) currentAudio.playbackRate = currentRate;
    });
  });

  // Include Mic Dictation
  $("includeMic")?.addEventListener("click", async () => {
    if (includeRecorder && includeRecorder.state === "recording") {
      includeRecorder.stop();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const parts = [];
      includeRecorder = new MediaRecorder(stream);
      includeRecorder.ondataavailable = (e) => {
        if (e.data && e.data.size) parts.push(e.data);
      };
      includeRecorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        $("includeMic").classList.remove("recording");
        const blob = new Blob(parts, { type: includeRecorder.mimeType || "audio/webm" });
        const ext = blob.type.includes("mp4") || blob.type.includes("aac") ? "m4a" : "webm";
        setStatus("Adding your spoken note...");
        try {
          const res = await fetch("/api/transcribe", {
            method: "POST",
            headers: {
              "content-type": blob.type,
              "x-filename": `note.${ext}`,
              "x-language": $("spokenLanguage").value,
            },
            body: blob,
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || "Could not add that note.");
          $("include").value = `${$("include").value.trim()} ${data.transcript}`.trim();
          setStatus("Added to things to include.", "success");
          ui?.toast("Note added", "success");
        } catch (e) {
          setStatus(e.message, "error");
        }
      };
      includeRecorder.start();
      $("includeMic").classList.add("recording");
      setStatus("Recording your extra note. Tap mic again to stop.");
      setTimeout(() => {
        if (includeRecorder && includeRecorder.state === "recording") includeRecorder.stop();
      }, 30000);
    } catch {
      setStatus("Microphone permission was blocked.", "error");
    }
  });

  // Start at Step 1
  goToStep(1, { unlock: true });
})();
