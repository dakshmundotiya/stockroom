import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  Package,
  AlertCircle,
  RotateCw,
  Receipt,
  Printer,
  CheckCircle2,
  Banknote,
  Smartphone,
  CreditCard,
  Wallet,
  X,
  ScanBarcode,
} from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Badge from '../components/common/Badge';
import Card from '../components/common/Card';
import Modal from '../components/common/Modal';
import EmptyState from '../components/common/EmptyState';
import { Skeleton } from '../components/common/Skeleton';
import PrintableInvoice from '../components/sales/PrintableInvoice';
import CustomerPicker from '../components/pos/CustomerPicker';
import CustomerFormModal from '../components/customers/CustomerFormModal';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import productService from '../services/productService';
import categoryService from '../services/categoryService';
import saleService, {
  PAYMENT_METHODS,
  generateClientRequestId,
} from '../services/saleService';
import { INDIAN_STATE_OPTIONS } from '../utils/indianStates';
import { previewCartTaxes } from '../utils/taxPreview';

const PAYMENT_ICONS = {
  CASH: Banknote,
  UPI: Smartphone,
  CARD: CreditCard,
  OTHER: Wallet,
};

const roundMoney = (val) => Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;

const ProductThumb = ({ src, alt }) => {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (!src || failed) {
    return (
      <div className="w-full h-28 rounded bg-surface-container-high border border-border-default flex items-center justify-center text-muted">
        <Package className="w-6 h-6" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      onError={() => setFailed(true)}
      className="w-full h-28 rounded object-cover border border-border-default bg-surface-container-high"
    />
  );
};

export const PosPage = () => {
  const { addToast } = useToast();
  const { settings, refreshSummary, formatCurrency, currencyMeta } = useInventory();
  const taxSettings = settings?.taxSettings || null;
  const isGstEnabled = Boolean(taxSettings?.gstEnabled);
  const isRegularGst = isGstEnabled && taxSettings?.registrationType === 'REGULAR';
  const isCompositionGst = isGstEnabled && taxSettings?.registrationType === 'COMPOSITION';

  // Catalog state
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [isScanningLookup, setIsScanningLookup] = useState(false);
  const debounceRef = useRef(null);
  const scanLockRef = useRef({ code: '', at: 0 });

  // Cart & checkout state
  const [cart, setCart] = useState([]);
  const [discountInput, setDiscountInput] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [placeOfSupplyStateCode, setPlaceOfSupplyStateCode] = useState('');
  const [isNewCustomerOpen, setIsNewCustomerOpen] = useState(false);
  const [newCustomerSeedName, setNewCustomerSeedName] = useState('');
  const [note, setNote] = useState('');
  const [checkoutError, setCheckoutError] = useState('');
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [isCheckingOut, setIsCheckingOut] = useState(false);
  const [clientRequestId, setClientRequestId] = useState(() => generateClientRequestId());

  // Receipt modal state
  const [completedSale, setCompletedSale] = useState(null);

  const handleSearchChange = (e) => {
    const val = e.target.value;
    setSearchInput(val);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(val.trim());
    }, 250);
  };

  useEffect(() => () => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
  }, []);

  const loadCatalog = useCallback(async () => {
    try {
      setIsLoading(true);
      setFetchError('');
      const [prodRes, catRes] = await Promise.all([
        productService.getProducts({
          search: debouncedSearch,
          category: categoryFilter !== 'all' ? categoryFilter : undefined,
          sort: 'name_asc',
          page: 1,
          limit: 100,
        }),
        categoryService.getCategories(),
      ]);

      const fetchedProducts = Array.isArray(prodRes?.data) ? prodRes.data : [];
      setProducts(fetchedProducts);
      if (Array.isArray(catRes?.data)) setCategories(catRes.data);

      // Keep cart maxStock, price, and tax metadata aligned with refreshed live catalog
      setCart((prev) =>
        prev.map((item) => {
          const fresh = fetchedProducts.find((p) => p.id === item.productId);
          return fresh
            ? {
                ...item,
                maxStock: fresh.quantity,
                unitPrice: fresh.sellingPrice,
                hsnSacCode: fresh.hsnSacCode || '',
                taxClassification: fresh.taxClassification || 'NON_GST',
                gstRate: fresh.gstRate ?? null,
                taxPricingMode: fresh.taxPricingMode || 'INHERIT',
              }
            : item;
        })
      );
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Failed to load catalog for POS.';
      setFetchError(msg);
      addToast({ type: 'error', title: 'Catalog Load Failed', message: msg });
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, categoryFilter, addToast]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  // Derived totals
  const subtotal = useMemo(
    () => roundMoney(cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)),
    [cart]
  );

  const parsedDiscount = discountInput.trim() === '' ? 0 : Number(discountInput);
  const discountError = useMemo(() => {
    if (discountInput.trim() === '') return '';
    if (!Number.isFinite(parsedDiscount) || parsedDiscount < 0) {
      return 'Discount must be 0 or greater.';
    }
    if (parsedDiscount > subtotal) {
      return `Discount cannot exceed subtotal (${formatCurrency(subtotal)}).`;
    }
    return '';
  }, [discountInput, parsedDiscount, subtotal, formatCurrency]);

  const discount = discountError ? 0 : roundMoney(parsedDiscount);
  const effectivePosState =
    placeOfSupplyStateCode ||
    selectedCustomer?.stateCode ||
    (selectedCustomer?.gstin ? selectedCustomer.gstin.slice(0, 2) : '') ||
    taxSettings?.businessStateCode ||
    '';

  const taxPreview = useMemo(
    () =>
      previewCartTaxes({
        cart,
        discount,
        taxSettings,
        placeOfSupplyStateCode: effectivePosState,
      }),
    [cart, discount, taxSettings, effectivePosState]
  );

  const grandTotal = taxPreview.grandTotal;
  const totalCartUnits = cart.reduce((sum, item) => sum + item.quantity, 0);

  const hasStockIssues = cart.some(
    (item) => !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > item.maxStock
  );

  // Cart operations
  const handleAddToCart = (product) => {
    if (!product || product.isArchived || (product.quantity ?? 0) <= 0) return;
    setCheckoutError('');

    setCart((prev) => {
      const existing = prev.find((i) => i.productId === product.id);
      if (existing) {
        if (existing.quantity >= product.quantity) {
          addToast({
            type: 'warning',
            title: 'Stock Limit Reached',
            message: `Only ${product.quantity} ${product.quantity === 1 ? 'unit' : 'units'} of "${product.name}" available.`,
          });
          return prev;
        }
        return prev.map((i) =>
          i.productId === product.id
            ? { ...i, quantity: i.quantity + 1, maxStock: product.quantity }
            : i
        );
      }
      return [
        ...prev,
        {
          productId: product.id,
          name: product.name,
          sku: product.sku || null,
          unitPrice: product.sellingPrice,
          maxStock: product.quantity,
          quantity: 1,
          hsnSacCode: product.hsnSacCode || '',
          taxClassification: product.taxClassification || 'NON_GST',
          gstRate: product.gstRate ?? null,
          taxPricingMode: product.taxPricingMode || 'INHERIT',
        },
      ];
    });
  };

  const handleBarcodeScan = useCallback(
    async (rawCode) => {
      const code = String(rawCode || '').trim();
      if (!code) return;

      const now = Date.now();
      if (scanLockRef.current.code === code.toUpperCase() && now - scanLockRef.current.at < 300) {
        return; // Guard against accidental duplicate scanner triggers
      }
      scanLockRef.current = { code: code.toUpperCase(), at: now };

      try {
        setIsScanningLookup(true);
        const res = await productService.lookupByBarcode(code);
        const product = res?.data;
        const scanStatus = res?.scanStatus;

        if (!product) {
          addToast({
            type: 'error',
            title: 'Barcode Not Found',
            message: `No product found for code "${code}".`,
          });
          return;
        }

        if (scanStatus === 'ARCHIVED' || product.isArchived) {
          addToast({
            type: 'error',
            title: 'Product Archived',
            message: `"${product.name}" is archived and cannot be added to a sale.`,
          });
          return;
        }

        if (scanStatus === 'OUT_OF_STOCK' || (product.quantity ?? 0) <= 0) {
          addToast({
            type: 'warning',
            title: 'Out of Stock',
            message: `"${product.name}" is currently out of stock.`,
          });
          return;
        }

        // Reuse existing cart state shape so discount, customer, payment, note & GST preview stay untouched
        setCheckoutError('');
        let addedAction = 'added';
        let limitHit = false;
        setCart((prev) => {
          const existing = prev.find((i) => i.productId === product.id);
          if (existing) {
            if (existing.quantity >= product.quantity) {
              limitHit = true;
              return prev;
            }
            addedAction = 'incremented';
            return prev.map((i) =>
              i.productId === product.id
                ? { ...i, quantity: i.quantity + 1, maxStock: product.quantity }
                : i
            );
          }
          return [
            ...prev,
            {
              productId: product.id,
              name: product.name,
              sku: product.sku || null,
              unitPrice: product.sellingPrice,
              maxStock: product.quantity,
              quantity: 1,
              hsnSacCode: product.hsnSacCode || '',
              taxClassification: product.taxClassification || 'NON_GST',
              gstRate: product.gstRate ?? null,
              taxPricingMode: product.taxPricingMode || 'INHERIT',
            },
          ];
        });

        if (limitHit) {
          addToast({
            type: 'warning',
            title: 'Stock Limit Reached',
            message: `Only ${product.quantity} ${product.quantity === 1 ? 'unit' : 'units'} of "${product.name}" available.`,
          });
        } else {
          addToast({
            type: 'success',
            title: addedAction === 'incremented' ? 'Quantity Updated' : 'Item Scanned',
            message: `${product.name}${product.barcode ? ` (${product.barcode})` : ''}`,
          });
        }
      } catch (err) {
        if (err.response?.status === 404) {
          addToast({
            type: 'error',
            title: 'Unknown Barcode',
            message: `No product found for code "${code}".`,
          });
        } else {
          addToast({
            type: 'error',
            title: 'Scan Lookup Failed',
            message: err.response?.data?.message || 'Could not look up scanned barcode.',
          });
        }
      } finally {
        setIsScanningLookup(false);
      }
    },
    [addToast]
  );

  useBarcodeScanner({
    onScan: handleBarcodeScan,
    enabled: !isConfirmOpen && !isNewCustomerOpen && !completedSale,
  });

  const handleSearchKeyDown = (e) => {
    if (e.key === 'Enter' && searchInput.trim()) {
      e.preventDefault();
      if (debounceRef.current) clearTimeout(debounceRef.current);
      const code = searchInput.trim();
      setSearchInput('');
      setDebouncedSearch('');
      handleBarcodeScan(code);
    }
  };

  const handleStepQty = (productId, delta) => {
    setCheckoutError('');
    setCart((prev) =>
      prev
        .map((item) => {
          if (item.productId !== productId) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          if (nextQty > item.maxStock) {
            addToast({
              type: 'warning',
              title: 'Insufficient Stock',
              message: `Only ${item.maxStock} ${item.maxStock === 1 ? 'unit' : 'units'} available for "${item.name}".`,
            });
            return item;
          }
          return { ...item, quantity: nextQty };
        })
        .filter(Boolean)
    );
  };

  const handleDirectQtyChange = (productId, rawVal) => {
    setCheckoutError('');
    if (rawVal === '') {
      setCart((prev) =>
        prev.map((item) => (item.productId === productId ? { ...item, quantity: '' } : item))
      );
      return;
    }
    const parsed = parseInt(rawVal, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return;

    setCart((prev) =>
      prev.map((item) =>
        item.productId === productId ? { ...item, quantity: Math.min(parsed, item.maxStock) } : item
      )
    );
  };

  const handleRemoveItem = (productId) => {
    setCart((prev) => prev.filter((item) => item.productId !== productId));
    setCheckoutError('');
  };

  const handleClearCart = () => {
    setCart([]);
    setDiscountInput('');
    setSelectedCustomer(null);
    setPlaceOfSupplyStateCode('');
    setCustomerName('');
    setCustomerPhone('');
    setNote('');
    setCheckoutError('');
    setClientRequestId(generateClientRequestId());
  };

  const handleOpenCheckoutConfirm = () => {
    setCheckoutError('');
    if (cart.length === 0) {
      setCheckoutError('Add at least one product to the cart before checkout.');
      return;
    }
    if (hasStockIssues) {
      setCheckoutError('Please fix item quantities to match available stock.');
      return;
    }
    if (discountError) {
      setCheckoutError(discountError);
      return;
    }
    setIsConfirmOpen(true);
  };

  const handleConfirmCheckout = async () => {
    if (isCheckingOut || cart.length === 0) return;
    setCheckoutError('');

    try {
      setIsCheckingOut(true);
      const res = await saleService.createSale({
        items: cart.map((item) => ({
          productId: item.productId,
          quantity: Number(item.quantity),
        })),
        discount,
        paymentMethod,
        customerId: selectedCustomer?.id || null,
        customerName: selectedCustomer ? '' : customerName.trim(),
        customerPhone: selectedCustomer ? '' : customerPhone.trim(),
        ...(isRegularGst && effectivePosState ? { placeOfSupplyStateCode: effectivePosState } : {}),
        note: note.trim(),
        clientRequestId,
      });

      const sale = res?.data;
      setIsConfirmOpen(false);
      setCompletedSale(sale);
      handleClearCart();

      addToast({
        type: 'success',
        title: 'Sale Completed',
        message: res?.message || `Invoice ${sale?.invoiceNumber || ''} created.`,
      });

      await Promise.all([loadCatalog(), refreshSummary()]);
      window.dispatchEvent(new CustomEvent('stockroom:products-updated'));
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Checkout failed. No stock was deducted.';
      setCheckoutError(msg);
      setIsConfirmOpen(false);
      addToast({ type: 'error', title: 'Checkout Failed', message: msg });
      if (err.response?.status === 409) {
        loadCatalog();
      }
    } finally {
      setIsCheckingOut(false);
    }
  };

  const categoryOptions = [
    { value: 'all', label: 'All Categories' },
    ...categories.map((c) => ({ value: c.name, label: c.name })),
  ];

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
            Point of Sale
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Fast checkout with automatic stock deduction and printable customer invoices.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            iconLeft={RotateCw}
            onClick={loadCatalog}
            disabled={isLoading}
          >
            Refresh
          </Button>
          <Link to="/sales">
            <Button variant="outline" size="sm" iconLeft={Receipt}>
              Sales History
            </Button>
          </Link>
        </div>
      </div>

      {/* Main Split-Pane POS Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Product Selector */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <Card className="p-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 relative">
                <Input
                  placeholder="Scan barcode or search name / SKU…"
                  iconLeft={Search}
                  value={searchInput}
                  onChange={handleSearchChange}
                  onKeyDown={handleSearchKeyDown}
                  data-barcode-input="true"
                  aria-label="Search or scan POS products"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput('');
                      setDebouncedSearch('');
                    }}
                    className="absolute right-2.5 top-2.5 text-muted hover:text-on-surface"
                    aria-label="Clear search"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <Select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={categoryOptions}
                aria-label="Filter by category"
              />
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
              <ScanBarcode className="w-3.5 h-3.5 text-primary-container" />
              <span>
                {isScanningLookup
                  ? 'Looking up scanned barcode…'
                  : 'USB/Bluetooth scanner ready — scan any barcode anywhere on POS to add to cart.'}
              </span>
            </div>
          </Card>

          {fetchError && (
            <div
              role="alert"
              className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-center justify-between gap-3 text-error"
            >
              <div className="flex items-center gap-2 text-body-sm">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{fetchError}</span>
              </div>
              <Button variant="outline" size="sm" onClick={loadCatalog}>
                Retry
              </Button>
            </div>
          )}

          {isLoading ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {Array.from({ length: 8 }).map((_, i) => (
                <Card key={i} className="p-3 space-y-2.5">
                  <Skeleton className="w-full h-28" />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                </Card>
              ))}
            </div>
          ) : products.length === 0 && !fetchError ? (
            <EmptyState
              icon={Package}
              title={debouncedSearch || categoryFilter !== 'all' ? 'No matching products' : 'No active products'}
              description={
                debouncedSearch || categoryFilter !== 'all'
                  ? 'Try a different name, SKU, or category filter.'
                  : 'Add products in the catalog to start ringing up sales.'
              }
            />
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
              {products.map((product) => {
                const inCart = cart.find((i) => i.productId === product.id);
                const qty = product.quantity ?? 0;
                const isOut = qty <= 0;
                const status = product.stockStatus || (isOut ? 'out-of-stock' : 'in-stock');

                return (
                  <button
                    key={product.id}
                    type="button"
                    onClick={() => handleAddToCart(product)}
                    disabled={isOut}
                    className={`
                      text-left rounded-lg border bg-surface-container-lowest p-2.5 flex flex-col gap-2 transition-all
                      ${isOut
                        ? 'opacity-60 border-border-default cursor-not-allowed'
                        : inCart
                        ? 'border-primary-container ring-1 ring-primary-container/30 hover:shadow-sm cursor-pointer'
                        : 'border-border-default hover:border-primary-container/50 hover:shadow-sm cursor-pointer'
                      }
                    `}
                  >
                    <div className="relative">
                      <ProductThumb src={product.imageUrl} alt={product.name} />
                      {inCart && (
                        <span className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded bg-primary-container text-white text-label-sm font-semibold tabular-nums shadow-xs">
                          {inCart.quantity} in cart
                        </span>
                      )}
                    </div>

                    <div className="flex-1 flex flex-col justify-between gap-1.5 min-w-0">
                      <div>
                        <p className="text-body-sm font-semibold text-on-surface line-clamp-2 leading-snug">
                          {product.name}
                        </p>
                        {product.sku && (
                          <span className="font-mono text-label-sm text-muted block truncate">
                            {product.sku}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1 pt-1 border-t border-border-default">
                        <span className="text-body-sm font-semibold text-primary-container tabular-nums">
                          {formatCurrency(product.sellingPrice)}
                        </span>
                        <Badge variant={status} size="sm">
                          {isOut ? 'Out' : `${qty} left`}
                        </Badge>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Shopping Cart & Checkout */}
        <Card className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20 flex flex-col overflow-hidden">
          <div className="px-4 py-3 border-b border-border-default flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShoppingCart className="w-4 h-4 text-primary-container" />
              <h2 className="font-title-sm font-semibold text-on-surface">
                Cart ({totalCartUnits})
              </h2>
            </div>
            {cart.length > 0 && (
              <button
                type="button"
                onClick={handleClearCart}
                disabled={isCheckingOut}
                className="text-label-sm text-muted hover:text-error transition-colors"
              >
                Clear cart
              </button>
            )}
          </div>

          <div className="p-4 space-y-4">
            {checkoutError && (
              <div
                role="alert"
                className="p-2.5 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{checkoutError}</span>
              </div>
            )}

            {/* Cart Items */}
            {cart.length === 0 ? (
              <div className="py-10 text-center space-y-1.5 text-muted">
                <ShoppingCart className="w-8 h-8 mx-auto opacity-40" />
                <p className="text-body-sm font-medium text-on-surface-variant">Your cart is empty</p>
                <p className="text-label-sm">Click any in-stock product to add it here.</p>
              </div>
            ) : (
              <div className="divide-y divide-border-default max-h-[300px] overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div key={item.productId} className="py-2.5 first:pt-0 space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-body-sm font-medium text-on-surface truncate">
                          {item.name}
                        </p>
                        <p className="text-label-sm text-muted tabular-nums">
                          {formatCurrency(item.unitPrice)} each • {item.maxStock} avail
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(item.productId)}
                        className="p-1 text-muted hover:text-error rounded transition-colors shrink-0"
                        aria-label={`Remove ${item.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleStepQty(item.productId, -1)}
                          className="w-7 h-7 rounded border border-border-default bg-surface-container-lowest flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high"
                          aria-label={`Decrease quantity of ${item.name}`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min="1"
                          max={item.maxStock}
                          step="1"
                          value={item.quantity}
                          onChange={(e) => handleDirectQtyChange(item.productId, e.target.value)}
                          className="w-12 h-7 text-center rounded border border-border-default text-body-sm font-medium tabular-nums focus:outline-none focus:border-primary-container"
                          aria-label={`Quantity of ${item.name}`}
                        />
                        <button
                          type="button"
                          onClick={() => handleStepQty(item.productId, 1)}
                          className="w-7 h-7 rounded border border-border-default bg-surface-container-lowest flex items-center justify-center text-on-surface-variant hover:bg-surface-container-high"
                          aria-label={`Increase quantity of ${item.name}`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <span className="text-body-sm font-semibold text-on-surface tabular-nums">
                        {formatCurrency(item.unitPrice * (Number(item.quantity) || 0))}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <hr className="border-border-default" />

            {/* Discount & Payment Method */}
            <div className="space-y-3">
              <Input
                label={`Discount (${currencyMeta.symbol}) — Optional`}
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                error={discountError}
                disabled={cart.length === 0 || isCheckingOut}
                className="tabular-nums"
              />

              <div className="space-y-1.5">
                <span className="text-label-sm font-medium text-on-surface-variant block">
                  Payment Method (Paid in full)
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {PAYMENT_METHODS.map((pm) => {
                    const Icon = PAYMENT_ICONS[pm.value] || Wallet;
                    const active = paymentMethod === pm.value;
                    return (
                      <button
                        key={pm.value}
                        type="button"
                        onClick={() => setPaymentMethod(pm.value)}
                        disabled={isCheckingOut}
                        className={`
                          flex items-center justify-center gap-1.5 py-2 px-3 rounded border text-body-sm font-medium transition-colors
                          ${active
                            ? 'bg-primary-light border-primary-container text-primary-container'
                            : 'bg-surface-container-lowest border-border-default text-on-surface-variant hover:bg-surface-canvas'
                          }
                        `}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {pm.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional Customer Selection / Inline Quick Create (preserves cart) */}
              <CustomerPicker
                selectedCustomer={selectedCustomer}
                onSelectCustomer={(cust) => {
                  setSelectedCustomer(cust);
                  if (cust) {
                    setCustomerName('');
                    setCustomerPhone('');
                    if (cust.stateCode) {
                      setPlaceOfSupplyStateCode(cust.stateCode);
                    } else if (cust.gstin && cust.gstin.length >= 2) {
                      setPlaceOfSupplyStateCode(cust.gstin.slice(0, 2));
                    }
                  } else {
                    setPlaceOfSupplyStateCode('');
                  }
                }}
                onOpenNewCustomer={(seed) => {
                  setNewCustomerSeedName(seed || '');
                  setIsNewCustomerOpen(true);
                }}
                walkInName={customerName}
                walkInPhone={customerPhone}
                onWalkInNameChange={(e) => setCustomerName(e.target.value)}
                onWalkInPhoneChange={(e) => setCustomerPhone(e.target.value)}
                disabled={isCheckingOut}
              />

              {isRegularGst && (
                <Select
                  label="Place of Supply (GST State)"
                  value={effectivePosState}
                  onChange={(e) => setPlaceOfSupplyStateCode(e.target.value)}
                  options={INDIAN_STATE_OPTIONS}
                  disabled={isCheckingOut}
                  helperText={
                    taxPreview.supplyType === 'INTER_STATE'
                      ? 'Inter-State supply — IGST applies'
                      : 'Intra-State supply — CGST + SGST apply'
                  }
                />
              )}

              {isCompositionGst && (
                <p className="text-label-sm text-muted px-2.5 py-1.5 rounded bg-surface-canvas border border-border-default">
                  Composition Scheme active — no separate GST is collected on bills.
                </p>
              )}

              <Input
                label="Note (Optional)"
                placeholder="Receipt note…"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={500}
                size="sm"
                disabled={isCheckingOut}
              />
            </div>

            {/* Totals Summary */}
            <div className="p-3 rounded-lg bg-surface-canvas border border-border-default space-y-1.5 text-body-sm">
              <div className="flex items-center justify-between text-on-surface-variant">
                <span>Subtotal</span>
                <span className="tabular-nums font-medium text-on-surface">
                  {formatCurrency(subtotal)}
                </span>
              </div>
              <div className="flex items-center justify-between text-on-surface-variant">
                <span>Discount</span>
                <span className={`tabular-nums font-medium ${discount > 0 ? 'text-error' : 'text-muted'}`}>
                  {discount > 0 ? `-${formatCurrency(discount)}` : formatCurrency(0)}
                </span>
              </div>
              {isRegularGst && taxPreview.totalTax > 0 && (
                <>
                  <div className="flex items-center justify-between text-on-surface-variant">
                    <span>Taxable Value</span>
                    <span className="tabular-nums font-medium text-on-surface">
                      {formatCurrency(taxPreview.totalTaxableValue)}
                    </span>
                  </div>
                  {taxPreview.supplyType === 'INTER_STATE' ? (
                    <div className="flex items-center justify-between text-on-surface-variant">
                      <span>IGST (est.)</span>
                      <span className="tabular-nums font-medium text-on-surface">
                        {formatCurrency(taxPreview.totalIgst)}
                      </span>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-on-surface-variant">
                        <span>CGST (est.)</span>
                        <span className="tabular-nums font-medium text-on-surface">
                          {formatCurrency(taxPreview.totalCgst)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-on-surface-variant">
                        <span>SGST (est.)</span>
                        <span className="tabular-nums font-medium text-on-surface">
                          {formatCurrency(taxPreview.totalSgst)}
                        </span>
                      </div>
                    </>
                  )}
                </>
              )}
              <div className="flex items-center justify-between pt-2 border-t border-border-default text-body-lg font-semibold text-on-surface">
                <span>Total Payable</span>
                <span className="tabular-nums text-primary-container">
                  {formatCurrency(grandTotal)}
                </span>
              </div>
              {isRegularGst && (
                <p className="text-label-sm text-muted pt-0.5">
                  Advisory preview — final tax is calculated server-side on confirmation.
                </p>
              )}
            </div>

            <Button
              variant="primary"
              className="w-full"
              onClick={handleOpenCheckoutConfirm}
              disabled={cart.length === 0 || hasStockIssues || Boolean(discountError) || isCheckingOut}
              isLoading={isCheckingOut}
            >
              Complete Sale • {formatCurrency(grandTotal)}
            </Button>
          </div>
        </Card>
      </div>

      {/* Checkout Confirmation Modal */}
      <Modal
        isOpen={isConfirmOpen}
        onClose={() => !isCheckingOut && setIsConfirmOpen(false)}
        title="Confirm Checkout"
        description="Verify details before completing this paid sale. Completed sales cannot be edited or deleted."
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setIsConfirmOpen(false)} disabled={isCheckingOut}>
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleConfirmCheckout}
              isLoading={isCheckingOut}
              disabled={isCheckingOut}
            >
              Confirm & Complete Sale
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-body-sm">
          <div className="p-3 rounded bg-surface-canvas border border-border-default space-y-1.5">
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Items</span>
              <span className="font-medium tabular-nums">
                {totalCartUnits} {totalCartUnits === 1 ? 'unit' : 'units'} ({cart.length} line{cart.length === 1 ? '' : 's'})
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Payment Method</span>
              <span className="font-medium">{paymentMethod}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-on-surface-variant">Customer</span>
              <span className="font-medium text-right">
                {selectedCustomer
                  ? selectedCustomer.name
                  : customerName.trim() || 'Walk-in Customer'}
              </span>
            </div>
            <hr className="border-border-default" />
            <div className="flex justify-between text-body-md font-semibold">
              <span>Grand Total</span>
              <span className="tabular-nums text-primary-container">
                {formatCurrency(grandTotal)}
              </span>
            </div>
          </div>
          <p className="text-label-sm text-muted">
            Stock will be deducted atomically and recorded in the immutable Stock Ledger.
          </p>
        </div>
      </Modal>

      {/* Receipt / Invoice Modal after Successful Sale */}
      <Modal
        isOpen={Boolean(completedSale)}
        onClose={() => setCompletedSale(null)}
        title="Sale Completed"
        description="Invoice generated and inventory deducted atomically."
        size="lg"
        footer={
          <div className="flex items-center justify-between gap-3 w-full">
            <span className="flex items-center gap-1.5 text-label-sm text-primary-container font-medium">
              <CheckCircle2 className="w-4 h-4" />
              Paid & Recorded
            </span>
            <div className="flex items-center gap-2">
              <Button variant="outline" iconLeft={Printer} onClick={() => window.print()}>
                Print Invoice
              </Button>
              <Button variant="primary" onClick={() => setCompletedSale(null)}>
                New Sale
              </Button>
            </div>
          </div>
        }
      >
        {completedSale && <PrintableInvoice sale={completedSale} />}
      </Modal>

      {/* Inline New Customer Modal (never resets POS cart) */}
      <CustomerFormModal
        isOpen={isNewCustomerOpen}
        onClose={() => setIsNewCustomerOpen(false)}
        initialName={newCustomerSeedName}
        titleOverride="Add Customer for Checkout"
        onSaved={(newCust) => {
          if (newCust) {
            setSelectedCustomer(newCust);
            setCustomerName('');
            setCustomerPhone('');
          }
        }}
        onSelectExisting={(match) => {
          setSelectedCustomer(match);
          setCustomerName('');
          setCustomerPhone('');
        }}
      />
    </div>
  );
};

export default PosPage;
