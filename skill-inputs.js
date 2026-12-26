'use strict';
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ScoldSkillInputs = api;
})(globalThis, function () {
  const types = ['text', 'number', 'boolean', 'date', 'choice'];
  function valueFor(value, field) {
    if (value == null || value === '') {
      if (!field.required) return '';
      throw Error('Provide ' + field.name + '.');
    }
    if (!['string', 'number', 'boolean'].includes(typeof value) || (typeof value === 'number' && !Number.isFinite(value)))
      throw Error('Invalid value for ' + field.name + '.');
    const text = String(value);
    if (text.length > 4000 || text.includes('\0')) throw Error('Invalid value for ' + field.name + '.');
    if (field.type === 'number' && (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text) || !Number.isFinite(Number(text))))
      throw Error('Enter a number for ' + field.name + '.');
    if (field.type === 'boolean' && !['true', 'false'].includes(text.toLowerCase())) throw Error('Choose true or false for ' + field.name + '.');
    if (field.type === 'date' && (!/^\d{4}-\d{2}-\d{2}$/.test(text) || !Number.isFinite(Date.parse(text)) ||
        new Date(text).toISOString().slice(0, 10) !== text)) throw Error('Enter a valid date for ' + field.name + '.');
    if (field.type === 'choice' && !field.choices.includes(text)) throw Error('Choose a listed value for ' + field.name + '.');
    return field.type === 'boolean' ? text.toLowerCase() : text;
  }
  function validateSchema(schema, parameters) {
    if (schema == null) return {};
    if (typeof schema !== 'object' || Array.isArray(schema)) throw Error('Skill inputs must be a JSON object.');
    const names = new Set(parameters.map(p => p.name)), result = {};
    for (const [name, item] of Object.entries(schema)) {
      if (!names.has(name) || !item || typeof item !== 'object' || Array.isArray(item) || !types.includes(item.type))
        throw Error('Invalid skill input: ' + name + '.');
      if (Object.hasOwn(item, 'required') && typeof item.required !== 'boolean') throw Error('Invalid required setting for ' + name + '.');
      const field = { type: item.type, required: item.required !== false };
      if (item.type === 'choice') {
        if (!Array.isArray(item.choices) || !item.choices.length || item.choices.length > 20 ||
          item.choices.some(x => typeof x !== 'string' || !x.trim() || x.length > 160) || new Set(item.choices).size !== item.choices.length)
          throw Error('Provide unique choices for ' + name + '.');
        field.choices = [...item.choices];
      }
      if (Object.hasOwn(item, 'default')) field.default = valueFor(item.default, { ...field, name });
      result[name] = field;
    }
    return result;
  }
  function resolveInputs(parameters, schema, supplied = {}) {
    const checked = validateSchema(schema, parameters), values = {}, missing = [];
    const names = new Set(parameters.map(p => p.name));
    if (!supplied || typeof supplied !== 'object' || Array.isArray(supplied) || Object.keys(supplied).some(key => !names.has(key)))
      throw Error('Unknown workflow input.');
    for (const parameter of parameters) {
      const field = { name: parameter.name, type: 'text', required: true, ...checked[parameter.name] };
      if (Object.hasOwn(supplied, field.name)) values[field.name] = valueFor(supplied[field.name], field);
      else if (Object.hasOwn(field, 'default')) values[field.name] = field.default;
      else missing.push({ ...parameter, ...field });
    }
    return { values, missing };
  }
  function inputControl(field, doc = document) {
    let input;
    if (field.type === 'choice' || field.type === 'boolean') {
      input = doc.createElement('select');
      for (const value of ['', ...(field.type === 'boolean' ? ['true', 'false'] : field.choices)]) {
        const option = doc.createElement('option'); option.value = value; option.textContent = value || 'Choose…'; input.append(option);
      }
    } else {
      input = doc.createElement('input'); input.type = field.type === 'text' ? 'text' : field.type;
      if (field.type === 'number') input.step = 'any';
      if (field.type === 'text') input.maxLength = 4000;
    }
    input.required = field.required; return input;
  }
  return { validateSchema, resolveInputs, inputControl };
});
