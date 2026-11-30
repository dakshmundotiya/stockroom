import React, { useState } from 'react';
import { 
  Plus, 
  Search, 
  LayoutList, 
  LayoutGrid, 
  ArrowUpDown, 
  Package, 
  MoreVertical,
  Edit2,
  TrendingUp,
  Trash2
} from 'lucide-react';
import Button from '../components/common/Button';
import Input from '../components/common/Input';
import Select from '../components/common/Select';
import Badge from '../components/common/Badge';
import Card from '../components/common/Card';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import Drawer from '../components/common/Drawer';
import Modal from '../components/common/Modal';
import { useToast } from '../context/ToastContext';

export const ProductsPage = () => {
  const { addToast } = useToast();
  const [viewMode, setViewMode] = useState('table'); // 'table' or 'grid'
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [stockModalProduct, setStockModalProduct] = useState(null);
  const [stockAdjustmentAmount, setStockAdjustmentAmount] = useState(5);

  const sampleProducts = [
    {
      id: 'prod-1',
      name: 'Brass Ganesha Idol 8-inch',
      sku: 'SKU-GAN-08',
      category: 'Showpieces & Idols',
      quantity: 18,
      costPrice: 1200,
      sellingPrice: 2450,
      threshold: 5,
      status: 'in-stock',
      description: 'Solid brass hand-carved Ganesha idol with antique lacquer finish.',
    },
    {
      id: 'prod-2',
      name: 'Ceramic Lotus Aroma Diffuser',
      sku: 'SKU-DIF-02',
      category: 'Aroma & Diffusers',
      quantity: 2,
      costPrice: 350,
      sellingPrice: 799,
      threshold: 5,
      status: 'low-stock',
      description: 'Electric ultrasonic ceramic diffuser with warm ambient LED glow.',
    },
    {
      id: 'prod-3',
      name: 'Handcrafted Antique Lantern',
      sku: 'SKU-LNT-01',
      category: 'Lamps & Lighting',
      quantity: 0,
      costPrice: 600,
      sellingPrice: 1299,
      threshold: 5,
      status: 'out-of-stock',
      description: 'Vintage wrought iron glass hurricane candle lantern.',
    },
    {
      id: 'prod-4',
      name: 'Carved Sandalwood Incense Box',
      sku: 'SKU-INC-04',
      category: 'Aroma & Diffusers',
      quantity: 24,
      costPrice: 180,
      sellingPrice: 450,
      threshold: 5,
      status: 'in-stock',
      description: 'Authentic pure Mysore sandalwood carved decorative incense holder.',
    },
    {
      id: 'prod-5',
      name: 'Terracotta Tabletop Planter',
      sku: 'SKU-TER-09',
      category: 'Home Décor',
      quantity: 4,
      costPrice: 220,
      sellingPrice: 550,
      threshold: 5,
      status: 'low-stock',
      description: 'Hand-thrown terracotta pot with natural geometric engravings.',
    },
    {
      id: 'prod-6',
      name: 'Crystal Glass Votive Candle Holder',
      sku: 'SKU-CRY-12',
      category: 'Home Décor',
      quantity: 32,
      costPrice: 120,
      sellingPrice: 320,
      threshold: 5,
      status: 'in-stock',
      description: 'Faceted heavy lead-free crystal tealight holder set.',
    },
  ];

  const handleStockUpdate = () => {
    if (!stockModalProduct) return;
    addToast({
      type: 'success',
      title: 'Stock Updated',
      message: `Adjusted inventory for ${stockModalProduct.name}.`,
    });
    setStockModalProduct(null);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Products
            </h1>
            <span className="px-2 py-0.5 rounded bg-surface-container-high text-muted font-tabular-sm text-tabular-sm font-semibold">
              {sampleProducts.length} items
            </span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Manage, track and update your shop inventory catalog.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* View Mode Switcher */}
          <div className="flex items-center p-0.5 rounded bg-surface-container border border-border-default">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`p-1.5 rounded transition-all ${
                viewMode === 'table'
                  ? 'bg-surface-container-lowest text-primary-container shadow-xs font-semibold'
                  : 'text-muted hover:text-on-surface'
              }`}
              title="Table View"
            >
              <LayoutList className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`p-1.5 rounded transition-all ${
                viewMode === 'grid'
                  ? 'bg-surface-container-lowest text-primary-container shadow-xs font-semibold'
                  : 'text-muted hover:text-on-surface'
              }`}
              title="Grid View"
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Toolbar: Search, Filters & Sorting */}
      <Card className="p-3">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto flex-1">
            <div className="w-full sm:w-72">
              <Input
                placeholder="Search products by name, SKU..."
                iconLeft={Search}
                size="sm"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div className="w-full sm:w-44">
              <Select
                size="sm"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All Categories' },
                  { value: 'showpieces', label: 'Showpieces' },
                  { value: 'aroma', label: 'Aroma' },
                  { value: 'lamps', label: 'Lamps' },
                  { value: 'decor', label: 'Home Décor' },
                ]}
              />
            </div>

            <div className="w-full sm:w-36">
              <Select
                size="sm"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'in-stock', label: 'In Stock' },
                  { value: 'low-stock', label: 'Low Stock' },
                  { value: 'out-of-stock', label: 'Out of Stock' },
                ]}
              />
            </div>
          </div>

          <div className="flex items-center gap-2 self-end md:self-auto shrink-0">
            <Button size="sm" variant="outline" iconLeft={ArrowUpDown}>
              Sort: Name A-Z
            </Button>
          </div>
        </div>
      </Card>

      {/* View Mode: Table Layout */}
      {viewMode === 'table' ? (
        <Table>
          <TableHeader>
            <TableRow density="compact">
              <TableHead>Product</TableHead>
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
            {sampleProducts.map((p) => (
              <TableRow 
                key={p.id} 
                clickable 
                onClick={() => setSelectedProduct(p)}
              >
                <TableCell>
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded bg-surface-container-high border border-border-default flex items-center justify-center text-muted shrink-0">
                      <Package className="w-4 h-4" />
                    </div>
                    <span className="font-medium text-on-surface hover:text-primary-container">
                      {p.name}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="font-mono text-body-sm text-muted">
                  {p.sku}
                </TableCell>
                <TableCell>
                  <Badge variant="neutral">{p.category}</Badge>
                </TableCell>
                <TableCell align="right" tabular>
                  ₹{p.costPrice.toLocaleString('en-IN')}
                </TableCell>
                <TableCell align="right" tabular className="font-semibold text-on-surface">
                  ₹{p.sellingPrice.toLocaleString('en-IN')}
                </TableCell>
                <TableCell align="right" tabular className="font-semibold">
                  <span className={p.quantity === 0 ? 'text-error' : p.quantity <= p.threshold ? 'text-warning' : ''}>
                    {p.quantity}
                  </span>
                </TableCell>
                <TableCell>
                  <Badge variant={p.status} dot>
                    {p.status === 'in-stock' ? 'In Stock' : p.status === 'low-stock' ? 'Low Stock' : 'Out of Stock'}
                  </Badge>
                </TableCell>
                <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                  <div className="flex items-center justify-end gap-1">
                    <Button 
                      size="sm" 
                      variant="ghost" 
                      onClick={() => setStockModalProduct(p)}
                      title="Adjust Stock"
                    >
                      <TrendingUp className="w-3.5 h-3.5" />
                    </Button>
                    <Button 
                      size="sm" 
                      variant="ghost" 
                      onClick={() => setSelectedProduct(p)}
                      title="Inspect"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        /* View Mode: Grid Layout */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {sampleProducts.map((p) => (
            <Card 
              key={p.id} 
              hoverable 
              className="flex flex-col justify-between overflow-hidden cursor-pointer group"
              onClick={() => setSelectedProduct(p)}
            >
              <div>
                {/* 1:1 Photo Frame */}
                <div className="aspect-square w-full bg-surface-container-high border-b border-border-default relative flex items-center justify-center text-muted">
                  <Package className="w-12 h-12 stroke-[1.2]" />
                  <div className="absolute top-2.5 right-2.5">
                    <Badge variant={p.status} dot>
                      {p.status === 'in-stock' ? 'In Stock' : p.status === 'low' ? 'Low' : 'Out'}
                    </Badge>
                  </div>
                </div>

                <div className="p-3.5 space-y-1">
                  <span className="font-label-sm text-muted uppercase tracking-wider block">
                    {p.category}
                  </span>
                  <h4 className="font-label-md font-semibold text-on-surface line-clamp-1 group-hover:text-primary-container transition-colors">
                    {p.name}
                  </h4>
                  <span className="font-mono text-body-sm text-muted block">
                    {p.sku}
                  </span>
                </div>
              </div>

              <div className="p-3.5 pt-0 border-t border-border-default mt-2 flex items-center justify-between">
                <div>
                  <span className="font-label-sm text-muted block">Selling Price</span>
                  <span className="font-tabular-md font-semibold text-primary-container">
                    ₹{p.sellingPrice.toLocaleString('en-IN')}
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-label-sm text-muted block">Quantity</span>
                  <span className="font-tabular-md font-semibold text-on-surface">
                    {p.quantity} units
                  </span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Product Details Drawer */}
      <Drawer
        isOpen={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        title={selectedProduct?.name || 'Product Details'}
        subtitle={selectedProduct?.sku}
        badge={selectedProduct && <Badge variant={selectedProduct.status} dot>{selectedProduct.status}</Badge>}
        footer={
          <>
            <Button variant="outline" onClick={() => setSelectedProduct(null)}>
              Close
            </Button>
            <Button 
              variant="primary" 
              onClick={() => {
                const prod = selectedProduct;
                setSelectedProduct(null);
                setStockModalProduct(prod);
              }}
            >
              Update Stock
            </Button>
          </>
        }
      >
        {selectedProduct && (
          <div className="space-y-5">
            <div className="aspect-square w-full rounded-lg bg-surface-container-high border border-border-default flex items-center justify-center text-muted">
              <Package className="w-16 h-16 stroke-[1.2]" />
            </div>

            <div>
              <span className="font-label-sm text-muted uppercase tracking-wider block">
                Category
              </span>
              <p className="font-body-md font-medium text-on-surface">
                {selectedProduct.category}
              </p>
            </div>

            <div>
              <span className="font-label-sm text-muted uppercase tracking-wider block">
                Description
              </span>
              <p className="font-body-md text-on-surface-variant mt-0.5">
                {selectedProduct.description}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 p-3 bg-surface-canvas rounded-lg border border-border-default">
              <div>
                <span className="font-label-sm text-muted block">Cost Price</span>
                <span className="font-tabular-md font-semibold text-on-surface">
                  ₹{selectedProduct.costPrice.toLocaleString('en-IN')}
                </span>
              </div>
              <div>
                <span className="font-label-sm text-muted block">Selling Price</span>
                <span className="font-tabular-md font-semibold text-primary-container">
                  ₹{selectedProduct.sellingPrice.toLocaleString('en-IN')}
                </span>
              </div>
              <div>
                <span className="font-label-sm text-muted block">Current Stock</span>
                <span className="font-tabular-md font-semibold text-on-surface">
                  {selectedProduct.quantity} units
                </span>
              </div>
              <div>
                <span className="font-label-sm text-muted block">Reorder Alert</span>
                <span className="font-tabular-md text-on-surface">
                  At {selectedProduct.threshold} units
                </span>
              </div>
            </div>
          </div>
        )}
      </Drawer>

      {/* Stock Adjustment Modal */}
      <Modal
        isOpen={Boolean(stockModalProduct)}
        onClose={() => setStockModalProduct(null)}
        title={`Adjust Stock — ${stockModalProduct?.name || ''}`}
        description="Record quantity addition or deduction from the shop inventory."
        footer={
          <>
            <Button variant="outline" onClick={() => setStockModalProduct(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleStockUpdate}>
              Save Adjustment
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="p-3 bg-surface-canvas rounded-lg border border-border-default flex items-center justify-between">
            <span className="font-label-md text-on-surface">Current Units on Shelf:</span>
            <span className="font-tabular-md font-bold text-on-surface">
              {stockModalProduct?.quantity || 0}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Button size="sm" variant="primary">Add (+)</Button>
            <Button size="sm" variant="outline">Remove (-)</Button>
            <Button size="sm" variant="outline">Set Exact (=)</Button>
          </div>

          <Input
            label="Adjustment Units"
            type="number"
            value={stockAdjustmentAmount}
            onChange={(e) => setStockAdjustmentAmount(e.target.value)}
          />

          <Input
            label="Reason (Optional)"
            placeholder="e.g. Shipment invoice #402, damaged piece"
          />
        </div>
      </Modal>
    </div>
  );
};

export default ProductsPage;
