import React, { useState, useEffect, useRef } from 'react';
import {
  Search,
  UserPlus,
  User,
  X,
  ChevronDown,
  ChevronUp,
  Loader2,
} from 'lucide-react';
import Button from '../common/Button';
import Input from '../common/Input';
import customerService from '../../services/customerService';

/**
 * Compact POS Customer Selector.
 * Defaults to anonymous Walk-in Customer so counter checkout stays zero-friction.
 * Allows searching active customers, inline quick-create without clearing cart,
 * and optional one-time walk-in name/phone entry.
 */
export const CustomerPicker = ({
  selectedCustomer,
  onSelectCustomer,
  onOpenNewCustomer,
  walkInName,
  walkInPhone,
  onWalkInNameChange,
  onWalkInPhoneChange,
  disabled = false,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [showWalkInFields, setShowWalkInFields] = useState(false);
  const wrapperRef = useRef(null);
  const debounceRef = useRef(null);

  useEffect(() => {
    const onOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    if (!isDropdownOpen && !searchQuery.trim()) return undefined;

    let cancelled = false;
    setIsSearching(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const res = await customerService.getCustomers({
          search: searchQuery.trim(),
          limit: 6,
          sort: 'name_asc',
        });
        if (!cancelled) {
          setResults(Array.isArray(res?.data) ? res.data : []);
        }
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    }, 250);

    return () => {
      cancelled = true;
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [searchQuery, isDropdownOpen]);

  const handleChoose = (cust) => {
    onSelectCustomer(cust);
    setSearchQuery('');
    setIsDropdownOpen(false);
    setShowWalkInFields(false);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-label-sm font-medium text-on-surface-variant">
          Customer (Optional)
        </span>
        {!selectedCustomer && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            iconLeft={UserPlus}
            disabled={disabled}
            onClick={() => onOpenNewCustomer && onOpenNewCustomer(searchQuery.trim())}
            className="h-6 px-2 text-label-sm text-primary-container"
          >
            New Customer
          </Button>
        )}
      </div>

      {selectedCustomer ? (
        <div className="p-2.5 rounded-lg border border-primary-container/40 bg-primary-light/60 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-primary-container text-white flex items-center justify-center shrink-0">
              <User className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0">
              <p className="text-body-sm font-semibold text-on-surface truncate">
                {selectedCustomer.name}
              </p>
              <p className="text-label-sm text-on-surface-variant truncate tabular-nums">
                {selectedCustomer.phone || selectedCustomer.email || 'Registered customer'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSelectCustomer(null)}
            className="p-1 rounded text-on-surface-variant hover:text-error hover:bg-surface-container-lowest transition-colors shrink-0"
            aria-label="Switch back to walk-in customer"
            title="Switch to Walk-in"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div ref={wrapperRef} className="space-y-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              disabled={disabled}
              onFocus={() => setIsDropdownOpen(true)}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setIsDropdownOpen(true);
              }}
              placeholder="Walk-in Customer • Search name or phone…"
              aria-label="Search existing customer"
              className="w-full h-8.5 pl-8 pr-8 rounded border border-border-default bg-surface-container-lowest text-body-sm text-on-surface placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container"
            />
            {isSearching && (
              <Loader2 className="w-3.5 h-3.5 absolute right-2.5 top-2.5 text-muted animate-spin" />
            )}

            {isDropdownOpen && (
              <div className="absolute left-0 right-0 mt-1 bg-surface-container-lowest border border-border-default rounded-lg shadow-lg z-40 overflow-hidden max-h-56 overflow-y-auto">
                {isSearching && results.length === 0 ? (
                  <p className="p-2.5 text-label-sm text-muted">Searching customers…</p>
                ) : results.length === 0 ? (
                  <div className="p-2.5 space-y-2">
                    <p className="text-label-sm text-muted">
                      {searchQuery.trim()
                        ? `No active customer matches "${searchQuery.trim()}".`
                        : 'No saved customers yet.'}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      iconLeft={UserPlus}
                      className="w-full"
                      onClick={() => {
                        setIsDropdownOpen(false);
                        if (onOpenNewCustomer) onOpenNewCustomer(searchQuery.trim());
                      }}
                    >
                      Create New Customer
                    </Button>
                  </div>
                ) : (
                  <div className="divide-y divide-border-default">
                    {results.map((cust) => (
                      <button
                        key={cust.id}
                        type="button"
                        onClick={() => handleChoose(cust)}
                        className="w-full px-3 py-2 text-left hover:bg-surface-canvas transition-colors flex items-center justify-between gap-2 cursor-pointer"
                      >
                        <div className="min-w-0">
                          <p className="text-body-sm font-medium text-on-surface truncate">
                            {cust.name}
                          </p>
                          <p className="text-label-sm text-muted truncate tabular-nums">
                            {cust.phone || cust.email || 'No phone'}
                          </p>
                        </div>
                        <span className="text-label-sm text-primary-container font-medium shrink-0 tabular-nums">
                          {cust.totalOrders || 0} orders
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={disabled}
            onClick={() => setShowWalkInFields((prev) => !prev)}
            className="text-label-sm text-muted hover:text-on-surface inline-flex items-center gap-1 transition-colors"
          >
            {showWalkInFields ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            One-time walk-in details (don't save to directory)
          </button>

          {showWalkInFields && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-0.5">
              <Input
                placeholder="Walk-in name"
                value={walkInName}
                onChange={onWalkInNameChange}
                maxLength={100}
                size="sm"
                disabled={disabled}
                aria-label="One-time walk-in customer name"
              />
              <Input
                placeholder="Phone (optional)"
                value={walkInPhone}
                onChange={onWalkInPhoneChange}
                maxLength={30}
                size="sm"
                disabled={disabled}
                aria-label="One-time walk-in customer phone"
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CustomerPicker;
