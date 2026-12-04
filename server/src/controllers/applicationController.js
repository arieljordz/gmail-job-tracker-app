import * as service from '../services/applicationService.js';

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
