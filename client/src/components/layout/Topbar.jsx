import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import {
  Menu,
  Search,
  Plus,
  ChevronRight,
  Package,
  Loader2,
} from 'lucide-react';
import { Button } from '../common/Button';
import Badge from '../common/Badge';
import NotificationCenter from './NotificationCenter';
import { useAuth } from '../../context/AuthContext';
import productService from '../../services/productService';

const STATUS_LABELS = {
  'in-stock': 'In Stock',
  'low-stock': 'Low',
  'out-of-stock': 'Out',
};

const SearchThumb = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return <Package className="w-4 h-4" aria-hidden="true" />;
  }

  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="w-full h-full object-cover"
    />
  );
};

/**
 * Stitch-inspired Fixed Topbar with live global search, alert bell, and Quick Add button.
 */
export const Topbar = ({ onToggleSidebar, onQuickAdd }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, isDemoMode } = useAuth();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const searchRef = useRef(null);
  const inputRef = useRef(null);
  const debounceRef = useRef(null);
  const requestSeqRef = useRef(0);

  const getPageTitle = (pathname) => {
    switch (pathname) {
      case '/':
      case '/overview':
        return 'Overview';
      case '/pos':
        return 'Point of Sale';
      case '/sales':
        return 'Sales';
      case '/reports':
        return 'Reports & Export';
      case '/customers':
        return 'Customers';
      case '/expenses':
        return 'Expenses';
      case '/suppliers':
        return 'Suppliers';
      case '/purchases':
        return 'Purchases';
      case '/products':
        return 'Products';
      case '/labels':
        return 'Barcode Labels';
      case '/categories':
        return 'Categories';
      case '/low-stock':
        return 'Low Stock Alerts';
      case '/notifications':
        return 'Notifications';
      case '/transactions':
        return 'Stock Ledger';
      case '/archived':
        return 'Archived Products';
      case '/settings':
        return 'Settings';
      default:
        return 'Inventory Management';
    }
  };

  // Keyboard shortcut: Cmd/Ctrl + K focuses global search; Esc closes results
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close search dropdown when clicking outside
  useEffect(() => {
    const onClickOutside = (e) => {
      if (searchRef.current && !searchRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  // Debounced live product search (name, SKU, category)
  const handleQueryChange = (e) => {
    const val = e.target.value;
    setQuery(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!val.trim()) {
      requestSeqRef.current += 1;
      setResults([]);
      setIsOpen(false);
      setIsSearching(false);
      return;
    }

    setIsOpen(true);
    setIsSearching(true);
    const seq = ++requestSeqRef.current;
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await productService.getProducts({ search: val.trim(), limit: 6 });
        if (seq !== requestSeqRef.current) return;
        setResults(Array.isArray(res?.data) ? res.data : []);
      } catch {
        if (seq !== requestSeqRef.current) return;
        setResults([]);
      } finally {
        if (seq === requestSeqRef.current) {
          setIsSearching(false);
        }
      }
    }, 250);
  };

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  const handleSelectProduct = (product) => {
    setIsOpen(false);
    setQuery('');
    setResults([]);
    navigate(`/products?productId=${product.id}`);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setIsOpen(false);
    navigate(`/products?search=${encodeURIComponent(query.trim())}`);
  };

  const pageTitle = getPageTitle(location.pathname);
  const initials = user?.username
    ? user.username
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : 'OW';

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
          <Link to="/overview" className="hover:text-on-surface hidden sm:inline">
            Stockroom
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-muted hidden sm:inline shrink-0" />
          <span className="text-on-surface font-semibold truncate">{pageTitle}</span>
        </div>
      </div>

      {/* Right: Search, Notifications, Quick Actions */}
      <div className="flex items-center gap-3">
        {/* Global Live Search Bar */}
        <div ref={searchRef} className="relative hidden lg:block">
          <form onSubmit={handleSearchSubmit} className="relative flex items-center">
            <Search className="w-4 h-4 absolute left-2.5 text-muted pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={handleQueryChange}
              onFocus={() => query.trim() && setIsOpen(true)}
              placeholder="Search name, SKU, category..."
              aria-label="Global product search"
              className="w-64 xl:w-72 h-8 pl-8 pr-12 rounded bg-surface border border-border-default text-on-surface font-body-sm text-body-sm placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container transition-all"
            />
            <kbd className="absolute right-2 px-1.5 py-0.5 rounded bg-surface-container-high border border-border-default font-label-sm text-label-sm text-muted font-mono font-medium pointer-events-none">
              ⌘K
            </kbd>
          </form>

          {isOpen && (
            <div className="absolute right-0 mt-1.5 w-80 bg-surface-container-lowest border border-border-default rounded-lg shadow-lg overflow-hidden z-50">
              {isSearching ? (
                <div className="p-3 flex items-center gap-2 text-body-sm text-muted">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Searching products...</span>
                </div>
              ) : results.length === 0 ? (
                <div className="p-3 text-body-sm text-muted">
                  No active products matching "{query.trim()}".
                </div>
              ) : (
                <div className="divide-y divide-border-default max-h-80 overflow-y-auto">
                  {results.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleSelectProduct(p)}
                      className="w-full p-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface-canvas transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-8 h-8 rounded bg-surface-container-high border border-border-default flex items-center justify-center overflow-hidden shrink-0 text-muted">
                          <SearchThumb key={p.imageUrl || p.id} src={p.imageUrl} alt={p.name} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-label-md font-semibold text-on-surface truncate">
                            {p.name}
                          </p>
                          <p className="text-label-sm text-muted truncate">
                            {p.category}{p.sku ? ` · ${p.sku}` : ''}
                          </p>
                        </div>
                      </div>
                      <Badge variant={p.stockStatus || 'out-of-stock'} size="sm" dot>
                        {STATUS_LABELS[p.stockStatus] || p.quantity}
                      </Badge>
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={handleSearchSubmit}
                    className="w-full p-2 text-center text-label-sm font-medium text-primary-container hover:bg-surface-canvas cursor-pointer"
                  >
                    View all results for "{query.trim()}"
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Notifications Bell & Dropdown */}
        <NotificationCenter />

        {/* Vertical Divider */}
        <div className="h-4 w-px bg-border-default hidden sm:block" />

        {/* Quick Add Product Button */}
        <Button
          size="sm"
          variant="primary"
          iconLeft={Plus}
          onClick={onQuickAdd}
          disabled={isDemoMode}
          title={isDemoMode ? 'This is a read-only demo. Changes cannot be saved.' : 'Add Product'}
          className="shrink-0"
        >
          <span className="hidden sm:inline">Add Product</span>
          <span className="sm:hidden">Add</span>
        </Button>

        {/* Dynamic User Avatar */}
        <Link
          to="/settings"
          title={user?.username || 'Account Settings'}
          className="w-7 h-7 rounded-full bg-primary-container/10 border border-border-default flex items-center justify-center text-primary-container font-semibold text-label-sm shrink-0 hover:bg-primary-container/20 transition-colors"
        >
          {initials}
        </Link>
      </div>
    </header>
  );
};

export default Topbar;
