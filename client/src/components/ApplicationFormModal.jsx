import { useState } from 'react';
import toast from 'react-hot-toast';
import { useCreateApplication, useUpdateApplication } from '../api/applications';
import { getErrorMessage } from '../api/client';
import { SOURCES, STATUSES } from '../lib/constants';
import { toDateInput, todayInput } from '../lib/format';
import Modal from './Modal';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function initialValues(app) {
  return {
    company: app?.company ?? '',
    role: app?.role ?? '',
    status: app?.status ?? 'Applied',
    source: app?.source ?? 'LinkedIn',
    appliedAt: app ? toDateInput(app.appliedAt) : todayInput(),
    location: app?.location ?? '',
    jobUrl: app?.jobUrl ?? '',
    salaryMin: app?.salary?.min ?? '',
    salaryMax: app?.salary?.max ?? '',
    salaryCurrency: app?.salary?.currency ?? '',
    contactName: app?.contact?.name ?? '',
    contactEmail: app?.contact?.email ?? '',
    followUpAt: toDateInput(app?.followUpAt),
    tags: (app?.tags ?? []).join(', '),
    notes: app?.notes ?? '',
  };
}

/** Client-side checks mirroring the server's Zod schema. */
function validateValues(v) {
  const errors = {};
  if (!v.company.trim()) errors.company = 'Company is required';
  if (!v.role.trim()) errors.role = 'Role is required';
  if (!v.appliedAt) errors.appliedAt = 'Applied date is required';
  if (v.jobUrl.trim()) {
    try {
      const u = new URL(v.jobUrl.trim());
      if (!['http:', 'https:'].includes(u.protocol)) throw new Error();
    } catch {
      errors.jobUrl = 'Enter a full http(s) link';
    }
  }
  const min = v.salaryMin === '' ? null : Number(v.salaryMin);
  const max = v.salaryMax === '' ? null : Number(v.salaryMax);
  if (min !== null && (Number.isNaN(min) || min < 0)) errors.salaryMin = 'Must be a positive number';
  if (max !== null && (Number.isNaN(max) || max < 0)) errors.salaryMax = 'Must be a positive number';
  if (min !== null && max !== null && min > max) errors.salaryMin = 'Minimum cannot exceed maximum';
  if (v.salaryCurrency.trim() && !/^[A-Za-z]{3}$/.test(v.salaryCurrency.trim())) errors.salaryCurrency = '3-letter code';
  if (v.contactEmail.trim() && !EMAIL_RE.test(v.contactEmail.trim())) errors.contactEmail = 'Invalid email';
  const tags = splitTags(v.tags);
  if (tags.length > 20) errors.tags = 'At most 20 tags';
  else if (tags.some((t) => t.length > 50)) errors.tags = 'Each tag must be 50 characters or fewer';
  return errors;
}

const splitTags = (s) =>
  s
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

function toPayload(v) {
  return {
    company: v.company.trim(),
    role: v.role.trim(),
    status: v.status,
    source: v.source,
    appliedAt: v.appliedAt,
    location: v.location.trim(),
    jobUrl: v.jobUrl.trim(),
    salary: {
      min: v.salaryMin === '' ? null : Number(v.salaryMin),
      max: v.salaryMax === '' ? null : Number(v.salaryMax),
      currency: v.salaryCurrency.trim().toUpperCase(),
    },
    contact: { name: v.contactName.trim(), email: v.contactEmail.trim() },
    followUpAt: v.followUpAt || null,
    tags: splitTags(v.tags),
    notes: v.notes,
  };
}

const inputClass = (invalid) =>
  `mt-1 block w-full rounded-md border bg-white px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 ${
    invalid ? 'border-rose-400 focus:ring-rose-500/30' : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/30'
  }`;

function Field({ id, label, error, required, className = '', children }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700">
        {label}
        {required && <span className="text-rose-600"> *</span>}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-rose-600">
          {error}
        </p>
      )}
    </div>
  );
}

export default function ApplicationFormModal({ application, onClose }) {
  const isEdit = Boolean(application);
  const [values, setValues] = useState(() => initialValues(application));
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const create = useCreateApplication();
  const updateMut = useUpdateApplication();
  const pending = create.isPending || updateMut.isPending;

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  /** Common props for a text-like input bound to `key`. */
  const bind = (key) => ({
    id: `app-${key}`,
    value: values[key],
    onChange: set(key),
    'aria-invalid': Boolean(errors[key]) || undefined,
    'aria-describedby': errors[key] ? `app-${key}-error` : undefined,
    className: inputClass(errors[key]),
  });

  function onSubmit(e) {
    e.preventDefault();
    setServerError('');
    const found = validateValues(values);
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(`app-${Object.keys(found)[0]}`)?.focus();
      return;
    }

    const payload = toPayload(values);
    const options = {
      onSuccess: () => {
        toast.success(isEdit ? 'Application updated' : 'Application added');
        onClose();
      },
      onError: (err) => setServerError(getErrorMessage(err)),
    };
    if (isEdit) updateMut.mutate({ id: application.id, ...payload }, options);
    else create.mutate(payload, options);
  }

  return (
    <Modal title={isEdit ? `Edit ${application.company}` : 'Add application'} onClose={onClose}>
      <form noValidate onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">
        <div className="grid flex-1 gap-4 overflow-y-auto px-6 py-5 sm:grid-cols-2">
          {serverError && (
            <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700 sm:col-span-2">
              {serverError}
            </p>
          )}

          <Field id="app-company" label="Company" required error={errors.company}>
            <input {...bind('company')} data-autofocus maxLength={200} />
          </Field>
          <Field id="app-role" label="Role" required error={errors.role}>
            <input {...bind('role')} maxLength={200} />
          </Field>

          <Field id="app-status" label="Status">
            <select {...bind('status')}>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
          <Field id="app-source" label="Source">
            <select {...bind('source')}>
              {SOURCES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>

          <Field id="app-appliedAt" label="Applied on" required error={errors.appliedAt}>
            <input type="date" {...bind('appliedAt')} />
          </Field>
          <Field id="app-followUpAt" label="Follow up on" error={errors.followUpAt}>
            <input type="date" {...bind('followUpAt')} />
          </Field>

          <Field id="app-location" label="Location" error={errors.location}>
            <input {...bind('location')} placeholder="e.g. Singapore / Remote" maxLength={200} />
          </Field>
          <Field id="app-jobUrl" label="Job posting URL" error={errors.jobUrl}>
            <input type="url" {...bind('jobUrl')} placeholder="https://…" />
          </Field>

          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium text-slate-700">Salary</legend>
            <div className="mt-1 grid grid-cols-[1fr_1fr_6rem] gap-3">
              <Field id="app-salaryMin" label={<span className="sr-only">Minimum</span>} error={errors.salaryMin}>
                <input type="number" min="0" inputMode="numeric" placeholder="Min" {...bind('salaryMin')} />
              </Field>
              <Field id="app-salaryMax" label={<span className="sr-only">Maximum</span>} error={errors.salaryMax}>
                <input type="number" min="0" inputMode="numeric" placeholder="Max" {...bind('salaryMax')} />
              </Field>
              <Field id="app-salaryCurrency" label={<span className="sr-only">Currency</span>} error={errors.salaryCurrency}>
                <input placeholder="SGD" maxLength={3} {...bind('salaryCurrency')} />
              </Field>
            </div>
          </fieldset>

          <Field id="app-contactName" label="Contact name">
            <input {...bind('contactName')} maxLength={200} />
          </Field>
          <Field id="app-contactEmail" label="Contact email" error={errors.contactEmail}>
            <input type="email" {...bind('contactEmail')} />
          </Field>

          <Field id="app-tags" label="Tags" error={errors.tags} className="sm:col-span-2">
            <input {...bind('tags')} placeholder="Comma-separated, e.g. remote, fintech" />
          </Field>

          <Field id="app-notes" label="Notes" className="sm:col-span-2">
            <textarea rows={4} maxLength={5000} {...bind('notes')} />
          </Field>
        </div>

        <footer className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={pending}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 disabled:opacity-60"
          >
            {pending ? 'Saving…' : isEdit ? 'Save changes' : 'Add application'}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
