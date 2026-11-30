import React, { useState } from 'react';
import { 
  Package, Search, Plus, Filter, ArrowUpDown, 
  ExternalLink, Sparkles, CheckCircle2, AlertTriangle, AlertCircle
} from 'lucide-react';
import { Button } from './components/common/Button';
import { Input } from './components/common/Input';
import { Select } from './components/common/Select';
import { Badge } from './components/common/Badge';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from './components/common/Card';
import { Modal } from './components/common/Modal';
import { Drawer } from './components/common/Drawer';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './components/common/Table';
import { Skeleton, TableRowSkeleton } from './components/common/Skeleton';
import { EmptyState } from './components/common/EmptyState';
import { ToastProvider, useToast } from './context/ToastContext';

function DesignShowcase() {
  const { addToast } = useToast();
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [searchValue, setSearchValue] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  return (
    <div className="min-h-screen bg-surface p-6 sm:p-10 text-on-surface">
      <div className="max-w-6xl mx-auto space-y-10">
        
        {/* Header Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-6 border-b border-border-default">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-primary-container animate-pulse" />
              <span className="font-label-sm uppercase tracking-wider text-muted font-medium">Phase 2 — UI Foundation</span>
            </div>
            <h1 className="font-headline-xl text-headline-xl text-on-surface font-semibold tracking-tight mt-1">
              Stockroom Design System
            </h1>
            <p className="font-body-md text-on-surface-variant mt-1">
              Google Stitch-inspired tokens, atomic components, and interaction patterns.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button 
              variant="outline" 
              onClick={() => setIsModalOpen(true)}
              iconLeft={ExternalLink}
            >
              Open Modal
            </Button>
            <Button 
              variant="primary" 
              onClick={() => setIsDrawerOpen(true)}
              iconLeft={Plus}
            >
              Open Slide-Over Drawer
            </Button>
          </div>
        </div>

        {/* 1. Color Palette Tokens */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-primary-container" />
            <h2 className="font-headline-sm text-headline-sm font-semibold">1. Color Palette & Surface Tokens</h2>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
            <div className="p-3 bg-[#064028] text-white rounded-lg shadow-xs">
              <span className="block font-label-sm font-mono opacity-80">Primary</span>
              <span className="block font-body-sm font-semibold">#064028</span>
              <span className="block text-label-sm opacity-70 mt-1">Brand Accent</span>
            </div>
            <div className="p-3 bg-[#24583e] text-white rounded-lg shadow-xs">
              <span className="block font-label-sm font-mono opacity-80">Container</span>
              <span className="block font-body-sm font-semibold">#24583E</span>
              <span className="block text-label-sm opacity-70 mt-1">Buttons / Focus</span>
            </div>
            <div className="p-3 bg-[#f9faf5] border border-border-default rounded-lg shadow-xs">
              <span className="block font-label-sm font-mono text-muted">Surface</span>
              <span className="block font-body-sm font-semibold text-on-surface">#F9FAF5</span>
              <span className="block text-label-sm text-muted mt-1">App Canvas</span>
            </div>
            <div className="p-3 bg-white border border-border-default rounded-lg shadow-xs">
              <span className="block font-label-sm font-mono text-muted">Surface Lowest</span>
              <span className="block font-body-sm font-semibold text-on-surface">#FFFFFF</span>
              <span className="block text-label-sm text-muted mt-1">Cards / Tables</span>
            </div>
            <div className="p-3 bg-[#f3f4ef] border border-border-default rounded-lg shadow-xs">
              <span className="block font-label-sm font-mono text-muted">Surface Low</span>
              <span className="block font-body-sm font-semibold text-on-surface">#F3F4EF</span>
              <span className="block text-label-sm text-muted mt-1">Table Headers</span>
            </div>
            <div className="p-3 bg-[#e9e9e7] text-on-surface rounded-lg shadow-xs">
              <span className="block font-label-sm font-mono opacity-80">Hairline Border</span>
              <span className="block font-body-sm font-semibold">#E9E9E7</span>
              <span className="block text-label-sm opacity-70 mt-1">Dividers</span>
            </div>
          </div>
        </section>

        {/* 2. Status Badges & Pills */}
        <section className="space-y-4">
          <h2 className="font-headline-sm text-headline-sm font-semibold">2. Status Badges & Indicators</h2>
          <Card className="p-4 flex flex-wrap items-center gap-4">
            <Badge variant="in-stock" dot>In Stock (42 units)</Badge>
            <Badge variant="low-stock" dot>Low Stock (3 units)</Badge>
            <Badge variant="out-of-stock" dot>Out of Stock (0 units)</Badge>
            <Badge variant="neutral">Showpieces</Badge>
            <Badge variant="primary">Admin</Badge>
            <Badge variant="in-stock" pill={false}>Tag Style</Badge>
          </Card>
        </section>

        {/* 3. Buttons Showcase */}
        <section className="space-y-4">
          <h2 className="font-headline-sm text-headline-sm font-semibold">3. Buttons & Actions</h2>
          <Card className="p-5 space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <Button variant="primary">Primary Action</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="outline">Outline</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="destructive">Destructive</Button>
              <Button variant="primary" isLoading>Loading State</Button>
              <Button variant="primary" disabled>Disabled</Button>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border-default">
              <Button size="sm" variant="primary" iconLeft={Plus}>Add Item (sm)</Button>
              <Button size="md" variant="secondary" iconLeft={Filter}>Filter (md)</Button>
              <Button size="lg" variant="outline" iconRight={ArrowUpDown}>Sort Columns (lg)</Button>
            </div>
          </Card>
        </section>

        {/* 4. Form Inputs & Controls */}
        <section className="space-y-4">
          <h2 className="font-headline-sm text-headline-sm font-semibold">4. Form Inputs & Search Fields</h2>
          <Card className="p-5">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <Input
                label="Product Search"
                placeholder="Search products, aromas, SKUs..."
                iconLeft={Search}
                shortcut="⌘K"
                value={searchValue}
                onChange={(e) => setSearchValue(e.target.value)}
              />
              <Select
                label="Filter by Category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All Categories (8)' },
                  { value: 'showpieces', label: 'Showpieces & Idols' },
                  { value: 'aroma', label: 'Aroma & Diffusers' },
                  { value: 'lamps', label: 'Lamps & Lighting' },
                ]}
              />
              <Input
                label="Selling Price (₹)"
                placeholder="0.00"
                type="number"
                helperText="Inclusive of local retail margin"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4 pt-4 border-t border-border-default">
              <Input
                label="Input with Error"
                placeholder="e.g. SKU-1002"
                error="SKU number must be unique"
                defaultValue="SKU-EXISTING"
              />
              <Input
                label="Disabled Field"
                value="Auto-generated asset ID"
                disabled
              />
            </div>
          </Card>
        </section>

        {/* 5. Data Table Primitives with Tabular Numerals */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-headline-sm text-headline-sm font-semibold">5. Data Table Primitives & Tabular Numbers</h2>
            <span className="font-label-sm text-muted">Row Height: 44px (Standard)</span>
          </div>

          <Table>
            <TableHeader>
              <TableRow density="compact">
                <TableHead>Product Item</TableHead>
                <TableHead>SKU</TableHead>
                <TableHead>Category</TableHead>
                <TableHead align="right">Cost Price</TableHead>
                <TableHead align="right">Selling Price</TableHead>
                <TableHead align="right">Units</TableHead>
                <TableHead>Status</TableHead>
                <TableHead align="right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow clickable>
                <TableCell className="font-medium">Brass Ganesha Idol 8-inch</TableCell>
                <TableCell className="text-muted font-mono text-body-sm">SKU-GAN-08</TableCell>
                <TableCell><Badge variant="neutral">God Idols</Badge></TableCell>
                <TableCell align="right" tabular>₹1,200.00</TableCell>
                <TableCell align="right" tabular className="font-semibold">₹2,450.00</TableCell>
                <TableCell align="right" tabular className="font-semibold">18</TableCell>
                <TableCell><Badge variant="in-stock" dot>In Stock</Badge></TableCell>
                <TableCell align="right">
                  <Button size="sm" variant="ghost">Edit</Button>
                </TableCell>
              </TableRow>

              <TableRow clickable>
                <TableCell className="font-medium">Ceramic Lotus Aroma Diffuser</TableCell>
                <TableCell className="text-muted font-mono text-body-sm">SKU-DIF-02</TableCell>
                <TableCell><Badge variant="neutral">Aroma</Badge></TableCell>
                <TableCell align="right" tabular>₹350.00</TableCell>
                <TableCell align="right" tabular className="font-semibold">₹799.00</TableCell>
                <TableCell align="right" tabular className="font-semibold text-warning">2</TableCell>
                <TableCell><Badge variant="low-stock" dot>Low Stock</Badge></TableCell>
                <TableCell align="right">
                  <Button size="sm" variant="ghost">Edit</Button>
                </TableCell>
              </TableRow>

              <TableRow clickable>
                <TableCell className="font-medium">Handcrafted Antique Lantern</TableCell>
                <TableCell className="text-muted font-mono text-body-sm">SKU-LNT-01</TableCell>
                <TableCell><Badge variant="neutral">Lamps</Badge></TableCell>
                <TableCell align="right" tabular>₹600.00</TableCell>
                <TableCell align="right" tabular className="font-semibold">₹1,299.00</TableCell>
                <TableCell align="right" tabular className="font-semibold text-error">0</TableCell>
                <TableCell><Badge variant="out-of-stock" dot>Out of Stock</Badge></TableCell>
                <TableCell align="right">
                  <Button size="sm" variant="ghost">Edit</Button>
                </TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </section>

        {/* 6. Feedback & Notification Triggers */}
        <section className="space-y-4">
          <h2 className="font-headline-sm text-headline-sm font-semibold">6. Notifications & Feedback Toasts</h2>
          <Card className="p-5 flex flex-wrap items-center gap-3">
            <Button
              variant="outline"
              onClick={() => addToast({
                type: 'success',
                title: 'Stock Updated',
                message: 'Added 10 units to Brass Ganesha Idol successfully.',
              })}
            >
              Show Success Toast
            </Button>

            <Button
              variant="outline"
              onClick={() => addToast({
                type: 'error',
                title: 'Operation Failed',
                message: 'Cannot decrement stock below zero units.',
              })}
            >
              Show Error Toast
            </Button>

            <Button
              variant="outline"
              onClick={() => addToast({
                type: 'warning',
                title: 'Low Stock Alert',
                message: 'Item has dropped below threshold (5 units).',
              })}
            >
              Show Warning Toast
            </Button>
          </Card>
        </section>

        {/* 7. Loading Skeletons & Empty State */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <h3 className="font-headline-sm text-headline-sm font-semibold">7a. Skeleton Placeholders</h3>
            <Card className="p-4 space-y-3">
              <Skeleton variant="text" width="40%" />
              <Skeleton variant="rectangular" height="40px" />
              <div className="flex gap-2">
                <Skeleton variant="circular" width="32px" height="32px" />
                <div className="flex-1 space-y-1.5">
                  <Skeleton variant="text" width="80%" />
                  <Skeleton variant="text" width="50%" />
                </div>
              </div>
            </Card>
          </div>

          <div className="space-y-2">
            <h3 className="font-headline-sm text-headline-sm font-semibold">7b. Empty State Pattern</h3>
            <EmptyState
              title="No products matched your search"
              description="Try adjusting your keywords or category filters."
              action={
                <Button size="sm" variant="outline" onClick={() => setSearchValue('')}>
                  Reset Search
                </Button>
              }
            />
          </div>
        </section>

        {/* Interactive Modal Component Demo */}
        <Modal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title="Stock Adjustment Example"
          description="Test dialog showcasing Level 4 elevation and focus trapping."
          footer={
            <>
              <Button variant="outline" onClick={() => setIsModalOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={() => {
                addToast({ type: 'success', title: 'Confirmed', message: 'Modal action executed.' });
                setIsModalOpen(false);
              }}>Confirm Adjustment</Button>
            </>
          }
        >
          <div className="space-y-4">
            <p className="font-body-md text-on-surface">
              This modal adheres to the Stitch design specifications with a 12px corner radius, hairline borders, and backdrop scrim.
            </p>
            <Input label="Units to add" placeholder="e.g. 5" type="number" defaultValue="5" />
            <Input label="Reason (Optional)" placeholder="Supplier shipment" defaultValue="Invoice #402" />
          </div>
        </Modal>

        {/* Interactive Slide-over Drawer Component Demo */}
        <Drawer
          isOpen={isDrawerOpen}
          onClose={() => setIsDrawerOpen(false)}
          title="Product Inspection Sheet"
          subtitle="SKU-GAN-08"
          badge={<Badge variant="in-stock" dot>In Stock</Badge>}
          footer={
            <>
              <Button variant="outline" onClick={() => setIsDrawerOpen(false)}>Close</Button>
              <Button variant="primary" onClick={() => {
                addToast({ type: 'success', title: 'Saved', message: 'Product updates saved.' });
                setIsDrawerOpen(false);
              }}>Save Details</Button>
            </>
          }
        >
          <div className="space-y-5">
            <div className="aspect-square w-full rounded-lg bg-surface-container-high flex items-center justify-center text-muted border border-border-default">
              <Package className="w-12 h-12 stroke-[1.2]" />
            </div>
            <div>
              <h4 className="font-headline-sm font-semibold">Brass Ganesha Idol 8-inch</h4>
              <p className="font-body-sm text-on-surface-variant mt-1">
                Handcrafted solid brass sculpture with matte lacquer finish.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 p-3 bg-surface-canvas rounded-lg border border-border-default">
              <div>
                <span className="font-label-sm text-muted block">Cost Price</span>
                <span className="font-tabular-md font-semibold text-on-surface">₹1,200.00</span>
              </div>
              <div>
                <span className="font-label-sm text-muted block">Selling Price</span>
                <span className="font-tabular-md font-semibold text-primary-container">₹2,450.00</span>
              </div>
            </div>
          </div>
        </Drawer>

      </div>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <DesignShowcase />
    </ToastProvider>
  );
}
