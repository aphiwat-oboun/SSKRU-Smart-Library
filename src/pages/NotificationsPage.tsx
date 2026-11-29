/**
 * ============================================================================
 * SRC/PAGES/NOTIFICATIONSPAGE.TSX — Full-Width Balanced Notification Center
 * Left 7 cols: Active alerts + history | Right 5 cols: Notification Toggles
 * ============================================================================
 */

import React, { useCallback, useEffect, useState } from 'react';
import { BellRing, CheckCircle2, RefreshCw, Volume2 } from 'lucide-react';
import { EmptyState, ErrorState } from '../components/common/StateBoxes';
import { StatusBadge } from '../components/common/StatusBadge';
import { TableRowsSkeleton } from '../components/skeleton/Skeletons';
import { useAppContext } from '../hooks/useAppContext';
import { useToast } from '../hooks/useToast';
import { apiService, getCachedRpc } from '../services/apiClient';
import { NotificationRecord } from '../types/database';
import { formatDateTimeThai, formatTimeThai } from '../utils/formatters';

export const NotificationsPage: React.FC = () => {
  const { audio, dashboardData, refreshDashboard, acknowledgeAlert, openConfirmModal } =
    useAppContext();
  const { showToast } = useToast();

  const cachedNotifs = getCachedRpc<{ notifications: NotificationRecord[] }>('getNotificationsList');
  const initialNotifs =
    cachedNotifs?.notifications || dashboardData?.unreadNotifications || [];
  const [notifications, setNotifications] = useState<NotificationRecord[]>(initialNotifs);
  const [isLoading, setIsLoading] = useState<boolean>(
    !cachedNotifs && initialNotifs.length === 0
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [warnBefore10Min, setWarnBefore10Min] = useState<boolean>(() => {
    const saved = localStorage.getItem('SSKRU_WARN_BEFORE_10M');
    return saved === null ? true : saved === 'true';
  });
  const [warnOnlyWithQueue, setWarnOnlyWithQueue] = useState<boolean>(() => {
    const saved = localStorage.getItem('SSKRU_WARN_ONLY_QUEUE');
    return saved === null ? true : saved === 'true';
  });

  const handleToggleWarn10Min = () => {
    setWarnBefore10Min((prev) => {
      const next = !prev;
      localStorage.setItem('SSKRU_WARN_BEFORE_10M', String(next));
      return next;
    });
  };

  const handleToggleWarnQueue = () => {
    setWarnOnlyWithQueue((prev) => {
      const next = !prev;
      localStorage.setItem('SSKRU_WARN_ONLY_QUEUE', String(next));
      return next;
    });
  };

  const loadNotifications = useCallback(async () => {
    if (!getCachedRpc('getNotificationsList')) {
      setIsLoading(true);
    }
    setErrorMsg(null);
    try {
      const res = await apiService.getNotificationsList();
      setNotifications(res.notifications || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'ไม่สามารถโหลดรายการแจ้งเตือนได้'
      );
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  const unreadList = notifications.filter((n) => n.notification_status === 'UNREAD');
  const waitingCount = dashboardData?.summary?.waitingGroupsCount || 0;
  const [isAckingAll, setIsAckingAll] = useState<boolean>(false);

  const handleAlertInRoom = (n: NotificationRecord) => {
    audio.unlockAudio();
    audio.playAlertChime();
    showToast(`ส่งสัญญาณแจ้งเตือน (Buzzer) ไปยังห้อง ${n.room_id || ''} แล้ว`, 'warning');
    if (n.room_id) {
      void apiService.triggerRoomAlert(n.room_id).catch(() => undefined);
    }
  };

  const handleAcknowledgeAll = () => {
    if (unreadList.length === 0 || isAckingAll) return;
    const targets = unreadList.map((n) => n.notification_id);
    const targetSet = new Set(targets);
    const prevList = notifications;

    // 0ms Optimistic UI: เคลียร์รายการทั้งหมดทันทีโดยไม่ต้องรอ Google Sheet 2–3 วิ
    setIsAckingAll(true);
    setNotifications((prev) =>
      prev.map((n) =>
        targetSet.has(n.notification_id)
          ? { ...n, notification_status: 'ACKNOWLEDGED' }
          : n
      )
    );
    showToast(`รับทราบการแจ้งเตือนทั้งหมด (${targets.length} รายการ) เรียบร้อยแล้ว`, 'success');

    Promise.all(targets.map((id) => acknowledgeAlert(id)))
      .then(() => {
        void loadNotifications();
        void refreshDashboard(false);
      })
      .catch((err) => {
        setNotifications(prevList);
        showToast(
          err instanceof Error ? err.message : 'ไม่สามารถรับทราบการแจ้งเตือนทั้งหมดได้',
          'error'
        );
      })
      .finally(() => {
        setIsAckingAll(false);
      });
  };

  const handleAcknowledgeOne = (notificationId: string) => {
    const prevList = notifications;

    // 0ms Optimistic UI: ซ่อนการ์ดทันทีที่กด ไม่ต้องรอเซิร์ฟเวอร์!
    setNotifications((prev) =>
      prev.map((n) =>
        n.notification_id === notificationId
          ? { ...n, notification_status: 'ACKNOWLEDGED' }
          : n
      )
    );
    showToast('รับทราบการแจ้งเตือนเรียบร้อยแล้ว', 'success');

    acknowledgeAlert(notificationId)
      .then(() => {
        void loadNotifications();
        void refreshDashboard(false);
      })
      .catch((err) => {
        setNotifications(prevList);
        showToast(
          err instanceof Error ? err.message : 'ไม่สามารถรับทราบการแจ้งเตือนได้',
          'error'
        );
      });
  };

  const handleReturnKeyForNotification = (n: NotificationRecord) => {
    const matchedRoom = (dashboardData?.rooms || []).find(
      (r) => r.room_id === n.room_id && Boolean(r.current_session_id)
    );
    if (!matchedRoom || !matchedRoom.current_session_id) {
      void handleAcknowledgeOne(n.notification_id);
      return;
    }

    openConfirmModal({
      title: `ยืนยันรับกุญแจคืน (${matchedRoom.room_name})`,
      message: `ได้รับกุญแจ ${matchedRoom.room_name} คืนแล้ว และต้องการจบการใช้งานใช่หรือไม่?`,
      confirmLabel: 'รับกุญแจคืนแล้ว',
      variant: 'success',
      onConfirm: () => {
        apiService
          .endRoomSession(matchedRoom.current_session_id, 'NORMAL_CHECKOUT')
          .then(async () => {
            await apiService.acknowledgeNotification(n.notification_id).catch(() => undefined);
            showToast(`รับกุญแจคืน ${matchedRoom.room_name} เรียบร้อยแล้ว`, 'success');
            await loadNotifications();
            await refreshDashboard(false);
          })
          .catch((err) => {
            showToast(
              err instanceof Error ? err.message : 'ไม่สามารถจบการใช้งานได้',
              'error'
            );
          });
      }
    });
  };

  const handleToggleCounterSound = () => {
    const next = audio.toggleSound();
    showToast(
      next ? 'เปิดเสียงแจ้งเตือนที่เคาน์เตอร์แล้ว' : 'ปิดเสียงแจ้งเตือนที่เคาน์เตอร์แล้ว',
      'info'
    );
  };

  const handleTestSound = () => {
    audio.unlockAudio();
    audio.playAlertChime();
    showToast('ทดสอบเสียงแจ้งเตือนเรียบร้อย', 'success');
  };

  return (
    <div className="space-y-6">
      {/* Full-Width Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-stretch gap-3.5">
          <span className="w-1.5 rounded-full bg-primary shrink-0" />
          <div>
            <h1 className="text-[30px] font-bold text-ink leading-tight">การแจ้งเตือน</h1>
            <p className="text-[16px] text-ink-secondary mt-1">
              ตรวจสอบการหมดเวลาห้องประชุม คิวรอ และตั้งค่าการแจ้งเตือนที่เคาน์เตอร์
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void loadNotifications()}
          className="h-11 px-4 rounded-xl border border-line-strong bg-surface text-[15px] font-bold text-ink hover:bg-subtle inline-flex items-center gap-2"
        >
          <RefreshCw className="w-4 h-4" />
          <span>รีเฟรช</span>
        </button>
      </div>

      {isLoading && <TableRowsSkeleton cols={3} rows={3} />}

      {!isLoading && errorMsg && (
        <ErrorState message={errorMsg} onRetry={() => void loadNotifications()} />
      )}

      {/* Balanced Full-Width 2-Column Layout */}
      {!isLoading && !errorMsg && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left Column (7 cols): Active Alerts + History */}
          <div className="xl:col-span-7 space-y-5">
            {unreadList.length === 0 ? (
              <div className="bg-surface border border-line rounded-[24px] p-6 shadow-sm flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-primary-light text-primary flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-[20px] font-bold text-ink">
                    ขณะนี้ไม่มีการแจ้งเตือนค้างในระบบ
                  </div>
                  <div className="text-[15.5px] text-ink-secondary mt-0.5">
                    ห้องประชุมทั้ง 6 ห้องอยู่ในสถานะปกติ
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                {unreadList.length > 1 && (
                  <div className="flex items-center justify-between gap-3 px-1">
                    <span className="text-[15px] font-bold text-ink-secondary">
                      ยังไม่ได้รับทราบ ({unreadList.length} รายการ)
                    </span>
                    <button
                      type="button"
                      disabled={isAckingAll}
                      onClick={() => void handleAcknowledgeAll()}
                      className="h-9 px-4 rounded-xl bg-primary-light hover:bg-[#D5ECE0] text-[#144D32] text-[14px] font-bold transition-colors disabled:opacity-50"
                    >
                      {isAckingAll ? 'กำลังบันทึก...' : `รับทราบทั้งหมด (${unreadList.length})`}
                    </button>
                  </div>
                )}

                {unreadList.map((n) => {
                  const isRoomAvailableNotice =
                    String(n.notification_type || '') === 'ROOM_AVAILABLE' ||
                    String(n.title || '').includes('ว่างพร้อมให้บริการ');
                  const matchedActiveRoom = (dashboardData?.rooms || []).find(
                    (r) => r.room_id === n.room_id && Boolean(r.current_session_id)
                  );

                  if (isRoomAvailableNotice) {
                    return (
                      <div
                        key={n.notification_id}
                        className="bg-[#F4FBF7] border border-success-border rounded-[22px] p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                      >
                        <div className="min-w-0 space-y-1">
                          <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-[#DCF3E6] text-[#145332] text-[13px] font-bold">
                            <span className="w-2 h-2 rounded-full bg-primary" />
                            อัปเดตห้องว่าง · {n.room_id || 'ชั้น 3'} · {formatTimeThai(n.created_at)}
                          </span>
                          <h2 className="text-[19px] font-bold text-ink leading-snug">
                            {n.title}
                          </h2>
                          <p className="text-[14.5px] text-ink-secondary">
                            {n.message}
                            {waitingCount > 0 ? ` · มีคิวรอ ${waitingCount} กลุ่ม` : ''}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => void handleAcknowledgeOne(n.notification_id)}
                          className="h-11 px-5 rounded-xl bg-primary hover:bg-primary-hover text-white text-[15px] font-bold transition-colors shrink-0 shadow-sm"
                        >
                          รับทราบแล้ว
                        </button>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={n.notification_id}
                      className="bg-surface border-2 border-warning-border rounded-[22px] p-5 shadow-sm space-y-4"
                    >
                      <div className="space-y-1">
                        <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-warning-bg text-warning-text text-[13px] font-bold">
                          แจ้งเตือนด่วน · {n.room_id ? `ห้อง ${n.room_id}` : 'ระบบ'} ·{' '}
                          {formatTimeThai(n.created_at)}
                        </span>
                        <h2 className="text-[20px] font-bold text-ink leading-snug">{n.title}</h2>
                        <p className="text-[15px] text-ink-secondary">
                          {n.message}
                          {waitingCount > 0 ? ` · มีคิวรอ ${waitingCount} กลุ่ม` : ''}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        {matchedActiveRoom && (
                          <button
                            type="button"
                            onClick={() => handleReturnKeyForNotification(n)}
                            className="h-11 px-5 rounded-xl bg-primary hover:bg-primary-hover text-white text-[15px] font-bold transition-colors shadow-sm"
                          >
                            รับกุญแจคืนแล้ว
                          </button>
                        )}
                        {matchedActiveRoom && (
                          <button
                            type="button"
                            onClick={() => handleAlertInRoom(n)}
                            className="h-11 px-4 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-[15px] font-bold transition-colors"
                          >
                            ส่งเสียงเตือนในห้อง (Buzzer)
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleAcknowledgeOne(n.notification_id)}
                          className="h-11 px-4 rounded-xl border border-line-strong bg-surface text-ink-secondary hover:bg-subtle hover:text-ink text-[15px] font-semibold transition-colors"
                        >
                          รับทราบ
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Past Notifications History */}
            <div className="bg-surface border border-line rounded-[24px] p-6 shadow-sm">
              <div className="flex items-center gap-2.5 mb-4">
                <span className="w-1.5 h-5 rounded-full bg-primary inline-block" />
                <h2 className="text-[19px] font-bold text-ink">
                  ประวัติการแจ้งเตือน ({notifications.length})
                </h2>
              </div>

              {notifications.length === 0 ? (
                <EmptyState
                  title="ยังไม่มีประวัติการแจ้งเตือน"
                  description="เมื่อมีห้องครบเวลาหรือเลยเวลาปิด 16:00 น. ระบบจะบันทึกประวัติไว้ที่นี่"
                />
              ) : (
                <div className="divide-y divide-line">
                  {notifications.slice(0, 20).map((n) => (
                    <div
                      key={n.notification_id}
                      className="py-4 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-[17px] font-bold text-ink">
                          {n.room_id ? `[${n.room_id}] ` : ''}
                          {n.title}
                        </div>
                        <div className="text-[15px] text-ink-secondary mt-0.5">
                          {n.message} · {formatDateTimeThai(n.created_at)}
                        </div>
                      </div>
                      <StatusBadge
                        status={n.notification_status === 'UNREAD' ? 'WARNING' : 'OCCUPIED'}
                        customLabel={
                          n.notification_status === 'UNREAD' ? 'ยังไม่รับทราบ' : 'รับทราบแล้ว'
                        }
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column (5 cols): Notification Settings Card */}
          <div className="xl:col-span-5 bg-surface border border-line rounded-[24px] p-6 shadow-sm space-y-5">
            <div className="flex items-center gap-2.5">
              <span className="w-1.5 h-5 rounded-full bg-primary inline-block" />
              <h2 className="text-[20px] font-bold text-ink">ตั้งค่าการแจ้งเตือน</h2>
            </div>

            <div className="divide-y divide-line">
              <div className="py-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[17px] font-bold text-ink">
                    เตือนก่อนหมดเวลา 20 นาที (ไฟสีเหลือง)
                  </div>
                  <div className="text-[14.5px] text-ink-secondary mt-0.5">
                    แจ้งเตือนล่วงหน้าพร้อมแสดงไฟสีเหลืองให้นักศึกษาเตรียมเก็บของ
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={warnBefore10Min}
                  onClick={handleToggleWarn10Min}
                  className={`w-14 h-8 rounded-full p-1 transition-colors shrink-0 ${
                    warnBefore10Min ? 'bg-primary' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${
                      warnBefore10Min ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[17px] font-bold text-ink">
                    แจ้งเตือนอัปเดตสถานะเมื่อห้องว่าง
                  </div>
                  <div className="text-[14.5px] text-ink-secondary mt-0.5">
                    แจ้งเตือนทันทีเมื่อรับกุญแจคืนและห้องกลับมาว่างพร้อมให้บริการ
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={warnOnlyWithQueue}
                  onClick={handleToggleWarnQueue}
                  className={`w-14 h-8 rounded-full p-1 transition-colors shrink-0 ${
                    warnOnlyWithQueue ? 'bg-primary' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${
                      warnOnlyWithQueue ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="py-4 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[17px] font-bold text-ink">เสียงเตือนที่เคาน์เตอร์</div>
                  <div className="text-[14.5px] text-ink-secondary mt-0.5">
                    ส่งเสียงกระดิ่งเมื่อมีการแจ้งเตือนใหม่เข้ามา
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={audio.soundEnabled}
                  onClick={handleToggleCounterSound}
                  className={`w-14 h-8 rounded-full p-1 transition-colors shrink-0 ${
                    audio.soundEnabled ? 'bg-primary' : 'bg-slate-300'
                  }`}
                >
                  <span
                    className={`block w-6 h-6 rounded-full bg-white shadow transition-transform ${
                      audio.soundEnabled ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleTestSound}
              className="w-full h-12 rounded-xl border-2 border-primary text-primary hover:bg-primary-light text-[15px] font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {audio.soundEnabled ? (
                <Volume2 className="w-5 h-5" />
              ) : (
                <BellRing className="w-5 h-5" />
              )}
              <span>ทดสอบเสียงแจ้งเตือน</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
