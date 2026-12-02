// Tail for the "Validate" node. Runs after the pasted approvalLink.js.
const input = $input.first().json;
const body = input && typeof input.body === 'object' && input.body !== null ? input.body : {};
const clean = (v) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim() : '');

// Honeypot first: any value in the hidden `website` field means a bot.
if (body.website !== undefined && body.website !== null && body.website !== '') {
  return [{ json: { honeypot: true, valid: false } }];
}

const name = clean(body.name);
const email = clean(body.email);
const vertical = clean(body.vertical).toLowerCase();
const message = typeof body.message === 'string' ? body.message.replace(/\u0000/g, '').trim() : '';

const errors = [];
if (name.length < 1 || name.length > 120) errors.push('name');
if (email.length > 160 || !/^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]+$/.test(email)) errors.push('email');
if (message.length < 1 || message.length > 2000) errors.push('message');
if (vertical.length > 60 || !/^[a-z0-9-]*$/.test(vertical)) errors.push('vertical');

if (errors.length > 0) {
  return [{ json: { honeypot: false, valid: false, errors } }];
}
return [{ json: { honeypot: false, valid: true, id: newRequestId(), name, email, message, vertical } }];
