"use client";

import { useEffect, useState } from "react";
import {
  getHolidayPhase,
  getNextHolidayBoundaryMs,
  type HolidayPhaseInfo,
} from "@/lib/holiday/holiday-season";

// Largest safe 32-bit signed setTimeout delay with a small margin.
const MAX_TIMEOUT_MS = 2_147_483_000;

function useHolidayPhase(nowIso: string): HolidayPhaseInfo | null {
  const [phase, setPhase] = useState<HolidayPhaseInfo | null>(() =>
    getHolidayPhase(new Date(nowIso))
  );

  useEffect(() => {
    let timeoutId: number | null = null;

    const clearPending = () => {
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const syncAndSchedule = () => {
      clearPending();
      const now = new Date();
      setPhase(getHolidayPhase(now));

      const nextBoundaryMs = getNextHolidayBoundaryMs(now);
      if (nextBoundaryMs === null) {
        return;
      }

      const delayMs = Math.min(Math.max(nextBoundaryMs - now.getTime(), 0), MAX_TIMEOUT_MS);
      timeoutId = window.setTimeout(syncAndSchedule, delayMs);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncAndSchedule();
      }
    };

    const handleFocus = () => {
      syncAndSchedule();
    };

    syncAndSchedule();
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);

    return () => {
      clearPending();
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  return phase;
}

interface HolidayHeroTouchProps {
  /** Server-rendered instant (ISO string) used to seed the first client render so hydration never mismatches. */
  nowIso: string;
}

export function HolidayHeroLine({ nowIso }: HolidayHeroTouchProps) {
  const phase = useHolidayPhase(nowIso);
  if (!phase) {
    return null;
  }

  return (
    <p className="mt-4 inline-flex items-center gap-1.5 text-sm text-white/85">
      <svg
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
        className="h-3.5 w-3.5 shrink-0 text-[#d4af37]"
      >
        <path
          d="M8 1.5 9.35 6.65 14.5 8 9.35 9.35 8 14.5 6.65 9.35 1.5 8 6.65 6.65 8 1.5Z"
          fill="currentColor"
        />
      </svg>
      <span>{phase.line}</span>
    </p>
  );
}

export function HolidayHeroAccents({ nowIso }: HolidayHeroTouchProps) {
  const phase = useHolidayPhase(nowIso);
  if (!phase || !phase.showAccents) {
    return null;
  }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 -z-[5] overflow-hidden"
    >
      {/* Top-right subtle evergreen sprig & gold ornament */}
      <svg
        viewBox="0 0 160 160"
        fill="none"
        className="absolute -top-4 -right-4 w-24 opacity-40 sm:w-32 lg:w-44"
      >
        <path
          d="M158 6C124 14 96 34 74 62"
          stroke="#1f5f4a"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M138 14C122 10 108 13 96 22M124 26C116 14 106 8 94 6M110 36C96 34 84 40 76 50M132 22C136 34 134 46 126 56M114 34C116 46 112 58 102 66M96 46C96 58 90 68 80 74"
          stroke="#1f5f4a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <line x1="120" y1="28" x2="120" y2="56" stroke="#d4af37" strokeWidth="1.2" opacity="0.7" />
        <circle cx="120" cy="64" r="8" fill="#d4af37" opacity="0.55" />
        <circle cx="94" cy="40" r="3" fill="#d4af37" opacity="0.75" />
        <circle cx="140" cy="30" r="2.5" fill="#d4af37" opacity="0.7" />
      </svg>

      {/* Bottom-right subtle evergreen sprig & gold accent */}
      <svg
        viewBox="0 0 160 160"
        fill="none"
        className="absolute -right-4 -bottom-4 w-24 opacity-35 sm:w-32 lg:w-44"
      >
        <path
          d="M158 154C124 146 96 126 74 98"
          stroke="#1f5f4a"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path
          d="M138 146C122 150 108 147 96 138M124 134C116 146 106 152 94 154M110 124C96 126 84 120 76 110M132 138C136 126 134 114 126 104M114 126C116 114 112 102 102 94M96 114C96 102 90 92 80 86"
          stroke="#1f5f4a"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
        <circle cx="126" cy="116" r="6.5" fill="#d4af37" opacity="0.5" />
        <circle cx="102" cy="126" r="3" fill="#d4af37" opacity="0.75" />
        <circle cx="140" cy="134" r="2.5" fill="#d4af37" opacity="0.7" />
      </svg>
    </div>
  );
}
