import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Printer,
  Search,
  Plus,
  Trash2,
  Sparkles,
  Info,
  Package,
  AlertCircle,
  ScanBarcode,
} from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Card, { CardHeader, CardTitle, CardContent } from '../components/common/Card';
import Badge from '../components/common/Badge';
import EmptyState from '../components/common/EmptyState';
import BarcodeSvg from '../components/barcode/BarcodeSvg';
import QrCodeSvg from '../components/barcode/QrCodeSvg';
import { useToast } from '../context/ToastContext';
import { useInventory } from '../context/InventoryContext';
import productService from '../services/productService';
import {
  LABEL_SIZE_PRESETS,
  LABEL_SIZE_OPTIONS,
  buildSafeQrPayload,
} from '../utils/barcodeLabels';

/**
 * Dedicated Barcode & QR Label Printing Page (`/labels`).
 * Supports single-label, multi-copy, and bulk A4 sticker sheet / thermal roll layouts
 * using pure vector SVG barcodes and exact millimeter dimensions.
 */
export const LabelsPage = () => {
  const { addToast } = useToast();
  const { settings, formatCurrency } = useInventory();
  const [searchParams] = useSearchParams();

  const [labelSize, setLabelSize] = useState(
    settings?.barcodeSettings?.defaultLabelSize || 'A4_24'
  );
  const [showSku, setShowSku] = useState(
    settings?.barcodeSettings?.showSkuOnLabels !== undefined
      ? Boolean(settings.barcodeSettings.showSkuOnLabels)
      : true
  );
  const [showPrice, setShowPrice] = useState(
    settings?.barcodeSettings?.showPriceOnLabels !== undefined
      ? Boolean(settings.barcodeSettings.showPriceOnLabels)
      : true
  );
  const [showQr, setShowQr] = useState(Boolean(settings?.barcodeSettings?.showQrOnLabels));
  const [showShopName, setShowShopName] = useState(true);
  const [skipSlots, setSkipSlots] = useState('0');
  const [showGuides, setShowGuides] = useState(true);

  const [searchInput, setSearchInput] = useState('');
  const [catalog, setCatalog] = useState([]);
  const [isLoadingCatalog, setIsLoadingCatalog] = useState(false);
  const [queue, setQueue] = useState([]); // [{ product, copies }]
  const [generatingId, setGeneratingId] = useState(null);

  const preset = LABEL_SIZE_PRESETS[labelSize] || LABEL_SIZE_PRESETS.A4_24;
  const shopName = settings?.shopName || 'Stockroom Boutique';

  // Apply saved barcode label settings when they load
  useEffect(() => {
    const bc = settings?.barcodeSettings;
    if (!bc) return;
    if (bc.defaultLabelSize && LABEL_SIZE_PRESETS[bc.defaultLabelSize]) {
      setLabelSize(bc.defaultLabelSize);
    }
    if (bc.showSkuOnLabels !== undefined) setShowSku(Boolean(bc.showSkuOnLabels));
    if (bc.showPriceOnLabels !== undefined) setShowPrice(Boolean(bc.showPriceOnLabels));
    if (bc.showQrOnLabels !== undefined) setShowQr(Boolean(bc.showQrOnLabels));
  }, [settings?.barcodeSettings]);

  // Load initial active catalog & pre-select any ?productId= / ?productIds= from Products / Drawer
  const loadProducts = useCallback(
    async (query = '') => {
      try {
        setIsLoadingCatalog(true);
        const res = await productService.getProducts({
          search: query.trim() || undefined,
          sort: 'name_asc',
          page: 1,
          limit: 50,
        });
        setCatalog(Array.isArray(res?.data) ? res.data : []);
      } catch (err) {
        addToast({
          type: 'error',
          title: 'Failed to Load Products',
          message: err.response?.data?.message || 'Could not load catalog for labels.',
        });
      } finally {
        setIsLoadingCatalog(false);
      }
    },
    [addToast]
  );

  useEffect(() => {
    const timer = setTimeout(() => loadProducts(searchInput), 200);
    return () => clearTimeout(timer);
  }, [searchInput, loadProducts]);

  useEffect(() => {
    const singleId = searchParams.get('productId');
    const multiRaw = searchParams.get('productIds');
    const ids = Array.from(
      new Set([
        ...(singleId ? [singleId.trim()] : []),
        ...(multiRaw ? multiRaw.split(',').map((s) => s.trim()).filter(Boolean) : []),
      ])
    );
    if (ids.length === 0) return;

    let cancelled = false;
    Promise.all(ids.map((id) => productService.getProductById(id).catch(() => null))).then(
      (results) => {
        if (cancelled) return;
        const found = results
          .map((r) => r?.data)
          .filter((p) => p && !p.isArchived);
        if (found.length > 0) {
          setQueue(found.map((product) => ({ product, copies: 1 })));
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [searchParams]);

  const handleAddProduct = (product) => {
    if (!product || product.isArchived) return;
    setQueue((prev) => {
      if (prev.some((entry) => entry.product.id === product.id)) {
        return prev.map((entry) =>
          entry.product.id === product.id
            ? { ...entry, copies: Math.min(200, entry.copies + 1) }
            : entry
        );
      }
      return [...prev, { product, copies: 1 }];
    });
  };

  const handleCopiesChange = (productId, rawVal) => {
    const parsed = parseInt(rawVal, 10);
    const copies = Number.isFinite(parsed) ? Math.max(1, Math.min(200, parsed)) : 1;
    setQueue((prev) =>
      prev.map((entry) => (entry.product.id === productId ? { ...entry, copies } : entry))
    );
  };

  const handleMatchStockQty = () => {
    setQueue((prev) =>
      prev.map((entry) => ({
        ...entry,
        copies: Math.max(1, Math.min(200, Number(entry.product.quantity || 1))),
      }))
    );
  };

  const handleRemove = (productId) => {
    setQueue((prev) => prev.filter((entry) => entry.product.id !== productId));
  };

  const handleGenerateInline = async (product) => {
    if (!product?.id || generatingId) return;
    try {
      setGeneratingId(product.id);
      const format = settings?.barcodeSettings?.defaultFormat || 'EAN13';
      const res = await productService.generateBarcode(product.id, { format });
      const updated = res?.data;
      if (updated) {
        setQueue((prev) =>
          prev.map((entry) =>
            entry.product.id === updated.id ? { ...entry, product: updated } : entry
          )
        );
        setCatalog((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      }
      addToast({
        type: 'success',
        title: 'Barcode Generated',
        message: res?.message || `Assigned barcode to "${product.name}".`,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Generation Failed',
        message: err.response?.data?.message || 'Could not generate barcode.',
      });
    } finally {
      setGeneratingId(null);
    }
  };

  // Expand queue into concrete label slots (with optional leading skip slots for A4 sheets)
  const parsedSkip = Math.max(
    0,
    Math.min(preset.perSheet - 1, parseInt(skipSlots, 10) || 0)
  );
  const effectiveSkip = preset.kind === 'sheet' ? parsedSkip : 0;

  const flatSlots = useMemo(() => {
    const items = [];
    for (let s = 0; s < effectiveSkip; s += 1) {
      items.push({ empty: true, key: `skip-${s}` });
    }
    queue.forEach(({ product, copies }) => {
      for (let c = 0; c < copies; c += 1) {
        items.push({ empty: false, product, key: `${product.id}-${c}` });
      }
    });
    return items;
  }, [queue, effectiveSkip]);

  const sheets = useMemo(() => {
    if (flatSlots.length === 0) return [];
    const chunks = [];
    for (let i = 0; i < flatSlots.length; i += preset.perSheet) {
      chunks.push(flatSlots.slice(i, i + preset.perSheet));
    }
    return chunks;
  }, [flatSlots, preset.perSheet]);

  const missingBarcodeCount = queue.filter((q) => !q.product.barcode).length;
  const totalLabels = queue.reduce((sum, q) => sum + q.copies, 0);

  // Inject exact @page size dynamically when printing label sheets
  const handlePrint = () => {
    if (totalLabels === 0) return;

    const styleEl = document.createElement('style');
    styleEl.id = 'stockroom-label-page-style';
    styleEl.media = 'print';
    styleEl.textContent = `@page { size: ${preset.pageWidthMm}mm ${preset.pageHeightMm}mm; margin: 0; }`;
    document.head.appendChild(styleEl);
    document.body.dataset.printMode = 'labels';

    const cleanup = () => {
      delete document.body.dataset.printMode;
      const existing = document.getElementById('stockroom-label-page-style');
      if (existing) existing.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
    // Safety cleanup fallback in browsers that delay afterprint
    setTimeout(cleanup, 1500);
  };

  return (
    <div className="space-y-5 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface flex items-center gap-2">
            <ScanBarcode className="w-6 h-6 text-primary-container" />
            <span>Barcode & QR Labels</span>
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Print vector-sharp A4 sticker sheets or thermal rolls for in-store product tagging.
          </p>
        </div>

        <Button
          variant="primary"
          iconLeft={Printer}
          disabled={totalLabels === 0 || missingBarcodeCount > 0}
          onClick={handlePrint}
        >
          Print {totalLabels} {totalLabels === 1 ? 'Label' : 'Labels'}
        </Button>
      </div>

      {/* Scaling & GS1 Notice */}
      <div className="p-3 rounded-lg bg-[#eef4f0] border border-primary-container/20 flex items-start gap-2.5 text-label-sm text-on-surface-variant">
        <Info className="w-4 h-4 text-primary-container shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p>
            <strong className="text-on-surface">Print Scaling Tip:</strong> In your browser print dialog, set{' '}
            <strong>Scale → 100% (Actual Size)</strong>, <strong>Margins → None</strong>, and disable{' '}
            <strong>Headers &amp; Footers</strong> so physical millimeter alignment matches your sticker sheet.
          </p>
          <p className="text-muted">
            Internally generated 200-series EAN-13 codes are for in-store identification only — not globally assigned GS1 manufacturer barcodes.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Left Controls Panel */}
        <div className="xl:col-span-4 space-y-4">
          {/* Template & Display Options */}
          <Card>
            <CardHeader>
              <CardTitle>Label Layout</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3.5">
              <Select
                label="Sheet / Roll Size"
                value={labelSize}
                onChange={(e) => {
                  setLabelSize(e.target.value);
                  setSkipSlots('0');
                }}
                options={LABEL_SIZE_OPTIONS}
                helperText={preset.compatibilityNote}
              />

              {preset.key === 'A4_40' && (
                <div className="p-2.5 rounded bg-[#fdf4e7] border border-[#f9e2b8] text-[11px] text-[#8a5200]">
                  Edge-to-edge layout (0 mm outer margin). Standard office printers with non-zero
                  hardware margins may clip labels along the outer border; test on plain paper first.
                </div>
              )}

              {preset.kind === 'sheet' && (
                <Input
                  label={`Skip First N Slots (0–${preset.perSheet - 1})`}
                  type="number"
                  min="0"
                  max={String(preset.perSheet - 1)}
                  value={skipSlots}
                  onChange={(e) => setSkipSlots(e.target.value)}
                  helperText="Reuse partially used A4 sticker sheets without wasting labels"
                  className="tabular-nums"
                />
              )}

              <div className="grid grid-cols-2 gap-2 text-body-sm">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showPrice}
                    onChange={(e) => setShowPrice(e.target.checked)}
                    className="accent-[#24583e]"
                  />
                  <span>Price</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showSku}
                    onChange={(e) => setShowSku(e.target.checked)}
                    disabled={preset.compact}
                    className="accent-[#24583e]"
                  />
                  <span className={preset.compact ? 'text-muted' : ''}>SKU</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showShopName}
                    onChange={(e) => setShowShopName(e.target.checked)}
                    disabled={preset.compact}
                    className="accent-[#24583e]"
                  />
                  <span className={preset.compact ? 'text-muted' : ''}>Shop Name</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={showQr}
                    onChange={(e) => setShowQr(e.target.checked)}
                    className="accent-[#24583e]"
                  />
                  <span>QR Code</span>
                </label>
              </div>

              <label className="flex items-center gap-2 text-label-sm text-muted cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={showGuides}
                  onChange={(e) => setShowGuides(e.target.checked)}
                  className="accent-[#24583e]"
                />
                <span>Show dashed cut guides on screen preview (hidden when printing)</span>
              </label>
            </CardContent>
          </Card>

          {/* Product Picker */}
          <Card>
            <CardHeader>
              <CardTitle>Add Products</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input
                placeholder="Search name, SKU, or barcode…"
                iconLeft={Search}
                size="sm"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />

              <div className="max-h-60 overflow-y-auto divide-y divide-border-default border border-border-default rounded">
                {isLoadingCatalog ? (
                  <p className="p-3 text-label-sm text-muted">Loading products…</p>
                ) : catalog.length === 0 ? (
                  <p className="p-3 text-label-sm text-muted">No matching active products.</p>
                ) : (
                  catalog.map((p) => {
                    const inQueue = queue.some((q) => q.product.id === p.id);
                    return (
                      <div
                        key={p.id}
                        className="px-2.5 py-2 flex items-center justify-between gap-2 text-body-sm hover:bg-surface-canvas"
                      >
                        <div className="min-w-0">
                          <p className="font-medium text-on-surface truncate">{p.name}</p>
                          <p className="text-[11px] font-mono text-muted truncate">
                            {p.barcode || 'No barcode'} {p.sku ? `· ${p.sku}` : ''}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant={inQueue ? 'outline' : 'ghost'}
                          iconLeft={Plus}
                          onClick={() => handleAddProduct(p)}
                          className="shrink-0"
                        >
                          {inQueue ? 'More' : 'Add'}
                        </Button>
                      </div>
                    );
                  })
                )}
              </div>
            </CardContent>
          </Card>

          {/* Print Queue */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2 w-full">
                <CardTitle>Label Queue ({totalLabels})</CardTitle>
                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={handleMatchStockQty}
                    className="text-label-sm text-primary-container hover:underline cursor-pointer"
                  >
                    Match stock qty
                  </button>
                )}
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {missingBarcodeCount > 0 && (
                <div className="p-2.5 rounded bg-[#fdf4e7] border border-[#f9e2b8] flex items-start gap-2 text-label-sm text-[#8a5200]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    {missingBarcodeCount} queued {missingBarcodeCount === 1 ? 'item lacks' : 'items lack'} a barcode. Generate one below before printing.
                  </span>
                </div>
              )}

              {queue.length === 0 ? (
                <p className="text-label-sm text-muted italic">
                  Add products above or click Labels from the Products catalog.
                </p>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {queue.map(({ product, copies }) => (
                    <div
                      key={product.id}
                      className="p-2 rounded border border-border-default bg-surface-canvas flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-body-sm font-medium text-on-surface truncate">
                          {product.name}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemove(product.id)}
                          aria-label={`Remove ${product.name}`}
                          className="text-muted hover:text-error cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        {product.barcode ? (
                          <Badge variant="neutral" size="sm" className="font-mono">
                            {product.barcode}
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            iconLeft={Sparkles}
                            isLoading={generatingId === product.id}
                            disabled={Boolean(generatingId)}
                            onClick={() => handleGenerateInline(product)}
                          >
                            Generate Barcode
                          </Button>
                        )}

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="text-[11px] text-muted">Copies</span>
                          <input
                            type="number"
                            min="1"
                            max="200"
                            value={copies}
                            onChange={(e) => handleCopiesChange(product.id, e.target.value)}
                            className="w-14 px-2 py-1 text-right text-body-sm tabular-nums rounded border border-border-default bg-white"
                            aria-label={`Label copies for ${product.name}`}
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Right Live Exact-Dimension Print Preview */}
        <div className="xl:col-span-8">
          <Card className="p-4 overflow-x-auto bg-surface-container">
            <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
              <span className="text-body-sm font-semibold text-on-surface">
                Live Preview — {preset.shortLabel}
              </span>
              <span className="text-label-sm text-muted tabular-nums">
                {sheets.length} {preset.kind === 'sheet' ? (sheets.length === 1 ? 'sheet' : 'sheets') : (sheets.length === 1 ? 'label' : 'labels')}
              </span>
            </div>

            {sheets.length === 0 ? (
              <EmptyState
                icon={Package}
                title="No labels queued yet"
                description="Select one or more products to preview your printable sticker sheet."
              />
            ) : (
              <div className="overflow-x-auto pb-2">
              <div id="printable-labels" className="space-y-4">
                {sheets.map((slots, sheetIdx) => (
                  <div
                    key={sheetIdx}
                    className="label-sheet-page bg-white mx-auto shadow-sm border border-border-default box-border"
                    style={{
                      width: `${preset.pageWidthMm}mm`,
                      height: `${preset.pageHeightMm}mm`,
                      paddingTop: `${preset.marginTopMm}mm`,
                      paddingBottom: `${preset.marginBottomMm ?? 0}mm`,
                      paddingLeft: `${preset.marginLeftMm}mm`,
                      paddingRight: `${preset.marginRightMm ?? 0}mm`,
                      display: 'grid',
                      gridTemplateColumns: `repeat(${preset.cols}, ${preset.labelWidthMm}mm)`,
                      gridAutoRows: `${preset.labelHeightMm}mm`,
                      columnGap: `${preset.colGapMm}mm`,
                      rowGap: `${preset.rowGapMm}mm`,
                      overflow: 'hidden',
                    }}
                  >
                    {slots.map((slot) => {
                      if (slot.empty) {
                        return (
                          <div
                            key={slot.key}
                            className={`label-cell-border box-border ${showGuides ? 'border border-dashed border-gray-200' : ''}`}
                          />
                        );
                      }
                      const p = slot.product;
                      return (
                        <div
                          key={slot.key}
                          className={`label-cell-border box-border flex flex-col justify-between overflow-hidden bg-white text-black ${
                            preset.compact ? 'px-1 py-0.5' : 'px-2 py-1.5'
                          } ${showGuides ? 'border border-dashed border-gray-300' : ''}`}
                        >
                          <div className="flex items-start justify-between gap-1 leading-tight">
                            <div className="min-w-0 flex-1">
                              {!preset.compact && showShopName && (
                                <div className="text-[7px] uppercase tracking-wider text-gray-600 truncate">
                                  {shopName}
                                </div>
                              )}
                              <div
                                className={`font-semibold text-black truncate ${
                                  preset.compact ? 'text-[8px]' : 'text-[9.5px]'
                                }`}
                              >
                                {p.name}
                              </div>
                              {!preset.compact && showSku && p.sku && (
                                <div className="text-[7.5px] font-mono text-gray-700 truncate">
                                  SKU: {p.sku}
                                </div>
                              )}
                            </div>

                            {showPrice && (
                              <div
                                className={`font-bold text-black tabular-nums whitespace-nowrap shrink-0 ${
                                  preset.compact ? 'text-[8.5px]' : 'text-[10.5px]'
                                }`}
                              >
                                {formatCurrency(p.sellingPrice)}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center justify-center gap-1 mt-auto min-h-0">
                            <div className="flex-1 min-w-0 flex justify-center">
                              {p.barcode ? (
                                <BarcodeSvg
                                  value={p.barcode}
                                  format={p.barcodeFormat || 'CODE128'}
                                  height={preset.barcodeHeightPx}
                                  width={preset.compact ? 1.0 : 1.3}
                                  fontSize={preset.barcodeFontSize}
                                  margin={2}
                                />
                              ) : (
                                <span className="text-[8px] text-gray-400">No barcode</span>
                              )}
                            </div>
                            {showQr && (p.barcode || p.sku) && (
                              <QrCodeSvg
                                value={buildSafeQrPayload(p)}
                                size={preset.qrSizePx}
                                className="p-0 shrink-0"
                              />
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};

export default LabelsPage;
