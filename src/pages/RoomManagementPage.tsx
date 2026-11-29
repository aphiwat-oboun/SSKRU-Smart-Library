/**
 * ============================================================================
 * SRC/PAGES/ROOMMANAGEMENTPAGE.TSX — Unified Room Management (Matches Dashboard)
 * Uses the exact same illustrated RoomCard design + optional table view toggle,
 * clean pill filters, and 0ms optimistic key return.
 * ============================================================================
 */

import React, { useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wrench,
  X
} from 'lucide-react';
import { EmptyState, ErrorState } from '../components/common/StateBoxes';
import { StatusBadge } from '../components/common/StatusBadge';
import { RoomCard } from '../components/dashboard/RoomCard';
import { RoomCardsSkeleton } from '../components/skeleton/Skeletons';
import { useAppContext } from '../hooks/useAppContext';
import { useToast } from '../hooks/useToast';
import { apiService } from '../services/apiClient';
import { RoomSnapshot } from '../types/database';
import {
  formatDurationHoursMinutes,
  formatTimeThai
} from '../utils/formatters';

export const RoomManagementPage: React.FC = () => {
  const {
    dashboardData,
    isDashboardLoading,
    isRefreshingDashboard,
    dashboardError,
    audio,
    refreshDashboard,
    optimisticUpdateRoom,
    openStartSessionModal,
    openRoomDetailModal,
    openConfirmModal
  } = useAppContext();
  const { showToast } = useToast();

  const [floorFilter, setFloorFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'cards' | 'table'>('cards');

  // Create / Edit Room Modal state
  const [isRoomFormOpen, setIsRoomFormOpen] = useState<boolean>(false);
  const [editingRoomId, setEditingRoomId] = useState<string | null>(null);
  const [newRoomName, setNewRoomName] = useState<string>('');
  const [newFloorId, setNewFloorId] = useState<'FL3' | 'FL5'>('FL3');
  const [newCapacity, setNewCapacity] = useState<number>(6);
  const [newDescription, setNewDescription] = useState<string>('ห้องประชุมเล็ก');
  const [newDeviceId, setNewDeviceId] = useState<string>('');
  const [isSavingRoom, setIsSavingRoom] = useState<boolean>(false);

  const rooms = dashboardData?.rooms || [];
  const waitingCount = dashboardData?.summary?.waitingGroupsCount || 0;

  const openCreateModal = () => {
    const nextNum = rooms.length + 1;
    setEditingRoomId(null);
    setNewRoomName(`ห้อง ${nextNum}`);
    setNewFloorId('FL3');
    setNewCapacity(6);
    setNewDescription('ห้องประชุมเล็ก');
    setNewDeviceId(`DEV_ROOM_${String(nextNum).padStart(2, '0')}`);
    setIsRoomFormOpen(true);
  };

  const openEditModal = (room: RoomSnapshot) => {
    setEditingRoomId(room.room_id);
    setNewRoomName(room.room_name || '');
    setNewFloorId(room.floor_id === 'FL5' ? 'FL5' : 'FL3');
    setNewCapacity(room.room_type === 'MEETING' || room.floor_id === 'FL5' ? 10 : 6);
    setNewDescription(
      room.floor_id === 'FL5' ? 'ห้องประชุมใหญ่' : 'ห้องประชุมเล็ก'
    );
    setNewDeviceId(`DEV_${room.room_id}`);
    setIsRoomFormOpen(true);
  };

  const handleSaveRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newRoomName.trim();
    if (!trimmedName) {
      showToast('กรุณากรอกชื่อห้อง', 'warning');
      return;
    }
    setIsSavingRoom(true);
    try {
      if (editingRoomId) {
        await apiService.updateRoom({
          room_id: editingRoomId,
          room_name: trimmedName,
          floor_id: newFloorId,
          description:
            newDescription.trim() || (newFloorId === 'FL5' ? 'ห้องประชุมใหญ่' : 'ห้องประชุมเล็ก'),
          capacity: Math.max(1, Number(newCapacity) || 6),
          device_id: newDeviceId.trim() || undefined
        });
        setIsRoomFormOpen(false);
        showToast(`แก้ไขข้อมูล ${trimmedName} เรียบร้อยแล้ว`, 'success');
      } else {
        await apiService.createRoom({
          room_name: trimmedName,
          floor_id: newFloorId,
          description:
            newDescription.trim() || (newFloorId === 'FL5' ? 'ห้องประชุมใหญ่' : 'ห้องประชุมเล็ก'),
          capacity: Math.max(1, Number(newCapacity) || 6),
          device_id: newDeviceId.trim() || undefined
        });
        setIsRoomFormOpen(false);
        showToast(`เพิ่ม ${trimmedName} เรียบร้อยแล้ว`, 'success');
      }
      await refreshDashboard(false);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'ไม่สามารถบันทึกข้อมูลห้องได้ (กรุณาอัปเดต Apps Script เวอร์ชันล่าสุด)',
        'error'
      );
    } finally {
      setIsSavingRoom(false);
    }
  };

  const handleToggleMaintenance = (room: RoomSnapshot) => {
    const isOcc =
      Boolean(room.current_session_id) &&
      (room.room_status === 'OCCUPIED' || room.room_status === 'WARNING');
    if (isOcc) {
      showToast('ไม่สามารถปิดปรับปรุงได้ขณะที่มีผู้ใช้งานอยู่ กรุณารับกุญแจคืนก่อน', 'warning');
      return;
    }
    const nextStatus = room.room_status === 'MAINTENANCE' ? 'AVAILABLE' : 'MAINTENANCE';
    const rollback = optimisticUpdateRoom(room.room_id, (r) => ({
      ...r,
      room_status: nextStatus,
      effective_status: nextStatus
    }));
    showToast(
      nextStatus === 'MAINTENANCE'
        ? `ตั้งค่า ${room.room_name} เป็น "ปิดปรับปรุง" แล้ว`
        : `เปิดใช้งาน ${room.room_name} กลับมาพร้อมให้บริการแล้ว`,
      nextStatus === 'MAINTENANCE' ? 'warning' : 'success'
    );
    apiService
      .setRoomStatus(room.room_id, nextStatus)
      .then(() => void refreshDashboard(false))
      .catch((err) => {
        rollback();
        showToast(err instanceof Error ? err.message : 'ไม่สามารถเปลี่ยนสถานะห้องได้', 'error');
      });
  };

  const handleDeleteRoom = (room: RoomSnapshot) => {
    const isOcc =
      Boolean(room.current_session_id) &&
      (room.room_status === 'OCCUPIED' || room.room_status === 'WARNING');
    if (isOcc) {
      showToast('ไม่สามารถลบห้องที่กำลังใช้งานอยู่ได้ กรุณารับกุญแจคืนก่อน', 'warning');
      return;
    }
    openConfirmModal({
      title: `ยืนยันการลบ ${room.room_name}`,
      message: `ต้องการลบ ${room.room_name} ออกจากระบบฐานข้อมูลหรือไม่? (ประวัติการใช้งานเก่าจะยังคงอยู่)`,
      confirmLabel: 'ลบห้องนี้',
      variant: 'danger',
      onConfirm: () => {
        apiService
          .deleteRoom(room.room_id)
          .then(() => {
            showToast(`ลบ ${room.room_name} เรียบร้อยแล้ว`, 'success');
            void refreshDashboard(false);
          })
          .catch((err) => {
            showToast(
              err instanceof Error
                ? err.message
                : 'ไม่สามารถลบห้องได้ (กรุณาอัปเดต Apps Script เวอร์ชันล่าสุด)',
              'error'
            );
          });
      }
    });
  };

  const filtered = useMemo(
    () =>
      rooms.filter((r) => {
        const effStatus = r.effective_status || r.room_status;
        if (floorFilter !== 'ALL' && r.floor_id !== floorFilter) return false;
        if (statusFilter !== 'ALL' && effStatus !== statusFilter) return false;
        return true;
      }),
    [rooms, floorFilter, statusFilter]
  );

  const handleAlertRoom = (room: RoomSnapshot) => {
    audio.unlockAudio();
    audio.playAlertChime();
    showToast(`ส่งสัญญาณแจ้งเตือนไปยัง ${room.room_name} เรียบร้อยแล้ว`, 'warning');
  };

  const handleReturnKey = (room: RoomSnapshot) => {
    if (!room.current_session_id) {
      openRoomDetailModal(room.room_id);
      return;
    }
    openConfirmModal({
      title: `ยืนยันรับกุญแจคืน (${room.room_name})`,
      message: `ได้รับกุญแจ${room.room_name} คืนเรียบร้อยแล้ว และต้องการจบการใช้งานใช่หรือไม่?`,
      confirmLabel: 'รับกุญแจคืนแล้ว',
      variant: 'success',
      onConfirm: () => {
        const rollback = optimisticUpdateRoom(
          room.room_id,
          (r) => ({
            ...r,
            room_status: 'AVAILABLE',
            effective_status: 'AVAILABLE',
            current_session_id: '',
            session_start_time: '',
            expected_end_time: '',
            elapsed_seconds: 0,
            active_member_count: 0,
            has_entered: false,
            presence_state: 'EMPTY'
          }),
          { roomName: room.room_name, type: 'SESSION_END' }
        );
        showToast(`รับคืนกุญแจ ${room.room_name} เรียบร้อยแล้ว`, 'success');

        apiService
          .endRoomSession(room.current_session_id, 'NORMAL_CHECKOUT')
          .then(() => {
            void refreshDashboard(false);
          })
          .catch((err) => {
            rollback();
            showToast(
              err instanceof Error ? err.message : 'ไม่สามารถบันทึกการคืนกุญแจได้',
              'error'
            );
          });
      }
    });
  };

  return (
    <>
    <div className="space-y-6">
      {/* Header matching Dashboard */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-stretch gap-3.5">
          <span className="w-1.5 rounded-full bg-primary shrink-0" />
          <div>
            <h1 className="text-[28px] font-bold text-ink leading-tight">
              จัดการห้องประชุมทั้งหมด ({rooms.length} ห้อง)
            </h1>
            <p className="text-[15px] text-ink-secondary mt-1">
              ตรวจสอบสถานะทุกห้อง ให้กุญแจ รับคืนกุญแจ หรือตั้งค่าปิดปรับปรุงได้ทันที
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void refreshDashboard(false)}
            disabled={isRefreshingDashboard}
            className="h-11 px-4 rounded-xl border border-line-strong bg-surface text-[15px] font-bold text-ink hover:bg-subtle inline-flex items-center gap-2"
          >
            <RefreshCw
              className={`w-4 h-4 ${isRefreshingDashboard ? 'animate-spin' : ''}`}
            />
            <span>รีเฟรช</span>
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="h-11 px-4 rounded-xl border-2 border-primary bg-primary-light/60 hover:bg-primary-light text-primary text-[15px] font-bold inline-flex items-center gap-2 transition-colors"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>เพิ่มห้องใหม่</span>
          </button>
          <button
            type="button"
            onClick={() => openStartSessionModal()}
            className="h-11 px-5 rounded-xl bg-primary hover:bg-primary-hover text-white text-[15px] font-bold inline-flex items-center gap-2 shadow-sm"
          >
            <KeyRound className="w-4 h-4" />
            <span>รับห้องให้กลุ่มใหม่</span>
          </button>
        </div>
      </div>

      {/* Unified Filter & View Switcher Bar */}
      <div className="bg-surface border border-line rounded-[24px] p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Floor Pills */}
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'ALL', label: `ทุกชั้น (${rooms.length})` },
              {
                id: 'FL3',
                label: `ชั้น 3 (${rooms.filter((r) => r.floor_id === 'FL3').length})`
              },
              {
                id: 'FL5',
                label: `ชั้น 5 (${rooms.filter((r) => r.floor_id === 'FL5').length})`
              }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFloorFilter(tab.id)}
                className={`h-10 px-4 rounded-full text-[14.5px] font-bold transition-colors ${
                  floorFilter === tab.id
                    ? 'bg-primary text-white shadow-sm'
                    : 'bg-subtle border border-line text-ink-secondary hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 px-3.5 rounded-xl border border-line-strong bg-surface text-[14.5px] font-semibold text-ink focus:outline-none focus:border-primary"
            >
              <option value="ALL">ทุกสถานะ</option>
              <option value="AVAILABLE">พร้อมใช้งาน</option>
              <option value="OCCUPIED">กำลังใช้งาน</option>
              <option value="WARNING">หมดเวลา / เตือน</option>
              <option value="MAINTENANCE">ปิดปรับปรุง</option>
            </select>

            <div className="inline-flex rounded-xl border border-line bg-subtle p-1 gap-1">
              <button
                type="button"
                onClick={() => setViewMode('cards')}
                className={`px-3 py-1.5 rounded-lg text-[13.5px] font-bold inline-flex items-center gap-1.5 transition-colors ${
                  viewMode === 'cards'
                    ? 'bg-primary text-white'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                <LayoutGrid className="w-4 h-4" />
                <span>การ์ด</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`px-3 py-1.5 rounded-lg text-[13.5px] font-bold inline-flex items-center gap-1.5 transition-colors ${
                  viewMode === 'table'
                    ? 'bg-primary text-white'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                <List className="w-4 h-4" />
                <span>ตาราง</span>
              </button>
            </div>
          </div>
        </div>

        {/* Content */}
        {isDashboardLoading && !dashboardData && <RoomCardsSkeleton count={4} />}

        {!isDashboardLoading && dashboardError && !dashboardData && (
          <ErrorState
            message={dashboardError}
            onRetry={() => void refreshDashboard(true)}
          />
        )}

        {dashboardData && filtered.length === 0 && (
          <EmptyState
            title="ไม่พบห้องที่ตรงกับเงื่อนไข"
            description="ลองเปลี่ยนตัวกรองชั้นหรือสถานะห้องด้านบน"
          />
        )}

        {/* Card View (Grouped by Floor when ALL is selected + aligned bottom admin bars) */}
        {dashboardData && filtered.length > 0 && viewMode === 'cards' && (
          <div className="space-y-6">
            {(floorFilter === 'ALL'
              ? [
                  {
                    key: 'FL3',
                    title: 'ชั้น 3 · ห้องประชุมเล็ก',
                    list: filtered.filter((r) => r.floor_id !== 'FL5')
                  },
                  {
                    key: 'FL5',
                    title: 'ชั้น 5 · ห้องประชุมใหญ่',
                    list: filtered.filter((r) => r.floor_id === 'FL5')
                  }
                ].filter((g) => g.list.length > 0)
              : [
                  {
                    key: floorFilter,
                    title:
                      floorFilter === 'FL5'
                        ? 'ชั้น 5 · ห้องประชุมใหญ่'
                        : 'ชั้น 3 · ห้องประชุมเล็ก',
                    list: filtered
                  }
                ]
            ).map((group) => (
              <section key={group.key} className="space-y-3">
                <div className="flex items-center gap-2.5">
                  <span className="w-1.5 h-5 rounded-full bg-primary inline-block" />
                  <h2 className="text-[17px] font-bold text-ink">{group.title}</h2>
                  <span className="px-2.5 py-0.5 rounded-full bg-primary-light text-primary text-[13px] font-bold">
                    {group.list.length} ห้อง
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 items-stretch">
                  {group.list.map((room) => {
                    const isMaint = room.room_status === 'MAINTENANCE';
                    return (
                      <div key={room.room_id} className="flex flex-col gap-2 h-full">
                        <div className="flex-1 flex flex-col [&>*]:flex-1">
                          <RoomCard
                            room={room}
                            waitingCount={waitingCount}
                            onOpenDetail={openRoomDetailModal}
                            onIssueKey={(roomId) => openStartSessionModal(roomId)}
                            onAlertRoom={handleAlertRoom}
                            onReturnKey={handleReturnKey}
                          />
                        </div>
                        {/* Compact Room Admin Controls */}
                        <div className="grid grid-cols-3 gap-1.5 px-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(room)}
                            className="h-9 px-2.5 rounded-xl border border-line bg-subtle/80 hover:bg-primary-light hover:text-primary hover:border-success-border text-[13px] font-bold text-ink-secondary inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleMaintenance(room)}
                            className={`h-9 px-2.5 rounded-xl border text-[13px] font-bold inline-flex items-center justify-center gap-1.5 transition-colors ${
                              isMaint
                                ? 'bg-primary-light border-success-border text-primary hover:bg-primary hover:text-white'
                                : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                            }`}
                          >
                            {isMaint ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>เปิดใช้</span>
                              </>
                            ) : (
                              <>
                                <Wrench className="w-3.5 h-3.5" />
                                <span>ปิดปรับปรุง</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(room)}
                            className="h-9 px-2.5 rounded-xl border border-line bg-subtle/80 hover:bg-danger-bg hover:text-danger hover:border-red-200 text-[13px] font-bold text-ink-secondary inline-flex items-center justify-center gap-1.5 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}

        {/* Clean Large-Font Table View */}
        {dashboardData && filtered.length > 0 && viewMode === 'table' && (
          <div className="w-full overflow-x-auto border border-line rounded-xl">
            <table className="w-full border-collapse text-left text-[15px]">
              <thead>
                <tr className="bg-subtle text-ink-secondary text-[14px] font-bold border-b border-line">
                  <th className="px-4 py-3.5">ห้อง</th>
                  <th className="px-4 py-3.5">ชั้น / ประเภท</th>
                  <th className="px-4 py-3.5">สถานะ</th>
                  <th className="px-4 py-3.5">ผู้ใช้งาน</th>
                  <th className="px-4 py-3.5">เวลาเริ่ม / ระยะเวลา</th>
                  <th className="px-4 py-3.5 text-right">การจัดการ</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((room) => {
                  const eff = room.effective_status || room.room_status;
                  const isOcc =
                    Boolean(room.current_session_id) &&
                    (room.room_status === 'OCCUPIED' || room.room_status === 'WARNING');
                  return (
                    <tr
                      key={room.room_id}
                      className="border-b border-line last:border-b-0 hover:bg-subtle/60"
                    >
                      <td className="px-4 py-4 font-bold text-ink">
                        {room.room_name}
                      </td>
                      <td className="px-4 py-4 text-ink-secondary">
                        {room.floor_id === 'FL5'
                          ? 'ชั้น 5 · ห้องประชุมใหญ่'
                          : 'ชั้น 3 · ห้องประชุมเล็ก'}
                      </td>
                      <td className="px-4 py-4">
                        <StatusBadge status={eff} />
                      </td>
                      <td className="px-4 py-4 font-semibold text-ink">
                        {isOcc ? `${room.active_member_count || 0} คน` : '-'}
                      </td>
                      <td className="px-4 py-4 text-ink-secondary">
                        {isOcc
                          ? `${formatTimeThai(room.session_start_time)} (${formatDurationHoursMinutes(
                              room.elapsed_seconds
                            )})`
                          : '-'}
                      </td>
                      <td className="px-4 py-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(room)}
                            title="แก้ไขข้อมูลห้อง"
                            className="h-9 px-2.5 rounded-xl border border-line-strong bg-surface text-[13.5px] font-bold text-ink hover:bg-subtle inline-flex items-center gap-1"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleToggleMaintenance(room)}
                            title={room.room_status === 'MAINTENANCE' ? 'เปิดใช้งาน' : 'ปิดปรับปรุง'}
                            className={`h-9 px-2.5 rounded-xl border text-[13.5px] font-bold inline-flex items-center gap-1 ${
                              room.room_status === 'MAINTENANCE'
                                ? 'bg-primary-light border-success-border text-primary hover:bg-primary hover:text-white'
                                : 'bg-amber-50 border-amber-200 text-amber-800 hover:bg-amber-100'
                            }`}
                          >
                            <Wrench className="w-3.5 h-3.5" />
                            <span>{room.room_status === 'MAINTENANCE' ? 'เปิดใช้' : 'ปรับปรุง'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRoom(room)}
                            title="ลบห้อง"
                            className="h-9 w-9 rounded-xl border border-line-strong bg-surface text-ink-secondary hover:bg-danger-bg hover:text-danger hover:border-red-200 inline-flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          {isOcc ? (
                            <button
                              type="button"
                              onClick={() => handleReturnKey(room)}
                              className="h-9 px-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-[13.5px] font-bold"
                            >
                              รับกุญแจคืน
                            </button>
                          ) : (
                            room.room_status === 'AVAILABLE' && (
                              <button
                                type="button"
                                onClick={() => openStartSessionModal(room.room_id)}
                                className="h-9 px-3.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-[13.5px] font-bold"
                              >
                                ให้กุญแจ
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>

      {/* Create / Edit Room Modal (Rendered outside space-y-6 so backdrop blur covers 100% of screen!) */}
      {isRoomFormOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => !isSavingRoom && setIsRoomFormOpen(false)}
          className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm flex items-center justify-center p-4 z-[240]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative bg-surface rounded-[24px] w-full max-w-[480px] shadow-2xl border border-line overflow-hidden"
          >
            <div className="bg-gradient-to-r from-[#144D32] to-[#1E7548] px-6 py-5 text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3.5">
                <div className="w-11 h-11 rounded-2xl bg-white/15 border border-white/20 flex items-center justify-center text-white shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-[19px] font-bold text-white leading-tight">
                    {editingRoomId ? 'แก้ไขข้อมูลห้องประชุม' : 'เพิ่มห้องประชุมใหม่'}
                  </h2>
                  <p className="text-[13px] text-[#C6E5D3] mt-0.5">
                    {editingRoomId
                      ? 'อัปเดตชื่อห้อง ชั้น ความจุ หรือรหัสอุปกรณ์เซนเซอร์'
                      : 'บันทึกเข้าฐานข้อมูลจริงและแสดงบนกระดานห้องทันที'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => !isSavingRoom && setIsRoomFormOpen(false)}
                className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-white transition-colors shrink-0"
                aria-label="ปิดหน้าต่าง"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveRoom(e)} className="p-6 space-y-4">
              <div>
                <label className="block text-[14px] font-bold text-ink mb-1.5">
                  ชื่อห้อง <span className="text-danger">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newRoomName}
                  onChange={(e) => setNewRoomName(e.target.value)}
                  placeholder="เช่น ห้อง 5 หรือ ห้องศึกษากลุ่ม 305"
                  className="w-full h-11 px-3.5 rounded-xl border border-line-strong bg-surface text-[15px] text-ink focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[14px] font-bold text-ink mb-1.5">
                    ชั้นที่ตั้ง
                  </label>
                  <select
                    value={newFloorId}
                    onChange={(e) => {
                      const fl = e.target.value as 'FL3' | 'FL5';
                      setNewFloorId(fl);
                      setNewCapacity(fl === 'FL5' ? 10 : 6);
                      setNewDescription(fl === 'FL5' ? 'ห้องประชุมใหญ่' : 'ห้องประชุมเล็ก');
                    }}
                    className="w-full h-11 px-3 rounded-xl border border-line-strong bg-surface text-[15px] font-semibold text-ink focus:outline-none focus:border-primary"
                  >
                    <option value="FL3">ชั้น 3 (ห้องประชุมเล็ก)</option>
                    <option value="FL5">ชั้น 5 (ห้องประชุมใหญ่)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[14px] font-bold text-ink mb-1.5">
                    ความจุ (คน)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={newCapacity}
                    onChange={(e) => setNewCapacity(Number(e.target.value))}
                    className="w-full h-11 px-3.5 rounded-xl border border-line-strong bg-surface text-[15px] text-ink focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[14px] font-bold text-ink mb-1.5">
                  ประเภท / รายละเอียดห้อง
                </label>
                <input
                  type="text"
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="เช่น ห้องประชุมเล็ก, ห้องศึกษากลุ่ม"
                  className="w-full h-11 px-3.5 rounded-xl border border-line-strong bg-surface text-[15px] text-ink focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-[14px] font-bold text-ink mb-1.5">
                  รหัสอุปกรณ์เซนเซอร์ IoT <span className="text-ink-muted font-normal">(ไม่บังคับ)</span>
                </label>
                <input
                  type="text"
                  value={newDeviceId}
                  onChange={(e) => setNewDeviceId(e.target.value)}
                  placeholder="เช่น DEV_ROOM_05"
                  className="w-full h-11 px-3.5 rounded-xl border border-line-strong bg-surface text-[15px] text-ink focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  disabled={isSavingRoom}
                  onClick={() => setIsRoomFormOpen(false)}
                  className="h-11 rounded-xl border border-line-strong bg-surface text-[15px] font-semibold text-ink hover:bg-subtle"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={isSavingRoom}
                  className="h-11 rounded-xl bg-primary hover:bg-primary-hover text-white text-[15px] font-bold shadow-sm disabled:opacity-60"
                >
                  {isSavingRoom
                    ? 'กำลังบันทึก...'
                    : editingRoomId
                      ? 'บันทึกการแก้ไข'
                      : 'เพิ่มห้องใหม่'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
