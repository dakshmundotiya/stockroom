import React from 'react';
import { Link } from 'react-router-dom';
import { 
  Package, 
  Layers, 
  IndianRupee, 
  AlertTriangle, 
  TrendingUp, 
  ArrowUpRight, 
  Plus, 
  Filter,
  ChevronRight
} from 'lucide-react';
import Card, { CardHeader, CardTitle, CardContent } from '../components/common/Card';
import Button from '../components/common/Button';
import Badge from '../components/common/Badge';

export const DashboardPage = () => {
  const kpis = [
    {
      title: 'Total Products',
      value: '248',
      unit: 'items',
      trend: '+14 this month',
      trendIcon: TrendingUp,
      subtext: 'Unique SKUs in catalog',
      icon: Package,
      iconColor: 'text-primary-container',
    },
    {
      title: 'Total Stock Units',
      value: '1,842',
      unit: 'pieces',
      trend: '+120 units',
      trendIcon: ArrowUpRight,
      subtext: 'Shop Floor & Storage',
      icon: Layers,
      iconColor: 'text-secondary',
    },
    {
      title: 'Inventory Cost Value',
      value: '₹4,82,650',
      unit: '',
      trend: '₹8,45,200 retail',
      subtext: '42.9% gross margin',
      icon: IndianRupee,
      iconColor: 'text-[#724400]',
    },
    {
      title: 'Low Stock Alerts',
      value: '12',
      unit: 'items',
      trend: '3 out of stock',
      trendIcon: AlertTriangle,
      trendColor: 'text-error',
      subtext: 'Requires replenishment',
      icon: AlertTriangle,
      iconColor: 'text-error',
    },
  ];

  const recentProducts = [
    { id: '1', name: 'Brass Ganesha Idol 8-inch', category: 'Showpieces', qty: 18, price: '₹2,450', status: 'in-stock' },
    { id: '2', name: 'Ceramic Lotus Aroma Diffuser', category: 'Aroma', qty: 2, price: '₹799', status: 'low-stock' },
    { id: '3', name: 'Handcrafted Antique Lantern', category: 'Lamps', qty: 0, price: '₹1,299', status: 'out-of-stock' },
    { id: '4', name: 'Carved Sandalwood Incense Box', category: 'Aroma', qty: 24, price: '₹450', status: 'in-stock' },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-primary-container animate-pulse" />
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-muted font-medium">
              Real-time Ledger
            </span>
          </div>
          <h1 className="font-headline-xl text-headline-xl text-on-surface tracking-tight font-semibold mt-0.5">
            Overview
          </h1>
          <p className="font-body-md text-on-surface-variant">
            Here’s what’s happening with your inventory today.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link to="/products">
            <Button variant="outline" size="sm" iconLeft={Filter}>
              View Inventory
            </Button>
          </Link>
          <Link to="/products">
            <Button variant="primary" size="sm" iconLeft={Plus}>
              Manage Products
            </Button>
          </Link>
        </div>
      </div>

      {/* KPI Stats Grid (4 Cards) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi, idx) => {
          const Icon = kpi.icon;
          const TrendIcon = kpi.trendIcon;
          return (
            <Card key={idx} hoverable className="p-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider text-muted font-medium">
                    {kpi.title}
                  </span>
                  <Icon className={`w-4 h-4 ${kpi.iconColor}`} />
                </div>
                <div className="mt-3 flex items-baseline gap-1.5">
                  <span className="font-headline-xl text-headline-xl font-semibold text-on-surface tabular-nums">
                    {kpi.value}
                  </span>
                  {kpi.unit && (
                    <span className="font-body-sm text-body-sm text-muted">
                      {kpi.unit}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-4 pt-3 border-t border-border-default flex items-center justify-between text-label-sm">
                <span className={`inline-flex items-center gap-1 font-medium ${kpi.trendColor || 'text-primary-container'}`}>
                  {TrendIcon && <TrendIcon className="w-3.5 h-3.5" />}
                  <span>{kpi.trend}</span>
                </span>
                <span className="text-muted">{kpi.subtext}</span>
              </div>
            </Card>
          );
        })}
      </div>

      {/* Main Grid: Inventory Breakdown & Quick Activity */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent Product Feed */}
        <div className="lg:col-span-2">
          <Card className="h-full flex flex-col justify-between">
            <CardHeader>
              <div>
                <CardTitle>Recent Products</CardTitle>
                <p className="font-body-sm text-muted mt-0.5">
                  Latest items added or audited in your shop
                </p>
              </div>
              <Link to="/products" className="font-label-md text-primary-container hover:underline flex items-center gap-1">
                <span>View all</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              <div className="divide-y divide-border-default">
                {recentProducts.map((p) => (
                  <div key={p.id} className="p-4 flex items-center justify-between hover:bg-surface-canvas transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded bg-surface-container-high border border-border-default flex items-center justify-center text-muted shrink-0">
                        <Package className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-label-md font-semibold text-on-surface truncate">
                          {p.name}
                        </h4>
                        <span className="font-body-sm text-muted">
                          {p.category}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-4 shrink-0">
                      <div className="text-right">
                        <span className="font-tabular-md font-semibold text-on-surface block">
                          {p.price}
                        </span>
                        <span className="font-body-sm text-muted block tabular-nums">
                          {p.qty} in stock
                        </span>
                      </div>
                      <Badge variant={p.status} dot>
                        {p.status === 'in-stock' ? 'In Stock' : p.status === 'low-stock' ? 'Low' : 'Out'}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Categories Quick List */}
        <div>
          <Card className="h-full flex flex-col justify-between">
            <CardHeader>
              <CardTitle>Stock Distribution</CardTitle>
              <Link to="/categories" className="font-label-sm text-primary-container hover:underline">
                Manage
              </Link>
            </CardHeader>
            <CardContent className="p-4 space-y-3">
              {[
                { name: 'Showpieces & Idols', count: 94, pct: 40 },
                { name: 'Aroma & Diffusers', count: 52, pct: 25 },
                { name: 'Lamps & Lighting', count: 46, pct: 20 },
                { name: 'Home Décor & Art', count: 34, pct: 15 },
              ].map((c) => (
                <div key={c.name} className="space-y-1">
                  <div className="flex justify-between text-body-sm">
                    <span className="font-medium text-on-surface">{c.name}</span>
                    <span className="text-muted tabular-nums">{c.count} items</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface-container-high overflow-hidden">
                    <div 
                      className="h-full bg-primary-container rounded-full" 
                      style={{ width: `${c.pct}%` }} 
                    />
                  </div>
                </div>
              ))}

              <div className="pt-3 border-t border-border-default">
                <Link to="/low-stock" className="flex items-center justify-between p-2.5 rounded bg-error-container/40 border border-error/20 hover:bg-error-container/60 transition-colors">
                  <div className="flex items-center gap-2 text-error">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span className="font-label-md font-semibold">12 items need restock</span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-error" />
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
