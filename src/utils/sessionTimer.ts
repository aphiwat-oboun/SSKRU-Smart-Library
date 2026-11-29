/**
 * ============================================================================
 * SRC/UTILS/SESSIONTIMER.TS — Counter-Controlled Session Timing Rules
 * ============================================================================
 * ข้อกำหนดตาม Feedback อาจารย์:
 *   - Fixed ชั้น 3 จำนวน 6 ห้อง (R301 - R306)
 *   - ลงทะเบียนเข้าใช้ห้องขั้นต่ำ 3 คน สูงสุด 5 คน (ความจุห้องละ 5 คน)
 *   - เจ้าหน้าที่กดเริ่มเวลาที่เคาน์เตอร์ (ไม่ใช้เซนเซอร์)
 *   - ช่วงที่ 1: เผื่อเวลาเดินเข้าห้อง 10 นาที (GRACE)
 *   - ช่วงที่ 2: นับถอยหลังใช้งานจริง 3 ชั่วโมง / 180 นาที (ACTIVE)
 *   - ช่วงที่ 3: เตือนล่วงหน้าก่อนหมดเวลา 20 นาที พร้อมไฟสีเหลือง (WARNING_20M)
 *   - ช่วงที่ 4: หมดเวลา / เลยเวลาปิดห้องสมุด 16:00 น. (OVERTIME)
 * ============================================================================
 */

import { isPastLibraryClosingTime } from './libraryHours';

export const MIN_STUDENTS_PER_ROOM = 3;
export const MAX_STUDENTS_PER_ROOM = 5;
export const FIXED_FLOOR_3_ROOM_COUNT = 6;

export const ENTRY_GRACE_MINUTES = 10;
export const SESSION_QUOTA_MINUTES = 180; // 3 ชั่วโมง
export const PRE_END_WARNING_MINUTES = 20;

export const ENTRY_GRACE_SECONDS = ENTRY_GRACE_MINUTES * 60;
export const SESSION_QUOTA_SECONDS = SESSION_QUOTA_MINUTES * 60;
export const PRE_END_WARNING_SECONDS = PRE_END_WARNING_MINUTES * 60;
export const TOTAL_SESSION_WINDOW_SECONDS = ENTRY_GRACE_SECONDS + SESSION_QUOTA_SECONDS;

// โหมดพรีเซนต์เร่งเวลา (ตรงกับ DEMO_FAST_MODE ของ Wokwi & บอร์ด ESP32 จริง 100%)
export const DEMO_FAST_STORAGE_KEY = 'SSKRU_DEMO_FAST_MODE';
export const DEMO_GRACE_SECONDS = 10;   // เข้าห้อง 10 วิ
export const DEMO_USAGE_SECONDS = 30;   // ใช้งาน 30 วิ
export const DEMO_WARNING_SECONDS = 15; // เตือนไฟเหลือง 15 วิสุดท้าย

export function isDemoFastMode(): boolean {
  try {
    return localStorage.getItem(DEMO_FAST_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setDemoFastMode(enabled: boolean): void {
  try {
    localStorage.setItem(DEMO_FAST_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export type SessionPhase = 'IDLE' | 'GRACE' | 'ACTIVE' | 'WARNING_20M' | 'OVERTIME';

export interface SessionTimerState {
  phase: SessionPhase;
  elapsedSeconds: number;
  /** วินาทีที่เหลือในช่วงเข้าห้อง (10 น. หรือ 10 วิ ในโหมดพรีเซนต์) */
  graceRemainingSeconds: number;
  /** วินาทีที่เหลือของเวลาใช้งาน (3 ชม. หรือ 30 วิ ในโหมดพรีเซนต์) */
  usageRemainingSeconds: number;
  usageRemainingMinutes: number;
  /** เปอร์เซ็นต์สำหรับแสดงหลอด Progress Bar (0..100) */
  progressPct: number;
  isPastClosing: boolean;
  isDemoFast: boolean;
}

export function computeSessionTimer(
  sessionStartIso?: string | null,
  fallbackElapsedSeconds?: number | null,
  nowMs: number = Date.now()
): SessionTimerState {
  const demoFast = isDemoFastMode();
  const graceWindowSec = demoFast ? DEMO_GRACE_SECONDS : ENTRY_GRACE_SECONDS;
  const usageWindowSec = demoFast ? DEMO_USAGE_SECONDS : SESSION_QUOTA_SECONDS;
  const warningWindowSec = demoFast ? DEMO_WARNING_SECONDS : PRE_END_WARNING_SECONDS;

  const pastClosing = !demoFast && isPastLibraryClosingTime(new Date(nowMs));
  const startMs = sessionStartIso ? new Date(sessionStartIso).getTime() : NaN;
  const elapsedSeconds = !Number.isNaN(startMs)
    ? Math.max(0, Math.floor((nowMs - startMs) / 1000))
    : Math.max(0, Number(fallbackElapsedSeconds) || 0);

  if (pastClosing) {
    return {
      phase: 'OVERTIME',
      elapsedSeconds,
      graceRemainingSeconds: 0,
      usageRemainingSeconds: 0,
      usageRemainingMinutes: 0,
      progressPct: 100,
      isPastClosing: true,
      isDemoFast: demoFast
    };
  }

  // ช่วงที่ 1: เผื่อเวลาเข้าห้อง
  if (elapsedSeconds < graceWindowSec) {
    const graceRemainingSeconds = Math.max(0, graceWindowSec - elapsedSeconds);
    return {
      phase: 'GRACE',
      elapsedSeconds,
      graceRemainingSeconds,
      usageRemainingSeconds: usageWindowSec,
      usageRemainingMinutes: Math.ceil(usageWindowSec / 60),
      progressPct: Math.max(4, Math.min(100, (graceRemainingSeconds / graceWindowSec) * 100)),
      isPastClosing: false,
      isDemoFast: demoFast
    };
  }

  // ช่วงที่ 2–4: นับถอยหลังใช้งานจริง
  const usageElapsed = elapsedSeconds - graceWindowSec;
  const usageRemainingSeconds = Math.max(0, usageWindowSec - usageElapsed);
  const usageRemainingMinutes = Math.ceil(usageRemainingSeconds / 60);
  const progressPct = Math.max(
    0,
    Math.min(100, (usageRemainingSeconds / usageWindowSec) * 100)
  );

  if (usageRemainingSeconds <= 0) {
    return {
      phase: 'OVERTIME',
      elapsedSeconds,
      graceRemainingSeconds: 0,
      usageRemainingSeconds: 0,
      usageRemainingMinutes: 0,
      progressPct: 100,
      isPastClosing: false,
      isDemoFast: demoFast
    };
  }

  if (usageRemainingSeconds <= warningWindowSec) {
    return {
      phase: 'WARNING_20M',
      elapsedSeconds,
      graceRemainingSeconds: 0,
      usageRemainingSeconds,
      usageRemainingMinutes,
      progressPct: Math.max(4, progressPct),
      isPastClosing: false,
      isDemoFast: demoFast
    };
  }

  return {
    phase: 'ACTIVE',
    elapsedSeconds,
    graceRemainingSeconds: 0,
    usageRemainingSeconds,
    usageRemainingMinutes,
    progressPct: Math.max(4, progressPct),
    isPastClosing: false,
    isDemoFast: demoFast
  };
}

export function formatCountdownMMSS(totalSec: number): string {
  const sec = Math.max(0, Math.floor(totalSec));
  const hrs = Math.floor(sec / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  const rem = sec % 60;
  if (hrs > 0) {
    return `${hrs} ชม. ${String(mins).padStart(2, '0')} น.`;
  }
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')} น.`;
}
