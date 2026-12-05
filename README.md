# KahootAnswers

![KahootAnswers Webpage](assets/kahootanswers.png)

<p align="center"><a href="https://mc-marcocheng.github.io/KahootAnswers/"><img src="https://img.shields.io/badge/KahootAnswers-Page-6f42c1?style=for-the-badge" alt="KahootAnswers Page"></a></p>

Enter a Kahoot website URL or quiz ID to display all questions and answers.

## Features

- Accepts `create.kahoot.it/details/...`, `create.kahoot.it/share/...`, `play.kahoot.it/v2/?quizId=...`, and raw 36-character UUIDs.
- Supports multiple choice, true/false, multi-select, type answer, puzzle order, slider, pin-it target zones, surveys, and info slides.
- Toggle **Answers only** mode or copy individual answers.
- Light and dark themes.

## Local Development & Tests

Run unit tests (Node 18+):

```bash
node --test tests/parser.test.mjs
```

Serve locally:

```bash
python -m http.server 8080
```

## References

- [0u44/Kitty-Tools](https://github.com/0u44/Kitty-Tools)
