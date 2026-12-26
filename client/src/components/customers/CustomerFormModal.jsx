import React, { useState, useEffect, useRef } from 'react';
import { AlertTriangle, RotateCcw, UserCheck, AlertCircle } from 'lucide-react';
import Modal from '../common/Modal';
import Input from '../common/Input';
import Select from '../common/Select';
import Button from '../common/Button';
import Badge from '../common/Badge';
import { useToast } from '../../context/ToastContext';
import customerService from '../../services/customerService';
import { INDIAN_STATE_OPTIONS, GSTIN_RE } from '../../utils/indianStates';

const EMAIL_RE = /^\S+@\S+\.\S+$/;

const EMPTY_FORM = {
  name: '',
  phone: '',
  email: '',
  address: '',
  gstin: '',
  stateCode: '',
  notes: '',
};

/**
 * Reusable Create / Edit Customer Modal.
 * Used both on CustomersPage and inline inside PosPage (never resets cart state).
 * Supports Indian country-code duplicate warnings with explicit `allowDuplicatePhone` override.
 */
export const CustomerFormModal = ({
  isOpen,
  onClose,
  customer = null,
  initialPhone = '',
  initialName = '',
  onSaved,
  onSelectExisting = null,
  onRestoreExisting = null,
  titleOverride = '',
}) => {
  const { addToast } = useToast();
  const isEditing = Boolean(customer && (customer.id || customer._id));
  const customerId = customer?.id || customer?._id || '';

  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  // Duplicate phone warning state
  const [duplicateMatches, setDuplicateMatches] = useState([]);
  const [isCheckingPhone, setIsCheckingPhone] = useState(false);
  const [allowDuplicate, setAllowDuplicate] = useState(false);
  const checkTimerRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrors({});
    setSubmitError('');
    setDuplicateMatches([]);
    setAllowDuplicate(false);
    if (isEditing) {
      setForm({
        name: customer.name || '',
        phone: customer.phone || '',
        email: customer.email || '',
        address: customer.address || '',
        gstin: customer.gstin || '',
        stateCode: customer.stateCode || '',
        notes: customer.notes || '',
      });
    } else {
      setForm({
        name: initialName || '',
        phone: initialPhone || '',
        email: '',
        address: '',
        gstin: '',
        stateCode: '',
        notes: '',
      });
    }
  }, [isOpen, isEditing, customer, initialName, initialPhone]);

  // Debounced duplicate-phone check whenever phone changes
  useEffect(() => {
    if (!isOpen) return undefined;
    if (checkTimerRef.current) clearTimeout(checkTimerRef.current);

    const trimmed = form.phone.trim();
    if (trimmed.length < 4) {
      setDuplicateMatches([]);
      setIsCheckingPhone(false);
      return undefined;
    }

    let cancelled = false;
    setIsCheckingPhone(true);
    checkTimerRef.current = setTimeout(async () => {
      try {
        const res = await customerService.checkPhoneDuplicate(trimmed, isEditing ? customerId : '');
        if (!cancelled) {
          setDuplicateMatches(Array.isArray(res?.data?.matches) ? res.data.matches : []);
        }
      } catch {
        if (!cancelled) setDuplicateMatches([]);
      } finally {
        if (!cancelled) setIsCheckingPhone(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      if (checkTimerRef.current) clearTimeout(checkTimerRef.current);
    };
  }, [form.phone, isOpen, isEditing, customerId]);

  const handleChange = (field) => (e) => {
    const val = e.target.value;
    setForm((prev) => ({ ...prev, [field]: val }));
    setErrors((prev) => ({ ...prev, [field]: '' }));
    setSubmitError('');
    if (field === 'phone') {
      setAllowDuplicate(false);
    }
  };

  const validate = () => {
    const next = {};
    const name = form.name.trim();
    const phone = form.phone.trim();
    const email = form.email.trim();

    if (name.length < 2) {
      next.name = 'Customer name must be at least 2 characters.';
    } else if (name.length > 100) {
      next.name = 'Customer name cannot exceed 100 characters.';
    }

    if (phone.length > 30) {
      next.phone = 'Phone number cannot exceed 30 characters.';
    }

    if (email && !EMAIL_RE.test(email)) {
      next.email = 'Please enter a valid email address.';
    } else if (email.length > 120) {
      next.email = 'Email cannot exceed 120 characters.';
    }

    if (form.address.trim().length > 300) {
      next.address = 'Address cannot exceed 300 characters.';
    }

    if (form.notes.trim().length > 1000) {
      next.notes = 'Notes cannot exceed 1000 characters.';
    }

    const cleanGstin = form.gstin.trim().toUpperCase();
    if (cleanGstin && !GSTIN_RE.test(cleanGstin)) {
      next.gstin = 'Invalid 15-character Indian GSTIN format.';
    } else if (cleanGstin && form.stateCode && cleanGstin.slice(0, 2) !== form.stateCode) {
      next.stateCode = `State code must match GSTIN prefix (${cleanGstin.slice(0, 2)}).`;
    }

    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (isSaving) return;
    setSubmitError('');

    if (!validate()) return;

    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      address: form.address.trim(),
      gstin: form.gstin.trim().toUpperCase(),
      stateCode: form.stateCode,
      notes: form.notes.trim(),
      allowDuplicatePhone: allowDuplicate,
    };

    try {
      setIsSaving(true);
      const res = isEditing
        ? await customerService.updateCustomer(customerId, payload)
        : await customerService.createCustomer(payload);

      addToast({
        type: 'success',
        title: isEditing ? 'Customer Updated' : 'Customer Created',
        message: res?.message || `Customer "${payload.name}" saved.`,
      });

      if (onSaved) onSaved(res?.data);
      onClose();
    } catch (err) {
      const data = err.response?.data;
      if (err.response?.status === 409 && data?.error === 'DuplicatePhone') {
        setDuplicateMatches(Array.isArray(data.matches) ? data.matches : []);
        setSubmitError(
          data.message || 'Another customer uses this phone number. Confirm to continue.'
        );
        return;
      }
      const msg = data?.message || err.message || 'Failed to save customer.';
      setSubmitError(msg);
      addToast({ type: 'error', title: 'Save Failed', message: msg });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSelectMatch = (match) => {
    if (onSelectExisting && !match.isArchived) {
      onSelectExisting(match);
      onClose();
    }
  };

  const handleRestoreMatch = async (match) => {
    if (!onRestoreExisting) return;
    try {
      setIsSaving(true);
      await onRestoreExisting(match);
      onClose();
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !isSaving && onClose()}
      title={titleOverride || (isEditing ? 'Edit Customer' : 'Add Customer')}
      description={
        isEditing
          ? 'Updates profile details only. Historical invoices keep their original checkout snapshots.'
          : 'Save a customer profile for repeat checkout and purchase history.'
      }
      size="md"
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <Button variant="outline" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={handleSubmit}
            isLoading={isSaving}
            disabled={isSaving || (duplicateMatches.length > 0 && !allowDuplicate)}
          >
            {isEditing ? 'Save Changes' : 'Create Customer'}
          </Button>
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {submitError && (
          <div
            role="alert"
            className="p-2.5 rounded bg-error-container/50 border border-error/20 flex items-start gap-2 text-error text-body-sm"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        <Input
          label="Customer Name *"
          placeholder="e.g. Ananya Sharma"
          value={form.name}
          onChange={handleChange('name')}
          error={errors.name}
          maxLength={100}
          disabled={isSaving}
          autoFocus
        />

        <div>
          <Input
            label="Phone Number"
            placeholder="e.g. +91 98765 43210 or 9876543210"
            value={form.phone}
            onChange={handleChange('phone')}
            error={errors.phone}
            maxLength={30}
            disabled={isSaving}
            className="tabular-nums"
          />
          {isCheckingPhone && (
            <p className="text-label-sm text-muted mt-1">Checking for existing phone matches…</p>
          )}
        </div>

        {/* Duplicate Phone Warning Card */}
        {duplicateMatches.length > 0 && (
          <div className="p-3 rounded-lg bg-[#fdf4e7] border border-[#f9e2b8] space-y-2.5 text-body-sm">
            <div className="flex items-start gap-2 text-[#9a5b00]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold">Potential duplicate phone number</p>
                <p className="text-label-sm text-[#8a5200]">
                  Phone numbers can be shared (family/office), or you can use an existing customer below.
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              {duplicateMatches.map((match) => (
                <div
                  key={match.id}
                  className="flex items-center justify-between gap-2 p-2 rounded bg-surface-container-lowest border border-[#f0d8a8]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-on-surface truncate">{match.name}</span>
                      {match.isArchived && (
                        <Badge variant="neutral" size="sm">
                          Archived
                        </Badge>
                      )}
                    </div>
                    <p className="text-label-sm text-muted tabular-nums truncate">
                      {match.phone || 'No phone'}
                      {match.email ? ` • ${match.email}` : ''}
                    </p>
                  </div>

                  {!match.isArchived && onSelectExisting && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      iconLeft={UserCheck}
                      onClick={() => handleSelectMatch(match)}
                    >
                      Use
                    </Button>
                  )}
                  {match.isArchived && onRestoreExisting && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      iconLeft={RotateCcw}
                      onClick={() => handleRestoreMatch(match)}
                    >
                      Restore
                    </Button>
                  )}
                </div>
              ))}
            </div>

            <label className="flex items-start gap-2 pt-1 cursor-pointer select-none text-label-sm text-[#7a4700]">
              <input
                type="checkbox"
                checked={allowDuplicate}
                onChange={(e) => setAllowDuplicate(e.target.checked)}
                className="mt-0.5 accent-[#24583e]"
              />
              <span>Save as a separate profile sharing this phone number</span>
            </label>
          </div>
        )}

        <Input
          label="Email"
          type="email"
          placeholder="Optional"
          value={form.email}
          onChange={handleChange('email')}
          error={errors.email}
          maxLength={120}
          disabled={isSaving}
        />

        <div className="space-y-1">
          <label className="block text-label-sm font-medium text-on-surface-variant">
            Address
          </label>
          <textarea
            rows={2}
            value={form.address}
            onChange={handleChange('address')}
            placeholder="Optional street address, city…"
            maxLength={300}
            disabled={isSaving}
            className="w-full rounded border border-border-default bg-surface-container-lowest px-3 py-2 text-body-sm text-on-surface placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container"
          />
          {errors.address && <p className="text-label-sm text-error">{errors.address}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <Input
            label="Customer GSTIN (B2B Optional)"
            placeholder="e.g. 27ABCDE1234F1Z5"
            value={form.gstin}
            onChange={(e) => {
              const val = e.target.value.toUpperCase();
              setForm((prev) => ({
                ...prev,
                gstin: val,
                stateCode:
                  !prev.stateCode && val.length >= 2 && INDIAN_STATE_OPTIONS.some((o) => o.value === val.slice(0, 2))
                    ? val.slice(0, 2)
                    : prev.stateCode,
              }));
              setErrors((prev) => ({ ...prev, gstin: '', stateCode: '' }));
            }}
            error={errors.gstin}
            maxLength={15}
            disabled={isSaving}
            className="font-mono uppercase placeholder:normal-case"
          />

          <Select
            label="State (Place of Supply)"
            value={form.stateCode}
            onChange={handleChange('stateCode')}
            error={errors.stateCode}
            disabled={isSaving}
            options={INDIAN_STATE_OPTIONS}
          />
        </div>

        <div className="space-y-1">
          <label className="block text-label-sm font-medium text-on-surface-variant">
            Notes
          </label>
          <textarea
            rows={2}
            value={form.notes}
            onChange={handleChange('notes')}
            placeholder="Preferences, gifting notes…"
            maxLength={1000}
            disabled={isSaving}
            className="w-full rounded border border-border-default bg-surface-container-lowest px-3 py-2 text-body-sm text-on-surface placeholder:text-muted focus:outline-none focus:border-primary-container focus:ring-1 focus:ring-primary-container"
          />
          {errors.notes && <p className="text-label-sm text-error">{errors.notes}</p>}
        </div>
      </form>
    </Modal>
  );
};

export default CustomerFormModal;
