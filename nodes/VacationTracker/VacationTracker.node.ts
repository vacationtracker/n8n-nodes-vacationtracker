import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { lookupDescription } from './descriptions/LookupDescription';
import { timeOffDescription } from './descriptions/TimeOffDescription';
import { userDescription } from './descriptions/UserDescription';
import type { VtRequest } from './GenericFunctions';
import { vtApiRequest, vtApiRequestList } from './GenericFunctions';

const MAX_PAGE_SIZE = 1000;

const timeOffPaths: Record<string, string> = { leave: '/v2/leaves', toil: '/v2/toil' };

const lookupPaths: Record<string, string> = {
	department: '/v2/departments',
	label: '/v2/labels',
	leaveType: '/v2/leave-types',
	location: '/v2/locations',
};

function toDate(value: unknown): string {
	return String(value).slice(0, 10);
}

const describeUser = (user: IDataObject) => `${user.name as string} (${user.email as string})`;

const SIMPLIFIED_TIME_OFF_FIELDS = [
	'id',
	'status',
	'userId',
	'leaveTypeId',
	'startDate',
	'endDate',
	'isFullDayLeave',
	'durationWorkingDays',
];

function simplifyTimeOff(record: IDataObject): IDataObject {
	const simplified: IDataObject = {};
	for (const field of SIMPLIFIED_TIME_OFF_FIELDS) {
		if (record[field] !== undefined) simplified[field] = record[field];
	}
	const user = record.user as IDataObject | undefined;
	const leaveType = record.leaveType as IDataObject | undefined;
	if (user?.name) simplified.userName = user.name;
	if (leaveType?.name) simplified.leaveTypeName = leaveType.name;
	return simplified;
}

function compact(fields: IDataObject): IDataObject {
	return Object.fromEntries(
		Object.entries(fields).filter(
			([, value]) => value !== '' && value !== undefined && !(Array.isArray(value) && value.length === 0),
		),
	);
}

async function loadNamedOptions(
	context: ILoadOptionsFunctions,
	path: string,
	describe: (record: IDataObject) => string = (record) => record.name as string,
): Promise<INodePropertyOptions[]> {
	const records = await vtApiRequestList.call(context, {
		method: 'GET',
		path,
		qs: path === '/v2/users' ? { limit: MAX_PAGE_SIZE } : undefined,
	});
	return records
		.map((record) => ({ name: describe(record), value: record.id as string }))
		.sort((a, b) => a.name.localeCompare(b.name));
}

export class VacationTracker implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Vacation Tracker',
		name: 'vacationTracker',
		icon: {
			light: 'file:../../icons/vacationTracker.svg',
			dark: 'file:../../icons/vacationTracker.dark.svg',
		},
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Manage leaves, TOIL and users in Vacation Tracker',
		defaults: { name: 'Vacation Tracker' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'vacationTrackerApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Department', value: 'department' },
					{ name: 'Holiday', value: 'holiday' },
					{ name: 'Label', value: 'label' },
					{ name: 'Leave', value: 'leave' },
					{ name: 'Leave Type', value: 'leaveType' },
					{ name: 'Location', value: 'location' },
					{ name: 'TOIL', value: 'toil' },
					{ name: 'User', value: 'user' },
				],
				default: 'leave',
			},
			...timeOffDescription('leave'),
			...timeOffDescription('toil'),
			...userDescription,
			...lookupDescription,
		],
	};

	methods = {
		loadOptions: {
			async getDepartments(this: ILoadOptionsFunctions) {
				return await loadNamedOptions(this, '/v2/departments');
			},
			async getLabels(this: ILoadOptionsFunctions) {
				return await loadNamedOptions(this, '/v2/labels');
			},
			async getLeaveTypes(this: ILoadOptionsFunctions) {
				return await loadNamedOptions(this, '/v2/leave-types');
			},
			async getLocations(this: ILoadOptionsFunctions) {
				return await loadNamedOptions(this, '/v2/locations');
			},
			async getUsers(this: ILoadOptionsFunctions) {
				return await loadNamedOptions(this, '/v2/users', describeUser);
			},
		},
		listSearch: {
			async searchUsers(
				this: ILoadOptionsFunctions,
				filter?: string,
			): Promise<INodeListSearchResult> {
				const options = await loadNamedOptions(this, '/v2/users', describeUser);
				const needle = filter?.trim().toLowerCase();
				return {
					results: needle
						? options.filter((option) => option.name.toLowerCase().includes(needle))
						: options,
				};
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				let result: IDataObject | IDataObject[];
				if (resource === 'leave' || resource === 'toil') {
					result = await executeTimeOff.call(this, { resource, operation, i });
				} else if (resource === 'user') {
					result = await executeUser.call(this, operation, i);
				} else {
					result = await executeLookup.call(this, resource, i);
				}

				returnData.push(
					...this.helpers.constructExecutionMetaData(this.helpers.returnJsonArray(result), {
						itemData: { item: i },
					}),
				);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject, { itemIndex: i });
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

function parseTime(this: IExecuteFunctions, value: string, field: string, i: number) {
	const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
	const hour = match ? Number(match[1]) : NaN;
	const minute = match ? Number(match[2]) : NaN;
	if (!match || hour > 24 || minute > 59 || (hour === 24 && minute !== 0)) {
		throw new NodeOperationError(this.getNode(), `${field} must be in HH:mm format, for example 09:30`, {
			itemIndex: i,
		});
	}
	return { hour, minute };
}

function timeFieldsToBody(
	this: IExecuteFunctions,
	times: { startTime: string; endTime: string },
	i: number,
): IDataObject {
	const start = parseTime.call(this, times.startTime, 'Start Time', i);
	const end = parseTime.call(this, times.endTime, 'End Time', i);
	return {
		startHour: start.hour,
		startMinute: start.minute,
		endHour: end.hour,
		endMinute: end.minute,
	};
}

// Departments, labels, leave types, locations and holidays come back in one page and reject `limit`.
async function getMany(
	this: IExecuteFunctions,
	request: VtRequest,
	i: number,
	paginated = true,
): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i) as boolean;
	const limit = returnAll ? undefined : (this.getNodeParameter('limit', i) as number);
	const pageSize = Math.min(limit ?? MAX_PAGE_SIZE, MAX_PAGE_SIZE);
	return await vtApiRequestList.call(
		this,
		paginated ? { ...request, qs: { ...request.qs, limit: pageSize } } : request,
		limit,
	);
}

interface TimeOffParams {
	resource: 'leave' | 'toil';
	operation: string;
	i: number;
}

async function executeTimeOff(
	this: IExecuteFunctions,
	params: TimeOffParams,
): Promise<IDataObject | IDataObject[]> {
	const { resource, operation, i } = params;
	const basePath = timeOffPaths[resource];
	const idPath = () =>
		`${basePath}/${encodeURIComponent(this.getNodeParameter('id', i) as string)}`;
	const expand = () =>
		resource === 'leave'
			? ((this.getNodeParameter('options.expand', i, []) as string[]) ?? [])
			: [];

	const simplify = (records: IDataObject | IDataObject[]) => {
		if (!(this.getNodeParameter('simplify', i, true) as boolean)) return records;
		return Array.isArray(records) ? records.map(simplifyTimeOff) : simplifyTimeOff(records);
	};

	switch (operation) {
		case 'get':
			return simplify(
				await vtApiRequest.call(this, {
					method: 'GET',
					path: idPath(),
					qs: compact({ expand: expand() }),
				}),
			);

		case 'getAll': {
			const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
			const records = await getMany.call(
				this,
				{
					method: 'GET',
					path: basePath,
					qs: compact({
						startDate: toDate(this.getNodeParameter('startDate', i)),
						endDate: toDate(this.getNodeParameter('endDate', i)),
						status: filters.status,
						expand: expand(),
					}),
				},
				i,
			);
			return simplify(records);
		}

		case 'create': {
			const isFullDayLeave = this.getNodeParameter('isFullDayLeave', i) as boolean;
			const additional = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
			const body: IDataObject = {
				leaveTypeId: this.getNodeParameter('leaveTypeId', i) as string,
				startDate: toDate(this.getNodeParameter('startDate', i)),
				endDate: toDate(this.getNodeParameter('endDate', i)),
				isFullDayLeave,
				...compact(additional),
			};
			if (!isFullDayLeave) {
				Object.assign(
					body,
					timeFieldsToBody.call(
						this,
						{
							startTime: this.getNodeParameter('startTime', i) as string,
							endTime: this.getNodeParameter('endTime', i) as string,
						},
						i,
					),
				);
			}
			return await vtApiRequest.call(this, { method: 'POST', path: basePath, body });
		}

		case 'update': {
			const fields = compact(this.getNodeParameter('updateFields', i, {}) as IDataObject);
			const { startTime, endTime, ...rest } = fields;
			const body: IDataObject = { ...rest };
			if (body.startDate) body.startDate = toDate(body.startDate);
			if (body.endDate) body.endDate = toDate(body.endDate);
			if (startTime !== undefined || endTime !== undefined) {
				if (startTime === undefined || endTime === undefined) {
					throw new NodeOperationError(
						this.getNode(),
						'Set both Start Time and End Time for a part-day request',
						{ itemIndex: i },
					);
				}
				body.isFullDayLeave = false;
				Object.assign(
					body,
					timeFieldsToBody.call(
						this,
						{ startTime: startTime as string, endTime: endTime as string },
						i,
					),
				);
			}
			if (Object.keys(body).length === 0) {
				throw new NodeOperationError(this.getNode(), 'Add at least one field to update', {
					itemIndex: i,
				});
			}
			return await vtApiRequest.call(this, { method: 'PATCH', path: idPath(), body });
		}

		case 'delete':
			await vtApiRequest.call(this, { method: 'DELETE', path: idPath() });
			return { deleted: true };

		case 'approve':
		case 'cancel':
		case 'deny':
			return await vtApiRequest.call(this, {
				method: 'POST',
				path: `${idPath()}/${operation}`,
				body: compact({ reason: this.getNodeParameter('reason', i, '') as string }),
			});
	}

	throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
}

async function executeUser(
	this: IExecuteFunctions,
	operation: string,
	i: number,
): Promise<IDataObject | IDataObject[]> {
	if (operation === 'getAll') {
		const filters = this.getNodeParameter('filters', i, {}) as IDataObject;
		const options = this.getNodeParameter('options', i, {}) as IDataObject;
		return await getMany.call(
			this,
			{ method: 'GET', path: '/v2/users', qs: compact({ ...filters, expand: options.expand }) },
			i,
		);
	}

	const userId = this.getNodeParameter('userId', i, '', { extractValue: true }) as string;
	const userPath = `/v2/users/${encodeURIComponent(userId)}`;

	switch (operation) {
		case 'get': {
			const options = this.getNodeParameter('options', i, {}) as IDataObject;
			return await vtApiRequest.call(this, {
				method: 'GET',
				path: userPath,
				qs: compact({ expand: options.expand }),
			});
		}

		case 'update': {
			const fields = compact(this.getNodeParameter('updateFields', i, {}) as IDataObject);
			for (const dateField of ['birthday', 'startDate', 'endDate']) {
				if (fields[dateField]) fields[dateField] = toDate(fields[dateField]);
			}
			for (const cleared of this.getNodeParameter('clearFields', i, []) as string[]) {
				fields[cleared] = null;
			}
			if (Object.keys(fields).length === 0) {
				throw new NodeOperationError(this.getNode(), 'Add at least one field to update', {
					itemIndex: i,
				});
			}
			return await vtApiRequest.call(this, { method: 'PATCH', path: userPath, body: fields });
		}

		case 'activate':
		case 'deactivate':
			return await vtApiRequest.call(this, { method: 'POST', path: `${userPath}/${operation}` });

		case 'getBalances':
			return await vtApiRequest.call(this, {
				method: 'GET',
				path: `${userPath}/balances`,
				qs: { period: this.getNodeParameter('balancePeriod', i) as string },
			});

		case 'getQuotas':
			return await vtApiRequest.call(this, {
				method: 'GET',
				path: `${userPath}/quotas`,
				qs: { period: this.getNodeParameter('quotaPeriod', i) as string },
			});

		case 'getProjection': {
			const qs: IDataObject = { leaveTypeId: this.getNodeParameter('leaveTypeId', i) as string };
			if (this.getNodeParameter('projectBy', i) === 'date') {
				qs.date = toDate(this.getNodeParameter('projectionDate', i));
			} else {
				qs.amount = this.getNodeParameter('projectionAmount', i) as number;
				qs.unit = this.getNodeParameter('projectionUnit', i) as string;
			}
			return await vtApiRequest.call(this, { method: 'GET', path: `${userPath}/projection`, qs });
		}

		case 'updateQuota': {
			const unlimited = this.getNodeParameter('unlimited', i) as boolean;
			const body: IDataObject = {
				period: this.getNodeParameter('quotaPeriod', i) as string,
				...(this.getNodeParameter('quotaFields', i, {}) as IDataObject),
			};
			if (unlimited) body.unlimited = true;
			else body.amount = this.getNodeParameter('quotaAmount', i) as number;
			const leaveTypeId = encodeURIComponent(this.getNodeParameter('leaveTypeId', i) as string);
			return await vtApiRequest.call(this, {
				method: 'PUT',
				path: `${userPath}/quotas/${leaveTypeId}`,
				body,
			});
		}

		case 'getLabels':
			return await vtApiRequest.call(this, { method: 'GET', path: `${userPath}/labels` });

		case 'addLabel':
			return await vtApiRequest.call(this, {
				method: 'POST',
				path: `${userPath}/labels`,
				body: { labelId: this.getNodeParameter('labelId', i) as string },
			});

		case 'removeLabel': {
			const labelId = encodeURIComponent(this.getNodeParameter('labelId', i) as string);
			return await vtApiRequest.call(this, {
				method: 'DELETE',
				path: `${userPath}/labels/${labelId}`,
			});
		}

		case 'moveLocation':
			return await vtApiRequest.call(this, {
				method: 'PUT',
				path: `${userPath}/location`,
				body: { locationId: this.getNodeParameter('locationId', i) as string },
			});

		case 'moveDepartment':
			return await vtApiRequest.call(this, {
				method: 'PUT',
				path: `${userPath}/department`,
				body: { departmentId: this.getNodeParameter('departmentId', i) as string },
			});
	}

	throw new NodeOperationError(this.getNode(), `Unknown operation: ${operation}`, { itemIndex: i });
}

async function executeLookup(
	this: IExecuteFunctions,
	resource: string,
	i: number,
): Promise<IDataObject[]> {
	if (resource === 'holiday') {
		const locationId = encodeURIComponent(this.getNodeParameter('locationId', i) as string);
		const year = this.getNodeParameter('year', i, 0) as number;
		return await getMany.call(
			this,
			{
				method: 'GET',
				path: `/v2/locations/${locationId}/holidays`,
				qs: year ? { year } : {},
			},
			i,
			false,
		);
	}

	const path = lookupPaths[resource];
	if (!path) {
		throw new NodeOperationError(this.getNode(), `Unknown resource: ${resource}`, { itemIndex: i });
	}
	return await getMany.call(this, { method: 'GET', path }, i, false);
}
