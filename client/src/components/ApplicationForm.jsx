import { useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { useCreateApplication, useUpdateApplication } from '../api/applications';
import { getErrorMessage } from '../api/client';
import { SOURCES, STATUSES } from '../lib/constants';
import { toDateInput, todayInput } from '../lib/format';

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
  `mt-1 block w-full rounded-md border bg-white dark:bg-slate-900 px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-2 ${
    invalid ? 'border-rose-400 focus:ring-rose-500/30' : 'border-slate-300 dark:border-slate-600 focus:border-indigo-500 focus:ring-indigo-500/30'
  }`;

function Field({ id, label, error, required, className = '', children }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="block text-sm font-medium text-slate-700 dark:text-slate-300">
        {label}
        {required && <span className="text-rose-600 dark:text-rose-400"> *</span>}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="mt-1 text-xs text-rose-600 dark:text-rose-400">
          {error}
        </p>
      )}
    </div>
  );
}

/** Only the fields whose value differs from `base` (so edits never overwrite concurrent changes to other fields). */
function changedFields(payload, base) {
  return Object.fromEntries(
    Object.entries(payload).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(base[key])),
  );
}

/**
 * Add/edit form for an application, used by the add/edit modal and the detail
 * drawer. In edit mode only changed fields are sent. `hideStatus` leaves the
 * status to a separate control (the drawer's status picker).
 */
export default function ApplicationForm({ application, onDone, onCancel, variant = 'modal', hideStatus = false }) {
  const isEdit = Boolean(application);
  const [values, setValues] = useState(() => initialValues(application));
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const create = useCreateApplication();
  const updateMut = useUpdateApplication();
  const pending = create.isPending || updateMut.isPending;

  // Follow server updates (e.g. a Gmail sync) while the user hasn't typed anything.
  const baseline = useRef(initialValues(application));
  useEffect(() => {
    if (!application) return;
    const next = initialValues(application);
    const dirty = JSON.stringify(values) !== JSON.stringify(baseline.current);
    baseline.current = next;
    if (!dirty) setValues(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [application?.updatedAt]);

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));
  const idPrefix = variant === 'panel' ? 'drawer' : 'app';

  /** Common props for a text-like input bound to `key`. */
  const bind = (key) => ({
    id: `${idPrefix}-${key}`,
    value: values[key],
    onChange: set(key),
    'aria-invalid': Boolean(errors[key]) || undefined,
    'aria-describedby': errors[key] ? `${idPrefix}-${key}-error` : undefined,
    className: inputClass(errors[key]),
  });
  const fid = (key) => `${idPrefix}-${key}`;

  function onSubmit(e) {
    e.preventDefault();
    setServerError('');
    const found = validateValues(values);
    setErrors(found);
    if (Object.keys(found).length) {
      document.getElementById(fid(Object.keys(found)[0]))?.focus();
      return;
    }

    const payload = toPayload(values);
    if (hideStatus) delete payload.status;
    const options = {
      onSuccess: () => {
        toast.success(isEdit ? 'Application updated' : 'Application added');
        onDone?.();
      },
      onError: (err) => setServerError(getErrorMessage(err)),
    };
    if (isEdit) {
      const changes = changedFields(payload, toPayload(initialValues(application)));
      if (!Object.keys(changes).length) {
        toast('No changes to save');
        return;
      }
      updateMut.mutate({ id: application.id, ...changes }, options);
    } else create.mutate(payload, options);
  }

  const panel = variant === 'panel';
  const wide = panel ? '' : 'sm:col-span-2';

  return (
    <form noValidate onSubmit={onSubmit} className={panel ? '' : 'flex min-h-0 flex-1 flex-col'}>
      <div className={panel ? 'grid gap-4' : 'grid flex-1 gap-4 overflow-y-auto px-6 py-5 sm:grid-cols-2'}>
        {serverError && (
          <p role="alert" className={`rounded-md bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-sm text-rose-700 dark:text-rose-300 ${wide}`}>
            {serverError}
          </p>
        )}

        <Field id={fid('company')} label="Company" required error={errors.company}>
          <input {...bind('company')} data-autofocus={panel ? undefined : true} maxLength={200} />
        </Field>
        <Field id={fid('role')} label="Role" required error={errors.role}>
          <input {...bind('role')} maxLength={200} />
        </Field>

        {!hideStatus && (
          <Field id={fid('status')} label="Status">
            <select {...bind('status')}>
              {STATUSES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </Field>
        )}
        <Field id={fid('source')} label="Source">
          <select {...bind('source')}>
            {SOURCES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>

        <Field id={fid('appliedAt')} label="Applied on" required error={errors.appliedAt}>
          <input type="date" {...bind('appliedAt')} />
        </Field>
        <Field id={fid('followUpAt')} label="Follow up on" error={errors.followUpAt}>
          <input type="date" {...bind('followUpAt')} />
        </Field>

        <Field id={fid('location')} label="Location" error={errors.location}>
          <input {...bind('location')} placeholder="e.g. Singapore / Remote" maxLength={200} />
        </Field>
        <Field id={fid('jobUrl')} label="Job posting URL" error={errors.jobUrl}>
          <input type="url" {...bind('jobUrl')} placeholder="https://…" />
        </Field>

        <fieldset className={wide}>
          <legend className="text-sm font-medium text-slate-700 dark:text-slate-300">Salary</legend>
          <div className="mt-1 grid grid-cols-[1fr_1fr_6rem] gap-3">
            <Field id={fid('salaryMin')} label={<span className="sr-only">Minimum</span>} error={errors.salaryMin}>
              <input type="number" min="0" inputMode="numeric" placeholder="Min" {...bind('salaryMin')} />
            </Field>
            <Field id={fid('salaryMax')} label={<span className="sr-only">Maximum</span>} error={errors.salaryMax}>
              <input type="number" min="0" inputMode="numeric" placeholder="Max" {...bind('salaryMax')} />
            </Field>
            <Field id={fid('salaryCurrency')} label={<span className="sr-only">Currency</span>} error={errors.salaryCurrency}>
              <input placeholder="SGD" maxLength={3} {...bind('salaryCurrency')} />
            </Field>
          </div>
        </fieldset>

        <Field id={fid('contactName')} label="Contact name">
          <input {...bind('contactName')} maxLength={200} />
        </Field>
        <Field id={fid('contactEmail')} label="Contact email" error={errors.contactEmail}>
          <input type="email" {...bind('contactEmail')} />
        </Field>

        <Field id={fid('tags')} label="Tags" error={errors.tags} className={wide}>
          <input {...bind('tags')} placeholder="Comma-separated, e.g. remote, fintech" />
        </Field>

        <Field id={fid('notes')} label="Notes" className={wide}>
          <textarea rows={4} maxLength={5000} {...bind('notes')} />
        </Field>
      </div>

      <footer className={panel ? 'mt-5 flex justify-end gap-3' : 'flex justify-end gap-3 border-t border-slate-200 dark:border-slate-700 px-6 py-4'}>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          disabled={pending}
          className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-slate-900 disabled:opacity-60"
        >
          {pending ? 'Saving…' : isEdit ? 'Save changes' : 'Add application'}
        </button>
      </footer>
    </form>
  );
}
