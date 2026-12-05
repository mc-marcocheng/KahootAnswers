import {
    extractQuizId,
    normalizeQuizPayload,
} from "./parser.js";

const STORAGE_KEYS = {
    theme: "kahootanswers:theme",
    cachePrefix: "kahootanswers:cache:",
};

const CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 9000;

const state = {
    quiz: null,
    answersOnly: false,
    lastFocusedElement: null,
    toastTimer: null,
};

const els = {
    themeToggle: document.getElementById("theme-toggle"),
    lookupForm: document.getElementById("lookup-form"),
    quizInput: document.getElementById("quiz-input"),
    clearQuizInput: document.getElementById("clear-quiz-input"),
    fetchBtn: document.getElementById("fetch-btn"),

    lookupError: document.getElementById("lookup-error"),
    lookupErrorTitle: document.getElementById("lookup-error-title"),
    lookupErrorDetail: document.getElementById("lookup-error-detail"),
    lookupStatus: document.getElementById("lookup-status"),
    lookupStatusText: document.getElementById("lookup-status-text"),

    emptyState: document.getElementById("empty-state"),
    quizView: document.getElementById("quiz-view"),
    quizCoverFrame: document.getElementById("quiz-cover-frame"),
    quizCoverImg: document.getElementById("quiz-cover-img"),
    quizTitle: document.getElementById("quiz-title"),
    quizMetaLine: document.getElementById("quiz-meta-line"),

    answersOnlyToggle: document.getElementById("answers-only-toggle"),
    questionsGrid: document.getElementById("questions-grid"),

    mediaModal: document.getElementById("media-modal"),
    mediaModalTitle: document.getElementById("media-modal-title"),
    mediaModalClose: document.getElementById("media-modal-close"),
    mediaModalStage: document.getElementById("media-modal-stage"),

    toast: document.getElementById("toast"),
};

// ============================================================================
// Utilities
// ============================================================================

function showToast(message) {
    els.toast.textContent = message;
    els.toast.hidden = false;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(() => {
        els.toast.hidden = true;
    }, 2400);
}

async function copyText(text, successMessage) {
    try {
        await navigator.clipboard.writeText(text);
        showToast(successMessage);
    } catch {
        const helper = document.createElement("textarea");
        helper.value = text;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        helper.remove();
        showToast(successMessage);
    }
}

function createCheckIcon() {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("width", "14");
    svg.setAttribute("height", "14");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2.6");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");

    const polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    polyline.setAttribute("points", "20 6 9 17 4 12");
    svg.appendChild(polyline);
    return svg;
}

function createPinOverlaySvg(pinShapes, width, height) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.classList.add("pin-overlay-svg");
    svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
    svg.setAttribute("preserveAspectRatio", "xMidYMid meet");
    svg.setAttribute("aria-hidden", "true");

    for (const shape of pinShapes) {
        const polygon = document.createElementNS("http://www.w3.org/2000/svg", "polygon");
        polygon.setAttribute("points", shape.points.map((p) => `${p.x},${p.y}`).join(" "));
        polygon.setAttribute("fill", "rgba(166, 241, 108, 0.42)");
        polygon.setAttribute("stroke", "#111510");
        polygon.setAttribute("stroke-width", String(Math.max(4, Math.round(width / 220))));
        polygon.setAttribute("stroke-linejoin", "round");
        svg.appendChild(polygon);
    }
    return svg;
}

// ============================================================================
// Theme
// ============================================================================

function getSunMoonSvg(isDark) {
    if (isDark) {
        return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`;
    }
    return `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
}

function syncThemeUI(theme) {
    const isDark = theme === "dark";
    const actionLabel = isDark ? "Switch to light mode" : "Switch to dark mode";
    els.themeToggle.setAttribute("aria-label", actionLabel);
    els.themeToggle.setAttribute("title", actionLabel);
    const iconSpan = els.themeToggle.querySelector(".theme-toggle__icon");
    if (iconSpan) iconSpan.innerHTML = getSunMoonSvg(isDark);
}

function toggleTheme() {
    const current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    const next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    document.documentElement.style.colorScheme = next;
    try {
        localStorage.setItem(STORAGE_KEYS.theme, next);
    } catch {
        // Ignore storage restrictions
    }
    syncThemeUI(next);
}

// ============================================================================
// Networking & Cache
// ============================================================================

function getCachedQuiz(uuid) {
    try {
        const raw = localStorage.getItem(`${STORAGE_KEYS.cachePrefix}${uuid}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed?.data || Date.now() - (parsed.cachedAt || 0) > CACHE_TTL_MS) {
            localStorage.removeItem(`${STORAGE_KEYS.cachePrefix}${uuid}`);
            return null;
        }
        return parsed.data;
    } catch {
        return null;
    }
}

function setCachedQuiz(uuid, data) {
    try {
        localStorage.setItem(
            `${STORAGE_KEYS.cachePrefix}${uuid}`,
            JSON.stringify({ cachedAt: Date.now(), data }),
        );
    } catch {
        // Ignore quota errors
    }
}

async function fetchWithTimeout(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
        return await fetch(url, {
            signal: controller.signal,
            headers: { Accept: "application/json, text/plain, */*" },
        });
    } finally {
        clearTimeout(timer);
    }
}

async function fetchKahootJson(targetUrl) {
    const candidates = [
        {
            url: `https://kahootanswers.mccheng.workers.dev/?url=${encodeURIComponent(targetUrl)}`,
            unwrapAllOrigins: false,
        },
        {
            url: `https://corsproxy.net/?url=${encodeURIComponent(targetUrl)}`,
            unwrapAllOrigins: false,
        },
        {
            url: `https://api.cors.lol/?url=${encodeURIComponent(targetUrl)}`,
            unwrapAllOrigins: false,
        },
        {
            url: `https://cors.eu.org/${targetUrl}`,
            unwrapAllOrigins: false,
        },
        {
            url: `https://api.allorigins.win/get?url=${encodeURIComponent(targetUrl)}`,
            unwrapAllOrigins: true,
        },
        {
            url: `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(targetUrl)}`,
            unwrapAllOrigins: false,
        },
        {
            url: targetUrl,
            unwrapAllOrigins: false,
        },
    ];

    let lastHttpError = null;

    for (const candidate of candidates) {
        try {
            const response = await fetchWithTimeout(candidate.url);
            if (candidate.unwrapAllOrigins) {
                if (!response.ok) continue;
                const wrapper = await response.json();
                const statusCode = wrapper?.status?.http_code;
                if (statusCode && statusCode >= 400) {
                    lastHttpError = { status: statusCode };
                    if (statusCode === 404 || statusCode === 403 || statusCode === 400) break;
                    continue;
                }
                if (typeof wrapper?.contents === "string") {
                    return JSON.parse(wrapper.contents);
                }
                continue;
            }

            if (response.ok) {
                return await response.json();
            }

            lastHttpError = { status: response.status };
            if (response.status === 404 || response.status === 403 || response.status === 400) {
                break;
            }
        } catch {
            // Try next candidate
        }
    }

    if (lastHttpError) {
        const err = new Error(`HTTP ${lastHttpError.status}`);
        err.status = lastHttpError.status;
        throw err;
    }

    throw new Error("Unable to fetch quiz.");
}

async function resolveChallengePinToUuid(pin) {
    const endpoints = [
        `https://kahoot.it/rest/challenges/pin/${pin}`,
        `https://kahoot.it/rest/challenges/${pin}`,
    ];
    for (const endpoint of endpoints) {
        try {
            const data = await fetchKahootJson(endpoint);
            const uuid = data?.kahoot?.uuid || data?.quizId || data?.uuid;
            if (uuid) return uuid;
        } catch {
            // Try next
        }
    }
    return null;
}

// ============================================================================
// Lookup Flow
// ============================================================================

function clearFeedback() {
    els.lookupError.hidden = true;
    els.lookupStatus.hidden = true;
    els.lookupStatus.classList.remove("is-loading");
}

function showError(title, detail) {
    els.lookupStatus.hidden = true;
    els.lookupStatus.classList.remove("is-loading");
    els.lookupErrorTitle.textContent = title;
    els.lookupErrorDetail.textContent = detail;
    els.lookupError.hidden = false;
}

function setLoading(isLoading, statusText = "") {
    els.fetchBtn.disabled = isLoading;
    const label = els.fetchBtn.querySelector(".button-label");
    if (label) label.textContent = isLoading ? "Loading…" : "Get answers";

    if (isLoading && statusText) {
        els.lookupError.hidden = true;
        els.lookupStatus.hidden = false;
        els.lookupStatus.classList.add("is-loading");
        els.lookupStatusText.textContent = statusText;
    } else {
        els.lookupStatus.hidden = true;
        els.lookupStatus.classList.remove("is-loading");
    }
}

async function loadQuizByInput(rawInput, { updateUrl = true } = {}) {
    clearFeedback();
    const parsed = extractQuizId(rawInput);

    if (parsed.kind === "empty") {
        showError(
            "Enter a Kahoot URL or Quiz ID",
            "Paste a Kahoot link or quiz ID above.",
        );
        return;
    }

    if (parsed.kind === "game_pin") {
        showError(
            "That looks like a live Game PIN",
            "A game PIN cannot be used to look up answers. Enter the Kahoot quiz link or quiz ID instead.",
        );
        return;
    }

    setLoading(true, "Loading quiz answers…");

    try {
        let targetUuid = parsed.uuid;

        if (parsed.kind === "challenge_pin") {
            targetUuid = await resolveChallengePinToUuid(parsed.challengePin);
        }

        if (!targetUuid) {
            showError(
                "Invalid Kahoot URL or Quiz ID",
                "Check that you entered a valid Kahoot link or quiz ID.",
            );
            return;
        }

        let data = getCachedQuiz(targetUuid);
        if (!data) {
            data = await fetchKahootJson(`https://play.kahoot.it/rest/kahoots/${targetUuid}`);
            setCachedQuiz(targetUuid, data);
        }

        state.quiz = normalizeQuizPayload(data);
        renderQuiz();

        if (updateUrl) {
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.set("id", state.quiz.uuid || targetUuid);
            window.history.replaceState({}, "", nextUrl);
        }

        els.quizView.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err) {
        if (err.status === 404) {
            showError("Quiz not found", "Check the Kahoot URL or quiz ID and try again.");
        } else if (err.status === 403) {
            showError("Private quiz", "This quiz is private and its answers cannot be viewed.");
        } else if (err.status === 400) {
            showError("Invalid Quiz ID", "Make sure you entered a valid Kahoot quiz ID.");
        } else {
            showError("Could not load quiz", "Please try again in a moment.");
        }
    } finally {
        setLoading(false);
    }
}

// ============================================================================
// Quiz Rendering
// ============================================================================

function renderQuiz() {
    const quiz = state.quiz;
    if (!quiz) return;

    els.emptyState.hidden = true;
    els.quizView.hidden = false;

    els.quizTitle.textContent = quiz.title;
    els.quizMetaLine.textContent = `@${quiz.creator} · ${quiz.gradedCount} questions${quiz.totalTimeLabel ? ` · ${quiz.totalTimeLabel}` : ""}`;

    if (quiz.cover) {
        els.quizCoverImg.src = quiz.cover;
        els.quizCoverImg.alt = `${quiz.title} cover image`;
        els.quizCoverFrame.hidden = false;
        els.quizCoverImg.onerror = () => {
            els.quizCoverFrame.hidden = true;
        };
    } else {
        els.quizCoverFrame.hidden = true;
    }

    renderQuestions();
}

function renderQuestions() {
    const quiz = state.quiz;
    if (!quiz) return;

    const filtered = quiz.questions.filter((q) => !(state.answersOnly && q.isSlide));

    els.questionsGrid.textContent = "";

    for (const q of filtered) {
        els.questionsGrid.appendChild(buildQuestionCard(q));
    }
}

function buildQuestionCard(q) {
    const card = document.createElement("article");
    card.className = "card-content question-card";

    const header = document.createElement("div");
    header.className = "question-card__header";

    const tags = document.createElement("div");
    tags.className = "question-card__tags";

    const num = document.createElement("span");
    num.className = "q-num";
    num.textContent = `${q.isSlide ? "S" : "Q"}${String(q.number).padStart(2, "0")}`;
    tags.appendChild(num);

    const typeBadge = document.createElement("span");
    typeBadge.className = q.isSlide || q.isUngraded ? "badge-warning" : "badge-neutral";
    typeBadge.textContent = q.typeLabel;
    tags.appendChild(typeBadge);

    if (q.timeLabel) {
        const timeBadge = document.createElement("span");
        timeBadge.className = "badge-neutral";
        timeBadge.textContent = q.timeLabel;
        tags.appendChild(timeBadge);
    }

    if (q.pointsMultiplier && q.pointsMultiplier > 1) {
        const multBadge = document.createElement("span");
        multBadge.className = "badge-primary";
        multBadge.textContent = `${q.pointsMultiplier}× pts`;
        tags.appendChild(multBadge);
    }

    header.appendChild(tags);

    if (q.answerSummary.length) {
        const copyBtn = document.createElement("button");
        copyBtn.type = "button";
        copyBtn.className = "q-copy-btn";
        copyBtn.textContent = "Copy";
        copyBtn.addEventListener("click", () => {
            copyText(
                `${q.title}\nAnswer: ${q.answerSummary.join(", ")}`,
                `Copied Q${q.number}`,
            );
        });
        header.appendChild(copyBtn);
    }

    card.appendChild(header);

    const titleEl = document.createElement("h3");
    titleEl.className = "question-card__title";
    titleEl.textContent = q.title;
    card.appendChild(titleEl);

    if (q.description) {
        const descEl = document.createElement("p");
        descEl.className = "question-card__desc";
        descEl.textContent = q.description;
        card.appendChild(descEl);
    }

    if (q.image && (!state.answersOnly || q.type === "pin_it")) {
        const mediaBtn = document.createElement("button");
        mediaBtn.type = "button";
        mediaBtn.className = "question-media-btn";
        mediaBtn.setAttribute("aria-label", `Zoom image for question ${q.number}`);

        const img = document.createElement("img");
        img.src = q.image;
        img.alt = `Question ${q.number} image`;
        img.loading = "lazy";
        img.onerror = () => {
            mediaBtn.hidden = true;
        };
        mediaBtn.appendChild(img);

        if (q.type === "pin_it" && q.pinShapes?.length && q.imageWidth && q.imageHeight) {
            mediaBtn.appendChild(createPinOverlaySvg(q.pinShapes, q.imageWidth, q.imageHeight));
        }

        mediaBtn.addEventListener("click", () => openMediaPreview(q));
        card.appendChild(mediaBtn);
    }

    if (q.type === "slider" && q.slider) {
        card.appendChild(buildSliderBlock(q.slider));
    } else if (q.type === "pin_it") {
        const pinNote = document.createElement("div");
        pinNote.className = "choice-row is-correct";
        const main = document.createElement("div");
        main.className = "choice-row__main";
        const text = document.createElement("span");
        text.className = "choice-text";
        text.textContent = q.answerSummary[0] || "Target region highlighted on image";
        main.appendChild(text);

        const status = document.createElement("span");
        status.className = "choice-status";
        status.append(createCheckIcon(), document.createTextNode("Target zone"));
        pinNote.append(main, status);
        card.appendChild(pinNote);
    } else if (q.choices.length) {
        const list = document.createElement("ul");
        list.className = "choices-list";

        const choicesToRender =
            state.answersOnly && !q.isUngraded && q.type !== "jumble"
                ? q.choices.filter((c) => c.correct)
                : q.choices;

        const letters = ["A", "B", "C", "D", "E", "F", "G", "H"];

        choicesToRender.forEach((choice, idx) => {
            const li = document.createElement("li");
            const isHighlighted = q.type === "jumble" || (!q.isUngraded && choice.correct);
            li.className = isHighlighted ? "choice-row is-correct" : "choice-row";

            const main = document.createElement("div");
            main.className = "choice-row__main";

            const key = document.createElement("span");
            key.className = "choice-key";
            key.textContent =
                q.type === "jumble"
                    ? String(choice.index + 1)
                    : letters[choice.index] || String(idx + 1);
            main.appendChild(key);

            if (choice.image) {
                const thumb = document.createElement("img");
                thumb.className = "choice-thumb";
                thumb.src = choice.image;
                thumb.alt = choice.text;
                thumb.loading = "lazy";
                main.appendChild(thumb);
            }

            const textSpan = document.createElement("span");
            textSpan.className = "choice-text";
            textSpan.textContent = choice.text;
            main.appendChild(textSpan);

            li.appendChild(main);

            if (q.type === "jumble") {
                const status = document.createElement("span");
                status.className = "choice-status";
                status.textContent = `Step ${choice.index + 1}`;
                li.appendChild(status);
            } else if (!q.isUngraded && choice.correct) {
                const status = document.createElement("span");
                status.className = "choice-status";
                status.append(
                    createCheckIcon(),
                    document.createTextNode(q.type === "open_ended" ? "Accepted" : "Correct"),
                );
                li.appendChild(status);
            }

            list.appendChild(li);
        });

        card.appendChild(list);

        if (q.isUngraded) {
            const note = document.createElement("p");
            note.className = "survey-note";
            note.textContent = "Ungraded poll — all options accepted.";
            card.appendChild(note);
        }
    }

    return card;
}

function buildSliderBlock(slider) {
    const box = document.createElement("div");
    box.className = "slider-answer-box";

    const top = document.createElement("div");
    top.className = "slider-answer-box__value";

    const target = document.createElement("span");
    target.className = "slider-target";
    target.textContent = String(slider.correct);

    const status = document.createElement("span");
    status.className = "choice-status";
    const tolLabel = slider.margin > 0 ? `Target (±${slider.margin})` : "Exact target";
    status.append(createCheckIcon(), document.createTextNode(tolLabel));

    top.append(target, status);
    box.appendChild(top);

    const span = Number(slider.end) - Number(slider.start);
    if (Number.isFinite(span) && span > 0) {
        const track = document.createElement("div");
        track.className = "slider-track";

        const pct = Math.min(
            100,
            Math.max(0, ((Number(slider.correct) - Number(slider.start)) / span) * 100),
        );
        const tolPct = Math.min(50, Math.max(0, (slider.tolerance || 0) * 100));

        const fill = document.createElement("div");
        fill.className = "slider-fill";
        fill.style.left = `${Math.max(0, pct - tolPct)}%`;
        fill.style.width = `${Math.min(100, tolPct * 2)}%`;

        const marker = document.createElement("div");
        marker.className = "slider-marker";
        marker.style.left = `${pct}%`;

        track.append(fill, marker);
        box.appendChild(track);

        const bounds = document.createElement("div");
        bounds.className = "slider-bounds";
        const minSpan = document.createElement("span");
        minSpan.textContent = `Min: ${slider.start}`;
        const maxSpan = document.createElement("span");
        maxSpan.textContent = `Max: ${slider.end}`;
        bounds.append(minSpan, maxSpan);
        box.appendChild(bounds);
    }

    return box;
}

// ============================================================================
// Media Modal
// ============================================================================

function openMediaPreview(q) {
    state.lastFocusedElement = document.activeElement;
    els.mediaModalTitle.textContent = `${q.isSlide ? "Slide" : "Question"} ${q.number}`;
    els.mediaModalStage.textContent = "";

    const img = document.createElement("img");
    img.src = q.image;
    img.alt = q.title;
    els.mediaModalStage.appendChild(img);

    if (q.type === "pin_it" && q.pinShapes?.length && q.imageWidth && q.imageHeight) {
        els.mediaModalStage.appendChild(
            createPinOverlaySvg(q.pinShapes, q.imageWidth, q.imageHeight),
        );
    }

    els.mediaModal.hidden = false;
    document.body.classList.add("modal-open");
    els.mediaModalClose.focus();
}

function closeMediaPreview() {
    els.mediaModal.hidden = true;
    document.body.classList.remove("modal-open");
    if (state.lastFocusedElement instanceof HTMLElement) {
        state.lastFocusedElement.focus();
    }
}

// ============================================================================
// Events & Startup
// ============================================================================

function init() {
    const initialTheme =
        document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    syncThemeUI(initialTheme);
    els.themeToggle.addEventListener("click", toggleTheme);

    els.quizInput.addEventListener("input", () => {
        els.clearQuizInput.hidden = !els.quizInput.value.trim();
    });
    els.clearQuizInput.addEventListener("click", () => {
        els.quizInput.value = "";
        els.clearQuizInput.hidden = true;
        els.quizInput.focus();
        clearFeedback();
    });
    els.lookupForm.addEventListener("submit", (e) => {
        e.preventDefault();
        loadQuizByInput(els.quizInput.value);
    });

    els.answersOnlyToggle.addEventListener("click", () => {
        state.answersOnly = !state.answersOnly;
        els.answersOnlyToggle.setAttribute("aria-pressed", String(state.answersOnly));
        renderQuestions();
    });

    els.mediaModalClose.addEventListener("click", closeMediaPreview);
    els.mediaModal.addEventListener("click", (e) => {
        if (e.target === els.mediaModal) closeMediaPreview();
    });
    document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !els.mediaModal.hidden) {
            closeMediaPreview();
        }
    });

    const params = new URLSearchParams(window.location.search);
    const paramInput =
        params.get("id") ||
        params.get("quizId") ||
        params.get("q") ||
        window.location.hash.replace(/^#/, "");

    if (paramInput && extractQuizId(paramInput).kind === "uuid") {
        els.quizInput.value = paramInput;
        els.clearQuizInput.hidden = false;
        loadQuizByInput(paramInput, { updateUrl: false });
    }
}

init();
