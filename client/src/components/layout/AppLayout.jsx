import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from './Sidebar';
import Topbar from './Topbar';
import Modal from '../common/Modal';
import Button from '../common/Button';
import Input from '../common/Input';
import Select from '../common/Select';
import { useToast } from '../../context/ToastContext';

/**
 * Stitch-inspired AppLayout Component
 * Houses fixed sidebar, sticky topbar, and reactive outlet container
 */
export const AppLayout = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const { addToast } = useToast();

  const handleQuickAddSubmit = (e) => {
    e.preventDefault();
    setIsQuickAddOpen(false);
    addToast({
      type: 'success',
      title: 'Product Created',
      message: 'New inventory item added successfully.',
    });
  };

  return (
    <div className="min-h-screen bg-surface flex flex-col">
      {/* 240px Fixed Sidebar */}
      <Sidebar 
        isOpen={isSidebarOpen} 
        onClose={() => setIsSidebarOpen(false)} 
      />

      {/* Sticky Topbar */}
      <Topbar 
        onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
        onQuickAdd={() => setIsQuickAddOpen(true)}
      />

      {/* Main Routed Content Area */}
      <main className="md:pl-60 pt-16 flex-1 flex flex-col w-full min-h-screen">
        <div className="flex-1 w-full p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
          <Outlet />
        </div>
      </main>

      {/* Quick Add Product Modal Scaffold */}
      <Modal
        isOpen={isQuickAddOpen}
        onClose={() => setIsQuickAddOpen(false)}
        title="Quick Add Product"
        description="Add a new gift or décor item to your shop inventory."
        footer={
          <>
            <Button variant="outline" onClick={() => setIsQuickAddOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleQuickAddSubmit}>
              Save Product
            </Button>
          </>
        }
      >
        <form onSubmit={handleQuickAddSubmit} className="space-y-4">
          <Input 
            label="Product Name" 
            placeholder="e.g. Brass Ganesha Idol 8-inch" 
            required 
          />
          <Select
            label="Category"
            options={[
              { value: 'showpieces', label: 'Showpieces & Idols' },
              { value: 'aroma', label: 'Aroma & Diffusers' },
              { value: 'lamps', label: 'Lamps & Lighting' },
              { value: 'decor', label: 'Home Décor' },
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input 
              label="Cost Price (₹)" 
              placeholder="0.00" 
              type="number" 
              required 
            />
            <Input 
              label="Selling Price (₹)" 
              placeholder="0.00" 
              type="number" 
              required 
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input 
              label="Initial Quantity" 
              placeholder="0" 
              type="number" 
              defaultValue="1" 
              required 
            />
            <Input 
              label="Low Stock Alert" 
              placeholder="5" 
              type="number" 
              defaultValue="5" 
            />
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AppLayout;
