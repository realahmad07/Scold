'use strict';
// Revisions contain skill definitions only. Runtime parameter values never belong here.
const MAX_REVISIONS = 10;
function definition(skill) {
  return { name: skill.name, prompt: skill.prompt, ...(skill.workflow ? { workflow: skill.workflow } : {}),
    ...(skill.inputs && Object.keys(skill.inputs).length ? { inputs: skill.inputs } : {}) };
}
function reviseSkill(previous, content, now = Date.now()) {
  const next = definition(content);
  const version = Number.isInteger(previous?.version) && previous.version > 0 ? previous.version : 1;
  let revisions = Array.isArray(previous?.revisions) ? previous.revisions.slice(-MAX_REVISIONS) : [];
  if (previous && !revisions.length) revisions = [{ version, at: Number(previous.updatedAt) || now, ...definition(previous) }];
  if (previous && JSON.stringify(definition(previous)) === JSON.stringify(next)) return { ...next, version, revisions };
  const nextVersion = previous ? version + 1 : 1;
  revisions.push({ version: nextVersion, at: now, ...next });
  return { ...next, version: nextVersion, revisions: revisions.slice(-MAX_REVISIONS) };
}
function restoreSkill(previous, version, now = Date.now()) {
  const revision = (Array.isArray(previous?.revisions) ? previous.revisions : []).find(item => item.version === version);
  if (!revision) throw Error('That skill version is no longer available.');
  return reviseSkill(previous, revision, now);
}
module.exports = { MAX_REVISIONS, reviseSkill, restoreSkill };
