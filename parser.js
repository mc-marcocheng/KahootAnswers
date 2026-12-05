/**
 * Pure Kahoot input parsing, text sanitization, and quiz payload normalization.
 * Shared by the browser app and Node unit tests.
 */

export const UUID_REGEX =
    /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;

const GAME_PIN_REGEX = /^\d{5,9}$/;
const CHALLENGE_PIN_REGEX = /kahoot\.it\/challenge\/(\d{5,12})/i;

const QUESTION_TYPE_LABELS = {
    quiz: "Multiple choice",
    multiple_select_quiz: "Multi-select",
    true_false: "True / False",
    open_ended: "Type answer",
    jumble: "Puzzle order",
    slider: "Slider",
    pin_it: "Pin it",
    survey: "Survey",
    word_cloud: "Word cloud",
    brainstorming: "Brainstorm",
    content: "Info slide",
};

const NAMED_ENTITIES = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
    ndash: "–",
    mdash: "—",
    times: "×",
    divide: "÷",
    minus: "−",
    plusmn: "±",
    deg: "°",
    sup2: "²",
    sup3: "³",
};

/**
 * Extract a Kahoot quiz UUID or classify the user's raw input.
 * @param {string} rawInput
 * @returns {{ kind: 'uuid' | 'challenge_pin' | 'game_pin' | 'empty' | 'invalid', uuid: string | null, challengePin: string | null, raw: string }}
 */
export function extractQuizId(rawInput) {
    const raw = (rawInput || "").trim();
    if (!raw) {
        return { kind: "empty", uuid: null, challengePin: null, raw };
    }

    const uuidMatch = raw.match(UUID_REGEX);
    if (uuidMatch) {
        return {
            kind: "uuid",
            uuid: uuidMatch[0].toLowerCase(),
            challengePin: null,
            raw,
        };
    }

    const challengeMatch = raw.match(CHALLENGE_PIN_REGEX);
    if (challengeMatch) {
        return {
            kind: "challenge_pin",
            uuid: null,
            challengePin: challengeMatch[1],
            raw,
        };
    }

    const compact = raw.replace(/\s+/g, "");
    if (GAME_PIN_REGEX.test(compact)) {
        return {
            kind: "game_pin",
            uuid: null,
            challengePin: null,
            raw,
        };
    }

    return { kind: "invalid", uuid: null, challengePin: null, raw };
}

/**
 * Decode common HTML entities safely without DOM parsing.
 * @param {string} text
 * @returns {string}
 */
export function decodeHtmlEntities(text) {
    return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z0-9]+);/g, (full, entity) => {
        if (entity.startsWith("#x") || entity.startsWith("#X")) {
            const code = Number.parseInt(entity.slice(2), 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : full;
        }
        if (entity.startsWith("#")) {
            const code = Number.parseInt(entity.slice(1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : full;
        }
        return NAMED_ENTITIES[entity] ?? full;
    });
}

/**
 * Strip Kahoot HTML and MathML fragments into clean plain text.
 * Preserves intentional line breaks and collapses stray spacing.
 * @param {unknown} value
 * @returns {string}
 */
export function cleanKahootText(value) {
    if (value === null || value === undefined) return "";
    let text = String(value);
    if (!text) return "";

    text = text
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
        .replace(/<annotation[^>]*>[\s\S]*?<\/annotation>/gi, "")
        .replace(/<[^>]+>/g, "");

    text = decodeHtmlEntities(text)
        .replace(/\r\n?/g, "\n")
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    return text;
}

/**
 * Resolve a Kahoot media image URL from string or metadata object.
 * @param {unknown} item
 * @returns {string | null}
 */
function resolveImageUrl(item) {
    if (!item || typeof item !== "object") return null;
    if (typeof item.image === "string" && item.image.trim()) {
        return item.image.trim();
    }
    if (item.image && typeof item.image === "object" && typeof item.image.id === "string") {
        return `https://media.kahoot.it/${item.image.id}`;
    }
    if (item.imageMetadata && typeof item.imageMetadata.id === "string") {
        return `https://media.kahoot.it/${item.imageMetadata.id}`;
    }
    return null;
}

/**
 * Format duration in milliseconds to a compact human label.
 * @param {number | null | undefined} ms
 * @returns {string | null}
 */
export function formatTimeLabel(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms <= 0) return null;
    const sec = Math.round(ms / 1000);
    if (sec < 60) return `${sec}s`;
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return rem ? `${mins}m ${rem}s` : `${mins}m`;
}

/**
 * Normalize a single Kahoot question entry into a consistent display model.
 * @param {Record<string, any>} rawQuestion
 * @param {number} index
 */
export function normalizeQuestion(rawQuestion, index) {
    const type = rawQuestion?.type || "quiz";
    const typeLabel = QUESTION_TYPE_LABELS[type] || type.replace(/_/g, " ");
    const isSlide = type === "content";
    const isUngraded =
        type === "survey" || type === "word_cloud" || type === "brainstorming";

    const title = isSlide
        ? cleanKahootText(rawQuestion.title || rawQuestion.question || `Slide ${index + 1}`)
        : cleanKahootText(rawQuestion.question || rawQuestion.title || `Question ${index + 1}`);

    const description = isSlide ? cleanKahootText(rawQuestion.description || "") : "";
    const image = resolveImageUrl(rawQuestion);
    const imageWidth = rawQuestion?.imageMetadata?.width || null;
    const imageHeight = rawQuestion?.imageMetadata?.height || null;
    const timeMs = typeof rawQuestion?.time === "number" ? rawQuestion.time : null;
    const pointsMultiplier =
        typeof rawQuestion?.pointsMultiplier === "number"
            ? rawQuestion.pointsMultiplier
            : null;

    const rawChoices = Array.isArray(rawQuestion?.choices) ? rawQuestion.choices : [];
    const choices = rawChoices.map((choice, choiceIndex) => {
        const choiceImage = resolveImageUrl(choice);
        const text = cleanKahootText(choice?.answer || "");
        return {
            index: choiceIndex,
            text: text || (choiceImage ? `Image option ${choiceIndex + 1}` : `Option ${choiceIndex + 1}`),
            image: choiceImage,
            correct: Boolean(choice?.correct),
        };
    });

    // Detect True/False layout on quiz items for clearer labeling
    const effectiveTypeLabel =
        type === "quiz" &&
        choices.length === 2 &&
        choices.every((c) => /^(true|false)$/i.test(c.text.trim()))
            ? "True / False"
            : typeLabel;

    let slider = null;
    if (type === "slider" && rawQuestion?.choiceRange) {
        const r = rawQuestion.choiceRange;
        const toleranceRatio = typeof r.tolerance === "number" ? r.tolerance : 0;
        const span =
            typeof r.start === "number" && typeof r.end === "number" ? r.end - r.start : 0;
        const margin = span > 0 && toleranceRatio > 0 ? Math.round(span * toleranceRatio * 100) / 100 : 0;
        slider = {
            start: r.start,
            end: r.end,
            step: r.step,
            correct: r.correct,
            tolerance: toleranceRatio,
            margin,
        };
    }

    let pinShapes = null;
    if (type === "pin_it" && Array.isArray(rawQuestion?.choiceShapes)) {
        pinShapes = rawQuestion.choiceShapes
            .filter((shape) => Array.isArray(shape?.points) && shape.points.length > 0)
            .map((shape) => ({
                points: shape.points.map((pt) => ({
                    x: Number(pt.x) || 0,
                    y: Number(pt.y) || 0,
                })),
            }));
    }

    let answerSummary = [];
    if (type === "jumble") {
        answerSummary = choices.map((c, idx) => `${idx + 1}. ${c.text}`);
    } else if (type === "slider" && slider && slider.correct !== undefined) {
        answerSummary = [String(slider.correct)];
    } else if (type === "pin_it") {
        answerSummary = pinShapes?.length
            ? [`Target region highlighted on image (${pinShapes.length} zone${pinShapes.length > 1 ? "s" : ""})`]
            : ["Target region defined on image"];
    } else if (isSlide) {
        answerSummary = [];
    } else if (isUngraded) {
        answerSummary = choices.map((c) => c.text);
    } else {
        answerSummary = choices.filter((c) => c.correct).map((c) => c.text);
    }

    return {
        index,
        number: index + 1,
        type,
        typeLabel: effectiveTypeLabel,
        isSlide,
        isUngraded,
        title,
        description,
        image,
        imageWidth,
        imageHeight,
        timeMs,
        timeLabel: formatTimeLabel(timeMs),
        pointsMultiplier,
        choices,
        slider,
        pinShapes,
        answerSummary,
    };
}

/**
 * Normalize a full Kahoot REST API response payload.
 * @param {Record<string, any>} raw
 */
export function normalizeQuizPayload(raw) {
    if (!raw || typeof raw !== "object" || !Array.isArray(raw.questions)) {
        throw new Error("Invalid Kahoot quiz payload: missing questions array.");
    }

    const questions = raw.questions.map((q, idx) => normalizeQuestion(q, idx));
    const gradedCount = questions.filter((q) => !q.isSlide && !q.isUngraded).length;
    const slideCount = questions.filter((q) => q.isSlide).length;
    const ungradedCount = questions.filter((q) => q.isUngraded).length;
    const totalTimeMs = questions.reduce((acc, q) => acc + (q.timeMs || 0), 0);

    return {
        uuid: raw.uuid || "",
        title: cleanKahootText(raw.title || "Untitled Kahoot"),
        creator: raw.creator_username || "Unknown creator",
        cover: typeof raw.cover === "string" && raw.cover.trim() ? raw.cover.trim() : null,
        totalItems: questions.length,
        gradedCount,
        slideCount,
        ungradedCount,
        totalTimeLabel: formatTimeLabel(totalTimeMs),
        questions,
    };
}
