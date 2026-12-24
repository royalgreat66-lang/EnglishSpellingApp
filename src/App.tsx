import { useState, useEffect, useRef } from "react";
import { motion } from "motion/react";
import { allWords } from "./words";
import { Stats, AppPhase, ResultFeedback } from "./types";
import { Header } from "./components/Header";
import { PracticeSection } from "./components/PracticeSection";
import { SummarySection } from "./components/SummarySection";
import { ConfirmOverlay } from "./components/ConfirmOverlay";

// Unbiased Fisher–Yates shuffle (sort(() => 0.5 - Math.random()) is biased).
function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

// The daily set of 10 words in progress, saved so that reopening the app
// (phones reload pages often) resumes it instead of picking 10 new words.
interface DailySession {
  words: string[];
  index: number;
  correctCount: number;
  wrongWords: string[];
}

const DAILY_SESSION_KEY = "dailySession";

function loadDailySession(): DailySession | null {
  try {
    const raw = localStorage.getItem(DAILY_SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as DailySession;
    if (!Array.isArray(s.words) || s.words.length === 0) return null;
    if (s.index < 0 || s.index >= s.words.length) return null;
    return s;
  } catch {
    return null;
  }
}

function saveDailySession(s: DailySession) {
  localStorage.setItem(DAILY_SESSION_KEY, JSON.stringify(s));
}

function clearDailySession() {
  localStorage.removeItem(DAILY_SESSION_KEY);
}

export default function App() {
  // Core system and badge states
  const [sessionDay, setSessionDay] = useState<number>(1);
  const [stats, setStats] = useState<Stats>({
    totalCorrect: 0,
    totalIncorrect: 0,
  });
  const [usedWords, setUsedWords] = useState<string[]>([]);
  const [mistakeWords, setMistakeWords] = useState<string[]>([]);

  // Navigation phase and reset overlays
  const [phase, setPhase] = useState<AppPhase>("idle");
  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);

  // Active training sets session state
  const [dailyWords, setDailyWords] = useState<string[]>([]);
  const [currentWordIndex, setCurrentWordIndex] = useState<number>(0);
  const [correctCount, setCorrectCount] = useState<number>(0);
  const [wrongWords, setWrongWords] = useState<string[]>([]);
  
  // Interactive inputs and visual flags
  const [inputValue, setInputValue] = useState<string>("");
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<ResultFeedback | null>(null);
  
  // Retry, tracking flow, and mistake practice flags
  const [retryMode, setRetryMode] = useState<boolean>(false);
  const [isMistakePractice, setIsMistakePractice] = useState<boolean>(false);

  // Slide direction for mode-switch animation: 1 = right→left, -1 = left→right
  const [slideDirection, setSlideDirection] = useState<number>(1);

  // Whether a daily set is part-way done (changes the idle button's label)
  const [hasSavedDaily, setHasSavedDaily] = useState<boolean>(false);

  // Bumped whenever the current practice session is left, so a pending
  // answer-check timer from that session knows to do nothing.
  const sessionTokenRef = useRef(0);

  // ─── Phone Back button / back swipe ───
  // Every screen is on one web page, so by default Back leaves the app. Mirror
  // the app's screens into the browser history instead:
  //   depth 0 = start screen, 1 = practice or results, and the "Are you sure?"
  //   box is one deeper than the screen it opened from.
  // Back then steps one level up inside the app.
  const historyDepthRef = useRef(0);
  const ignorePopsRef = useRef(0);
  const desiredDepth = (phase === "idle" ? 0 : 1) + (showResetConfirm ? 1 : 0);

  useEffect(() => {
    const depth = historyDepthRef.current;
    if (desiredDepth > depth) {
      for (let d = depth + 1; d <= desiredDepth; d++) {
        window.history.pushState({ appDepth: d }, "");
      }
    } else if (desiredDepth < depth) {
      // Left a screen with an in-app button: drop the extra history entries
      // too, so Back doesn't later revisit screens that are already closed.
      ignorePopsRef.current += 1;
      window.history.go(desiredDepth - depth);
    }
    historyDepthRef.current = desiredDepth;
  }, [desiredDepth]);

  useEffect(() => {
    const onPopState = () => {
      if (ignorePopsRef.current > 0) {
        ignorePopsRef.current -= 1;
        return;
      }
      const depth = Math.max(0, historyDepthRef.current - 1);
      historyDepthRef.current = depth;
      setShowResetConfirm(false);
      if (depth === 0) {
        sessionTokenRef.current += 1;
        setIsChecking(false);
        setFeedback(null);
        setInputValue("");
        setIsMistakePractice(false);
        setPhase("idle");
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  // iPhone keyboard handling: iOS Safari does not shrink the page when the
  // keyboard opens; it pushes the page up instead, which leaves an empty band
  // between the content and the keyboard. Size and position the app to the
  // *visible* area (visualViewport) so it always ends right at the keyboard.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;

    // Smoothness: iOS fires these events many times, sometimes faster than
    // the screen refreshes. Apply at most one update per frame
    // (requestAnimationFrame), and only touch what actually changed, so the
    // app never re-lays itself out several times inside a single frame.
    let frame = 0;
    let scrollFormIntoView = false;
    let lastHeight = -1;
    let lastTop = -1;
    // Tallest visible height seen at the current width: the screen height
    // with no keyboard. (window.innerHeight can't be used for this: on iPhone
    // it shrinks together with the keyboard.) Reset when the width changes,
    // e.g. when the phone is rotated.
    let fullHeight = 0;
    let fullHeightWidth = -1;

    // Set the app's height. When the keyboard closes, the app grows and its
    // content would jump down (it was scrolled up to sit above the keyboard,
    // and now fits without scrolling). Instead, keep the typing box where it
    // was on screen and glide everything to its new place, alongside the
    // keyboard sliding away. The glide is a transform animation, which the
    // phone's graphics chip runs without redrawing the page.
    const setHeight = (height: number, keyboardOpen: boolean) => {
      const closing = !keyboardOpen && root.dataset.keyboard === "open";
      const container = document.getElementById("spelling-container");
      const anchor = document.getElementById("user-input") ?? container;
      const before = closing && anchor ? anchor.getBoundingClientRect().top : null;

      lastHeight = height;
      if (closing) {
        // Switch the word card to its normal size at once (no CSS
        // transition), so the glide below is the only movement.
        root.classList.add("no-size-transition");
      }
      root.style.setProperty("--app-height", `${height}px`);
      // index.css uses this to make the word card compact
      if (keyboardOpen) {
        root.dataset.keyboard = "open";
      } else {
        delete root.dataset.keyboard;
      }

      if (closing && anchor && container && before !== null) {
        const after = anchor.getBoundingClientRect().top; // new layout
        root.classList.remove("no-size-transition");
        const shift = before - after;
        if (Math.abs(shift) > 1) {
          container.animate(
            [
              { transform: `translate3d(0, ${shift}px, 0)` },
              { transform: "translate3d(0, 0, 0)" },
            ],
            // Roughly the iPhone keyboard's own slide: 300ms, easing out
            { duration: 300, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" }
          );
        }
      }
    };

    const apply = () => {
      frame = 0;
      const height = Math.round(vv.height);
      const width = Math.round(vv.width);
      if (width !== fullHeightWidth) {
        fullHeightWidth = width;
        fullHeight = height;
      }
      fullHeight = Math.max(fullHeight, height);
      // The keyboard is open when the visible area is much shorter than the
      // full screen (Safari's address bar changes it by far less than 150px).
      const keyboardOpen = fullHeight - height > 150;
      // Follow iOS pushing the page up (it does this when the keyboard
      // opens). The page itself can't scroll or bounce (see index.css), so
      // this only moves for the keyboard.
      const top = Math.max(0, Math.round(vv.offsetTop));

      if (height !== lastHeight) {
        // Only glide to the Check button when the keyboard opens (the app
        // got shorter), never when it closes.
        if (height >= lastHeight) scrollFormIntoView = false;
        // Already grown to full size when the typing box was let go (see
        // onFocusOut): don't shrink back to the sizes iOS reports midway
        // through the keyboard closing. (If a typing box is focused, the
        // keyboard is opening again, so do follow it.)
        const grownEarly = lastHeight === fullHeight && !root.dataset.keyboard;
        const typing = document.activeElement instanceof HTMLInputElement;
        if (!(grownEarly && keyboardOpen && !typing && height < lastHeight)) {
          setHeight(height, keyboardOpen);
        }
      }
      if (top !== lastTop) {
        lastTop = top;
        // Used in a transform (see App's root element), which the phone's
        // graphics chip moves without redrawing the page: no shaking.
        root.style.setProperty("--app-top", `${top}px`);
      }

      if (scrollFormIntoView) {
        scrollFormIntoView = false;
        // When the keyboard opens, glide the bottom of the form (the Check
        // button) up to the top of the keyboard. That keeps as much as
        // possible above it in view, including the word card, where the
        // correct / incorrect result is shown.
        const active = document.activeElement;
        if (active instanceof HTMLInputElement) {
          const formEnd = document.getElementById("check-btn") ?? active;
          formEnd.scrollIntoView({ block: "end", behavior: "smooth" });
        }
      }
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    const onResize = () => {
      scrollFormIntoView = true;
      schedule();
    };

    // The keyboard starts closing the moment the typing box is let go, but
    // iOS often reports the new size only once the keyboard has finished
    // sliding away. Grow the app to full size right now, so the area the
    // keyboard uncovers is never blank.
    const onFocusOut = (e: FocusEvent) => {
      if (!(e.target instanceof HTMLInputElement)) return;
      // Focus moving straight to another typing box keeps the keyboard open
      if (e.relatedTarget instanceof HTMLInputElement) return;
      if (root.dataset.keyboard !== "open" || fullHeight <= 0) return;
      setHeight(fullHeight, false);
    };

    apply();
    vv.addEventListener("resize", onResize);
    vv.addEventListener("scroll", schedule);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      vv.removeEventListener("resize", onResize);
      vv.removeEventListener("scroll", schedule);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  // Initialize and synchronise state on app start
  useEffect(() => {
    // Check & populate default localStorage key-values
    if (!localStorage.getItem("sessionDay")) {
      localStorage.setItem("sessionDay", "1");
    }
    if (!localStorage.getItem("usedWords")) {
      localStorage.setItem("usedWords", "[]");
    }
    if (!localStorage.getItem("totalCorrect")) {
      localStorage.setItem("totalCorrect", "0");
    }
    if (!localStorage.getItem("totalIncorrect")) {
      localStorage.setItem("totalIncorrect", "0");
    }
    if (!localStorage.getItem("mistakeWords")) {
      localStorage.setItem("mistakeWords", "[]");
    }

    // Retrieve initial values
    const day = parseInt(localStorage.getItem("sessionDay") || "1", 10);
    const correct = parseInt(localStorage.getItem("totalCorrect") || "0", 10);
    const incorrect = parseInt(localStorage.getItem("totalIncorrect") || "0", 10);
    
    let parsedUsed: string[] = [];
    try {
      parsedUsed = JSON.parse(localStorage.getItem("usedWords") || "[]");
    } catch {
      parsedUsed = [];
    }

    let parsedMistakes: string[] = [];
    try {
      parsedMistakes = JSON.parse(localStorage.getItem("mistakeWords") || "[]");
    } catch {
      parsedMistakes = [];
    }

    setSessionDay(day);
    setStats({
      totalCorrect: correct,
      totalIncorrect: incorrect,
    });
    setUsedWords(parsedUsed);
    setMistakeWords(parsedMistakes);
    setHasSavedDaily(loadDailySession() !== null);
    // If there are accumulated mistake words, show idle screen with choice.
    // Otherwise go straight to daily practice: resume the saved set if there
    // is one, so reopening the app doesn't use up 10 new words.
    if (parsedMistakes.length > 0) {
      setPhase("idle");
    } else {
      startOrResumeDaily(parsedUsed);
    }
  }, []);

  // Keep the saved daily set in step with progress. Not saved mid-check, so a
  // reload during the 1.5s check can't count the same answer twice.
  useEffect(() => {
    if (phase !== "practice" || isMistakePractice || retryMode || isChecking) return;
    if (dailyWords.length === 0) return;
    saveDailySession({
      words: dailyWords,
      index: currentWordIndex,
      correctCount,
      wrongWords,
    });
  }, [phase, isMistakePractice, retryMode, isChecking, dailyWords, currentWordIndex, correctCount, wrongWords]);

  // Helper to sync mistakeWords to localStorage
  const syncMistakeWords = (updated: string[]) => {
    localStorage.setItem("mistakeWords", JSON.stringify(updated));
    setMistakeWords(updated);
  };

  // Reset practice session state (shared between modes)
  const resetPracticeState = () => {
    sessionTokenRef.current += 1;
    setCurrentWordIndex(0);
    setCorrectCount(0);
    setWrongWords([]);
    setInputValue("");
    setFeedback(null);
    setIsChecking(false);
    setRetryMode(false);
  };

  // Word selection generator helper for daily practice
  const setupTodayPractice = (activeUsedWords: string[]) => {
    // Filter remaining words that haven't been practiced yet
    let remaining = allWords.filter((w) => !activeUsedWords.includes(w));
    let finalUsed = [...activeUsedWords];

    if (remaining.length < 10) {
      // Loop reset logic if word pool is exhausted
      finalUsed = [];
      localStorage.setItem("usedWords", "[]");
      setUsedWords([]);
      remaining = [...allWords];
    }

    // Shuffle and extract next 10 items
    const next10 = shuffle(remaining).slice(0, 10);
    const updatedUsed = [...finalUsed, ...next10];

    localStorage.setItem("usedWords", JSON.stringify(updatedUsed));
    setUsedWords(updatedUsed);
    // Save straight away (not only via the effect) so a second run of the
    // startup code, e.g. React StrictMode in development, resumes this set.
    saveDailySession({ words: next10, index: 0, correctCount: 0, wrongWords: [] });
    setHasSavedDaily(true);

    // Load into state
    resetPracticeState();
    setDailyWords(next10);
    setIsMistakePractice(false);
    setPhase("practice");
  };

  // Continue the saved daily set if there is one, otherwise pick a new one
  const startOrResumeDaily = (activeUsedWords: string[]) => {
    const saved = loadDailySession();
    if (!saved) {
      setupTodayPractice(activeUsedWords);
      return;
    }
    resetPracticeState();
    setDailyWords(saved.words);
    setCurrentWordIndex(saved.index);
    setCorrectCount(saved.correctCount);
    setWrongWords(saved.wrongWords);
    setIsMistakePractice(false);
    setPhase("practice");
  };

  // Handler for starting a daily practice session from idle
  const handleStartDailyPractice = () => {
    startOrResumeDaily(usedWords);
  };

  // Handler for starting a mistake practice session
  const handleStartMistakePractice = () => {
    // Take up to 10 oldest words (FIFO) from mistakeWords
    const sessionWords = mistakeWords.slice(0, 10);

    resetPracticeState();
    setDailyWords(sessionWords);
    setIsMistakePractice(true);
    setPhase("practice");
  };

  // Mode-switch handler: abandon current session and switch to the other mode
  const handleSwitchMode = () => {
    // Ignore taps during the 1.5s answer check: its timer would otherwise
    // run against the new session.
    if (isChecking) return;
    if (isMistakePractice) {
      // mistakes → daily: exit right, enter from left (slide left to right)
      setSlideDirection(-1);
      startOrResumeDaily(usedWords);
    } else {
      // daily → mistakes: exit left, enter from right (slide right to left)
      setSlideDirection(1);
      handleStartMistakePractice();
    }
  };

  // Validate answer checking
  const handleCheckAnswer = () => {
    const trimmedVal = inputValue.trim();
    if (trimmedVal === "") {
      setFeedback({
        status: "empty",
        text: "⚠️ Please type the word before checking!",
      });
      return;
    }

    setIsChecking(true);
    const currentWord = dailyWords[currentWordIndex];
    const isAnswerCorrect = trimmedVal.toLowerCase() === currentWord.toLowerCase();

    if (isAnswerCorrect) {
      setFeedback({
        status: "correct",
        text: "✓ Correct!",
      });
      setCorrectCount((prev) => prev + 1);
    } else {
      setFeedback({
        status: "incorrect",
        text: `✗ Incorrect. Correct spelling: ${currentWord}`,
      });
      setWrongWords((prev) => [...prev, currentWord]);
    }

    // Auto advancement timer
    const token = sessionTokenRef.current;
    setTimeout(() => {
      // The session was left (e.g. with Back) while this answer was shown
      if (token !== sessionTokenRef.current) return;
      if (currentWordIndex < dailyWords.length - 1) {
        setCurrentWordIndex((prev) => prev + 1);
        setInputValue("");
        setFeedback(null);
        setIsChecking(false);
      } else {
        // Evaluate overall results of active session
        const finalCorrectCount = isAnswerCorrect ? correctCount + 1 : correctCount;
        const currentWrongWords = isAnswerCorrect 
          ? wrongWords 
          : [...wrongWords, currentWord];

        let updatedStats = { ...stats };

        if (retryMode) {
          // In retry mode, corrected words count as fully correct
          localStorage.setItem(
            "totalCorrect",
            (stats.totalCorrect + finalCorrectCount).toString()
          );
          localStorage.setItem(
            "totalIncorrect",
            Math.max(0, stats.totalIncorrect - finalCorrectCount).toString()
          );

          updatedStats.totalCorrect += finalCorrectCount;
          updatedStats.totalIncorrect = Math.max(0, stats.totalIncorrect - finalCorrectCount);
        } else {
          // Standard additions
          localStorage.setItem(
            "totalCorrect",
            (stats.totalCorrect + finalCorrectCount).toString()
          );
          localStorage.setItem(
            "totalIncorrect",
            (stats.totalIncorrect + currentWrongWords.length).toString()
          );

          updatedStats.totalCorrect += finalCorrectCount;
          updatedStats.totalIncorrect += currentWrongWords.length;
        }

        // --- mistakeWords management ---
        let updatedMistakeWords = [...mistakeWords];

        if (isMistakePractice) {
          // Mistake practice: every word answered correctly this session is
          // removed from mistakeWords; wrong ones stay (they're already there)
          const correctWords = dailyWords.filter((w) => !currentWrongWords.includes(w));
          updatedMistakeWords = updatedMistakeWords.filter((w) => !correctWords.includes(w));
        } else if (!retryMode) {
          // Regular (non-retry) session: add wrong words to mistakeWords if not already present
          currentWrongWords.forEach((w) => {
            if (!updatedMistakeWords.includes(w)) {
              updatedMistakeWords.push(w);
            }
          });
        }
        // retryMode sessions do NOT touch mistakeWords

        // The daily set is finished: the next one is picked fresh
        if (!isMistakePractice && !retryMode) {
          clearDailySession();
          setHasSavedDaily(false);
        }

        syncMistakeWords(updatedMistakeWords);
        setStats(updatedStats);
        setPhase("summary");
        setIsChecking(false);
      }
    }, 1500);
  };

  // Return to idle after mistake practice summary
  const handleReturnToIdle = () => {
    setIsMistakePractice(false);
    setPhase("idle");
  };

  // Increment Day, load another 10 words
  const handlePracticeMore = () => {
    const nextDay = sessionDay + 1;
    localStorage.setItem("sessionDay", nextDay.toString());
    setSessionDay(nextDay);
    
    setupTodayPractice(usedWords);
  };

  // Enter correction retry loop on misspelled words
  const handleRetryWrongWords = () => {
    setRetryMode(true);
    setDailyWords([...wrongWords]);
    setCurrentWordIndex(0);
    setCorrectCount(0);
    setWrongWords([]);
    setInputValue("");
    setFeedback(null);
    setPhase("practice");
  };

  // Reset progress confirmation actions
  const handleConfirmResetClick = () => {
    setShowResetConfirm(true);
  };

  const handleCancelReset = () => {
    setShowResetConfirm(false);
  };

  const handleExecuteReset = () => {
    // Reset only this app's keys. Not localStorage.clear(): other sites under
    // the same github.io address share this storage.
    clearDailySession();
    localStorage.setItem("sessionDay", "1");
    localStorage.setItem("usedWords", "[]");
    localStorage.setItem("totalCorrect", "0");
    localStorage.setItem("totalIncorrect", "0");
    localStorage.setItem("mistakeWords", "[]");

    setSessionDay(1);
    setStats({
      totalCorrect: 0,
      totalIncorrect: 0,
    });
    setUsedWords([]);
    setMistakeWords([]);
    setHasSavedDaily(false);

    setShowResetConfirm(false);
    setIsMistakePractice(false);
    setPhase("idle");
  };

  return (
    // Outer frame: exactly the visible area (above the keyboard). It follows
    // iOS's viewport with a transform, which the phone's graphics chip moves
    // without redrawing anything, so it stays smooth. It never scrolls itself,
    // so the background and the "Are you sure?" box stay put.
    <div
      id="spelling-app-root"
      className="fixed inset-x-0 top-0 w-full overflow-hidden select-none"
      style={{
        height: "var(--app-height, 100dvh)",
        transform: "translate3d(0, var(--app-top, 0px), 0)",
        willChange: "transform",
        fontFamily: "var(--font-nunito)",
      }}
    >
    {/* Scroll area: keeps the normal iPhone bounce (overscroll-contain), but
        doesn't pass the drag on to the page behind it. */}
    <div
      id="spelling-scroll"
      className="relative z-[1] h-full w-full overflow-y-auto overscroll-contain flex flex-col sm:flex-row sm:justify-center items-stretch sm:items-start sm:px-4"
      style={{
        paddingTop: "env(safe-area-inset-top, 0px)",
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      {/* max-sm:min-h-[calc(100%+1px)]: always 1px taller than the screen on
          phones, so a drag anywhere is handled by the app's own scroll area
          (with the iPhone bounce), never by the page behind it. */}
      <div id="spelling-container" className="flex-1 max-sm:min-h-[calc(100%+1px)] sm:flex-none p-6 sm:p-10 sm:py-16 sm:rounded-3xl max-w-lg w-full shadow-[0_4px_20px_-2px_rgba(93,112,82,0.15)] sm:border sm:border-[#DED8CF]/50" style={{ position: "relative", zIndex: 1 }}>
        
        {/* Render Header */}
        <Header
          sessionDay={sessionDay}
          stats={stats}
          mistakeCount={mistakeWords.length}
          isActiveSession={phase === "practice"}
          isMistakePractice={isMistakePractice}
          isChecking={isChecking}
          onSwitchMode={handleSwitchMode}
        />

        {/* Render Active Stage Screen Phase */}
        {phase === "idle" && (
          <motion.div
            id="idle-section"
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="space-y-4 pt-4"
          >
            <motion.button
              id="start-daily-practice-btn"
              onClick={handleStartDailyPractice}
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              className="w-full bg-[#5D7052] hover:bg-[#4E6047] text-[#F3F4F1] font-extrabold py-5 px-4 rounded-full shadow-[0_4px_20px_-2px_rgba(93,112,82,0.15)] hover:shadow-[0_10px_40px_-10px_rgba(193,140,93,0.2)] transition-[background-color,border-color,color,box-shadow,opacity] duration-300 ease-out focus:outline-none cursor-pointer text-base uppercase tracking-wider"
            >
              {hasSavedDaily ? "Continue Daily Practice" : "Start Daily Practice"}
            </motion.button>

            {mistakeWords.length > 0 && (
              <motion.button
                id="practice-mistakes-btn-idle"
                onClick={handleStartMistakePractice}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                className="w-full bg-[#C18C5D] hover:bg-[#B07A4E] text-[#F3F4F1] font-extrabold py-5 px-4 rounded-full shadow-[0_4px_20px_-2px_rgba(93,112,82,0.15)] hover:shadow-[0_10px_40px_-10px_rgba(193,140,93,0.2)] transition-[background-color,border-color,color,box-shadow,opacity] duration-300 ease-out focus:outline-none cursor-pointer text-base uppercase tracking-wider"
              >
                Practice Mistakes ({mistakeWords.length})
              </motion.button>
            )}

            {/* Hidden while there is no progress to clear */}
            {usedWords.length > 0 && (
              <motion.button
                id="reset-trigger-btn-idle"
                onClick={handleConfirmResetClick}
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                className="w-full bg-transparent hover:bg-[#F0EBE5] text-[#78786C] font-bold py-3 px-4 rounded-full transition-[background-color,border-color,color,box-shadow,opacity] duration-300 ease-out focus:outline-none mt-2 text-xs uppercase tracking-wider cursor-pointer border border-[#DED8CF]"
              >
                Start Over
              </motion.button>
            )}
          </motion.div>
        )}

        {phase === "practice" && dailyWords.length > 0 && (
          <motion.div
            key={isMistakePractice ? "mistakes" : "daily"}
            initial={{ opacity: 0, x: slideDirection * 60 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          >
            <PracticeSection
              word={dailyWords[currentWordIndex]}
              currentIndex={currentWordIndex}
              totalWords={dailyWords.length}
              inputValue={inputValue}
              onInputChange={setInputValue}
              feedback={feedback}
              onCheckAnswer={handleCheckAnswer}
              isChecking={isChecking}
              isMistakePractice={isMistakePractice}
            />
          </motion.div>
        )}

        {phase === "summary" && (
          <SummarySection
            correctCount={correctCount}
            incorrectCount={wrongWords.length}
            totalWords={dailyWords.length}
            wrongWords={wrongWords}
            onPracticeMore={handlePracticeMore}
            onRetryWrong={handleRetryWrongWords}
            onConfirmReset={handleConfirmResetClick}
            isMistakePractice={isMistakePractice}
            onFinish={handleReturnToIdle}
          />
        )}

        {/* Modal Overlay Confirmation */}
        {showResetConfirm && (
          <ConfirmOverlay
            onCancel={handleCancelReset}
            onConfirm={handleExecuteReset}
          />
        )}
      </div>
    </div>
    </div>
  );
}