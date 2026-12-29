import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Check,
  CheckCheck,
  Loader2,
  AlertCircle,
  ChevronRight,
  ExternalLink,
} from 'lucide-react';
import Badge from '../common/Badge';
import Button from '../common/Button';
import { useInventory } from '../../context/InventoryContext';
import { useToast } from '../../context/ToastContext';
import notificationService from '../../services/notificationService';
import {
  NOTIFICATION_TYPE_META,
  formatUnreadBadge,
  formatRelativeTime,
  getNotificationProductPath,
} from '../../utils/notifications';

const TYPE_ICONS = {
  LOW_STOCK: AlertTriangle,
  OUT_OF_STOCK: XCircle,
  RESTOCKED: CheckCircle2,
};

/**
 * Topbar notification bell & dropdown.
 * - Reads centralized unreadNotificationCount from InventoryContext (single poll loop).
 * - Fetches latest 8 notifications from GET /api/notifications when opened.
 * - Never optimistically marks notifications read before API success.
 */
export const NotificationCenter = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { unreadNotificationCount, setUnreadNotificationCount } = useInventory();

  const [isOpen, setIsOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const [markingId, setMarkingId] = useState(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const containerRef = useRef(null);
  const buttonRef = useRef(null);
  const requestSeqRef = useRef(0);

  const fetchLatest = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      setIsLoading(true);
      setError('');
      const res = await notificationService.getNotifications({
        status: 'all',
        type: 'all',
        page: 1,
        limit: 8,
      });
      if (seq !== requestSeqRef.current) return;
      setItems(Array.isArray(res?.data) ? res.data : []);
      if (typeof res?.unreadCount === 'number' && Number.isFinite(res.unreadCount)) {
        setUnreadNotificationCount(res.unreadCount);
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setError(err.response?.data?.message || 'Unable to load notifications.');
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [setUnreadNotificationCount]);

  // Load latest notifications whenever dropdown opens
  useEffect(() => {
    if (isOpen) {
      fetchLatest();
    }
  }, [isOpen, fetchLatest]);

  // Close on outside click & Escape (return focus to bell on Escape)
  useEffect(() => {
    if (!isOpen) return undefined;

    const handleMouseDown = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
        buttonRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const handleMarkAsRead = async (id) => {
    if (!id || markingId || isMarkingAll) return;
    try {
      setMarkingId(id);
      const res = await notificationService.markAsRead(id);
      const updated = res?.data;
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? updated || { ...item, isRead: true, readAt: new Date().toISOString() }
            : item
        )
      );
      if (typeof res?.unreadCount === 'number' && Number.isFinite(res.unreadCount)) {
        setUnreadNotificationCount(res.unreadCount);
      }
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Action Failed',
        message: err.response?.data?.message || 'Could not mark notification as read.',
      });
    } finally {
      setMarkingId(null);
    }
  };

  const handleMarkAllAsRead = async () => {
    if (isMarkingAll || markingId || unreadNotificationCount <= 0) return;
    try {
      setIsMarkingAll(true);
      const res = await notificationService.markAllAsRead();
      const nowIso = new Date().toISOString();
      setItems((prev) => prev.map((item) => (item.isRead ? item : { ...item, isRead: true, readAt: nowIso })));
      const nextCount = typeof res?.data?.unreadCount === 'number' ? res.data.unreadCount : 0;
      setUnreadNotificationCount(nextCount);
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Action Failed',
        message: err.response?.data?.message || 'Could not mark all notifications as read.',
      });
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleViewProduct = (item) => {
    const targetPath = getNotificationProductPath(item?.productId);
    if (!targetPath) return;
    setIsOpen(false);
    navigate(targetPath);
  };

  const badgeText = formatUnreadBadge(unreadNotificationCount);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-label={
          badgeText
            ? `Notifications (${unreadNotificationCount} unread)`
            : 'Notifications (no unread)'
        }
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className={`relative p-2 rounded transition-colors cursor-pointer ${
          isOpen
            ? 'bg-surface-container-high text-on-surface'
            : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high'
        }`}
        title={badgeText ? `${unreadNotificationCount} unread notification(s)` : 'Notifications'}
      >
        <Bell className="w-4 h-4" />
        {badgeText && (
          <span
            data-testid="notification-badge"
            className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-error text-white text-[10px] font-semibold leading-none flex items-center justify-center ring-2 ring-surface-container-lowest tabular-nums"
          >
            {badgeText}
          </span>
        )}
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="Notifications panel"
          className="fixed sm:absolute top-16 sm:top-full right-3 sm:right-0 left-3 sm:left-auto sm:mt-2 sm:w-96 max-h-[calc(100vh-5rem)] bg-surface-container-lowest border border-border-default rounded-lg shadow-lg z-50 flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 border-b border-border-default flex items-center justify-between gap-2 shrink-0 bg-surface-container-lowest">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-title-sm text-label-md font-semibold text-on-surface">
                Notifications
              </h2>
              {badgeText && (
                <Badge variant="out-of-stock" size="sm" className="tabular-nums">
                  {badgeText} unread
                </Badge>
              )}
            </div>
            <button
              type="button"
              onClick={handleMarkAllAsRead}
              disabled={isMarkingAll || isLoading || unreadNotificationCount <= 0}
              className="inline-flex items-center gap-1 text-label-sm font-medium text-primary-container hover:underline disabled:opacity-40 disabled:no-underline disabled:cursor-not-allowed whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isMarkingAll ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCheck className="w-3.5 h-3.5" />
              )}
              <span>Mark all read</span>
            </button>
          </div>

          {/* Body */}
          <div className="overflow-y-auto flex-1 divide-y divide-border-default">
            {isLoading ? (
              <div className="p-6 flex items-center justify-center gap-2 text-body-sm text-muted">
                <Loader2 className="w-4 h-4 animate-spin text-primary-container" />
                <span>Loading notifications…</span>
              </div>
            ) : error ? (
              <div className="p-5 text-center space-y-2.5">
                <div className="flex items-center justify-center gap-1.5 text-error text-body-sm">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
                <Button variant="outline" size="sm" onClick={fetchLatest}>
                  Retry
                </Button>
              </div>
            ) : items.length === 0 ? (
              <div className="p-8 text-center space-y-1">
                <Bell className="w-6 h-6 text-muted mx-auto mb-2 stroke-[1.5]" />
                <p className="text-body-sm font-medium text-on-surface">You're all caught up</p>
                <p className="text-label-sm text-muted">
                  Low-stock, out-of-stock, and restock updates will appear here.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const meta = NOTIFICATION_TYPE_META[item.type] || {
                  label: item.type,
                  badgeVariant: 'neutral',
                  accentClass: 'text-on-surface-variant',
                };
                const TypeIcon = TYPE_ICONS[item.type] || Bell;
                const isBusy = markingId === item.id;
                const productPath = getNotificationProductPath(item.productId);

                return (
                  <div
                    key={item.id}
                    className={`px-4 py-3 transition-colors ${
                      item.isRead
                        ? 'bg-surface-container-lowest hover:bg-surface-canvas'
                        : 'bg-primary-container/[0.03] hover:bg-primary-container/[0.06]'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <div className="mt-0.5 shrink-0">
                        <TypeIcon className={`w-4 h-4 ${meta.accentClass}`} />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p
                            className={`text-body-sm leading-snug ${
                              item.isRead
                                ? 'text-on-surface-variant font-medium'
                                : 'text-on-surface font-semibold'
                            }`}
                          >
                            {!item.isRead && (
                              <span
                                className="inline-block w-1.5 h-1.5 rounded-full bg-primary-container mr-1.5 align-middle"
                                aria-label="Unread"
                              />
                            )}
                            {item.title}
                          </p>
                          <span
                            title={item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}
                            className="text-[11px] text-muted whitespace-nowrap shrink-0 tabular-nums"
                          >
                            {formatRelativeTime(item.createdAt)}
                          </span>
                        </div>

                        <p className="text-label-sm text-on-surface-variant leading-relaxed line-clamp-2">
                          {item.message}
                        </p>

                        <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <Badge variant={meta.badgeVariant} size="sm">
                              {meta.label}
                            </Badge>
                          </div>

                          <div className="flex items-center gap-2.5">
                            {productPath && (
                              <button
                                type="button"
                                onClick={() => handleViewProduct(item)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-on-surface-variant hover:text-primary-container cursor-pointer"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>Product</span>
                              </button>
                            )}
                            {!item.isRead && (
                              <button
                                type="button"
                                onClick={() => handleMarkAsRead(item.id)}
                                disabled={Boolean(markingId) || isMarkingAll}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary-container hover:underline disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                              >
                                {isBusy ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Check className="w-3 h-3" />
                                )}
                                <span>Mark read</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="px-4 py-2.5 border-t border-border-default bg-surface-canvas shrink-0">
            <Link
              to="/notifications"
              onClick={() => setIsOpen(false)}
              className="flex items-center justify-center gap-1 text-label-sm font-semibold text-primary-container hover:underline py-0.5"
            >
              <span>View all notifications</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
};

export default NotificationCenter;
