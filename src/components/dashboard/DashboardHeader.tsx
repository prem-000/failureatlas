'use client';

import { useEffect, useRef } from 'react';
import styles from './DashboardHeader.module.css';

export function DashboardHeader() {
  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const syncVisibility = () => {
      headerRef.current?.setAttribute(
        'data-tab-hidden',
        document.hidden ? 'true' : 'false'
      );
    };

    syncVisibility();
    document.addEventListener('visibilitychange', syncVisibility);
    return () => {
      document.removeEventListener('visibilitychange', syncVisibility);
    };
  }, []);

  return (
    <header ref={headerRef} className={styles.header}>
      <div className={styles.textBlock}>
        <h1 className={styles.title}>Dashboard</h1>
        <p className={styles.subtitle}>Practice. Reflect. Improve.</p>
      </div>

      <div className={styles.illustrationWrap} aria-hidden="true">
        <svg
          className={styles.notebookSvg}
          viewBox="0 0 160 110"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="presentation"
          aria-hidden="true"
          focusable="false"
        >
          {/* Static symmetrical open learning notebook */}
          <g>
            {/* Subtle flat coral-tinted page fills */}
            <path
              d="M 16 40.5 Q 46 27 80 46.5 V 101.5 Q 46 82.4 16 97 Z"
              fill="rgba(202, 91, 77, 0.07)"
            />
            <path
              d="M 144 40.5 Q 114 27 80 46.5 V 101.5 Q 114 82.4 144 97 Z"
              fill="rgba(202, 91, 77, 0.07)"
            />

            {/* Four subtle curved writing lines on the left page */}
            <g
              stroke="rgba(202, 91, 77, 0.48)"
              strokeWidth="1.05"
              strokeLinecap="round"
            >
              <path d="M 28 51.8 Q 46 46.5 67 54.0" />
              <path d="M 28 62.3 Q 46 57.0 67 64.5" />
              <path d="M 28 72.8 Q 46 67.5 67 75.0" />
              <path d="M 28 83.3 Q 46 78.0 67 85.5" />
            </g>

            {/* Four subtle curved writing lines on the right page */}
            <g
              stroke="rgba(202, 91, 77, 0.48)"
              strokeWidth="1.05"
              strokeLinecap="round"
            >
              <path d="M 93 54.0 Q 114 46.5 132 51.8" />
              <path d="M 93 64.5 Q 114 57.0 132 62.3" />
              <path d="M 93 75.0 Q 114 67.5 132 72.8" />
              <path d="M 93 85.5 Q 114 78.0 132 83.3" />
            </g>

            {/* Thin coral-orange open notebook outline and center spine */}
            <path
              d="M 16 40.5 Q 46 27 80 46.5 Q 114 27 144 40.5 V 97 Q 114 82.4 80 101.5 Q 46 82.4 16 97 Z"
              stroke="#CA5B4D"
              strokeWidth="1.35"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <path
              d="M 80 46.5 V 101.5"
              stroke="#CA5B4D"
              strokeWidth="1.35"
              strokeLinecap="round"
            />
          </g>

          {/* Circular orange checkmark badge slightly overlapping notebook upper center */}
          <g transform="translate(80 31)">
            {/* Subtle expanding ripple ring */}
            <circle
              className={styles.rippleRing}
              cx="0"
              cy="0"
              r="15.5"
              stroke="#FF9D59"
              strokeWidth="1.2"
              fill="none"
            />
            {/* Static badge ring */}
            <circle
              cx="0"
              cy="0"
              r="15.5"
              fill="#1f1a18"
              stroke="#FF9D59"
              strokeWidth="1.7"
            />
            {/* Animated checkmark stroke (uses existing 4s CSS keyframes via pathLength="20") */}
            <path
              className={styles.checkmarkStroke}
              pathLength="20"
              d="M -6.8 0.3 L -2.2 4.9 L 7.4 -4.5"
              stroke="#FF9D59"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          </g>
        </svg>
      </div>
    </header>
  );
}
