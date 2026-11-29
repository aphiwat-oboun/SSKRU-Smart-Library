/**
 * ============================================================================
 * SRC/COMPONENTS/MODALS/STUDENTDETAILMODAL.TSX — Clean Professional Student Profile
 * ============================================================================
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Award, Clock, GraduationCap, X } from 'lucide-react';
import { useAppContext } from '../../hooks/useAppContext';
import { apiService, getCachedRpc } from '../../services/apiClient';
import { StudentDetailResponse, UsageHistoryResponse } from '../../types/api';
import {
  formatDateTimeThai,
  formatDurationHoursMinutes
} from '../../utils/formatters';
import { decodeSskruStudentId } from '../../utils/sskruStudentId';
import { ErrorState } from '../common/StateBoxes';
import { StatusBadge } from '../common/StatusBadge';
import { StudentDetailSkeleton } from '../skeleton/Skeletons';

function buildInstantStudentDetail(studentId: string): StudentDetailResponse {
  const dec = decodeSskruStudentId(studentId);
  const cachedHistory = getCachedRpc<UsageHistoryResponse>('getUsageHistory');
  const sessions = (cachedHistory?.sessions || []).filter((s) =>
    (s.student_ids || []).map((x) => String(x).trim()).includes(studentId)
  );
  let totalSec = 0;
  const usageHistory = sessions.map((s, idx) => {
    const dur = Number(s.duration_seconds) || 0;
    totalSec += dur;
    return {
      member_id: `MEM-${s.session_id}-${idx}`,
      session_id: s.session_id,
      room_id: s.room_id,
      room_name: s.room_name || s.room_id,
      check_in_at: s.start_time,
      check_out_at: s.actual_end_time || '',
      usage_seconds: dur,
      check_out_reason: 'SESSION_END' as const
    };
  });

  return {
    student: {
      student_id: studentId,
      student_name: studentId,
      admission_year: dec?.admissionYearBE || 2568,
      student_year: dec?.yearLevel || 1,
      faculty_id: 'FAC',
      faculty_name:
        (dec && dec.status !== 'INVALID_PROGRAM' && dec.facultyName) || '-',
      major_id: dec?.majorCode || 'MAJ',
      major_name:
        (dec && dec.status !== 'INVALID_PROGRAM' && dec.majorName) || '-',
      student_status: 'ACTIVE',
      created_at: '',
      updated_at: ''
    },
    cards: [],
    usageHistory,
    totalUsageSeconds: totalSec
  };
}

function translateCheckoutReason(reason?: string): string {
  switch (reason) {
    case 'SESSION_END':
    case 'NORMAL_CHECKOUT':
      return 'คืนกุญแจปกติ';
    case 'EARLY_LEAVE':
      return 'ออกก่อนเวลา';
    case 'AUTO_EMPTY':
      return 'ปิดรอบอัตโนมัติ';
    case 'STAFF_FORCED':
      return 'เจ้าหน้าที่ปิดรอบ';
    case 'ACTIVE':
      return 'กำลังใช้งาน';
    default:
      return 'คืนกุญแจปกติ';
  }
}

export const StudentDetailModal: React.FC = () => {
  const { activeStudentDetailId, closeStudentDetailModal } = useAppContext();

  const [data, setData] = useState<StudentDetailResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStudentDetail = useCallback(async (studentId: string) => {
    // แสดงข้อมูลทันทีใน 0ms จากตัวถอดรหัส + แคชประวัติ (ไม่ต้องรอโหลดหมุน!)
    const instant = buildInstantStudentDetail(studentId);
    setData(instant);
    setIsLoading(false);
    setErrorMsg(null);
    try {
      const res = await apiService.getStudentDetailAndHistory(studentId);
      const dec = decodeSskruStudentId(studentId);
      setData({
        ...res,
        student: {
          ...res.student,
          student_name: studentId,
          student_year: dec?.yearLevel || res.student.student_year,
          faculty_name:
            (dec && dec.status !== 'INVALID_PROGRAM' && dec.facultyName) ||
            res.student.faculty_name,
          major_name:
            (dec && dec.status !== 'INVALID_PROGRAM' && dec.majorName) ||
            res.student.major_name
        }
      });
    } catch {
      // มีข้อมูล instant แสดงอยู่แล้ว ไม่ต้องลบหน้าจอทิ้ง
    }
  }, []);

  useEffect(() => {
    if (activeStudentDetailId) {
      void loadStudentDetail(activeStudentDetailId);
    } else {
      setData(null);
      setErrorMsg(null);
    }
  }, [activeStudentDetailId, loadStudentDetail]);

  if (!activeStudentDetailId) return null;

  const stu = data?.student;
  const history = data?.usageHistory || [];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="studentDetailModalTitle"
      className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4 z-[200]"
    >
      <div className="bg-appbg rounded-[22px] sm:rounded-[24px] w-full max-w-[840px] max-h-[90dvh] flex flex-col shadow-2xl border border-line overflow-hidden">
        {/* Clean Full-Bleed Forest Green Gradient Header */}
        <div className="bg-gradient-to-r from-[#144D32] to-[#1E7548] text-white px-6 py-4 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-white/15 flex items-center justify-center text-[#A7F3D0] shrink-0">
              <GraduationCap className="w-6 h-6" />
            </div>
            <div className="min-w-0">
              <div className="text-[13px] text-[#B8DFC9]">ข้อมูลนักศึกษาและประวัติการใช้ห้อง</div>
              <h3 id="studentDetailModalTitle" className="text-[21px] font-bold leading-tight truncate tabular-nums">
                {stu ? `รหัสนักศึกษา ${stu.student_id}` : 'กำลังโหลดข้อมูล...'}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={closeStudentDetailModal}
            className="w-9 h-9 rounded-full bg-white/15 flex items-center justify-center text-white hover:bg-white/25 transition-colors shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto overscroll-contain space-y-5">
          {isLoading && <StudentDetailSkeleton />}

          {!isLoading && errorMsg && (
            <ErrorState
              message={errorMsg}
              onRetry={() => void loadStudentDetail(activeStudentDetailId)}
            />
          )}

          {!isLoading && !errorMsg && stu && (
            <>
              {/* Profile & Usage Stats Cards (Clean Visual Hierarchy) */}
              <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-stretch">
                <div className="md:col-span-7 bg-surface border border-line rounded-2xl p-5 shadow-sm flex flex-col justify-between">
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-line">
                    <div className="flex items-center gap-2">
                      <span className="w-1.5 h-5 rounded-full bg-primary inline-block" />
                      <span className="text-[17px] font-bold text-ink">ข้อมูลการศึกษา</span>
                    </div>
                    <StatusBadge
                      status={stu.student_status === 'ACTIVE' ? 'OCCUPIED' : 'DEVICE_OFFLINE'}
                      customLabel={stu.student_status === 'ACTIVE' ? 'กำลังศึกษา' : stu.student_status}
                    />
                  </div>
                  <div className="divide-y divide-line/60 pt-1">
                    <div className="py-2 flex items-baseline gap-3">
                      <span className="text-[14px] text-ink-secondary w-24 shrink-0">รหัสนักศึกษา</span>
                      <span className="text-[15.5px] font-bold text-ink tabular-nums">{stu.student_id}</span>
                    </div>
                    <div className="py-2 flex items-baseline gap-3">
                      <span className="text-[14px] text-ink-secondary w-24 shrink-0">ชั้นปี</span>
                      <span className="text-[15.5px] font-bold text-ink">ชั้นปีที่ {stu.student_year}</span>
                    </div>
                    <div className="py-2 flex items-baseline gap-3">
                      <span className="text-[14px] text-ink-secondary w-24 shrink-0">คณะ / วิทยาลัย</span>
                      <span className="text-[15.5px] font-bold text-ink leading-snug">{stu.faculty_name}</span>
                    </div>
                    <div className="py-2 flex items-baseline gap-3">
                      <span className="text-[14px] text-ink-secondary w-24 shrink-0">สาขาวิชา</span>
                      <span className="text-[15.5px] font-bold text-ink leading-snug">{stu.major_name}</span>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-5 bg-surface border border-line rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-3.5">
                  <div className="flex items-center gap-2 pb-3 border-b border-line">
                    <span className="w-1.5 h-5 rounded-full bg-primary inline-block" />
                    <span className="text-[17px] font-bold text-ink">สรุปการใช้ห้องสะสม</span>
                  </div>
                  <div className="space-y-3 flex-1 flex flex-col justify-center">
                    <div className="bg-[#ECF7F1] border border-[#CBE7D7] rounded-xl px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-[#144D32]">
                        <Award className="w-4 h-4 text-primary shrink-0" />
                        <span>จำนวนครั้งทั้งหมด</span>
                      </div>
                      <div className="text-[22px] font-bold text-primary tabular-nums whitespace-nowrap">
                        {history.length} ครั้ง
                      </div>
                    </div>
                    <div className="bg-subtle border border-line rounded-xl px-4 py-3.5 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-[14px] font-semibold text-ink-secondary">
                        <Clock className="w-4 h-4 shrink-0" />
                        <span>เวลารวมสะสม</span>
                      </div>
                      <div className="text-[19px] font-bold text-ink tabular-nums whitespace-nowrap">
                        {formatDurationHoursMinutes(data?.totalUsageSeconds || 0)}
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Clean Usage History Table */}
              <div className="bg-surface border border-line rounded-2xl p-5 shadow-sm">
                <h4 className="text-[17px] font-bold text-ink mb-3">
                  ประวัติการเข้าใช้ห้อง ({history.length} ครั้ง)
                </h4>
                <div className="w-full overflow-x-auto border border-line rounded-xl">
                  <table className="w-full border-collapse text-left text-[15px]">
                    <thead>
                      <tr className="bg-subtle text-ink-secondary text-[14px] font-bold border-b border-line">
                        <th className="px-4 py-3">ห้องที่ใช้</th>
                        <th className="px-4 py-3">เวลาเข้า</th>
                        <th className="px-4 py-3">เวลาออก</th>
                        <th className="px-4 py-3">ระยะเวลา</th>
                        <th className="px-4 py-3">สถานะ</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.length === 0 ? (
                        <tr>
                          <td
                            colSpan={5}
                            className="px-4 py-8 text-center text-[15px] text-ink-secondary"
                          >
                            ยังไม่มีประวัติการเข้าใช้ห้องประชุม
                          </td>
                        </tr>
                      ) : (
                        history.map((h) => (
                          <tr
                            key={h.member_id}
                            className="border-b border-line last:border-b-0 hover:bg-subtle/60"
                          >
                            <td className="px-4 py-3.5 font-bold text-ink">
                              {h.room_name || h.room_id}
                            </td>
                            <td className="px-4 py-3.5 text-ink">
                              {formatDateTimeThai(h.check_in_at)}
                            </td>
                            <td className="px-4 py-3.5 text-ink">
                              {h.check_out_at ? (
                                formatDateTimeThai(h.check_out_at)
                              ) : (
                                <StatusBadge status="OCCUPIED" customLabel="กำลังใช้งาน" />
                              )}
                            </td>
                            <td className="px-4 py-3.5 font-bold text-primary">
                              {formatDurationHoursMinutes(h.usage_seconds)}
                            </td>
                            <td className="px-4 py-3.5 text-ink-secondary font-medium">
                              {translateCheckoutReason(h.check_out_reason)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-line bg-surface flex items-center justify-end">
          <button
            type="button"
            onClick={closeStudentDetailModal}
            className="h-11 px-6 rounded-xl bg-primary hover:bg-primary-hover text-white text-[15px] font-bold"
          >
            ปิดหน้าต่าง
          </button>
        </div>
      </div>
    </div>
  );
};
