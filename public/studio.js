/* ==========================================================================
   YapUp — Studio Controller (Recorder, Waveform, Drafts, Share, TTS Player)
   ========================================================================== */
(function () {
  const $ = (id) => document.getElementById(id);
  const statusEl = $("status");
  if (!statusEl || !$("recordBtn")) return;

  const ui = window.YapUI;
  const RING_CIRCUMFERENCE = 314; // r = 50 -> 2*pi*50 ≈ 314
  const CHAR_RING = 56.5; // r = 9 -> 2*pi*9 ≈ 56.5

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

  function setStatus(message, kind = "") {
    statusEl.textContent = message;
    statusEl.classList.remove("error", "success");
    if (kind) statusEl.classList.add(kind);
  }

  function setStep(activeStep) {
    document.querySelectorAll("[data-step-pill]").forEach((pill) => {
      const n = Number(pill.dataset.stepPill);
      pill.classList.toggle("active", n === activeStep);
      pill.classList.toggle("done", n < activeStep);
    });
  }

  function updateRecordRing(secs) {
    const ring = $("ringFill");
    if (!ring) return;
    const progress = Math.min(1, secs / 30);
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - progress));
  }

  function updateXMeter() {
    const text = $("textX")?.textContent || "";
    const len = text.length;
    const countEl = $("countX");
    const meter = $("charMeterX");
    const fill = $("charRingFill");
    if (countEl) countEl.textContent = `${len}/280`;
    if (meter) {
      meter.classList.toggle("over", len > 280);
      meter.classList.toggle("warn", len > 240 && len <= 280);
    }
    if (fill) {
      const pct = Math.min(1, len / 280);
      fill.style.strokeDashoffset = String(CHAR_RING * (1 - pct));
    }
  }

  function syncInstagramLabel() {
    const val = $("igFormat")?.value || "reel";
    const lbl = $("igSubLabel");
    if (lbl) lbl.textContent = val === "carousel" ? "Carousel slides" : "20 second reel script";
  }

  // Live Health check (Demo mode banner)
  fetch("/api/health")
    .then((r) => r.json())
    .then((h) => {
      if (h.demoMode) $("demoBadge")?.classList.add("show");
    })
    .catch(() => {});

  // Hero language chips -> sync with spokenLanguage select
  document.querySelectorAll("[data-pick-lang]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const code = chip.dataset.pickLang;
      document.querySelectorAll("[data-pick-lang]").forEach((c) => c.classList.toggle("active", c === chip));
      const select = $("spokenLanguage");
      if (select) select.value = code;
      ui?.toast(`Language set to ${chip.textContent.trim()}`);
      $("studio")?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  // Tone chips -> toggle phrases inside #include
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

  // Audio waveform animation using Web Audio AnalyserNode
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
          const h = Math.max(7, Math.round((v / 255) * 42));
          bar.style.height = `${h}px`;
        });
        rafId = requestAnimationFrame(tick);
      };
      tick();
    } catch {
      // Fallback: CSS animated heights
    }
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

  // Transcribe helper
  async function transcribe(blob, filename) {
    setStatus("Listening to your voice note...");
    ui?.setMascotMood("thinking", "Transcribing your idea... ✨");
    const res = await fetch("/api/transcribe", {
      method: "POST",
      headers: {
        "content-type": blob.type || "audio/webm",
        "x-filename": filename,
        "x-language": $("spokenLanguage")?.value || "unknown",
      },
      body: blob,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Transcription failed.");
    $("transcript").value = data.transcript;
    if (data.language_code) spokenLanguage = data.language_code;
    setStep(2);
    ui?.setMascotMood("ready", "Transcript ready! Review & draft 👌");
    setStatus(
      data.demo
        ? "Sample transcript loaded. Edit it, then make your drafts."
        : "Transcript ready. Check it, then hit Make my drafts.",
      "success"
    );
    $("transcript").focus({ preventScroll: true });
  }

  // Record button
  $("recordBtn").addEventListener("click", async () => {
    if (recorder && recorder.state === "recording") {
      recorder.stop();
      return;
    }
    if ($("textX").textContent.trim() && !confirm("Clear the current drafts and record a new idea?")) return;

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
          ui?.setMascotMood("idle", "Oops, try recording again!");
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
      setStep(1);
      ui?.setMascotMood("listening", "I'm listening... yap away! 🎙️");
      setStatus("Recording. Speak your idea, one clear point is enough.");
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
  $("upload").addEventListener("change", async (e) => {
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

  // Try sample idea
  async function loadSample() {
    try {
      await transcribe(new Blob(["sample"], { type: "audio/webm" }), "sample.webm");
    } catch (e) {
      setStatus(e.message, "error");
    }
  }
  $("sampleBtn")?.addEventListener("click", loadSample);
  $("emptySampleBtn")?.addEventListener("click", loadSample);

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

  // Show drafts helper
  function displayDrafts(data) {
    $("textX").textContent = data.x || "";
    $("textLinkedin").textContent = data.linkedin || "";
    $("textInstagramCaption").textContent = data.instagram_caption || "";
    $("textInstagramReel").textContent = data.instagram_reel_script || "";
    updateXMeter();
    syncInstagramLabel();
    $("draftsEmpty").style.display = "none";
    for (const id of ["cardX", "cardLinkedin", "cardInstagram"]) {
      $(id).classList.remove("show");
      void $(id).offsetWidth;
      $(id).classList.add("show");
    }
    setStep(3);
  }

  // Generate Drafts
  $("generateBtn").addEventListener("click", async () => {
    const transcript = $("transcript").value.trim();
    if (!transcript) {
      setStatus("Speak, upload, or type your idea first.", "error");
      ui?.toast("Add your idea first!", "error");
      return;
    }
    const btn = $("generateBtn");
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = "Writing your 3 drafts...";
    setStatus("Turning your idea into X, LinkedIn and Instagram drafts...");
    ui?.setMascotMood("thinking", "Cooking your 3 drafts... 🍳");

    try {
      const igFormat = $("igFormat")?.value || "reel";
      const include = `${$("include").value.trim()} Instagram format: ${igFormat}`.trim();
      const res = await fetch("/api/drafts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ transcript, outputLanguage, include }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Draft generation failed (HTTP ${res.status}).`);

      displayDrafts(data);

      // Save to History + update streak
      const history = ui?.readHistory() || [];
      history.unshift({
        at: new Date().toISOString(),
        transcript,
        x: data.x,
        linkedin: data.linkedin,
        instagram_caption: data.instagram_caption,
        instagram_reel_script: data.instagram_reel_script,
      });
      ui?.writeHistory(history);
      ui?.updateHistoryBadges();

      ui?.setMascotMood("ready", "Semma! 3 drafts ready 🎉");
      ui?.toast("3 drafts ready!", "success");
      setStatus(
        data.demo
          ? "Sample drafts shown. Add a Sarvam key for live AI drafts."
          : "Drafts ready. Tweak inline, listen, copy, or post.",
        "success"
      );
      if (window.innerWidth < 980) {
        $("draftsCol").scrollIntoView({ behavior: "smooth", block: "start" });
      }
    } catch (e) {
      setStatus(e.message, "error");
      ui?.setMascotMood("idle", "Could not generate drafts.");
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  });

  // Load from History drawer
  document.addEventListener("yapup:loadHistory", (e) => {
    const item = e.detail;
    if (!item) return;
    $("transcript").value = item.transcript || "";
    displayDrafts(item);
    setStatus("Loaded saved draft from history.", "success");
    ui?.toast("Loaded from history");
  });

  // Inline edit -> keep X character meter live
  $("textX")?.addEventListener("input", updateXMeter);

  // Copy buttons (fixed icon preservation + toast)
  document.querySelectorAll("[data-copy]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const target = $(btn.dataset.copy);
      const text = target?.textContent?.trim() || "";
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

  // Direct Share buttons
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

  // Voice Preview Player
  const playerBar = $("playerBar");
  const playerWave = $("playerWave");
  const playerFill = $("playerFill");
  const playerLabel = $("playerLabel");
  const pauseBtn = $("pauseBtn");

  function stopAudio() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
    }
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    playerBar.classList.remove("show");
    playerWave.classList.add("paused");
    playerFill.style.width = "0%";
  }

  document.querySelectorAll("[data-listen]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const targetId = btn.dataset.listen;
      const text = ($(targetId)?.textContent || "").replace(/https?:\/\/\S+/g, "link attached").trim();
      if (!text) return;
      const label = btn.dataset.label || "Voice preview";
      btn.disabled = true;
      setStatus("Preparing Bulbul voice preview...");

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
          pauseBtn.textContent = "⏸";
          playerWave.classList.remove("paused");
          playerBar.classList.add("show");
          await currentAudio.play();
          setStatus("Playing voice preview.", "success");
        } else {
          const data = await res.json().catch(() => ({}));
          if (data.demo && "speechSynthesis" in window) {
            stopAudio();
            const utter = new SpeechSynthesisUtterance(text);
            utter.lang = btn.dataset.lang || "ta-IN";
            utter.rate = currentRate;
            speechSynthesis.speak(utter);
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
      pauseBtn.textContent = "⏸";
      playerWave.classList.remove("paused");
    } else {
      currentAudio.pause();
      pauseBtn.textContent = "▶";
      playerWave.classList.add("paused");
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
          const data = await res.json();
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
})();
