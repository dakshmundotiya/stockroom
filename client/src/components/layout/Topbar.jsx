import React from 'react';
import { useLocation } from 'react-router-dom';
import { 
  Menu, 
  Search, 
  Bell, 
  Plus, 
  ChevronRight 
} from 'lucide-react';
import { Button } from '../common/Button';

/**
 * Stitch-inspired Fixed Topbar
 * Sticky on top, breadcrumb trail, global search with ⌘K, quick action button
 */
export const Topbar = ({ onToggleSidebar, onQuickAdd }) => {
  const location = useLocation();

  const getPageTitle = (pathname) => {
    switch (pathname) {
      case '/':
      case '/overview':
        return 'Overview';
      case '/products':
        return 'Products';
      case '/categories':
        return 'Categories';
      case '/low-stock':
        return 'Low Stock Alerts';
      case '/transactions':
        return 'Stock Ledger';
      case '/settings':
        return 'Settings';
      default:
        return 'Inventory Management';
    }
  };

  const pageTitle = getPageTitle(location.pathname);

  return (
    <header className="fixed top-0 left-0 md:left-60 right-0 h-16 bg-surface-container-lowest/95 backdrop-blur-xl border-b border-border-default z-30 flex items-center justify-between px-4 sm:px-6 transition-all duration-200">
      {/* Left: Mobile Menu Toggle & Breadcrumbs */}
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="p-1.5 rounded text-muted hover:text-on-surface hover:bg-surface-container-high transition-colors md:hidden"
          aria-label="Toggle navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-1.5 font-body-sm text-body-sm text-on-surface-variant truncate">
          <span className="hover:text-on-surface cursor-pointer hidden sm:inline">Stockroom</span>
          <ChevronRight className="w-3.5 h-3.5 text-muted hidden sm:inline shrink-0" />
          <span className="text-on-surface font-semibold truncate">{pageTitle}</span>
        </div>
      </div>

      {/* Right: Search, Notifications, Quick Actions */}
      <div className="flex items-center gap-3">
        {/* Global Search Bar (Responsive) */}
        <div className="relative hidden lg:flex items-center">
          <Search className="w-4 h-4 absolute left-2.5 text-muted pointer-events-none" />
          <input
            type="text"
            placeholder="Search products, SKUs, aromas..."
            className="w-64 xl:w-72 h-8 pl-8 pr-12 rounded bg-surface border border-border-default text-on-surface font-body-sm text-body-sm placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container transition-all"
          />
          <kbd className="absolute right-2 px-1.5 py-0.5 rounded bg-surface-container-high border border-border-default font-label-sm text-label-sm text-muted font-mono font-medium">
            ⌘K
          </kbd>
        </div>

        {/* Notifications Button */}
        <button
          type="button"
          className="relative p-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-container-high rounded transition-colors"
          title="Notifications"
        >
          <Bell className="w-4 h-4" />
          <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-error ring-2 ring-surface-container-lowest" />
        </button>

        {/* Vertical Divider */}
        <div className="h-4 w-px bg-border-default hidden sm:block" />

        {/* Quick Add Product Button */}
        <Button
          size="sm"
          variant="primary"
          iconLeft={Plus}
          onClick={onQuickAdd}
          className="shrink-0"
        >
          <span className="hidden sm:inline">Add Product</span>
          <span className="sm:hidden">Add</span>
        </Button>

        {/* User Avatar */}
        <div className="w-7 h-7 rounded-full bg-primary-container/10 border border-border-default flex items-center justify-center text-primary-container font-semibold text-label-sm shrink-0">
          RS
        </div>
      </div>
    </header>
  );
};

export default Topbar;
