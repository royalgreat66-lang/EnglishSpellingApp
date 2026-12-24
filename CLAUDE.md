# English Spelling App — project context

A phone-only English spelling trainer. You study a word, it blurs as you start
typing, then you spell it from memory. 10 words a day, with a list of past
mistakes to practise. Built for **iPhone**, and used mainly as a **home-screen
web app** (standalone mode), not inside the Safari browser.

- Live site: https://royalgreat66-lang.github.io/EnglishSpellingApp
- Repo: https://github.com/royalgreat66-lang/EnglishSpellingApp (branch `main`)
- No backend, no accounts: all data lives in the browser's `localStorage`.

## Tech stack

- React 19 + TypeScript (~5.8), built with Vite 6
- Tailwind CSS v4 (`@tailwindcss/vite`), plus custom CSS in `src/index.css`
- `motion` (Framer Motion) for animations
- Fonts: Fraunces (headings, the study word) and Nunito (body), from Google Fonts
- `lucide-react` is installed but not currently used
- Deploy: GitHub Actions (`.github/workflows/static.yml`) builds on every push
  to `main` and publishes `dist/` to GitHub Pages

Commands: `npm run dev` (port 3000), `npm run build`, `npm run lint` (`tsc --noEmit`).

## File structure

```
index.html                 viewport (viewport-fit=cover), theme-color, manifest,
                           apple-mobile-web-app-* tags, fonts
vite.config.ts             base: '/EnglishSpellingApp/' (GitHub Pages sub-path)
public/
  manifest.webmanifest     home-screen install (standalone, portrait)
  32.png, 256.png          icons; background.jpg = page texture
src/
  main.tsx                 React root (StrictMode)
  App.tsx                  all state and logic: phases, sessions, storage,
                           keyboard handling, Back button handling
  types.ts                 Stats, AppPhase, ResultFeedback
  words.ts                 allWords: 997 unique lowercase words
  index.css                design tokens, background texture, page lock,
                           keyboard-open compact styles
  components/
    Header.tsx             logo, Day badge, ✓/✗ totals, mode-switch button
    PracticeSection.tsx    progress bar, word card (also shows the result),
                           input, Check Answer button
    SummarySection.tsx     results, missed words, Practice More / Retry /
                           Finish / Start Over
    ConfirmOverlay.tsx     "Are you sure?" dialog for Start Over
.claude/launch.json        dev-server config for the Claude Code browser preview
```

Every asset path is hard-coded with the `/EnglishSpellingApp/` prefix to match
the Vite `base`.

## Key features

- **Phases** (`AppPhase`): `idle` (start screen), `practice`, `summary`.
- **Daily practice**: 10 random unused words (Fisher–Yates shuffle). Once fewer
  than 10 unused words are left, the used list resets.
- **Resume**: the current daily set (words, position, score, misses) is saved,
  so reopening the app continues it. A new set is picked only once the current
  one is finished. Start screen shows "Continue Daily Practice" when one is saved.
- **Mistakes list**: words missed in daily practice are added. In mistake
  practice (up to 10 oldest words), every word answered correctly is removed.
- **Retry Missed Words** after a daily set: corrected words move from ✗ to ✓ in
  the totals. Retry does not change the mistakes list.
- **Mode switch** during practice: daily ↔ mistakes, with a slide animation.
  Disabled during the 1.5s answer check.
- **Answer check**: case-insensitive, trimmed. The result shows **inside the
  word card** (✓ Correct! in green, or ✗ Incorrect + the correct word in red), and
  the input border turns green or red. It auto-advances after 1.5s.
- **Day counter**: goes up when "Practice 10 More Words" is tapped.
- **Start Over**: confirm dialog, then clears all progress. On the start screen
  (hidden while there is no progress to clear) and on the daily results screen.
- **Back button / back swipe**: moves inside the app (dialog → results/practice
  → start screen) instead of leaving it.

## localStorage keys

`sessionDay`, `usedWords` (JSON array), `totalCorrect`, `totalIncorrect`,
`mistakeWords` (JSON array, oldest first), `dailySession`
(JSON `{ words, index, correctCount, wrongWords }`; removed when the set is finished).

## Important implementation details

### iPhone keyboard handling (`App.tsx`, the `visualViewport` effect)
iOS Safari doesn't shrink the page when the keyboard opens. It shifts the page
instead, which left an empty band above the keyboard. Current solution:

- `#spelling-app-root` is a **fixed frame** sized to the visible area:
  `height: var(--app-height)` and `transform: translate3d(0, var(--app-top), 0)`.
  Inside it, `#spelling-scroll` is the only scroll area (`overscroll-contain`).
- `--app-height` / `--app-top` come from `visualViewport.height` / `offsetTop`,
  applied **at most once per frame** (requestAnimationFrame) and only when changed.
- **Keyboard-open detection** compares the visible height with the **tallest
  height seen at the current width** (reset on rotation), with a 150px threshold.
  Do **not** use `window.innerHeight` for this: on iPhone it shrinks with the
  keyboard. Sets `data-keyboard="open"` on `<html>`.
- While the keyboard is open, `index.css` makes the word card compact
  (`.word-card` / `.word-box`) so the result stays visible above the keyboard.
- **Opening:** smooth-scrolls the Check Answer button to the keyboard's top edge
  (only when the app got shorter).
- **Closing:** on `focusout` of the input, the app grows to full height at once
  (iOS reports the new size late). It keeps the input where it was on screen and
  glides the content into place (300ms Web Animations transform; FLIP). Sizes iOS
  reports midway through closing are ignored.
- **Known, accepted:** in the Safari *browser* only, a brief blank strip can
  show at the top right after the keyboard closes (late `offsetTop` reports).
  It doesn't happen in the home-screen app, so it was left unfixed on purpose.
  If it's ever needed: frame-by-frame `offsetTop` tracking during the keyboard
  animation, gated to non-standalone mode.

### Keep the keyboard open between words
- The input is **never `disabled`** during the answer check: disabling a focused
  input closes the keyboard, and iOS won't reopen it without a tap. Typing is
  ignored while `isChecking` instead (`data-checking` styling).
- Check Answer uses `onMouseDown={e => e.preventDefault()}`, so tapping it
  doesn't take focus from the input.
- On the first word of a session the user still has to tap the input once
  (iOS only opens the keyboard on a real tap).

### Touch / smoothness
- `html, body { height: 100%; overflow: hidden; overscroll-behavior: none }`:
  the page behind the app never scrolls or bounces.
- On phones `#spelling-container` has `min-height: calc(100% + 1px)`, so drags
  are always handled (and bounced) by the app's own scroll area.
- `motion.button`s use `transition-[background-color,border-color,color,box-shadow,opacity]`,
  **never `transition-all`**: a CSS transition on `transform` fights Motion's
  `whileTap` scale and makes presses feel rubbery.
- No live `blur` filters on large elements (the glow behind the word is a
  radial gradient). `-webkit-tap-highlight-color: transparent` and
  `touch-action: manipulation` are set globally.

### Session safety
- `sessionTokenRef` is bumped whenever a practice session is left. The 1.5s
  answer timer checks it and does nothing if the session changed (e.g. after Back).
- `dailySession` is not saved mid-check, so a reload can't count an answer twice.
- New daily sets are saved straight away, so React StrictMode's double effect
  run in development resumes the same set instead of using up 20 words.

### Back button (history)
Screen depth is mirrored into `history`: 0 = start, 1 = practice/results,
and the confirm dialog is one deeper than the screen it opened from. Going
deeper does `pushState`. Leaving through in-app buttons calls `history.go(-n)` (the next `popstate` is ignored). A real Back press steps
one level up.

### Word card sizing
The study word sets `--word-fit` = `100 / (length × 0.65)` `cqw` (the word box
is a container query, `container-type: inline-size`). Font size is
`min(2.25rem, var(--word-fit))`, so all 997 words fit at 320px width (smallest ≈ 24px).

## Workflow notes

- The local folder `D:\Desktop\Projects\EnglishSpellingApp` is **not a git
  checkout**. So far, pushes were made by cloning the repo into a temporary
  folder, copying the local files over (excluding `node_modules`, `.claude`,
  `dist`), reviewing the diff, committing as `royalgreat66-lang` and pushing to `main`.
- After a push, the home-screen app can keep showing the old version: swipe it
  away in the app switcher and reopen it.
- Leftover from Google AI Studio: `metadata.json`, `.env.example` (Gemini key)
  and the README banner. The Gemini packages were removed, and the app needs no
  API key.
- Test phone layouts at 320–390px wide. To simulate the keyboard, shrink only the
  height (e.g. 750 → 420), the way iPhone does.
