/* ==========================================================================
   YapUp — Shared UI, Theme, History Drawer, Interactive Mascot & Animations
   ========================================================================== */
(function () {
  const THEME_KEY = "yapupTheme";
  const HISTORY_KEY = "yapupHistory";

  // 1. Theme (applied immediately to avoid flash)
  function getPreferredTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#14110e" : "#e85d1f");
  }

  applyTheme(getPreferredTheme());

  // 2. Toast helper
  function toast(message, type = "default") {
    let wrap = document.getElementById("toastWrap");
    if (!wrap) {
      wrap = document.createElement("div");
      wrap.id = "toastWrap";
      wrap.setAttribute("aria-live", "polite");
      document.body.appendChild(wrap);
    }
    const el = document.createElement("div");
    el.className = `toast ${type !== "default" ? type : ""}`;
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(-8px) scale(0.95)";
      el.style.transition = "opacity 0.25s ease, transform 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 2400);
  }

  // 3. History & Streak helpers
  function readHistory() {
    try {
      const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }

  function writeHistory(items) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 25)));
    } catch {
      // Ignore storage quota issues
    }
  }

  function calcStreak(items) {
    if (!items.length) return 0;
    const days = new Set(
      items
        .map((it) => {
          const d = new Date(it.at);
          if (Number.isNaN(d.getTime())) return null;
          return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
        })
        .filter(Boolean)
    );
    let streak = 0;
    const cursor = new Date();
    // Allow today or yesterday as start
    const keyOf = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (!days.has(keyOf(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
      if (!days.has(keyOf(cursor))) return 0;
    }
    while (days.has(keyOf(cursor))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function formatRelative(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Saved";
    const diff = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diff < 60) return "Just now";
    if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }

  function updateHistoryBadges() {
    const items = readHistory();
    const countEl = document.getElementById("historyCount");
    if (countEl) {
      countEl.textContent = String(items.length);
      countEl.classList.toggle("show", items.length > 0);
    }
    const streak = calcStreak(items);
    const streakEl = document.getElementById("streakChip");
    if (streakEl) {
      streakEl.classList.toggle("show", streak > 0);
      const num = streakEl.querySelector("[data-streak-num]");
      if (num) num.innerHTML = `${streak}d<span class="streak-word"> streak</span>`;
    }
  }

  function renderHistoryDrawer() {
    const body = document.getElementById("historyBody");
    const countLabel = document.getElementById("historyTotal");
    if (!body) return;
    const items = readHistory();
    if (countLabel) countLabel.textContent = `${items.length} saved`;
    if (!items.length) {
      body.innerHTML = `<div style="text-align:center;padding:36px 12px;color:var(--muted)">
        <p style="font-size:1.6rem;margin-bottom:8px">🎙️</p>
        <p style="font-weight:700;color:var(--ink)">No drafts yet</p>
        <p style="font-size:0.86rem;margin-top:4px">Speak your first 30-second idea and your drafts will appear here automatically.</p>
      </div>`;
      return;
    }
    body.innerHTML = items
      .map(
        (item, idx) => `
      <div class="history-item">
        <div class="history-meta">
          <span>${escapeHtml(formatRelative(item.at))}</span>
          <span>${item.linkedin ? "3 drafts" : "X draft"}</span>
        </div>
        <div class="history-text">${escapeHtml(item.x || item.transcript || "")}</div>
        <div class="history-actions">
          <button class="btn btn-secondary btn-sm" type="button" data-hist-copy="${idx}">Copy X</button>
          ${
            document.getElementById("transcript")
              ? `<button class="btn btn-ghost btn-sm" type="button" data-hist-load="${idx}">Load</button>`
              : ""
          }
          <button class="btn btn-ghost btn-sm" type="button" data-hist-del="${idx}" style="margin-left:auto;color:var(--muted)">Delete</button>
        </div>
      </div>`
      )
      .join("");

    body.querySelectorAll("[data-hist-copy]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const it = readHistory()[Number(btn.dataset.histCopy)];
        if (!it) return;
        await navigator.clipboard.writeText(it.x || it.transcript || "");
        toast("Copied X draft", "success");
      });
    });

    body.querySelectorAll("[data-hist-load]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const it = readHistory()[Number(btn.dataset.histLoad)];
        if (!it) return;
        const event = new CustomEvent("yapup:loadHistory", { detail: it });
        document.dispatchEvent(event);
        closeDrawer();
      });
    });

    body.querySelectorAll("[data-hist-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const list = readHistory();
        list.splice(Number(btn.dataset.histDel), 1);
        writeHistory(list);
        updateHistoryBadges();
        renderHistoryDrawer();
      });
    });
  }

  function openDrawer() {
    renderHistoryDrawer();
    document.getElementById("historyBackdrop")?.classList.add("open");
    document.getElementById("historyDrawer")?.classList.add("open");
  }

  function closeDrawer() {
    document.getElementById("historyBackdrop")?.classList.remove("open");
    document.getElementById("historyDrawer")?.classList.remove("open");
  }

  // 4. Mascot Controller
  const QUIPS = [
    "Tap me & say hi! 👋",
    "30 sec voice → 3 posts ✨",
    "Tanglish, Hinglish, anything!",
    "Bike idea? Don't lose it 🎙️",
    "Semma idea loading... 🔥",
    "Speak first, polish later!",
  ];
  let quipIdx = 0;
  let bubbleTimer = null;

  function setMascotMood(mood = "idle", message = null) {
    const stage = document.getElementById("mascotStage");
    const bubble = document.getElementById("mascotBubble");
    if (stage) stage.setAttribute("data-mood", mood);
    if (bubble && message) {
      bubble.textContent = message;
      bubble.style.opacity = "1";
    }
  }

  function initMascot() {
    const stage = document.getElementById("mascotStage");
    const btn = document.getElementById("mascotBtn");
    const bubble = document.getElementById("mascotBubble");
    if (!stage || !btn) return;

    // Live 3D tilt: mascot turns toward the pointer, with a gentle idle
    // wander when nobody is interacting. Disabled for reduced-motion users.
    const card = document.getElementById("mascot3d");
    const prefersReduced =
      window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (card && !prefersReduced) {
      let targetX = 0, targetY = 0; // rotateX / rotateY goals (deg)
      let curX = 0, curY = 0;
      let lastPointer = 0;
      let rafId = null;

      function tick(now) {
        if (!lastPointer || now - lastPointer > 2600) {
          // Idle: slow cartoon sway so it feels alive without input
          targetY = Math.sin(now / 2100) * 5;
          targetX = Math.cos(now / 2600) * 3.5;
        }
        curX += (targetX - curX) * 0.11;
        curY += (targetY - curY) * 0.11;
        card.style.setProperty("--tilt-x", curX.toFixed(2) + "deg");
        card.style.setProperty("--tilt-y", curY.toFixed(2) + "deg");
        card.style.setProperty("--glare-x", (50 + (curY / 14) * 42).toFixed(1) + "%");
        card.style.setProperty("--glare-y", (50 - (curX / 12) * 42).toFixed(1) + "%");
        rafId = requestAnimationFrame(tick);
      }

      window.addEventListener(
        "pointermove",
        (e) => {
          const rect = stage.getBoundingClientRect();
          if (!rect.width || !rect.height) return;
          const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
          const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
          targetY = nx * 14;
          targetX = -ny * 12;
          lastPointer = performance.now();
          stage.classList.add("is-tracking");
          if (!rafId) rafId = requestAnimationFrame(tick);
        },
        { passive: true }
      );

      stage.addEventListener("pointerleave", () => {
        stage.classList.remove("is-tracking");
        lastPointer = 0;
      });

      // Pause the loop when the hero is off-screen; resume when it returns
      if ("IntersectionObserver" in window) {
        new IntersectionObserver(
          (entries) => {
            const visible = entries[0].isIntersecting;
            if (visible && !rafId) rafId = requestAnimationFrame(tick);
            if (!visible && rafId) {
              cancelAnimationFrame(rafId);
              rafId = null;
            }
          },
          { threshold: 0.05 }
        ).observe(stage);
      } else {
        rafId = requestAnimationFrame(tick);
      }
    }

    function spawnRipple() {
      const r = document.createElement("span");
      r.className = "mascot-ripple";
      stage.querySelector(".mascot-rings")?.appendChild(r);
      setTimeout(() => r.remove(), 900);
    }

    btn.addEventListener("click", () => {
      btn.classList.remove("bouncing");
      void btn.offsetWidth;
      btn.classList.add("bouncing");
      spawnRipple();
      quipIdx = (quipIdx + 1) % QUIPS.length;
      if (bubble) {
        bubble.textContent = QUIPS[quipIdx];
        clearTimeout(bubbleTimer);
        bubbleTimer = setTimeout(() => {
          if (stage.getAttribute("data-mood") === "idle") {
            bubble.textContent = "Tap the mic to yap! 🎙️";
          }
        }, 3600);
      }
    });
  }

  // 5. DOM Ready wiring
  document.addEventListener("DOMContentLoaded", () => {
    // Theme buttons
    document.querySelectorAll("[data-theme-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
        localStorage.setItem(THEME_KEY, next);
        applyTheme(next);
      });
    });

    // Sticky navbar scrolled state
    const nav = document.querySelector(".site-nav");
    if (nav) {
      const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 12);
      onScroll();
      window.addEventListener("scroll", onScroll, { passive: true });
    }

    // Mobile menu
    const menuBtn = document.getElementById("menuToggle");
    const mobileNav = document.getElementById("mobileNav");
    if (menuBtn && mobileNav) {
      menuBtn.addEventListener("click", () => {
        const open = mobileNav.classList.toggle("open");
        menuBtn.setAttribute("aria-expanded", String(open));
      });
      mobileNav.querySelectorAll("a").forEach((a) => {
        a.addEventListener("click", () => {
          mobileNav.classList.remove("open");
          menuBtn.setAttribute("aria-expanded", "false");
        });
      });
    }

    // History drawer bindings
    document.querySelectorAll("[data-open-history]").forEach((btn) => btn.addEventListener("click", openDrawer));
    document.getElementById("historyClose")?.addEventListener("click", closeDrawer);
    document.getElementById("historyBackdrop")?.addEventListener("click", closeDrawer);
    document.getElementById("historyClear")?.addEventListener("click", () => {
      if (!readHistory().length) return;
      if (confirm("Clear all saved drafts from this browser?")) {
        writeHistory([]);
        updateHistoryBadges();
        renderHistoryDrawer();
        toast("History cleared");
      }
    });

    // Close drawer with Escape
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeDrawer();
        mobileNav?.classList.remove("open");
      }
    });

    // Scroll reveal
    const revealEls = document.querySelectorAll(".reveal");
    if ("IntersectionObserver" in window && revealEls.length) {
      const io = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("in");
              io.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
      );
      revealEls.forEach((el) => io.observe(el));
    } else {
      revealEls.forEach((el) => el.classList.add("in"));
    }

    // FAQ accordion
    document.querySelectorAll(".faq-q").forEach((btn) => {
      btn.addEventListener("click", () => {
        const item = btn.closest(".faq-item");
        const answer = item?.querySelector(".faq-a");
        if (!item || !answer) return;
        const isOpen = item.classList.toggle("open");
        btn.setAttribute("aria-expanded", String(isOpen));
        answer.style.maxHeight = isOpen ? `${answer.scrollHeight}px` : "0px";
      });
    });

    updateHistoryBadges();
    initMascot();
  });

  window.YapUI = {
    toast,
    setMascotMood,
    readHistory,
    writeHistory,
    updateHistoryBadges,
    openDrawer,
  };
})();
