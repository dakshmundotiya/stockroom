import React, { useState, useEffect, useCallback } from 'react';
import { Store, Sliders, Shield, Save, AlertCircle, RotateCw, FileText, ScanBarcode, Bell, AlertTriangle } from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Modal from '../components/common/Modal';
import Card, { CardHeader, CardTitle, CardContent, CardFooter } from '../components/common/Card';
import { CardSkeleton } from '../components/common/Skeleton';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import settingsService from '../services/settingsService';
import { INDIAN_STATE_OPTIONS, GSTIN_RE } from '../utils/indianStates';
import { BARCODE_FORMAT_OPTIONS, LABEL_SIZE_OPTIONS } from '../utils/barcodeLabels';
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  validateNotificationSettingsForm,
  getDisabledNotificationCategories,
} from '../utils/notifications';

export const SettingsPage = () => {
  const { addToast } = useToast();
  const { user, checkAuth } = useAuth();
  const { setSettings: setGlobalSettings } = useInventory();

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // Store settings form
  const [shopName, setShopName] = useState('');
  const [storeAddress, setStoreAddress] = useState('');
  const [currency, setCurrency] = useState('INR');
  const [defaultThreshold, setDefaultThreshold] = useState('5');
  const [defaultProductView, setDefaultProductView] = useState('table');
  const [gstEnabled, setGstEnabled] = useState(false);
  const [registrationType, setRegistrationType] = useState('NONE');
  const [legalBusinessName, setLegalBusinessName] = useState('');
  const [businessGstin, setBusinessGstin] = useState('');
  const [businessStateCode, setBusinessStateCode] = useState('');
  const [defaultPricingMode, setDefaultPricingMode] = useState('INCLUSIVE');
  const [defaultTaxRate, setDefaultTaxRate] = useState('');
  const [barcodeFormat, setBarcodeFormat] = useState('EAN13');
  const [defaultLabelSize, setDefaultLabelSize] = useState('A4_24');
  const [showQrOnLabels, setShowQrOnLabels] = useState(false);
  const [showSkuOnLabels, setShowSkuOnLabels] = useState(true);
  const [showPriceOnLabels, setShowPriceOnLabels] = useState(true);
  const [lowStockEnabled, setLowStockEnabled] = useState(DEFAULT_NOTIFICATION_SETTINGS.lowStockEnabled);
  const [outOfStockEnabled, setOutOfStockEnabled] = useState(DEFAULT_NOTIFICATION_SETTINGS.outOfStockEnabled);
  const [restockEnabled, setRestockEnabled] = useState(DEFAULT_NOTIFICATION_SETTINGS.restockEnabled);
  const [retentionDays, setRetentionDays] = useState(String(DEFAULT_NOTIFICATION_SETTINGS.retentionDays));
  const [savedNotificationSettings, setSavedNotificationSettings] = useState(DEFAULT_NOTIFICATION_SETTINGS);
  const [pendingDisabledCategories, setPendingDisabledCategories] = useState([]);
  const [isDisableConfirmOpen, setIsDisableConfirmOpen] = useState(false);
  const [isSavingStore, setIsSavingStore] = useState(false);
  const [storeError, setStoreError] = useState('');

  // Account & security form
  const [username, setUsername] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSavingAccount, setIsSavingAccount] = useState(false);
  const [accountError, setAccountError] = useState('');

  const loadSettings = useCallback(async () => {
    try {
      setIsLoading(true);
      setLoadError('');
      const res = await settingsService.getSettings();
      if (res?.data) {
        setShopName(res.data.shopName || 'Stockroom Boutique');
        setStoreAddress(res.data.storeAddress || '');
        setCurrency(res.data.currency || 'INR');
        setDefaultThreshold(String(res.data.defaultLowStockThreshold ?? 5));
        setDefaultProductView(res.data.defaultProductView || 'table');
        const tax = res.data.taxSettings || {};
        setGstEnabled(Boolean(tax.gstEnabled));
        setRegistrationType(tax.registrationType || 'NONE');
        setLegalBusinessName(tax.legalBusinessName || '');
        setBusinessGstin(tax.gstin || '');
        setBusinessStateCode(tax.businessStateCode || '');
        setDefaultPricingMode(tax.defaultPricingMode || 'INCLUSIVE');
        setDefaultTaxRate(
          tax.defaultTaxRate !== null && tax.defaultTaxRate !== undefined ? String(tax.defaultTaxRate) : ''
        );
        const bc = res.data.barcodeSettings || {};
        setBarcodeFormat(bc.defaultFormat || 'EAN13');
        setDefaultLabelSize(bc.defaultLabelSize || 'A4_24');
        setShowQrOnLabels(Boolean(bc.showQrOnLabels));
        setShowSkuOnLabels(bc.showSkuOnLabels !== undefined ? Boolean(bc.showSkuOnLabels) : true);
        setShowPriceOnLabels(bc.showPriceOnLabels !== undefined ? Boolean(bc.showPriceOnLabels) : true);
        const notif = res.data.notificationSettings || DEFAULT_NOTIFICATION_SETTINGS;
        const normalizedNotif = {
          lowStockEnabled: notif.lowStockEnabled !== undefined ? Boolean(notif.lowStockEnabled) : true,
          outOfStockEnabled: notif.outOfStockEnabled !== undefined ? Boolean(notif.outOfStockEnabled) : true,
          restockEnabled: notif.restockEnabled !== undefined ? Boolean(notif.restockEnabled) : true,
          retentionDays: Number.isInteger(Number(notif.retentionDays)) ? Number(notif.retentionDays) : 90,
        };
        setLowStockEnabled(normalizedNotif.lowStockEnabled);
        setOutOfStockEnabled(normalizedNotif.outOfStockEnabled);
        setRestockEnabled(normalizedNotif.restockEnabled);
        setRetentionDays(String(normalizedNotif.retentionDays));
        setSavedNotificationSettings(normalizedNotif);
        setGlobalSettings(res.data);
      }
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Failed to load store settings.');
    } finally {
      setIsLoading(false);
    }
  }, [setGlobalSettings]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    if (user?.username) {
      setUsername(user.username);
    }
  }, [user?.username]);

  const persistStoreSettings = async (notifPayload, thresholdNum, cleanGstin, parsedDefaultTax) => {
    try {
      setIsSavingStore(true);
      const res = await settingsService.updateSettings({
        shopName: shopName.trim(),
        storeAddress: storeAddress.trim(),
        currency,
        defaultLowStockThreshold: thresholdNum,
        defaultProductView,
        taxSettings: {
          gstEnabled,
          registrationType,
          legalBusinessName: legalBusinessName.trim(),
          gstin: cleanGstin,
          businessStateCode,
          defaultPricingMode,
          defaultTaxRate: parsedDefaultTax,
        },
        barcodeSettings: {
          defaultFormat: barcodeFormat,
          defaultLabelSize,
          showQrOnLabels,
          showSkuOnLabels,
          showPriceOnLabels,
        },
        notificationSettings: notifPayload,
      });
      if (res?.data) {
        setGlobalSettings(res.data);
        const savedNotif = res.data.notificationSettings || notifPayload;
        setSavedNotificationSettings({
          lowStockEnabled: Boolean(savedNotif.lowStockEnabled),
          outOfStockEnabled: Boolean(savedNotif.outOfStockEnabled),
          restockEnabled: Boolean(savedNotif.restockEnabled),
          retentionDays: Number(savedNotif.retentionDays ?? notifPayload.retentionDays),
        });
      }
      setIsDisableConfirmOpen(false);
      setPendingDisabledCategories([]);
      addToast({
        type: 'success',
        title: 'Settings Saved',
        message: res?.message || 'Store preferences saved to database.',
      });
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save store settings.';
      setStoreError(msg);
      addToast({
        type: 'error',
        title: 'Save Failed',
        message: msg,
      });
    } finally {
      setIsSavingStore(false);
    }
  };

  const handleSaveStore = async (e) => {
    e.preventDefault();
    if (isSavingStore) return;
    setStoreError('');

    const thresholdNum = Number(defaultThreshold);
    if (!shopName.trim() || shopName.trim().length < 2) {
      setStoreError('Shop name must be at least 2 characters.');
      return;
    }
    if (!Number.isInteger(thresholdNum) || thresholdNum < 1 || thresholdNum > 1000) {
      setStoreError('Default low-stock threshold must be a whole number between 1 and 1000.');
      return;
    }

    const cleanGstin = businessGstin.trim().toUpperCase();
    if (cleanGstin && !GSTIN_RE.test(cleanGstin)) {
      setStoreError('Invalid GSTIN format. Expected a 15-character Indian GSTIN (e.g., 27ABCDE1234F1Z5).');
      return;
    }
    if (cleanGstin && businessStateCode && cleanGstin.slice(0, 2) !== businessStateCode) {
      setStoreError(`Business state code (${businessStateCode}) must match GSTIN prefix (${cleanGstin.slice(0, 2)}).`);
      return;
    }
    if (gstEnabled) {
      if (registrationType === 'NONE') {
        setStoreError('Select a GST registration type (Regular or Composition) before enabling GST.');
        return;
      }
      if (!cleanGstin) {
        setStoreError('Enter a valid 15-character GSTIN before enabling GST.');
        return;
      }
      if (!businessStateCode) {
        setStoreError('Select your business state before enabling GST.');
        return;
      }
    }

    const parsedDefaultTax = defaultTaxRate.trim() === '' ? null : Number(defaultTaxRate);
    if (parsedDefaultTax !== null && (!Number.isFinite(parsedDefaultTax) || parsedDefaultTax < 0 || parsedDefaultTax > 28)) {
      setStoreError('Default GST rate must be between 0 and 28.');
      return;
    }

    const notifCheck = validateNotificationSettingsForm({
      lowStockEnabled,
      outOfStockEnabled,
      restockEnabled,
      retentionDays,
    });
    if (!notifCheck.valid) {
      setStoreError(notifCheck.error);
      return;
    }

    const disabling = getDisabledNotificationCategories(savedNotificationSettings, notifCheck.payload);
    if (disabling.length > 0) {
      setPendingDisabledCategories(disabling);
      setIsDisableConfirmOpen(true);
      return;
    }

    await persistStoreSettings(notifCheck.payload, thresholdNum, cleanGstin, parsedDefaultTax);
  };

  const handleConfirmDisableAndSave = async () => {
    const thresholdNum = Number(defaultThreshold);
    const cleanGstin = businessGstin.trim().toUpperCase();
    const parsedDefaultTax = defaultTaxRate.trim() === '' ? null : Number(defaultTaxRate);
    const notifCheck = validateNotificationSettingsForm({
      lowStockEnabled,
      outOfStockEnabled,
      restockEnabled,
      retentionDays,
    });
    if (!notifCheck.valid) {
      setIsDisableConfirmOpen(false);
      setStoreError(notifCheck.error);
      return;
    }
    await persistStoreSettings(notifCheck.payload, thresholdNum, cleanGstin, parsedDefaultTax);
  };

  const handleSaveAccount = async (e) => {
    e.preventDefault();
    if (isSavingAccount) return;
    setAccountError('');

    if (!username.trim() || username.trim().length < 2) {
      setAccountError('Owner name must be at least 2 characters.');
      return;
    }

    const wantsPassword = Boolean(currentPassword || newPassword || confirmPassword);
    if (wantsPassword) {
      if (!currentPassword) {
        setAccountError('Please enter your current password.');
        return;
      }
      if (newPassword.length < 8) {
        setAccountError('New password must be at least 8 characters long.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setAccountError('New password and confirmation do not match.');
        return;
      }
    }

    try {
      setIsSavingAccount(true);
      const payload = { username: username.trim() };
      if (wantsPassword) {
        payload.currentPassword = currentPassword;
        payload.newPassword = newPassword;
        payload.confirmPassword = confirmPassword;
      }
      const res = await settingsService.updateAccount(payload);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await checkAuth();
      addToast({
        type: 'success',
        title: 'Account Updated',
        message: res?.message || 'Account settings updated successfully.',
      });
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to update account settings.';
      setAccountError(msg);
      addToast({
        type: 'error',
        title: 'Update Failed',
        message: msg,
      });
    } finally {
      setIsSavingAccount(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
            Settings
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Manage your shop profile, inventory defaults, and owner account security.
          </p>
        </div>

        <Button
          variant="outline"
          size="sm"
          iconLeft={RotateCw}
          onClick={loadSettings}
          disabled={isLoading}
        >
          Reload
        </Button>
      </div>

      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-lg bg-error-container/40 border border-error/20 flex items-center justify-between gap-3 text-error"
        >
          <div className="flex items-center gap-2 text-body-sm">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{loadError}</span>
          </div>
          <Button variant="outline" size="sm" onClick={loadSettings}>Retry</Button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-4">
          <CardSkeleton />
          <CardSkeleton />
          <CardSkeleton />
        </div>
      ) : (
        <>
          {/* Store Profile & Inventory Defaults Form */}
          <form onSubmit={handleSaveStore} className="space-y-6">
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Store className="w-4 h-4 text-primary-container" />
                  <CardTitle>Shop Profile</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {storeError && (
                  <div
                    role="alert"
                    className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{storeError}</span>
                  </div>
                )}

                <Input
                  label="Store Name"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  disabled={isSavingStore}
                  maxLength={100}
                  helperText="Persisted store identity used across Stockroom"
                  required
                />
                <Input
                  label="Store Address / Location (Optional)"
                  value={storeAddress}
                  onChange={(e) => setStoreAddress(e.target.value)}
                  disabled={isSavingStore}
                  maxLength={300}
                  placeholder="Physical store address"
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Sliders className="w-4 h-4 text-primary-container" />
                  <CardTitle>Inventory Preferences</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Select
                    label="Currency"
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
                    disabled={isSavingStore}
                    helperText="Display symbol & formatting only (no exchange-rate conversion)"
                    options={[
                      { value: 'INR', label: '₹ — Indian Rupee (INR)' },
                      { value: 'USD', label: '$ — US Dollar (USD)' },
                    ]}
                  />

                  <Input
                    label="Default Low-Stock Threshold"
                    type="number"
                    min="1"
                    max="1000"
                    step="1"
                    value={defaultThreshold}
                    onChange={(e) => setDefaultThreshold(e.target.value)}
                    disabled={isSavingStore}
                    helperText="Default alert threshold for newly added products"
                    className="tabular-nums"
                    required
                  />
                </div>

                <Select
                  label="Default Product View Layout"
                  value={defaultProductView}
                  onChange={(e) => setDefaultProductView(e.target.value)}
                  disabled={isSavingStore}
                  options={[
                    { value: 'table', label: 'Data Table View (Compact rows)' },
                    { value: 'grid', label: 'Visual Grid View (Photo cards)' },
                  ]}
                />
              </CardContent>
            </Card>

            {/* GST & Business Tax Settings (Opt-in; strictly disabled by default) */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-primary-container" />
                  <CardTitle>GST & Tax Settings</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <label className="flex items-start gap-2.5 p-3 rounded-lg bg-surface-canvas border border-border-default cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={gstEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setGstEnabled(checked);
                      if (checked && registrationType === 'NONE') setRegistrationType('REGULAR');
                    }}
                    disabled={isSavingStore}
                    className="mt-0.5 accent-[#24583e]"
                  />
                  <div className="text-body-sm">
                    <span className="font-semibold text-on-surface block">Enable GST invoicing & tax calculation</span>
                    <span className="text-label-sm text-muted">
                      Off by default. Enable only if your business is GST-registered. Does not alter historical sales.
                    </span>
                  </div>
                </label>

                {gstEnabled && currency !== 'INR' && (
                  <div className="p-2.5 rounded bg-[#fdf4e7] border border-[#f9e2b8] text-label-sm text-[#8a5200]">
                    Indian GST (GSTIN, CGST/SGST/IGST) is designed for INR domestic supplies. Your store currency is currently {currency}.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Select
                    label="Registration Type"
                    value={registrationType}
                    onChange={(e) => setRegistrationType(e.target.value)}
                    disabled={isSavingStore}
                    options={[
                      { value: 'NONE', label: 'Not Registered (Non-GST)' },
                      { value: 'REGULAR', label: 'Regular Scheme (Collects GST)' },
                      { value: 'COMPOSITION', label: 'Composition Scheme (No GST collected)' },
                    ]}
                  />

                  <Select
                    label="Default Pricing Mode"
                    value={defaultPricingMode}
                    onChange={(e) => setDefaultPricingMode(e.target.value)}
                    disabled={isSavingStore}
                    helperText="Products can override this individually"
                    options={[
                      { value: 'INCLUSIVE', label: 'Tax-Inclusive (MRP)' },
                      { value: 'EXCLUSIVE', label: 'Tax-Exclusive (Add GST)' },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label={gstEnabled ? 'GSTIN *' : 'GSTIN (Optional)'}
                    placeholder="e.g. 27ABCDE1234F1Z5"
                    value={businessGstin}
                    onChange={(e) => {
                      const val = e.target.value.toUpperCase();
                      setBusinessGstin(val);
                      if (val.length >= 2 && !businessStateCode) {
                        const prefix = val.slice(0, 2);
                        if (INDIAN_STATE_OPTIONS.some((o) => o.value === prefix)) {
                          setBusinessStateCode(prefix);
                        }
                      }
                    }}
                    maxLength={15}
                    disabled={isSavingStore}
                    className="font-mono uppercase placeholder:normal-case"
                  />

                  <Select
                    label={gstEnabled ? 'Business State *' : 'Business State (Optional)'}
                    value={businessStateCode}
                    onChange={(e) => setBusinessStateCode(e.target.value)}
                    disabled={isSavingStore}
                    options={INDIAN_STATE_OPTIONS}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Legal Business Name (Optional)"
                    placeholder={shopName || 'Same as store name'}
                    value={legalBusinessName}
                    onChange={(e) => setLegalBusinessName(e.target.value)}
                    maxLength={150}
                    disabled={isSavingStore}
                    helperText="Printed on Tax Invoices (falls back to Store Name)"
                  />

                  <Input
                    label="Suggested Default GST Rate % (Optional)"
                    type="number"
                    min="0"
                    max="28"
                    step="0.01"
                    placeholder="Leave blank (no auto-assign)"
                    value={defaultTaxRate}
                    onChange={(e) => setDefaultTaxRate(e.target.value)}
                    disabled={isSavingStore}
                    helperText="Never auto-applied to existing products"
                    className="tabular-nums"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Barcode & Label Printing Settings */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <ScanBarcode className="w-4 h-4 text-primary-container" />
                  <CardTitle>Barcode & Label Preferences</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Select
                    label="Default Barcode Format"
                    value={barcodeFormat}
                    onChange={(e) => setBarcodeFormat(e.target.value)}
                    disabled={isSavingStore}
                    options={BARCODE_FORMAT_OPTIONS}
                  />
                  <Select
                    label="Default Label Sheet / Roll"
                    value={defaultLabelSize}
                    onChange={(e) => setDefaultLabelSize(e.target.value)}
                    disabled={isSavingStore}
                    options={LABEL_SIZE_OPTIONS}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <label className="flex items-center gap-2 p-2.5 rounded-lg bg-surface-canvas border border-border-default cursor-pointer text-body-sm">
                    <input
                      type="checkbox"
                      checked={showSkuOnLabels}
                      onChange={(e) => setShowSkuOnLabels(e.target.checked)}
                      disabled={isSavingStore}
                      className="accent-[#24583e]"
                    />
                    <span>Show SKU</span>
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-lg bg-surface-canvas border border-border-default cursor-pointer text-body-sm">
                    <input
                      type="checkbox"
                      checked={showPriceOnLabels}
                      onChange={(e) => setShowPriceOnLabels(e.target.checked)}
                      disabled={isSavingStore}
                      className="accent-[#24583e]"
                    />
                    <span>Show Price</span>
                  </label>
                  <label className="flex items-center gap-2 p-2.5 rounded-lg bg-surface-canvas border border-border-default cursor-pointer text-body-sm">
                    <input
                      type="checkbox"
                      checked={showQrOnLabels}
                      onChange={(e) => setShowQrOnLabels(e.target.checked)}
                      disabled={isSavingStore}
                      className="accent-[#24583e]"
                    />
                    <span>Show QR Code</span>
                  </label>
                </div>

                <p className="text-label-sm text-muted">
                  Internally generated 200-series EAN-13 codes are strictly for in-store identification and are not globally assigned GS1 manufacturer barcodes.
                </p>
              </CardContent>
            </Card>

            {/* Notifications & Alerts Settings */}
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Bell className="w-4 h-4 text-primary-container" />
                  <CardTitle>Notifications & Alert Preferences</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="space-y-2.5">
                  <label className="flex items-start gap-2.5 p-3 rounded-lg bg-surface-canvas border border-border-default cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={lowStockEnabled}
                      onChange={(e) => setLowStockEnabled(e.target.checked)}
                      disabled={isSavingStore}
                      className="mt-0.5 accent-[#24583e]"
                    />
                    <div className="text-body-sm">
                      <span className="font-semibold text-on-surface block">Low-stock notifications</span>
                      <span className="text-label-sm text-muted">
                        Alert when an active product falls to or below its low-stock threshold.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-lg bg-surface-canvas border border-border-default cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={outOfStockEnabled}
                      onChange={(e) => setOutOfStockEnabled(e.target.checked)}
                      disabled={isSavingStore}
                      className="mt-0.5 accent-[#24583e]"
                    />
                    <div className="text-body-sm">
                      <span className="font-semibold text-on-surface block">Out-of-stock notifications</span>
                      <span className="text-label-sm text-muted">
                        Alert when an active product reaches 0 units. Disabling suppresses alerts without falling back to low-stock.
                      </span>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 p-3 rounded-lg bg-surface-canvas border border-border-default cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={restockEnabled}
                      onChange={(e) => setRestockEnabled(e.target.checked)}
                      disabled={isSavingStore}
                      className="mt-0.5 accent-[#24583e]"
                    />
                    <div className="text-body-sm">
                      <span className="font-semibold text-on-surface block">Restocked notifications</span>
                      <span className="text-label-sm text-muted">
                        Create a one-shot notice when a purchase receipt or positive stock adjustment replenishes a product above its threshold.
                      </span>
                    </div>
                  </label>
                </div>

                {getDisabledNotificationCategories(savedNotificationSettings, {
                  lowStockEnabled,
                  outOfStockEnabled,
                  restockEnabled,
                }).length > 0 && (
                  <div className="p-3 rounded-lg bg-[#fdf4e7] border border-[#f9e2b8] flex items-start gap-2 text-label-sm text-[#8a5200]">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Saving will disable{' '}
                      <strong>
                        {getDisabledNotificationCategories(savedNotificationSettings, {
                          lowStockEnabled,
                          outOfStockEnabled,
                          restockEnabled,
                        }).join(', ')}
                      </strong>
                      . Active low-stock or out-of-stock alerts of disabled types will be resolved immediately.
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                  <Input
                    label="Resolved Notification Retention (Days)"
                    type="number"
                    min="7"
                    max="365"
                    step="1"
                    value={retentionDays}
                    onChange={(e) => setRetentionDays(e.target.value)}
                    disabled={isSavingStore}
                    helperText="Whole number between 7 and 365 days. Unresolved active alerts never expire."
                    className="tabular-nums"
                    required
                  />
                </div>

                <p className="text-label-sm text-muted">
                  Re-enabling a notification category applies only to future stock changes and does not retroactively recreate alerts for products that are already low or out of stock.
                </p>
              </CardContent>
              <CardFooter>
                <span className="font-body-sm text-muted">
                  Stored persistently in MongoDB Atlas
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  iconLeft={Save}
                  isLoading={isSavingStore}
                  disabled={isSavingStore}
                >
                  Save Store Settings
                </Button>
              </CardFooter>
            </Card>
          </form>

          {/* Confirm disabling notification categories */}
          <Modal
            isOpen={isDisableConfirmOpen}
            onClose={() => {
              if (!isSavingStore) setIsDisableConfirmOpen(false);
            }}
            title="Disable notification categories?"
            size="sm"
            footer={
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isSavingStore}
                  onClick={() => setIsDisableConfirmOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={isSavingStore}
                  disabled={isSavingStore}
                  onClick={handleConfirmDisableAndSave}
                >
                  Disable & Save
                </Button>
              </>
            }
          >
            <div className="space-y-3 text-body-sm text-on-surface-variant">
              <p>
                You are disabling{' '}
                <strong className="text-on-surface">
                  {pendingDisabledCategories.join(', ')}
                </strong>
                .
              </p>
              <p>
                Existing unresolved alerts of disabled types will be resolved automatically. If you re-enable them later, Stockroom will not retroactively recreate old alerts.
              </p>
            </div>
          </Modal>

          {/* Owner Account & Security Form */}
          <form onSubmit={handleSaveAccount}>
            <Card>
              <CardHeader>
                <div className="flex items-center gap-2">
                  <Shield className="w-4 h-4 text-primary-container" />
                  <CardTitle>Owner Account & Security</CardTitle>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {accountError && (
                  <div
                    role="alert"
                    className="p-3 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{accountError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input
                    label="Owner Display Name"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    disabled={isSavingAccount}
                    required
                  />
                  <Input
                    label="Admin Email"
                    type="email"
                    value={user?.email || ''}
                    disabled
                    helperText="Fixed single-tenant admin login email"
                  />
                </div>

                <div className="pt-3 border-t border-border-default space-y-3">
                  <span className="text-label-sm font-semibold text-on-surface uppercase tracking-wider block">
                    Change Password (Optional)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <Input
                      label="Current Password"
                      type="password"
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      disabled={isSavingAccount}
                      placeholder="Enter current password"
                    />
                    <Input
                      label="New Password"
                      type="password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      disabled={isSavingAccount}
                      placeholder="Min. 8 characters"
                    />
                    <Input
                      label="Confirm New Password"
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      disabled={isSavingAccount}
                      placeholder="Repeat new password"
                    />
                  </div>
                </div>
              </CardContent>
              <CardFooter>
                <span className="font-body-sm text-muted">
                  Current password is verified server-side via bcrypt
                </span>
                <Button
                  type="submit"
                  variant="primary"
                  iconLeft={Save}
                  isLoading={isSavingAccount}
                  disabled={isSavingAccount}
                >
                  Update Account
                </Button>
              </CardFooter>
            </Card>
          </form>
        </>
      )}
    </div>
  );
};

export default SettingsPage;
