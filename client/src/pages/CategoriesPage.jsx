import React, { useState } from 'react';
import { Plus, Tags, Package, Edit2, Trash2 } from 'lucide-react';
import Button from '../components/common/Button';
import Card from '../components/common/Card';
import Modal from '../components/common/Modal';
import Input from '../components/common/Input';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../components/common/Table';
import { useToast } from '../context/ToastContext';

export const CategoriesPage = () => {
  const { addToast } = useToast();
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryDesc, setNewCategoryDesc] = useState('');

  const sampleCategories = [
    { id: 'cat-1', name: 'Showpieces & Idols', description: 'Brass statues, resin figures, and handcrafted tabletop showpieces', count: 94 },
    { id: 'cat-2', name: 'Aroma & Diffusers', description: 'Electric diffusers, reed diffusers, incense and fragrance oils', count: 52 },
    { id: 'cat-3', name: 'Lamps & Lighting', description: 'Moroccan lanterns, bedside ambient lamps, fairy light jars', count: 46 },
    { id: 'cat-4', name: 'Home Décor & Art', description: 'Wall hangings, framed accents, vases and planters', count: 34 },
    { id: 'cat-5', name: 'Candles & Holders', description: 'Scented soy candles, tea light holders, and votives', count: 22 },
  ];

  const handleAddCategory = (e) => {
    e.preventDefault();
    setIsAddModalOpen(false);
    addToast({
      type: 'success',
      title: 'Category Added',
      message: `Category "${newCategoryName || 'New Category'}" created.`,
    });
    setNewCategoryName('');
    setNewCategoryDesc('');
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-headline-lg text-headline-lg font-semibold text-on-surface">
            Categories
          </h1>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-0.5">
            Organize and classify your boutique gift and décor inventory.
          </p>
        </div>

        <Button 
          variant="primary" 
          size="sm" 
          iconLeft={Plus}
          onClick={() => setIsAddModalOpen(true)}
        >
          Add Category
        </Button>
      </div>

      {/* Category Table */}
      <Table>
        <TableHeader>
          <TableRow density="compact">
            <TableHead>Category Name</TableHead>
            <TableHead>Description</TableHead>
            <TableHead align="right">Active Products</TableHead>
            <TableHead align="right">Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {sampleCategories.map((c) => (
            <TableRow key={c.id}>
              <TableCell className="font-medium text-on-surface flex items-center gap-2">
                <Tags className="w-4 h-4 text-primary-container" />
                <span>{c.name}</span>
              </TableCell>
              <TableCell className="text-on-surface-variant text-body-sm max-w-md truncate">
                {c.description}
              </TableCell>
              <TableCell align="right" tabular className="font-semibold text-on-surface">
                {c.count} items
              </TableCell>
              <TableCell align="right">
                <div className="flex items-center justify-end gap-1">
                  <Button size="sm" variant="ghost" title="Edit">
                    <Edit2 className="w-3.5 h-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" title="Delete" className="text-muted hover:text-error">
                    <Trash2 className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* Add Category Modal */}
      <Modal
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="Create Category"
        description="Add a new classification group for shop products."
        footer={
          <>
            <Button variant="outline" onClick={() => setIsAddModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={handleAddCategory}>
              Save Category
            </Button>
          </>
        }
      >
        <form onSubmit={handleAddCategory} className="space-y-4">
          <Input
            label="Category Title"
            placeholder="e.g. Wall Art & Hangings"
            value={newCategoryName}
            onChange={(e) => setNewCategoryName(e.target.value)}
            required
          />
          <Input
            label="Description (Optional)"
            placeholder="Brief description of merchandise included in this category"
            value={newCategoryDesc}
            onChange={(e) => setNewCategoryDesc(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  );
};

export default CategoriesPage;
