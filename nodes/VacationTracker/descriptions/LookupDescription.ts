import type { INodeProperties } from 'n8n-workflow';

export const lookupResources = [
	{ value: 'department', one: 'department', many: 'departments' },
	{ value: 'holiday', one: 'holiday', many: 'holidays' },
	{ value: 'label', one: 'label', many: 'labels' },
	{ value: 'leaveType', one: 'leave type', many: 'leave types' },
	{ value: 'location', one: 'location', many: 'locations' },
] as const;

export const lookupDescription: INodeProperties[] = [
	...lookupResources.map(
		({ value, many }): INodeProperties => ({
			displayName: 'Operation',
			name: 'operation',
			type: 'options',
			noDataExpression: true,
			displayOptions: { show: { resource: [value] } },
			options: [
				{
					name: 'Get Many',
					value: 'getAll',
					description: `Retrieve a list of ${many}`,
					action: `Get many ${many}`,
				},
			],
			default: 'getAll',
		}),
	),
	{
		displayName: 'Location Name or ID',
		name: 'locationId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getLocations' },
		required: true,
		default: '',
		description:
			'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
		displayOptions: { show: { resource: ['holiday'], operation: ['getAll'] } },
	},
	{
		displayName: 'Year',
		name: 'year',
		type: 'number',
		typeOptions: { minValue: 2000, maxValue: 2100 },
		default: 0,
		description: 'Year to list holidays for. Leave at 0 for the current year.',
		displayOptions: { show: { resource: ['holiday'], operation: ['getAll'] } },
	},
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		description: 'Whether to return all results or only up to a given limit',
		displayOptions: {
			show: { resource: lookupResources.map(({ value }) => value), operation: ['getAll'] },
		},
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		description: 'Max number of results to return',
		displayOptions: {
			show: {
				resource: lookupResources.map(({ value }) => value),
				operation: ['getAll'],
				returnAll: [false],
			},
		},
	},
];
