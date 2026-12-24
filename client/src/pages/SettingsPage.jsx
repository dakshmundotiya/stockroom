import React, { useState, useEffect, useCallback } from 'react';
import { Store, Sliders, Shield, Save, AlertCircle, RotateCw } from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Card, { CardHeader, CardTitle, CardContent, CardFooter } from '../components/common/Card';
import { CardSkeleton } from '../components/common/Skeleton';
import { useToast } from '../context/ToastContext';
import { useAuth } from '../context/AuthContext';
import { useInventory } from '../context/InventoryContext';
import settingsService from '../services/settingsService';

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

    try {
      setIsSavingStore(true);
      const res = await settingsService.updateSettings({
        shopName: shopName.trim(),
        storeAddress: storeAddress.trim(),
        currency,
        defaultLowStockThreshold: thresholdNum,
        defaultProductView,
      });
      if (res?.data) {
        setGlobalSettings(res.data);
      }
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
