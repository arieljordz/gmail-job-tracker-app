import * as service from '../services/applicationService.js';
import { toCsv } from '../services/csv.js';

const day = (d) => (d ? new Date(d).toISOString().slice(0, 10) : '');
const stamp = (d) => (d ? new Date(d).toISOString() : '');

const CSV_COLUMNS = [
  { header: 'Company', value: (a) => a.company },
  { header: 'Role', value: (a) => a.role },
  { header: 'Status', value: (a) => a.status },
  { header: 'Emails', value: (a) => a.emailCount ?? 0 },
  { header: 'Source', value: (a) => a.source },
  { header: 'Applied on', value: (a) => day(a.appliedAt) },
  { header: 'Location', value: (a) => a.location },
  { header: 'Job URL', value: (a) => a.jobUrl },
  { header: 'Salary min', value: (a) => a.salary.min },
  { header: 'Salary max', value: (a) => a.salary.max },
  { header: 'Currency', value: (a) => a.salary.currency },
  { header: 'Contact name', value: (a) => a.contact.name },
  { header: 'Contact email', value: (a) => a.contact.email },
  { header: 'Follow up on', value: (a) => day(a.followUpAt) },
  { header: 'Tags', value: (a) => a.tags.join('; ') },
  { header: 'Notes', value: (a) => a.notes },
  { header: 'Origin', value: (a) => a.origin },
  { header: 'Needs review', value: (a) => (a.needsReview ? 'yes' : 'no') },
  { header: 'Created', value: (a) => stamp(a.createdAt) },
  { header: 'Updated', value: (a) => stamp(a.updatedAt) },
];

/** GET /api/applications/export.csv: same filters and sort as the list, no paging. */
export async function exportCsv(req, res) {
  const rows = await service.exportApplications(req.user._id, req.valid.query);
  const filename = `job-applications-${day(new Date())}.csv`;
  res.set({
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Cache-Control': 'no-store',
  });
  // The BOM makes Excel open the file as UTF-8.
  res.send(`﻿${toCsv(rows, CSV_COLUMNS)}`);
}

/** Thin HTTP layer: all handlers run behind requireAuth + validate. */
export async function list(req, res) {
  res.json(await service.listApplications(req.user._id, req.valid.query));
}

export async function get(req, res) {
  res.json({ application: await service.getApplication(req.user._id, req.valid.params.id) });
}

export async function board(req, res) {
  res.json(await service.listBoard(req.user._id));
}

export async function changeStatus(req, res) {
  const application = await service.changeStatus(req.user._id, req.valid.params.id, req.valid.body.status);
  res.json({ application });
}

export async function events(req, res) {
  res.json({ events: await service.listStatusEvents(req.user._id, req.valid.params.id) });
}

export async function create(req, res) {
  const application = await service.createApplication(req.user._id, req.valid.body);
  res.status(201).json({ application });
}

export async function update(req, res) {
  const application = await service.updateApplication(req.user._id, req.valid.params.id, req.valid.body);
  res.json({ application });
}

export async function remove(req, res) {
  await service.deleteApplication(req.user._id, req.valid.params.id);
  res.status(204).end();
}
