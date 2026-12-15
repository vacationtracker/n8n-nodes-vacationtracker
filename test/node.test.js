const { test } = require('node:test');
const assert = require('node:assert/strict');

const { runNode } = require('./helpers.js');

const ok = (data, extra = {}) => ({ statusCode: 200, body: { data, ...extra } });

const leave = {
	id: 'leaveRequest-1',
	userId: 'user-1',
	approverId: 'user-2',
	leaveTypeId: 'leaveType-1',
	startDate: '2027-03-02',
	endDate: '2027-03-02',
	isFullDayLeave: false,
	startHour: 9,
	endHour: 13,
	durationWorkingDays: 0.5,
	status: 'OPEN',
	reason: 'n8n',
	user: { id: 'user-1', name: 'Ana' },
	leaveType: { id: 'leaveType-1', name: 'Paid Time Off' },
};

test('creating a part-day leave sends dates without time and the parsed hours', async () => {
	const { requests } = await runNode(
		{
			resource: 'leave',
			operation: 'create',
			leaveTypeId: 'leaveType-1',
			startDate: '2027-03-02T00:00:00',
			endDate: '2027-03-02T00:00:00',
			isFullDayLeave: false,
			startTime: '9:30',
			endTime: '24:00',
			additionalFields: { reason: 'Doctor', userId: '' },
		},
		() => ({ statusCode: 201, body: { data: leave } }),
	);
	assert.equal(requests[0].credential, 'vacationTrackerApi');
	assert.equal(requests[0].method, 'POST');
	assert.equal(requests[0].url, 'https://api.vacationtracker.io/v2/leaves');
	assert.deepEqual(requests[0].body, {
		leaveTypeId: 'leaveType-1',
		startDate: '2027-03-02',
		endDate: '2027-03-02',
		isFullDayLeave: false,
		reason: 'Doctor',
		startHour: 9,
		startMinute: 30,
		endHour: 24,
		endMinute: 0,
	});
});

test('an invalid time fails before calling the API', async () => {
	const calls = [];
	await assert.rejects(
		runNode(
			{
				resource: 'toil',
				operation: 'create',
				leaveTypeId: 'leaveType-1',
				startDate: '2027-03-02',
				endDate: '2027-03-02',
				isFullDayLeave: false,
				startTime: '24:30',
				endTime: '25:00',
				additionalFields: {},
			},
			(request) => calls.push(request),
		),
		/Start Time must be in HH:mm format/,
	);
	assert.equal(calls.length, 0);
});

test('Get Many leaves is simplified by default and adds expanded names', async () => {
	const { output, requests } = await runNode(
		{
			resource: 'leave',
			operation: 'getAll',
			startDate: '2027-03-01',
			endDate: '2027-03-31',
			returnAll: true,
			filters: { status: 'OPEN' },
			options: { expand: ['user', 'leaveType'] },
		},
		() => ok([leave]),
	);
	assert.deepEqual(requests[0].qs, {
		startDate: '2027-03-01',
		endDate: '2027-03-31',
		status: 'OPEN',
		expand: ['user', 'leaveType'],
		limit: 1000,
	});
	assert.deepEqual(output, [
		{
			id: 'leaveRequest-1',
			status: 'OPEN',
			userId: 'user-1',
			leaveTypeId: 'leaveType-1',
			startDate: '2027-03-02',
			endDate: '2027-03-02',
			isFullDayLeave: false,
			durationWorkingDays: 0.5,
			userName: 'Ana',
			leaveTypeName: 'Paid Time Off',
		},
	]);
});

test('Get leave returns the raw record when Simplify is off', async () => {
	const { output } = await runNode(
		{ resource: 'leave', operation: 'get', id: 'leaveRequest-1', simplify: false, options: {} },
		() => ok(leave),
	);
	assert.deepEqual(output, [leave]);
});

test('Get Many follows nextToken and stops at the limit', async () => {
	const pages = [ok([{ id: 'u1' }, { id: 'u2' }], { nextToken: 'page-2' }), ok([{ id: 'u3' }, { id: 'u4' }], { nextToken: 'page-3' })];
	const { output, requests } = await runNode(
		{ resource: 'user', operation: 'getAll', returnAll: false, limit: 3, filters: { locations: ['location-1', 'location-2'] }, options: {} },
		() => pages.shift(),
	);
	assert.deepEqual(output.map((user) => user.id), ['u1', 'u2', 'u3']);
	assert.equal(requests.length, 2);
	assert.deepEqual(requests[0].qs, { locations: ['location-1', 'location-2'], limit: 3 });
	assert.equal(requests[1].qs.nextToken, 'page-2');
	assert.equal(requests[0].arrayFormat, 'comma');
});

test('Delete returns { deleted: true }', async () => {
	const { output, requests } = await runNode({ resource: 'toil', operation: 'delete', id: 'toilRequest-1' }, () => ok({ id: 'toilRequest-1', status: 'DELETED' }));
	assert.equal(requests[0].method, 'DELETE');
	assert.equal(requests[0].url, 'https://api.vacationtracker.io/v2/toil/toilRequest-1');
	assert.deepEqual(output, [{ deleted: true }]);
});

test('the user resource locator value is used in the path', async () => {
	const { requests } = await runNode(
		{ resource: 'user', operation: 'moveLocation', userId: { mode: 'list', value: 'email-1' }, locationId: 'location-2' },
		() => ok({ id: 'email-1', locationId: 'location-2' }),
	);
	assert.equal(requests[0].method, 'PUT');
	assert.equal(requests[0].url, 'https://api.vacationtracker.io/v2/users/email-1/location');
	assert.deepEqual(requests[0].body, { locationId: 'location-2' });
});

test('updating a user sends cleared fields as null', async () => {
	const { requests } = await runNode(
		{ resource: 'user', operation: 'update', userId: { mode: 'id', value: 'email-1' }, updateFields: { firstName: 'Ana', startDate: '2026-01-05T00:00:00' }, clearFields: ['employeeId'] },
		() => ok({ id: 'email-1' }),
	);
	assert.deepEqual(requests[0].body, { firstName: 'Ana', startDate: '2026-01-05', employeeId: null });
});

test('an unlimited quota does not send an amount', async () => {
	const { requests } = await runNode(
		{ resource: 'user', operation: 'updateQuota', userId: { mode: 'id', value: 'email-1' }, leaveTypeId: 'leaveType-1', quotaPeriod: 'next', unlimited: true, quotaFields: {} },
		() => ok({}),
	);
	assert.deepEqual(requests[0].body, { period: 'next', unlimited: true });
});

test('a 202 is polled through the operation and returns the final resource', async () => {
	const responses = [
		{ statusCode: 202, body: { operation: { id: 'pa_1', status: 'PENDING', url: '/v2/operations/pa_1' } } },
		ok({ id: 'pa_1', status: 'SUCCEEDED', resource: { url: '/v2/leaves/leaveRequest-1' } }),
		ok({ ...leave, status: 'APPROVED' }),
	];
	const { output, requests } = await runNode({ resource: 'leave', operation: 'approve', id: 'leaveRequest-1', reason: '' }, () => responses.shift());
	assert.deepEqual(
		requests.map((request) => `${request.method} ${request.url.replace('https://api.vacationtracker.io', '')}`),
		['POST /v2/leaves/leaveRequest-1/approve', 'GET /v2/operations/pa_1', 'GET /v2/leaves/leaveRequest-1'],
	);
	assert.equal(output[0].status, 'APPROVED');
});

test('API errors show the API description, resolution and code', async () => {
	const apiError = Object.assign(new Error('Request failed with status code 422'), {
		httpCode: '422',
		response: {
			status: 422,
			data: {
				error: {
					code: 'TOIL_NOT_ALLOWED',
					description: 'Time off in lieu is not enabled for this user or leave type.',
					resolution: 'Ask an admin to enable time off in lieu for the leave type in the user location.',
					requestId: 'req-1',
				},
			},
		},
	});
	await assert.rejects(
		runNode({ resource: 'toil', operation: 'get', id: 'toilRequest-1' }, () => {
			throw apiError;
		}),
		(error) => {
			assert.equal(error.message, 'Time off in lieu is not enabled for this user or leave type.');
			assert.match(error.description, /Ask an admin/);
			assert.match(error.description, /TOIL_NOT_ALLOWED/);
			assert.match(error.description, /req-1/);
			return true;
		},
	);
});

test('with Continue On Fail the error becomes an output item', async () => {
	const { output } = await runNode({ resource: 'leave', operation: 'get', id: 'x', options: {}, continueOnFail: true }, () => {
		throw Object.assign(new Error('Not found'), { httpCode: '404', response: { status: 404, data: { error: { description: 'Not found here' } } } });
	});
	assert.deepEqual(output, [{ error: 'Not found here' }]);
});
