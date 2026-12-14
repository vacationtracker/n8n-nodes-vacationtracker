import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeOperationError, sleep } from 'n8n-workflow';

export const BASE_URL = 'https://api.vacationtracker.io';

const OPERATION_POLL_INTERVAL_MS = 2000;
const OPERATION_POLL_ATTEMPTS = 30;

type VtContext = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

export interface VtRequest {
	method: IHttpRequestMethods;
	path: string;
	body?: IDataObject;
	qs?: IDataObject;
}

interface FullResponse {
	statusCode: number;
	body: IDataObject | undefined;
}

async function send(this: VtContext, request: VtRequest): Promise<FullResponse> {
	const options: IHttpRequestOptions = {
		method: request.method,
		url: `${BASE_URL}${request.path}`,
		qs: request.qs,
		body: request.body,
		json: true,
		returnFullResponse: true,
		arrayFormat: 'comma',
	};
	if (!request.body || Object.keys(request.body).length === 0) delete options.body;

	try {
		const response = (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'vacationTrackerApi',
			options,
		)) as FullResponse;
		return response;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

// Writes run asynchronously in Vacation Tracker. When the API's wait window runs out it answers 202
// with an operation; poll it so the workflow always gets the final resource, not a pending marker.
async function waitForOperation(this: VtContext, operationId: string): Promise<IDataObject> {
	for (let attempt = 0; attempt < OPERATION_POLL_ATTEMPTS; attempt++) {
		await sleep(OPERATION_POLL_INTERVAL_MS);
		const { body } = await send.call(this, {
			method: 'GET',
			path: `/v2/operations/${encodeURIComponent(operationId)}`,
		});
		const operation = (body?.data ?? {}) as IDataObject;
		const status = operation.status as string;

		if (status === 'FAILED') {
			const error = (operation.error ?? {}) as IDataObject;
			throw new NodeOperationError(
				this.getNode(),
				`Vacation Tracker could not complete the operation: ${(error.description as string) ?? 'unknown error'}`,
				{ description: error.resolution as string | undefined },
			);
		}

		if (status === 'SUCCEEDED') {
			const resource = (operation.resource ?? {}) as IDataObject;
			if (typeof resource.url === 'string') {
				const { body: resourceBody } = await send.call(this, { method: 'GET', path: resource.url });
				return (resourceBody?.data ?? resourceBody ?? {}) as IDataObject;
			}
			return operation;
		}
	}

	throw new NodeOperationError(
		this.getNode(),
		`Vacation Tracker is still processing operation ${operationId}`,
		{
			description:
				'The change may still be applied. Check the resource in Vacation Tracker before retrying.',
		},
	);
}

export async function vtApiRequest(
	this: VtContext,
	request: VtRequest,
): Promise<IDataObject | IDataObject[]> {
	const { statusCode, body } = await send.call(this, request);

	if (statusCode === 202 && body?.operation) {
		const operation = body.operation as IDataObject;
		return await waitForOperation.call(this, operation.id as string);
	}

	if (statusCode === 204 || body === undefined || body === null || (body as unknown) === '') {
		return { success: true };
	}

	return (body.data ?? body) as IDataObject | IDataObject[];
}

export async function vtApiRequestList(
	this: VtContext,
	request: VtRequest,
	limit?: number,
): Promise<IDataObject[]> {
	const results: IDataObject[] = [];
	const qs: IDataObject = { ...(request.qs ?? {}) };

	do {
		const { body } = await send.call(this, { ...request, qs });
		results.push(...((body?.data ?? []) as IDataObject[]));
		qs.nextToken = body?.nextToken;
	} while (qs.nextToken && (limit === undefined || results.length < limit));

	return limit === undefined ? results : results.slice(0, limit);
}
