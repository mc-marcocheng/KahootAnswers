import test from "node:test";
import assert from "node:assert/strict";
import {
    extractQuizId,
    cleanKahootText,
    normalizeQuizPayload,
} from "../parser.js";

test("extractQuizId extracts UUID from raw input and Kahoot URLs", () => {
    const id = "67abf811-dfac-44f2-b6ca-9be06af78007";
    assert.deepEqual(extractQuizId(id), {
        kind: "uuid",
        uuid: id,
        challengePin: null,
        raw: id,
    });

    assert.equal(
        extractQuizId(`https://create.kahoot.it/details/sample-quiz/${id.toUpperCase()}`).uuid,
        id,
    );
    assert.equal(
        extractQuizId(`https://create.kahoot.it/share/my-quiz/${id}?ref=share`).uuid,
        id,
    );
    assert.equal(
        extractQuizId(`https://play.kahoot.it/v2/?quizId=${id}`).uuid,
        id,
    );
    assert.equal(
        extractQuizId(`https://kahoot.it/challenge/${id}_1700000000000`).uuid,
        id,
    );
});

test("extractQuizId identifies live game PINs, challenge PINs, and invalid URLs", () => {
    assert.equal(extractQuizId("4829104").kind, "game_pin");
    assert.equal(extractQuizId("482 9104").kind, "game_pin");

    const challenge = extractQuizId("https://kahoot.it/challenge/09876543");
    assert.equal(challenge.kind, "challenge_pin");
    assert.equal(challenge.challengePin, "09876543");

    assert.equal(extractQuizId("https://kahoot.it/").kind, "invalid");
    assert.equal(extractQuizId("   ").kind, "empty");
});

test("cleanKahootText strips HTML and MathML while keeping text and line breaks", () => {
    assert.equal(
        cleanKahootText("<p>What is <strong>2 &times; 3</strong>?</p><p>Choose one.</p>"),
        "What is 2 × 3?\nChoose one.",
    );
    assert.equal(
        cleanKahootText("<math><mrow><mn>4</mn><mo>+</mo><mn>5</mn></mrow><annotation>4+5</annotation></math>"),
        "4+5",
    );
});

test("normalizeQuizPayload handles all Kahoot question types accurately", () => {
    const payload = {
        uuid: "bb6c79dc-0768-442e-9c26-d8c012af5ccf",
        title: "<p>Mixed Quiz</p>",
        description: "Test quiz",
        creator_username: "teacher_jane",
        questions: [
            {
                type: "quiz",
                question: "Capital of Japan?",
                time: 20000,
                pointsMultiplier: 1,
                choices: [
                    { answer: "Osaka", correct: false },
                    { answer: "Tokyo", correct: true },
                ],
            },
            {
                type: "multiple_select_quiz",
                question: "Select prime numbers",
                time: 30000,
                pointsMultiplier: 2,
                choices: [
                    { answer: "2", correct: true },
                    { answer: "4", correct: false },
                    { answer: "5", correct: true },
                ],
            },
            {
                type: "open_ended",
                question: "Chemical symbol for Gold?",
                time: 30000,
                choices: [
                    { answer: "Au", correct: true },
                    { answer: "au", correct: true },
                ],
            },
            {
                type: "jumble",
                question: "Smallest to largest",
                time: 45000,
                choices: [
                    { answer: "One", correct: true },
                    { answer: "Ten", correct: true },
                    { answer: "Hundred", correct: true },
                ],
            },
            {
                type: "slider",
                question: "Year WWII ended?",
                time: 30000,
                choiceRange: {
                    start: 1900,
                    end: 1990,
                    step: 1,
                    correct: 1945,
                    tolerance: 0.05,
                },
            },
            {
                type: "pin_it",
                question: "Locate target",
                image: "https://media.kahoot.it/map-id",
                imageMetadata: { width: 1000, height: 500 },
                choiceShapes: [
                    {
                        id: "shape-1",
                        type: "polygon",
                        points: [
                            { x: 10, y: 10 },
                            { x: 50, y: 10 },
                            { x: 50, y: 50 },
                        ],
                    },
                ],
            },
            {
                type: "survey",
                question: "How was this?",
                choices: [
                    { answer: "Great", correct: true },
                    { answer: "Okay", correct: true },
                ],
            },
            {
                type: "content",
                title: "Section Break",
                description: "<p>Next round</p>",
            },
        ],
    };

    const quiz = normalizeQuizPayload(payload);
    assert.equal(quiz.title, "Mixed Quiz");
    assert.equal(quiz.totalItems, 8);
    assert.equal(quiz.gradedCount, 6);
    assert.equal(quiz.slideCount, 1);
    assert.equal(quiz.ungradedCount, 1);

    assert.deepEqual(quiz.questions[0].answerSummary, ["Tokyo"]);
    assert.deepEqual(quiz.questions[1].answerSummary, ["2", "5"]);
    assert.deepEqual(quiz.questions[2].answerSummary, ["Au", "au"]);
    assert.deepEqual(quiz.questions[3].answerSummary, ["1. One", "2. Ten", "3. Hundred"]);
    assert.equal(quiz.questions[4].slider.correct, 1945);
    assert.equal(quiz.questions[4].slider.margin, 4.5);
    assert.equal(quiz.questions[5].pinShapes[0].points.length, 3);
    assert.equal(quiz.questions[6].isUngraded, true);
    assert.equal(quiz.questions[7].isSlide, true);
});
