const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createHmac } = require('node:crypto');

const { verifySignature } = require('../dist/nodes/VacationTracker/VacationTrackerTrigger.node.js');

const secret = 'whsec_AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCd';
const rawBody = Buffer.from('{"id":"evt_1","type":"leave.approved","data":{"id":"leaveRequest-1"}}');
const now = 1800000000;

const sign = (timestamp, key = secret, body = rawBody) =>
	createHmac('sha256', key).update(`${timestamp}.${body.toString()}`).digest('hex');

const verify = (header) => verifySignature({ header, rawBody, secret, nowSeconds: now });

test('accepts a valid signature', () => {
	assert.equal(verify(`t=${now},v1=${sign(now)}`), true);
});

test('accepts spaces after commas', () => {
	assert.equal(verify(`t=${now}, v1=${sign(now)}`), true);
});

test('accepts the new secret while the previous one is still signed during rotation', () => {
	assert.equal(verify(`t=${now},v1=${sign(now, 'whsec_previous')},v1=${sign(now)}`), true);
});

test('rejects a signature made with another secret', () => {
	assert.equal(verify(`t=${now},v1=${sign(now, 'whsec_other')}`), false);
});

test('rejects a body that does not match the signature', () => {
	assert.equal(verify(`t=${now},v1=${sign(now, secret, Buffer.from('{}'))}`), false);
});

test('rejects deliveries older than five minutes', () => {
	assert.equal(verify(`t=${now - 301},v1=${sign(now - 301)}`), false);
	assert.equal(verify(`t=${now - 300},v1=${sign(now - 300)}`), true);
});

test('rejects missing or malformed headers', () => {
	assert.equal(verify(undefined), false);
	assert.equal(verify(`t=${now}`), false);
	assert.equal(verify('nonsense'), false);
	assert.equal(verify(`t=${now},v1=zz`), false);
});
