/**
 * ============================================================================
 * SRC/COMPONENTS/MODALS/STARTSESSIONMODAL.TSX — Modern SSKRU Key Issue Modal
 * ----------------------------------------------------------------------------
 * ดีไซน์สะอาดตาตามแบบมาตรฐาน:
 *   1. เลือกห้องที่ต้องการ (แสดงครบทั้ง 6 ห้อง ชั้น 3 พร้อมสถานะ ว่าง/กำลังใช้งาน/ไม่ว่าง)
 *   2. กรอกรหัสนักศึกษาตัวแทน 10 หลัก (PDPA ไม่เก็บชื่อ) -> ถอดรหัส + Smart Classification
 *   3. เลือกจำนวนผู้เข้าใช้ในกลุ่ม (3–5 คน) + สรุประยะเวลา 3 ชม. (+เข้าห้อง 10 น.)
 * ============================================================================
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  Clock,
  CreditCard,
  KeyRound,
  Minus,
  Plus,
  Search,
  Users,
  X,
  XCircle
} from 'lucide-react';
import { useAppContext } from '../../hooks/useAppContext';
import { useToast } from '../../hooks/useToast';
import { apiService } from '../../services/apiClient';
import { formatTimeThai } from '../../utils/formatters';
import { generateIdempotencyKey } from '../../utils/idempotency';
import {
  ENTRY_GRACE_MINUTES,
  MAX_STUDENTS_PER_ROOM,
  MIN_STUDENTS_PER_ROOM,
  SESSION_QUOTA_MINUTES,
  TOTAL_SESSION_WINDOW_SECONDS
} from '../../utils/sessionTimer';
import { decodeSskruStudentId } from '../../utils/sskruStudentId';

export const StartSessionModal: React.FC = () => {
  const {
    startSessionTarget,
    closeStartSessionModal,
    dashboardData,
    refreshDashboard,
    optimisticUpdateRoom,
    bumpWaitingDataVersion
  } = useAppContext();
  const { showToast } = useToast();

  const [studentIdInput, setStudentIdInput] = useState<string>('');
  const [overrideStatus, setOverrideStatus] = useState<'' | 'EXTENDED' | 'ALUMNI'>('');
  const [groupSize, setGroupSize] = useState<number>(3);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [isSubmittingSession, setIsSubmittingSession] = useState<boolean>(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  const allRooms = dashboardData?.rooms || [];
  const availableRooms = allRooms.filter((r) => r.room_status === 'AVAILABLE');

  useEffect(() => {
    if (startSessionTarget.isOpen) {
      const prefillId =
        startSessionTarget.waitingGroup?.student_group_id?.replace(/\D/g, '').slice(0, 10) || '';
      setStudentIdInput(prefillId);
      setOverrideStatus('');
      setGroupSize(MIN_STUDENTS_PER_ROOM);
      const firstAvail = availableRooms[0]?.room_id || '';
      const preselected =
        startSessionTarget.preselectedRoomId &&
        availableRooms.some((r) => r.room_id === startSessionTarget.preselectedRoomId)
          ? startSessionTarget.preselectedRoomId
          : firstAvail;
      setSelectedRoomId(preselected);
      setIdempotencyKey(generateIdempotencyKey('START_SESS'));
      setIsSubmittingSession(false);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startSessionTarget]);

  const decoded = useMemo(() => decodeSskruStudentId(studentIdInput), [studentIdInput]);

  if (!startSessionTarget.isOpen) return null;

  const expectedEndShort = formatTimeThai(
    new Date(Date.now() + TOTAL_SESSION_WINDOW_SECONDS * 1000).toISOString()
  ).replace(' น.', '');

  const isOverDuration = decoded?.status === 'OVER_DURATION';
  const isStatusVerified =
    decoded?.status === 'ACTIVE' || (isOverDuration && overrideStatus !== '');

  const canConfirm =
    Boolean(decoded?.isValid) &&
    isStatusVerified &&
    Boolean(selectedRoomId) &&
    groupSize >= MIN_STUDENTS_PER_ROOM &&
    groupSize <= MAX_STUDENTS_PER_ROOM &&
    !isSubmittingSession;

  const handleConfirmStartSession = () => {
    if (!canConfirm || !decoded) return;

    const targetRoom = allRooms.find((r) => r.room_id === selectedRoomId);
    const targetRoomName = targetRoom?.room_name || selectedRoomId;
    const nowIso = new Date().toISOString();
    const expectedEndIso = new Date(
      Date.now() + TOTAL_SESSION_WINDOW_SECONDS * 1000
    ).toISOString();
    const waitingId = startSessionTarget.waitingGroup?.waiting_id || '';
    const hadWaiting = Boolean(startSessionTarget.waitingGroup);
    const reqKey = idempotencyKey;

    const resolvedStatusType: 'ACTIVE' | 'EXTENDED' | 'ALUMNI' =
      decoded.status === 'OVER_DURATION' ? (overrideStatus as 'EXTENDED' | 'ALUMNI') : 'ACTIVE';
    const yearShortText = decoded.studentId.slice(0, 2);
    const resolvedYearLabel =
      resolvedStatusType === 'EXTENDED'
        ? `นศ.ตกค้าง (รุ่น ${yearShortText})`
        : resolvedStatusType === 'ALUMNI'
        ? `ศิษย์เก่า (รุ่น ${yearShortText})`
        : `ปี ${decoded.yearLevel} (${decoded.programLabel})`;

    const rollback = optimisticUpdateRoom(
      selectedRoomId,
      (r) => ({
        ...r,
        room_status: 'OCCUPIED',
        effective_status: 'OCCUPIED',
        current_session_id: `PENDING-${Date.now()}`,
        session_start_time: nowIso,
        expected_end_time: expectedEndIso,
        elapsed_seconds: 0,
        active_member_count: groupSize,
        has_entered: true,
        presence_state: 'PRESENT'
      }),
      { roomName: targetRoomName, type: 'SESSION_START' }
    );
    closeStartSessionModal();
    showToast(
      `ให้กุญแจ ${targetRoomName} (${groupSize} คน · ${resolvedYearLabel} · ${decoded.majorName}) เรียบร้อยแล้ว`,
      'success'
    );

    apiService
      .startRoomSession({
        room_id: selectedRoomId,
        waiting_id: waitingId,
        idempotency_key: reqKey,
        client_start_time: nowIso,
        member_count: groupSize,
        decoded_meta: {
          year_level: decoded.yearLevel,
          year_label: resolvedYearLabel,
          status_type: resolvedStatusType,
          program: decoded.programLabel,
          major_code: decoded.majorCode,
          major_name: decoded.majorName,
          faculty_name: decoded.facultyName,
          section: decoded.section
        },
        members: [
          {
            student_id: decoded.studentId,
            card_id: `CARD-${decoded.studentId}`,
            card_uid: decoded.studentId
          }
        ]
      })
      .then(() => {
        if (hadWaiting) bumpWaitingDataVersion();
        void refreshDashboard(false);
      })
      .catch((err) => {
        rollback();
        showToast(
          err instanceof Error ? err.message : 'ไม่สามารถเริ่มใช้งานห้องได้',
          'error'
        );
      });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="startSessionModalTitle"
      className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4 z-[200]"
    >
      <div className="bg-white rounded-[24px] sm:rounded-[26px] w-full max-w-[540px] max-h-[92dvh] flex flex-col shadow-2xl border border-[#E2ECE6] overflow-hidden">
        {/* Soft Mint Header matching reference design */}
        <div className="bg-[#F3F8F5] border-b border-[#E5EFE9] px-6 py-4 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-12 h-12 rounded-full bg-gradient-to-br from-[#2E8555] to-[#165937] flex items-center justify-center shadow-sm shrink-0">
              <KeyRound className="w-6 h-6 text-white" />
            </div>
            <div className="w-px h-9 bg-[#D3E3DA] shrink-0" />
            <div className="min-w-0">
              <h3
                id="startSessionModalTitle"
                className="text-[21px] font-bold text-[#14261C] leading-tight"
              >
                เริ่มใช้งานห้อง
              </h3>
              <p className="text-[13.5px] text-[#5A7065] mt-0.5 truncate">
                เลือกห้องและยืนยันข้อมูลเพื่อรับกุญแจ
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeStartSessionModal}
            className="w-9 h-9 rounded-full bg-[#E5ECE8] hover:bg-[#D5E3DB] flex items-center justify-center text-[#2B4035] transition-colors shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Clean Step-by-Step Body */}
        <div className="p-5 sm:p-6 overflow-y-auto overscroll-contain space-y-5">
          {startSessionTarget.waitingGroup && (
            <div className="bg-[#EBF6F0] border border-[#C6E4D2] px-4 py-2.5 rounded-2xl text-[13.5px] text-[#144D32] font-semibold">
              กำลังเรียกคิว <strong>{startSessionTarget.waitingGroup.queue_number}</strong> (
              {startSessionTarget.waitingGroup.student_group_id})
            </div>
          )}

          {/* Step 1: เลือกห้องที่ต้องการ (แสดงครบทั้ง 6 ห้อง) */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[#1E6F43] text-white text-[13px] font-bold flex items-center justify-center shrink-0">
                1
              </span>
              <span className="text-[15.5px] font-bold text-[#1B2D23]">
                เลือกห้องที่ต้องการ
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {allRooms.map((r) => {
                const isAvailable = r.room_status === 'AVAILABLE';
                const isOccupied =
                  r.room_status === 'OCCUPIED' || r.room_status === 'WARNING';
                const isSelected = isAvailable && selectedRoomId === r.room_id;

                return (
                  <button
                    key={r.room_id}
                    type="button"
                    disabled={!isAvailable}
                    onClick={() => isAvailable && setSelectedRoomId(r.room_id)}
                    className={`relative rounded-2xl px-3 py-3 border flex items-center gap-2.5 text-left transition-all ${
                      isSelected
                        ? 'bg-[#1E6F43] border-[#1E6F43] text-white shadow-sm'
                        : isAvailable
                        ? 'bg-[#F9FBFA] border-[#E2EAE5] text-[#1B2D23] hover:border-[#1E6F43]/50 hover:bg-[#F2F8F5]'
                        : isOccupied
                        ? 'bg-[#FFF5EE] border-[#F6DFD0] text-[#4E3829] cursor-not-allowed'
                        : 'bg-[#F5F7F6] border-[#E4E9E6] text-[#64736B] cursor-not-allowed opacity-80'
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[#248A52] border-2 border-white flex items-center justify-center text-white shadow-sm">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}

                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isSelected
                          ? 'bg-white/15 text-white'
                          : isAvailable
                          ? 'bg-[#E9F3ED] text-[#2B6E49]'
                          : isOccupied
                          ? 'bg-[#FDE9DA] text-[#C86428]'
                          : 'bg-[#E8ECEA] text-[#7D8B84]'
                      }`}
                    >
                      <Users className="w-5 h-5" />
                    </div>

                    <div className="min-w-0">
                      <div className="text-[14.5px] font-bold leading-tight truncate">
                        {r.room_name}
                      </div>
                      {!isSelected && (
                        <div
                          className={`text-[12px] font-semibold mt-0.5 flex items-center gap-1.5 ${
                            isAvailable
                              ? 'text-[#1E7A48]'
                              : isOccupied
                              ? 'text-[#D46A27]'
                              : 'text-[#84928B]'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              isAvailable
                                ? 'bg-[#22A05B]'
                                : isOccupied
                                ? 'bg-[#EE8C3E]'
                                : 'bg-[#9AA7A0]'
                            }`}
                          />
                          <span className="truncate">
                            {isAvailable
                              ? 'ว่าง'
                              : isOccupied
                              ? 'กำลังใช้งาน'
                              : 'ไม่ว่าง'}
                          </span>
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}

              {allRooms.length === 0 && (
                <div className="col-span-2 sm:col-span-3 h-12 rounded-2xl border border-dashed border-[#D1DDD6] flex items-center justify-center text-[14px] text-[#6B7D74]">
                  ไม่พบข้อมูลห้องประชุม
                </div>
              )}
            </div>
          </div>

          {/* Step 2: ข้อมูลนักศึกษา (รหัส 10 หลัก ไม่เก็บชื่อ) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-6 h-6 rounded-full bg-[#1E6F43] text-white text-[13px] font-bold flex items-center justify-center shrink-0">
                  2
                </span>
                <label
                  htmlFor="repStudentIdInput"
                  className="text-[15.5px] font-bold text-[#1B2D23]"
                >
                  ข้อมูลนักศึกษา
                </label>
              </div>
              <span className="text-[12.5px] font-semibold text-[#64786D] tabular-nums">
                {studentIdInput.length}/10 หลัก
              </span>
            </div>

            <div className="relative">
              <CreditCard className="w-5 h-5 text-[#2B6E49] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                id="repStudentIdInput"
                name="sskru_rep_code"
                type="text"
                autoComplete="off"
                inputMode="numeric"
                maxLength={10}
                value={studentIdInput}
                onChange={(e) => {
                  setStudentIdInput(e.target.value.replace(/\D/g, '').slice(0, 10));
                  setOverrideStatus('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && canConfirm) {
                    e.preventDefault();
                    handleConfirmStartSession();
                  }
                }}
                placeholder="กรอกรหัสนักศึกษา 10 หลัก"
                className="w-full h-12 pl-12 pr-11 rounded-2xl border border-[#D4E2DA] bg-white text-[17px] font-semibold tracking-wide text-[#16271E] placeholder:text-[#9AA8A0] placeholder:font-normal tabular-nums focus:outline-none focus:border-[#1E6F43] focus:ring-2 focus:ring-[#1E6F43]/15"
              />
              <Search className="w-5 h-5 text-[#2B6E49] absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {/* Auto-Decoded Smart Feedback Card (Clean Structured Layout) */}
            {decoded && decoded.status === 'ACTIVE' && (
              <div className="rounded-2xl bg-[#EEF8F2] border border-[#C6E6D4] overflow-hidden">
                <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-[#E3F4EA] border-b border-[#CBE7D7]">
                  <div className="inline-flex items-center gap-2">
                    <span className="w-5 h-5 rounded-full bg-[#1E7A48] text-white inline-flex items-center justify-center shrink-0">
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    </span>
                    <span className="text-[14px] font-bold text-[#144D32]">
                      พบข้อมูลนักศึกษา
                    </span>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-white text-[#145332] text-[12.5px] font-bold border border-[#BFE2CE]">
                    ปี {decoded.yearLevel} · {decoded.programLabel}
                  </span>
                </div>
                <div className="px-4 py-3 space-y-1.5 text-[14.5px]">
                  <div className="flex items-baseline gap-2">
                    <span className="text-[#4F7060] font-semibold w-12 shrink-0">คณะ</span>
                    <span className="text-[#14261C] font-bold">{decoded.facultyName}</span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="text-[#4F7060] font-semibold w-12 shrink-0">สาขา</span>
                    <span className="text-[#14261C] font-bold">{decoded.majorName}</span>
                  </div>
                </div>
              </div>
            )}

            {decoded && decoded.status === 'OVER_DURATION' && (
              <div className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5">
                <div className="flex items-start gap-3">
                  <div className="w-7 h-7 rounded-full bg-amber-500 text-white flex items-center justify-center shrink-0 mt-0.5">
                    <AlertTriangle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[14px] font-bold text-amber-950 leading-snug">
                      {decoded.yearLabel} · {decoded.majorName}
                    </div>
                    <div className="text-[12.5px] text-amber-800 mt-0.5">
                      {decoded.facultyName} · กรุณาตรวจบัตรและยืนยันสถานะก่อนให้กุญแจ
                    </div>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setOverrideStatus('EXTENDED')}
                    className={`h-9 px-3 rounded-xl text-[13px] font-bold transition-colors border ${
                      overrideStatus === 'EXTENDED'
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                        : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                    }`}
                  >
                    ยืนยัน: นศ.ตกค้าง
                  </button>
                  <button
                    type="button"
                    onClick={() => setOverrideStatus('ALUMNI')}
                    className={`h-9 px-3 rounded-xl text-[13px] font-bold transition-colors border ${
                      overrideStatus === 'ALUMNI'
                        ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                        : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                    }`}
                  >
                    ยืนยัน: ศิษย์เก่า
                  </button>
                </div>
              </div>
            )}

            {decoded && !decoded.isValid && (
              <div className="px-4 py-3.5 rounded-2xl bg-red-50 border border-red-200 flex items-center gap-3.5">
                <div className="w-8 h-8 rounded-full bg-red-600 text-white flex items-center justify-center shrink-0">
                  <XCircle className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-[15.5px] font-bold text-red-900 leading-snug">
                    {decoded.errorTitle || decoded.yearLabel}
                  </div>
                  <div className="text-[14px] text-red-800 mt-0.5 leading-snug">
                    กรุณาตรวจเลขบนบัตรนักศึกษาอีกครั้ง
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Step 3: จำนวนผู้เข้าใช้ในกลุ่ม (3–5 คน) + สรุปเวลา */}
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <span className="w-6 h-6 rounded-full bg-[#1E6F43] text-white text-[13px] font-bold flex items-center justify-center shrink-0">
                3
              </span>
              <span className="text-[15.5px] font-bold text-[#1B2D23]">
                จำนวนผู้เข้าใช้ในกลุ่ม (ขั้นต่ำ {MIN_STUDENTS_PER_ROOM} - สูงสุด{' '}
                {MAX_STUDENTS_PER_ROOM} คน)
              </span>
            </div>

            {/* Soft Mint Stepper Bar matching reference design */}
            <div className="bg-[#EAF5EE] rounded-2xl px-2.5 py-2 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={groupSize <= MIN_STUDENTS_PER_ROOM}
                onClick={() => setGroupSize((prev) => Math.max(MIN_STUDENTS_PER_ROOM, prev - 1))}
                className="w-9 h-9 rounded-xl bg-white text-[#1E6F43] hover:bg-[#DFF0E6] border border-[#CFE4D8] flex items-center justify-center transition-colors disabled:opacity-35"
                aria-label="ลดจำนวนคน"
              >
                <Minus className="w-4 h-4 stroke-[2.5]" />
              </button>

              <div className="inline-flex items-center gap-2.5 text-[#144D32]">
                <Users className="w-5 h-5 text-[#1E6F43]" />
                <span className="text-[17px] font-bold tabular-nums">
                  {groupSize} / {MAX_STUDENTS_PER_ROOM} คน
                </span>
              </div>

              <button
                type="button"
                disabled={groupSize >= MAX_STUDENTS_PER_ROOM}
                onClick={() => setGroupSize((prev) => Math.min(MAX_STUDENTS_PER_ROOM, prev + 1))}
                className="w-9 h-9 rounded-xl bg-white text-[#1E6F43] hover:bg-[#DFF0E6] border border-[#CFE4D8] flex items-center justify-center transition-colors disabled:opacity-35"
                aria-label="เพิ่มจำนวนคน"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
              </button>
            </div>

            {/* Duration & End-Time Split Summary Box (Responsive on Mobile & Desktop) */}
            <div className="bg-[#EDF6F0] rounded-2xl px-4 sm:px-5 py-3.5 grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#D2E4D9] gap-y-3 sm:gap-y-0">
              <div className="flex items-center gap-3 sm:pr-3">
                <Clock className="w-6 h-6 text-[#2B6E49] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12.5px] text-[#5B7065]">ระยะเวลาการใช้งาน</div>
                  <div className="text-[18px] font-bold text-[#144D32] leading-tight mt-0.5 whitespace-nowrap">
                    {SESSION_QUOTA_MINUTES / 60} ชั่วโมง
                    <span className="text-[12px] font-medium text-[#4D735E] ml-1">
                      (+{ENTRY_GRACE_MINUTES} น.)
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-3 pt-3 sm:pt-0 sm:pl-5">
                <CalendarClock className="w-6 h-6 text-[#2B6E49] shrink-0" />
                <div className="min-w-0">
                  <div className="text-[12.5px] text-[#5B7065]">ใช้งานได้ถึง</div>
                  <div className="text-[18px] font-bold text-[#144D32] leading-tight mt-0.5 tabular-nums whitespace-nowrap">
                    {expectedEndShort} น.
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Primary Submit Button */}
          <button
            type="button"
            disabled={!canConfirm}
            onClick={handleConfirmStartSession}
            className="w-full h-[54px] rounded-2xl bg-[#1E6F43] hover:bg-[#175936] text-white text-[17px] font-bold inline-flex items-center justify-center gap-2.5 transition-colors shadow-md disabled:opacity-45"
          >
            <KeyRound className="w-5 h-5" />
            <span>{isSubmittingSession ? 'กำลังบันทึก...' : 'ให้กุญแจและเริ่มใช้งาน'}</span>
            {!isSubmittingSession && <ArrowRight className="w-5 h-5" />}
          </button>
        </div>
      </div>
    </div>
  );
};
