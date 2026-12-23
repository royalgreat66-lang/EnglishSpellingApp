import React, { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { ResultFeedback } from "../types";

interface PracticeSectionProps {
  word: string;
  currentIndex: number;
  totalWords: number;
  inputValue: string;
  onInputChange: (val: string) => void;
  feedback: ResultFeedback | null;
  onCheckAnswer: () => void;
  isChecking: boolean;
  isMistakePractice: boolean;
}

export const PracticeSection: React.FC<PracticeSectionProps> = ({
  word,
  currentIndex,
  totalWords,
  inputValue,
  onInputChange,
  feedback,
  onCheckAnswer,
  isChecking,
  isMistakePractice,
}) => {
  // The answer result is shown inside the word card (above the input), not in
  // a banner below it, so the phone keyboard can't cover it.
  const result =
    feedback && feedback.status !== "empty" ? feedback.status : null;
  // "Type the word first" only matters until something is typed
  const showEmptyWarning = feedback?.status === "empty" && inputValue.length === 0;
  // Blur the word while typing; reveal it again once the result is in
  const wordHidden = inputValue.length > 0 && !result;
  const resultColor =
    result === "correct" ? "#5D7052" : result === "incorrect" ? "#A85448" : null;
  const inputRef = useRef<HTMLInputElement>(null);

  // Autofocus the text input whenever the word index changes
  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, [currentIndex]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && !isChecking) {
      onCheckAnswer();
    }
  };

  const progressPercentage = ((currentIndex + 1) / totalWords) * 100;

  return (
    <motion.div
      id="practice-section"
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: "easeOut" }}
      className="space-y-6"
    >
      {/* Progress display */}
      <div className="progress">
        <div className="flex justify-between items-center mb-2.5 text-xs text-[#78786C] font-bold uppercase tracking-wider">
          <p id="progress-text">
            Word {currentIndex + 1} of {totalWords}
          </p>
          <p className="text-xs text-[#78786C]/60">
            {Math.round(progressPercentage)}% Complete
          </p>
        </div>
        <div className="progress-bar w-full h-2 bg-[#F0EBE5] rounded-full overflow-hidden">
          <motion.div
            id="progress-fill"
            initial={{ width: 0 }}
            animate={{ width: `${progressPercentage}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            className="h-full bg-[#5D7052] rounded-full"
          />
        </div>
      </div>

      {/* Word Study Card - Hero Element */}
      <motion.div
        className="word-card text-center py-10 px-6 bg-[#FDFCF8] rounded-3xl relative overflow-hidden shadow-[0_10px_40px_-10px_rgba(193,140,93,0.2)] border border-[#DED8CF]/40"
        animate={{
          borderWidth: isMistakePractice || resultColor ? "2px" : "1px",
          borderStyle: "solid",
          borderColor: resultColor
            ? resultColor
            : isMistakePractice
            ? "rgba(193, 140, 93, 0.55)"
            : "rgba(222, 216, 207, 0.4)",
        }}
        transition={{ duration: 0.5, ease: "easeOut" }}
      >
        {/* Organic blob shape behind the word for depth */}
        {/* A soft radial gradient: looks like the old blurred blob, but a
            live blur filter is costly to redraw on phones while things move */}
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-72 h-72 bg-[radial-gradient(closest-side,rgba(230,220,205,0.45),rgba(230,220,205,0))] pointer-events-none" />
        
        <p
          id="result"
          role="status"
          aria-live="polite"
          className={`label text-xs font-extrabold uppercase tracking-widest leading-none relative z-10 ${
            result === "correct"
              ? "text-[#5D7052]"
              : result === "incorrect" || showEmptyWarning
              ? "text-[#A85448]"
              : "text-[#78786C]"
          }`}
        >
          {result === "correct"
            ? "✓ Correct!"
            : result === "incorrect"
            ? "✗ Correct spelling"
            : showEmptyWarning
            ? "Type the word first"
            : "Study this word"}
        </p>
        
        {/* container-type lets the word size itself to the card's width (cqw) */}
        <div className="word-box h-24 flex items-center justify-center my-4 overflow-hidden relative z-10 [container-type:inline-size]">
          <motion.span
            id="current-word"
            key={word + currentIndex}
            initial={{ opacity: 0, y: 10 }}
            animate={{
              opacity: wordHidden ? 0.25 : 1,
              y: 0,
              filter: wordHidden ? "blur(8px)" : "blur(0px)",
            }}
            transition={{ duration: 0.5, ease: "easeOut" }}
            // Shrink long words so they always fit the card on narrow phones:
            // a Fraunces letter averages under 0.65em wide here (m-heavy words included).
            style={{ "--word-fit": `${100 / (word.length * 0.65)}cqw` } as React.CSSProperties}
            className={`text-[length:min(2.25rem,var(--word-fit))] sm:text-[length:min(3rem,var(--word-fit))] whitespace-nowrap font-['Fraunces'] font-semibold tracking-tight select-none transition-colors duration-300 ${
              result === "correct"
                ? "text-[#5D7052]"
                : result === "incorrect"
                ? "text-[#A85448]"
                : "text-[#2C2C24]"
            } ${
              wordHidden ? "pointer-events-none" : ""
            }`}
          >
            {word}
          </motion.span>
        </div>

      </motion.div>

      {/* Guess Input Form */}
      <div className="space-y-4">
        <p className="instruction text-[#78786C] text-xs font-bold uppercase tracking-wider">
          Now type it from memory:
        </p>
        <input
          id="user-input"
          ref={inputRef}
          type="text"
          value={inputValue}
          // Not `disabled` while checking: disabling a focused input closes the
          // phone keyboard, and iOS won't reopen it without another tap.
          // Instead, ignore typing until the next word appears.
          onChange={(e) => {
            if (!isChecking) onInputChange(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          aria-disabled={isChecking}
          data-checking={isChecking || undefined}
          data-result={result ?? undefined}
          placeholder="Type the word here..."
          enterKeyHint="go"
          name="spelling-answer"
          spellCheck="false"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          className="w-full bg-white/50 px-6 py-4.5 text-xl sm:text-2xl font-bold border-2 border-[#DED8CF] rounded-full focus:outline-none focus:ring-2 focus:ring-[#5D7052]/30 focus:border-[#5D7052]/40 text-[#2C2C24] text-center placeholder:text-[#78786C]/50 data-checking:bg-[#F0EBE5]/50 data-checking:text-[#78786C]/50 data-[result=correct]:border-[#5D7052]! data-[result=correct]:ring-[#5D7052]/30 data-[result=incorrect]:border-[#A85448]! data-[result=incorrect]:ring-[#A85448]/30 tracking-wide transition-all duration-300 ease-out"
        />
        <motion.button
          id="check-btn"
          onClick={onCheckAnswer}
          // Keep focus in the input when tapping the button, so the phone
          // keyboard doesn't close.
          onMouseDown={(e) => e.preventDefault()}
          disabled={isChecking}
          whileHover={{ scale: 1.05 }}
          whileTap={{ scale: 0.95 }}
          className="w-full bg-[#5D7052] hover:bg-[#4E6047] disabled:bg-[#5D7052]/50 text-[#F3F4F1] font-bold py-4.5 px-6 rounded-full shadow-[0_4px_20px_-2px_rgba(93,112,82,0.15)] hover:shadow-[0_10px_40px_-10px_rgba(193,140,93,0.2)] transition-[background-color,border-color,color,box-shadow,opacity] duration-300 ease-out focus:outline-none cursor-pointer text-base uppercase tracking-wider"
        >
          Check Answer
        </motion.button>
      </div>
    </motion.div>
  );
};