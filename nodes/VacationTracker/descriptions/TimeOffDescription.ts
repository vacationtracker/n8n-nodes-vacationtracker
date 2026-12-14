import type { INodeProperties } from 'n8n-workflow';

type TimeOffResource = 'leave' | 'toil';

const labels: Record<TimeOffResource, { one: string; many: string; idHint: string }> = {
	leave: { one: 'leave', many: 'leaves', idHint: 'leaveRequest-...' },
	toil: { one: 'TOIL request', many: 'TOIL requests', idHint: 'toilRequest-...' },
};

const statusOptions = [
	{ name: 'Approved', value: 'APPROVED' },
	{ name: 'Cancelled', value: 'CANCELLED' },
	{ name: 'Deleted', value: 'DELETED' },
	{ name: 'Denied', value: 'DENIED' },
	{ name: 'Expired', value: 'EXPIRED' },
	{ name: 'Open', value: 'OPEN' },
];

const overrideAutomationOptions = [
	{ name: 'Blackout Period', value: 'BLACKOUT_PERIOD' },
	{ name: 'Leave Duration Limit', value: 'LEAVE_DURATION_LIMIT' },
	{ name: 'Leave Request Notice Period', value: 'LEAVE_REQUEST_NOTICE_PERIOD' },
	{ name: 'Maximum Users Away', value: 'MAXIMUM_USERS_AWAY' },
	{ name: 'Probation Period', value: 'PROBATION_PERIOD' },
];

const expandOptions = [
	{ name: 'Approver', value: 'approver' },
	{ name: 'Leave Type', value: 'leaveType' },
	{ name: 'User', value: 'user' },
];

const timeFields = (): INodeProperties[] => [
	{
		displayName: 'Start Time',
		name: 'startTime',
		type: 'string',
		default: '09:00',
		placeholder: '09:00',
		description: "Start time in the user's time zone, in 24-hour HH:mm format",
	},
	{
		displayName: 'End Time',
		name: 'endTime',
		type: 'string',
		default: '13:00',
		placeholder: '13:00',
		description:
			"End time in the user's time zone, in 24-hour HH:mm format. Use 24:00 for the end of the day.",
	},
];

export function timeOffDescription(resource: TimeOffResource): INodeProperties[] {
	const { one, many, idHint } = labels[resource];
	const show = (operation: string[]) => ({ show: { resource: [resource], operation } });
	const isLeave = resource === 'leave';

	const fields: INodeProperties[] = [
		{
			displayName: 'Operation',
			name: 'operation',
			type: 'options',
			noDataExpression: true,
			displayOptions: { show: { resource: [resource] } },
			options: [
				{ name: 'Approve', value: 'approve', description: `Approve a ${one}`, action: `Approve a ${one}` },
				{ name: 'Cancel', value: 'cancel', description: `Cancel a ${one}`, action: `Cancel a ${one}` },
				{ name: 'Create', value: 'create', description: `Create a ${one}`, action: `Create a ${one}` },
				{ name: 'Delete', value: 'delete', description: `Delete a ${one}`, action: `Delete a ${one}` },
				{ name: 'Deny', value: 'deny', description: `Deny a ${one}`, action: `Deny a ${one}` },
				{ name: 'Get', value: 'get', description: `Get a ${one}`, action: `Get a ${one}` },
				{
					name: 'Get Many',
					value: 'getAll',
					description: `Get ${many} between two dates`,
					action: `Get many ${many}`,
				},
				{ name: 'Update', value: 'update', description: `Update a ${one}`, action: `Update a ${one}` },
			],
			default: 'getAll',
		},
		{
			displayName: `${isLeave ? 'Leave' : 'TOIL Request'} ID`,
			name: 'id',
			type: 'string',
			required: true,
			default: '',
			placeholder: idHint,
			displayOptions: show(['approve', 'cancel', 'delete', 'deny', 'get', 'update']),
		},
		{
			displayName: 'Reason',
			name: 'reason',
			type: 'string',
			default: '',
			description: 'Optional reason for the decision, shown to the user',
			displayOptions: show(['approve', 'cancel', 'deny']),
		},

		// Create
		{
			displayName: 'Leave Type Name or ID',
			name: 'leaveTypeId',
			type: 'options',
			description: 'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			typeOptions: { loadOptionsMethod: 'getLeaveTypes' },
			required: true,
			default: '',
			displayOptions: show(['create']),
		},
		{
			displayName: 'Start Date',
			name: 'startDate',
			type: 'dateTime',
			required: true,
			default: '',
			description: 'First day, only the date part is used',
			displayOptions: show(['create', 'getAll']),
		},
		{
			displayName: 'End Date',
			name: 'endDate',
			type: 'dateTime',
			required: true,
			default: '',
			description: 'Last day, only the date part is used',
			displayOptions: show(['create', 'getAll']),
		},
		{
			displayName: 'Full Day',
			name: 'isFullDayLeave',
			type: 'boolean',
			default: true,
			description: 'Whether it covers full days. Turn it off to set start and end times for part of a day.',
			displayOptions: show(['create']),
		},
		...timeFields().map((field) => ({
			...field,
			displayOptions: { show: { resource: [resource], operation: ['create'], isFullDayLeave: [false] } },
		})),
		{
			displayName: 'Additional Fields',
			name: 'additionalFields',
			type: 'collection',
			placeholder: 'Add Field',
			default: {},
			displayOptions: show(['create']),
			options: [
				{
					displayName: 'Reason',
					name: 'reason',
					type: 'string',
					default: '',
					description: 'Some leave policies require a reason',
				},
				...(isLeave
					? ([
							{
								displayName: 'Override Automations',
								name: 'overrideAutomations',
								type: 'multiOptions',
								options: overrideAutomationOptions,
								default: [],
								description:
									'Automation warnings to override when adding a leave for another user. Requires the leaves:approve scope.',
							},
							{
								displayName: 'Substitute Approver Name or ID',
								name: 'substituteApproverId',
								type: 'options',
								typeOptions: { loadOptionsMethod: 'getUsers' },
								default: '',
								description:
									'Who approves leaves in place of the user while they are away. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
							},
						] as INodeProperties[])
					: []),
				{
					displayName: 'User Name or ID',
					name: 'userId',
					type: 'options',
					typeOptions: { loadOptionsMethod: 'getUsers' },
					default: '',
					description: `Leave empty to request for the API key owner. Set another user to add an approved ${one} for someone you manage (requires the leaves:approve scope). Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.`,
				},
			],
		},

		// Update
		{
			displayName: 'Update Fields',
			name: 'updateFields',
			type: 'collection',
			placeholder: 'Add Field',
			default: {},
			displayOptions: show(['update']),
			options: [
				{
					displayName: 'End Date',
					name: 'endDate',
					type: 'dateTime',
					default: '',
					description: 'Last day, only the date part is used',
				},
				{
					displayName: 'End Time',
					name: 'endTime',
					type: 'string',
					default: '',
					placeholder: '13:00',
					description: 'Only for part-day requests. 24-hour HH:mm format, 24:00 for the end of the day.',
				},
				{
					displayName: 'Full Day',
					name: 'isFullDayLeave',
					type: 'boolean',
					default: true,
					description: 'Whether it covers full days. When off, Start Time and End Time are required.',
				},
				{
					displayName: 'Leave Type Name or ID',
					name: 'leaveTypeId',
					type: 'options',
					typeOptions: { loadOptionsMethod: 'getLeaveTypes' },
					default: '',
					description:
						'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
				},
				{
					displayName: 'Reason',
					name: 'reason',
					type: 'string',
					default: '',
				},
				{
					displayName: 'Start Date',
					name: 'startDate',
					type: 'dateTime',
					default: '',
					description: 'First day, only the date part is used',
				},
				{
					displayName: 'Start Time',
					name: 'startTime',
					type: 'string',
					default: '',
					placeholder: '09:00',
					description: 'Only for part-day requests. 24-hour HH:mm format.',
				},
				...(isLeave
					? ([
							{
								displayName: 'Substitute Approver Name or ID',
								name: 'substituteApproverId',
								type: 'options',
								typeOptions: { loadOptionsMethod: 'getUsers' },
								default: '',
								description:
									'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
							},
						] as INodeProperties[])
					: []),
			],
		},

		// Get many
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: show(['getAll']),
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
			displayOptions: { show: { resource: [resource], operation: ['getAll'], returnAll: [false] } },
		},
		{
			displayName: 'Filters',
			name: 'filters',
			type: 'collection',
			placeholder: 'Add Filter',
			default: {},
			displayOptions: show(['getAll']),
			options: [
				{
					displayName: 'Status',
					name: 'status',
					type: 'options',
					options: statusOptions,
					default: 'APPROVED',
					description: isLeave
						? 'Only return leaves in this status. Without this filter, only approved leaves are returned.'
						: 'Only return TOIL requests in this status. Without this filter, every status is returned.',
				},
			],
		},
	];

	if (isLeave) {
		fields.push({
			displayName: 'Options',
			name: 'options',
			type: 'collection',
			placeholder: 'Add Option',
			default: {},
			displayOptions: show(['get', 'getAll']),
			options: [
				{
					displayName: 'Include Related Data',
					name: 'expand',
					type: 'multiOptions',
					options: expandOptions,
					default: [],
					description:
						'Related records to include in each leave. User and Approver require the users:read scope, Leave Type requires leave-types:read.',
				},
			],
		});
	}

	return fields;
}
