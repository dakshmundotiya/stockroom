import React, { useState } from 'react';
import { AlertTriangle, AlertCircle, TrendingUp, Package, CheckCircle2 } from 'lucide-react';
import Button from '../components/common/Button';
import Badge from '../components/common/Badge';
import Card from '../components/common/Card';
import Modal from '../components/common/Modal';
import Input from '../components/common/Input';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { useToast } from '../context/ToastContext';

export const LowStockPage = () => {
  const { addToast } = useToast();
  const [restockProduct, setRestockProduct] = useState(null);
  const [restockAmount, setRestockAmount] = useState('10');

  const lowStockItems = [
    {
      id: 'low-1',
      name: 'Handcrafted Antique Lantern',
      sku: 'SKU-LNT-01',
      category: 'Lamps & Lighting',
      quantity: 0,
      threshold: 5,
      costPrice: 600,
      sellingPrice: 1299,
      status: 'out-of-stock',
    },
    {
      id: 'low-2',
      name: 'Ceramic Lotus Aroma Diffuser',
      sku: 'SKU-DIF-02',
      category: 'Aroma & Diffusers',
      quantity: 2,
      threshold: 5,
      costPrice: 350,
      sellingPrice: 799,
      status: 'low-stock',
    },
    {
      id: 'low-3',
      name: 'Terracotta Tabletop Planter',
      sku: 'SKU-TER-09',
      category: 'Home Décor',
      quantity: 4,
      threshold: 5,
      costPrice: 220,
      sellingPrice: 550,
      status: 'low-stock',
    },
    {
      id: 'low-4',
      name: 'Brass Hanging Diya 3-tier',
      sku: 'SKU-DIY-05',
      category: 'Showpieces & Idols',
      quantity: 1,
      threshold: 5,
      costPrice: 480,
      sellingPrice: 1150,
      status: 'low-stock',
    },
  ];

  const handleRestock = () => {
    if (!restockProduct) return;
    addToast({
      type: 'success',
      title: 'Restock Logged',
      message: `Added ${restockAmount} units to ${restockProduct.name}.`,
    });
    setRestockProduct(null);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-error" />
            <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
              Low Stock Alerts
            </h1>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Products at or below reorder threshold requiring replenishment.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="out-of-stock" dot>
            1 Depleted
          </Badge>
          <Badge variant="low-stock" dot>
            3 Reorder Required
          </Badge>
        </div>
      </div>

      {/* Warning Alert Banner */}
      <Card className="p-4 bg-error-container/30 border-error/20 flex items-start gap-3">
        <AlertCircle className="w-5 h-5 text-error shrink-0 mt-0.5" />
        <div>
          <h4 className="font-label-md font-semibold text-error">
            4 products are below safe stock levels
          </h4>
          <p className="font-body-sm text-on-surface-variant mt-0.5">
            Customer inquiries for these items cannot be fulfilled or risk running out before the next supplier delivery cycle.
          </p>
        </div>
      </Card>

      {/* Low Stock Table */}
      <Table>
        <TableHeader>
          <TableRow density="compact">
            <TableHead>Product</TableHead>
            <TableHead>SKU</TableHead>
            <TableHead>Category</TableHead>
            <TableHead align="right">Threshold</TableHead>
            <TableHead align="right">Units Left</TableHead>
            <TableHead align="right">Selling Price</TableHead>
            <TableHead>Stock Status</TableHead>
            <TableHead align="right">Quick Action</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lowStockItems.map((item) => (
            <TableRow key={item.id}>
              <TableCell>
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded bg-surface-container-high border border-border-default flex items-center justify-center text-muted shrink-0">
                    <Package className="w-4 h-4" />
                  </div>
                  <span className="font-medium text-on-surface">
                    {item.name}
                  </span>
                </div>
              </TableCell>
              <TableCell className="font-mono text-body-sm text-muted">
                {item.sku}
              </TableCell>
              <TableCell>
                <Badge variant="neutral">{item.category}</Badge>
              </TableCell>
              <TableCell align="right" tabular className="text-muted">
                {item.threshold} units
              </TableCell>
              <TableCell align="right" tabular className={`font-bold ${item.quantity === 0 ? 'text-error' : 'text-warning'}`}>
                {item.quantity} units
              </TableCell>
              <TableCell align="right" tabular className="font-semibold">
                ₹{item.sellingPrice.toLocaleString('en-IN')}
              </TableCell>
              <TableCell>
                <Badge variant={item.status} dot>
                  {item.status === 'out-of-stock' ? 'Out of Stock' : 'Low Stock'}
                </Badge>
              </TableCell>
              <TableCell align="right">
                <Button
                  size="sm"
                  variant="primary"
                  iconLeft={TrendingUp}
                  onClick={() => setRestockProduct(item)}
                >
                  Restock
                </Button>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* Restock Modal */}
      <Modal
        isOpen={Boolean(restockProduct)}
        onClose={() => setRestockProduct(null)}
        title={`Restock — ${restockProduct?.name || ''}`}
        description="Add new inventory quantity received from vendor or supplier."
        footer={
          <>
            <Button variant="outline" onClick={() => setRestockProduct(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleRestock}>
              Confirm Restock
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="p-3 bg-surface-canvas rounded-lg border border-border-default flex items-center justify-between text-body-sm">
            <span>Current Quantity on Shelf:</span>
            <span className="font-bold tabular-nums text-on-surface">
              {restockProduct?.quantity || 0} units
            </span>
          </div>

          <Input
            label="Units to Add"
            type="number"
            value={restockAmount}
            onChange={(e) => setRestockAmount(e.target.value)}
            required
          />

          <Input
            label="Shipment / Invoice Note"
            placeholder="e.g. Delivery Challan #8821"
          />
        </div>
      </Modal>
    </div>
  );
};

export default LowStockPage;
