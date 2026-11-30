import React, { useState } from 'react';
import { Store, Sliders, Shield, Save } from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Card, { CardHeader, CardTitle, CardContent, CardFooter } from '../components/common/Card';
import { useToast } from '../context/ToastContext';

export const SettingsPage = () => {
  const { addToast } = useToast();
  const [shopName, setShopName] = useState('The Heritage Gift & Décor');
  const [currency, setCurrency] = useState('INR');
  const [defaultThreshold, setDefaultThreshold] = useState('5');

  const handleSave = (e) => {
    e.preventDefault();
    addToast({
      type: 'success',
      title: 'Settings Saved',
      message: 'Store configuration and inventory preferences updated.',
    });
  };

  return (
    <div className="space-y-6 max-w-4xl animate-in fade-in duration-200">
      {/* Header */}
      <div>
        <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
          Settings
        </h1>
        <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
          Manage your retail shop profile, inventory defaults, and account credentials.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        {/* Section 1: Shop Profile */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Store className="w-4 h-4 text-primary-container" />
              <CardTitle>Shop Profile</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <Input
              label="Store Name"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              helperText="Displayed in the header and reports"
              required
            />
            <Input
              label="Store Address / Location"
              defaultValue="Shop #14, Heritage Arcade, MG Road"
              placeholder="Physical store address"
            />
          </CardContent>
        </Card>

        {/* Section 2: Inventory Preferences */}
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
                label="Currency Symbol"
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                options={[
                  { value: 'INR', label: '₹ — Indian Rupee (INR)' },
                  { value: 'USD', label: '$ — US Dollar (USD)' },
                ]}
              />

              <Input
                label="Default Low Stock Threshold"
                type="number"
                value={defaultThreshold}
                onChange={(e) => setDefaultThreshold(e.target.value)}
                helperText="Items with units at or below this are marked low stock"
              />
            </div>

            <Select
              label="Default Product View Layout"
              defaultValue="table"
              options={[
                { value: 'table', label: 'Data Table View (Compact rows)' },
                { value: 'grid', label: 'Visual Grid View (Photo cards)' },
              ]}
            />
          </CardContent>
        </Card>

        {/* Section 3: Owner Account & Security */}
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-primary-container" />
              <CardTitle>Owner Account & Security</CardTitle>
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                label="Owner Name"
                defaultValue="Rajesh Sharma"
              />
              <Input
                label="Admin Email"
                type="email"
                defaultValue="owner@stockroom.com"
                disabled
                helperText="Fixed single-tenant admin identity"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-border-default">
              <Input
                label="New Password"
                type="password"
                placeholder="Leave blank to keep current"
              />
              <Input
                label="Confirm Password"
                type="password"
                placeholder="Confirm new password"
              />
            </div>
          </CardContent>
          <CardFooter>
            <span className="font-body-sm text-muted">
              Last password change: 2 days ago
            </span>
            <Button type="submit" variant="primary" iconLeft={Save}>
              Save Preferences
            </Button>
          </CardFooter>
        </Card>
      </form>
    </div>
  );
};

export default SettingsPage;
