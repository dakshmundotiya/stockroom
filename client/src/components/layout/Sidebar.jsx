import React, { useEffect, useRef } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { 
  LayoutDashboard, 
  Package, 
  Tags, 
  AlertTriangle, 
  History,
  Archive,
  Settings, 
  LogOut,
  X,
  Store,
  ShoppingCart,
  Receipt,
  BarChart3,
  Truck,
  ClipboardList,
  Users,
  Wallet,
  ScanBarcode,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useInventory } from '../../context/InventoryContext';

/**
 * Stitch-inspired 240px Fixed Utility Sidebar
 * Supports desktop fixed mode and mobile overlay drawer mode
 */
export const Sidebar = ({ isOpen, onClose }) => {
  const navigate = useNavigate();
  const { user, isDemoMode, logout } = useAuth();
  const { summary, settings } = useInventory();
  const closeButtonRef = useRef(null);
  const shopName = settings?.shopName || 'Stockroom Boutique';
  const shopTooltip = settings?.storeAddress ? `${shopName} — ${settings.storeAddress}` : shopName;

  const lowStockCount = summary?.lowStockCount ?? 0;
  const outOfStockCount = summary?.outOfStockCount ?? 0;

  const navLinks = [
    {
      section: 'Inventory',
      items: [
        { name: 'Overview', path: '/overview', icon: LayoutDashboard },
        { name: 'Products', path: '/products', icon: Package },
        { name: 'Labels', path: '/labels', icon: ScanBarcode },
        { name: 'Categories', path: '/categories', icon: Tags },
        { 
          name: 'Low Stock', 
          path: '/low-stock', 
          icon: AlertTriangle, 
          badge: lowStockCount > 0 ? String(lowStockCount) : null,
          badgeTitle: `${lowStockCount} low stock${outOfStockCount > 0 ? `, ${outOfStockCount} out of stock` : ''}`,
          badgeVariant: 'error'
        },
        { name: 'Stock Ledger', path: '/transactions', icon: History },
        { name: 'Archived', path: '/archived', icon: Archive },
      ],
    },
    {
      section: 'Sales & Billing',
      items: [
        { name: 'POS', path: '/pos', icon: ShoppingCart },
        { name: 'Sales', path: '/sales', icon: Receipt },
        { name: 'Customers', path: '/customers', icon: Users },
        { name: 'Reports', path: '/reports', icon: BarChart3 },
      ],
    },
    {
      section: 'Purchasing',
      items: [
        { name: 'Suppliers', path: '/suppliers', icon: Truck },
        { name: 'Purchases', path: '/purchases', icon: ClipboardList },
      ],
    },
    {
      section: 'Finance',
      items: [
        { name: 'Expenses', path: '/expenses', icon: Wallet },
      ],
    },
    {
      section: 'Preferences',
      items: [
        { name: 'Settings', path: '/settings', icon: Settings },
      ],
    },
  ];

  const handleLogout = async () => {
    try {
      await logout();
    } finally {
      navigate('/login');
      if (onClose) onClose();
    }
  };

  // Close mobile drawer with Escape and reset stale open state when returning to desktop width
  useEffect(() => {
    if (!isOpen) return undefined;

    const previousFocused =
      typeof document !== 'undefined' && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const focusTimer = window.requestAnimationFrame(() => {
      if (window.innerWidth < 768) {
        closeButtonRef.current?.focus();
      }
    });

    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) {
        onClose();
      }
    };
    const onResize = () => {
      if (window.innerWidth >= 768 && onClose) {
        onClose();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.cancelAnimationFrame(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
      if (previousFocused && previousFocused.isConnected) {
        window.requestAnimationFrame(() => {
          if (previousFocused.isConnected) previousFocused.focus();
        });
      }
    };
  }, [isOpen, onClose]);

  return (
    <>
      {/* Mobile backdrop scrim */}
      {isOpen && (
        <div 
          className="fixed inset-0 bg-[#1a1c19]/40 backdrop-blur-[2px] z-40 md:hidden transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      {/* Sidebar container */}
      <aside
        aria-label="Sidebar navigation"
        className={`
          fixed top-0 bottom-0 left-0 w-60 bg-surface-container-lowest border-r border-border-default z-50
          flex flex-col justify-between shadow-[0_1px_8px_rgba(0,0,0,0.02)] transition-transform duration-200 ease-in-out
          ${isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
      >
        {/* Top: Brand Header & Nav Links */}
        <div className="flex flex-col flex-1 overflow-y-auto">
          {/* Header */}
          <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-border-default shrink-0">
            <div className="flex items-center gap-2.5 min-w-0" title={shopTooltip}>
              <div className="w-8 h-8 rounded bg-primary-container text-white flex items-center justify-center shadow-xs shrink-0">
                <Store className="w-4 h-4 stroke-[2]" />
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-headline-sm text-headline-sm text-on-surface tracking-tight font-semibold leading-tight">
                  Stockroom
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant truncate leading-tight">
                  {shopName}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {/* Close button for mobile */}
              <button
                ref={closeButtonRef}
                type="button"
                onClick={onClose}
                className="p-1 rounded text-muted hover:text-on-surface md:hidden focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary-container"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Navigation Sections */}
          <div className="p-3 space-y-6">
            {navLinks.map((section) => (
              <div key={section.section} className="space-y-1">
                <span className="px-3 font-label-sm text-label-sm uppercase tracking-wider text-muted font-medium block">
                  {section.section}
                </span>

                <nav className="space-y-0.5 pt-1">
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <NavLink
                        key={item.path}
                        to={item.path}
                        onClick={onClose}
                        className={({ isActive }) => `
                          flex items-center justify-between px-3 py-2 rounded text-body-md transition-colors select-none
                          ${isActive 
                            ? 'bg-surface-container-high text-primary font-semibold' 
                            : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface font-normal'
                          }
                        `}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0 stroke-[1.8]" />
                          <span className="truncate">{item.name}</span>
                        </div>

                        {item.badge && (
                          <span
                            title={item.badgeTitle}
                            className="px-1.5 py-0.5 rounded bg-error-container text-error font-tabular-sm text-tabular-sm font-semibold tabular-nums"
                          >
                            {item.badge}
                          </span>
                        )}
                      </NavLink>
                    );
                  })}
                </nav>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom: Owner Profile & Logout */}
        <div className="p-3.5 border-t border-border-default bg-surface-container-lowest shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 overflow-hidden">
              <div className="w-8 h-8 rounded-full bg-primary-container/10 border border-primary-container/20 flex items-center justify-center shrink-0 text-primary-container font-semibold text-body-sm uppercase">
                {user?.username ? user.username.substring(0, 2) : 'RS'}
              </div>
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-body-md text-on-surface font-semibold truncate leading-tight">
                    {user?.username || 'Rajesh Sharma'}
                  </span>
                  {isDemoMode && (
                    <span className="px-1.5 py-0.5 rounded bg-warning-container border border-status-low-stock-border text-warning text-[10px] font-semibold uppercase tracking-wide shrink-0">
                      Demo
                    </span>
                  )}
                </div>
                <span className="font-body-sm text-on-surface-variant truncate">
                  {user?.email || 'Admin / Owner'}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="p-1.5 text-on-surface-variant hover:text-error hover:bg-error-container rounded transition-colors"
              title="Log out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
