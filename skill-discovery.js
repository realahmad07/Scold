'use strict';
// Suggestions never authorize execution. Require a clear, unique match.
const ignored = new Set('a an the to for from in on my me please can could would run use do make create and with this that it i want help workflow skill'.split(' '));
function words(value) {
  return new Set(String(value || '').toLowerCase().match(/[a-z0-9]+/g)?.filter(word => word.length > 1 && !ignored.has(word)) || []);
}
function suggestSkill(request, skills) {
  const query = words(request);
  if (query.size < 2) return null;
  const ranked = (Array.isArray(skills) ? skills : []).filter(skill => skill?.workflow && skill.name).map(skill => {
    const name = words(skill.name), description = words(skill.prompt);
    const overlap = set => [...set].filter(word => query.has(word)).length;
    const nameHits = overlap(name), descriptionHits = overlap(description);
    const nameMatch = name.size >= 2 && nameHits === name.size;
    const descriptionMatch = descriptionHits >= 3 && descriptionHits / query.size >= .7 && descriptionHits / Math.max(1, description.size) >= .4;
    return { skill, score: nameMatch ? 2 + nameHits / query.size : descriptionMatch ? descriptionHits / query.size : 0 };
  }).filter(row => row.score > 0).sort((a, b) => b.score - a.score);
  if (!ranked.length || (ranked[1] && ranked[0].score - ranked[1].score < .25)) return null;
  const { id, name, version } = ranked[0].skill;
  return { id, name, version: version || 1 };
}
module.exports = { suggestSkill };
