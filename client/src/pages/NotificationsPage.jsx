import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bell,
  AlertTriangle,
  XCircle,
  CheckCircle2,
  Check,
  CheckCheck,
  RotateCw,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
} from 'lucide-react';
import Card from '../components/common/Card';
import Button from '../components/common/Button';
import Badge from '../components/common/Badge';
import EmptyState from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';
import { useInventory } from '../context/InventoryContext';
import { useToast } from '../context/ToastContext';
import notificationService from '../services/notificationService';
import {
  NOTIFICATION_TYPE_META,
  SEVERITY_META,
  NOTIFICATION_FILTER_OPTIONS,
  buildNotificationFilterQuery,
  formatUnreadBadge,
  formatRelativeTime,
  getNotificationProductPath,
} from '../utils/notifications';

const TYPE_ICONS = {
  LOW_STOCK: AlertTriangle,
  OUT_OF_STOCK: XCircle,
  RESTOCKED: CheckCircle2,
};

const PAGE_LIMIT = 20;

export const NotificationsPage = () => {
  const navigate = useNavigate();
  const { addToast } = useToast();
  const { unreadNotificationCount, setUnreadNotificationCount } = useInventory();

  const [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({
    page: 1,
    limit: PAGE_LIMIT,
    total: 0,
    totalPages: 1,
    hasNextPage: false,
    hasPrevPage: false,
  });
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [markingId, setMarkingId] = useState(null);
  const [isMarkingAll, setIsMarkingAll] = useState(false);

  const requestSeqRef = useRef(0);

  const loadNotifications = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    try {
      setIsLoading(true);
      setLoadError('');
      const params = buildNotificationFilterQuery({ filter, page, limit: PAGE_LIMIT });
      const res = await notificationService.getNotifications(params);
      if (seq !== requestSeqRef.current) return;

      setItems(Array.isArray(res?.data) ? res.data : []);
      if (res?.pagination) {
        setPagination(res.pagination);
      }
      if (typeof res?.unreadCount === 'number' && Number.isFinite(res.unreadCount)) {
        setUnreadNotificationCount(res.unreadCount);
      }
    } catch (err) {
      if (seq !== requestSeqRef.current) return;
      setLoadError(err.response?.data?.message || 'Failed to load notifications.');
    } finally {
      if (seq === requestSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [filter, page, setUnreadNotificationCount]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleFilterChange = (nextFilter) => {
    if (nextFilter === filter) return;
    setFilter(nextFilter);
    setPage(1);
  };

  const handleMarkAsRead = async (id) => {
    if (!id || markingId || isMarkingAll) return;
    try {
      setMarkingId(id);
      const res = await notificationService.markAsRead(id);
      const updated = res?.data;
      setItems((prev) => {
        if (filter === 'unread') {
          return prev.filter((item) => item.id !== id);
        }
        return prev.map((item) =>
          item.id === id
            ? updated || { ...item, isRead: true, readAt: new Date().toISOString() }
            : item
        );
      });
      if (typeof res?.unreadCount === 'number' && Number.isFinite(res.unreadCount)) {
        setUnreadNotificationCount(res.unreadCount);
      }
      if (filter === 'unread') {
        setPagination((prev) => ({ ...prev, total: Math.max(0, prev.total - 1) }));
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
      const nextCount = typeof res?.data?.unreadCount === 'number' ? res.data.unreadCount : 0;
      setUnreadNotificationCount(nextCount);
      const nowIso = new Date().toISOString();
      if (filter === 'unread') {
        setItems([]);
        setPagination((prev) => ({ ...prev, total: 0, totalPages: 1, hasNextPage: false, hasPrevPage: false }));
      } else {
        setItems((prev) => prev.map((item) => (item.isRead ? item : { ...item, isRead: true, readAt: nowIso })));
      }
      addToast({
        type: 'success',
        title: 'Notifications Updated',
        message: 'All unread notifications have been marked as read.',
      });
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

  const badgeText = formatUnreadBadge(unreadNotificationCount);
  const activeFilterLabel =
    NOTIFICATION_FILTER_OPTIONS.find((opt) => opt.key === filter)?.label || 'All';

  return (
    <div className="space-y-5 max-w-5xl animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Notifications
            </h1>
            {badgeText && (
              <Badge variant="out-of-stock" size="md" className="tabular-nums">
                {badgeText} unread
              </Badge>
            )}
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Track low-stock alerts, out-of-stock warnings, and restocked inventory updates.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={loadNotifications}
            disabled={isLoading}
          >
            Refresh
          </Button>
          <Button
            variant="primary"
            size="sm"
            iconLeft={CheckCheck}
            isLoading={isMarkingAll}
            disabled={isMarkingAll || Boolean(markingId) || unreadNotificationCount <= 0}
            onClick={handleMarkAllAsRead}
          >
            Mark all as read
          </Button>
        </div>
      </div>

      {/* Filter Bar */}
      <div
        role="tablist"
        aria-label="Filter notifications"
        className="flex items-center gap-1.5 flex-wrap"
      >
        {NOTIFICATION_FILTER_OPTIONS.map((opt) => {
          const isActive = filter === opt.key;
          return (
            <button
              key={opt.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => handleFilterChange(opt.key)}
              className={`px-3 py-1.5 rounded-full text-label-sm font-medium border transition-colors cursor-pointer min-h-[34px] ${
                isActive
                  ? 'bg-primary-container text-white border-primary-container'
                  : 'bg-surface-container-lowest text-on-surface-variant border-border-default hover:bg-surface-container-high hover:text-on-surface'
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>

      {/* Error State */}
      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-error"
        >
          <div className="flex items-center gap-2 text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadNotifications} className="shrink-0">
            Retry
          </Button>
        </div>
      )}

      {/* Notifications List */}
      <Card className="overflow-hidden">
        {isLoading ? (
          <div className="divide-y divide-border-default">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-4 flex items-start gap-3">
                <Skeleton className="w-8 h-8 rounded-full shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton variant="text" className="w-2/3 h-4" />
                  <Skeleton variant="text" className="w-full h-3.5" />
                  <Skeleton variant="text" className="w-1/3 h-3" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              icon={Bell}
              title={filter === 'all' ? 'No notifications yet' : `No ${activeFilterLabel.toLowerCase()} notifications`}
              description={
                filter === 'all'
                  ? 'Low-stock alerts, out-of-stock warnings, and restocked notices will appear here as inventory changes.'
                  : 'Try switching to another filter to view your notification history.'
              }
              action={
                filter !== 'all' ? (
                  <Button variant="outline" size="sm" onClick={() => handleFilterChange('all')}>
                    Show all notifications
                  </Button>
                ) : null
              }
            />
          </div>
        ) : (
          <div className="divide-y divide-border-default">
            {items.map((item) => {
              const typeMeta = NOTIFICATION_TYPE_META[item.type] || {
                label: item.type,
                badgeVariant: 'neutral',
                accentClass: 'text-on-surface-variant',
                bgClass: 'bg-surface-container border-border-default',
              };
              const sevMeta = SEVERITY_META[item.severity] || SEVERITY_META.info;
              const TypeIcon = TYPE_ICONS[item.type] || Bell;
              const productPath = getNotificationProductPath(item.productId);
              const snap = item.productSnapshot || {};
              const isBusy = markingId === item.id;

              return (
                <div
                  key={item.id}
                  className={`p-4 transition-colors ${
                    item.isRead
                      ? 'bg-surface-container-lowest hover:bg-surface-canvas'
                      : 'bg-primary-container/[0.03] hover:bg-primary-container/[0.05]'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-8 h-8 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${typeMeta.bgClass}`}
                      >
                        <TypeIcon className={`w-4 h-4 ${typeMeta.accentClass}`} />
                      </div>

                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-start justify-between gap-2 flex-wrap">
                          <h2
                            className={`text-body-md leading-snug ${
                              item.isRead
                                ? 'text-on-surface-variant font-medium'
                                : 'text-on-surface font-semibold'
                            }`}
                          >
                            {!item.isRead && (
                              <span
                                className="inline-block w-2 h-2 rounded-full bg-primary-container mr-1.5 align-middle"
                                aria-label="Unread"
                              />
                            )}
                            {item.title}
                          </h2>
                          <span
                            title={item.createdAt ? new Date(item.createdAt).toLocaleString() : ''}
                            className="text-label-sm text-muted whitespace-nowrap tabular-nums"
                          >
                            {formatRelativeTime(item.createdAt)}
                          </span>
                        </div>

                        <p className="text-body-sm text-on-surface-variant leading-relaxed">
                          {item.message}
                        </p>

                        <div className="flex items-center gap-2 flex-wrap pt-0.5">
                          <Badge variant={typeMeta.badgeVariant} size="sm">
                            {typeMeta.label}
                          </Badge>
                          <Badge variant={sevMeta.badgeVariant} size="sm" dot>
                            {sevMeta.label}
                          </Badge>
                          {snap.sku && (
                            <span className="text-label-sm text-muted font-mono">
                              SKU: {snap.sku}
                            </span>
                          )}
                          {snap.category && (
                            <span className="text-label-sm text-muted">
                              {snap.category}
                            </span>
                          )}
                          {item.isActive === false && item.type !== 'RESTOCKED' && (
                            <Badge variant="neutral" size="sm">
                              Resolved
                            </Badge>
                          )}
                          {item.isRead && (
                            <span className="text-label-sm text-muted">Read</span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 sm:flex-col sm:items-end shrink-0 pl-11 sm:pl-0">
                      {productPath && (
                        <Button
                          variant="outline"
                          size="sm"
                          iconLeft={ExternalLink}
                          onClick={() => navigate(productPath)}
                          className="min-h-[34px]"
                        >
                          View Product
                        </Button>
                      )}
                      {!item.isRead && (
                        <Button
                          variant="ghost"
                          size="sm"
                          iconLeft={isBusy ? Loader2 : Check}
                          isLoading={isBusy}
                          disabled={Boolean(markingId) || isMarkingAll}
                          onClick={() => handleMarkAsRead(item.id)}
                          className="text-primary-container hover:bg-primary-container/10 min-h-[34px]"
                        >
                          Mark read
                        </Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination Footer */}
        {!isLoading && pagination.total > 0 && (
          <div className="px-4 py-3 border-t border-border-default bg-surface-canvas flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-body-sm">
            <span className="text-muted tabular-nums">
              Showing page <strong className="text-on-surface">{pagination.page}</strong> of{' '}
              <strong className="text-on-surface">{pagination.totalPages}</strong> (
              {pagination.total} {pagination.total === 1 ? 'notification' : 'notifications'})
            </span>

            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                iconLeft={ChevronLeft}
                disabled={!pagination.hasPrevPage || isLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                iconRight={ChevronRight}
                disabled={!pagination.hasNextPage || isLoading}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
};

export default NotificationsPage;
