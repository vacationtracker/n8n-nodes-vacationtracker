import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';

import { vtApiRequest } from './GenericFunctions';

const SIGNATURE_TOLERANCE_SECONDS = 300;

const eventOptions = [
	['automation.created', 'Automation Created'],
	['automation.deleted', 'Automation Deleted'],
	['automation.updated', 'Automation Updated'],
	['department.created', 'Department Created'],
	['department.deleted', 'Department Deleted'],
	['department.updated', 'Department Updated'],
	['holiday.bulk-updated', 'Holidays Bulk Updated'],
	['holiday.created', 'Holiday Created'],
	['holiday.deleted', 'Holiday Deleted'],
	['holiday.updated', 'Holiday Updated'],
	['label.assigned', 'Label Assigned to User'],
	['label.created', 'Label Created'],
	['label.deleted', 'Label Deleted'],
	['label.removed', 'Label Removed From User'],
	['label.updated', 'Label Updated'],
	['leave-policy.disabled', 'Leave Policy Disabled'],
	['leave-policy.enabled', 'Leave Policy Enabled'],
	['leave-type.created', 'Leave Type Created'],
	['leave-type.deleted', 'Leave Type Deleted'],
	['leave-type.updated', 'Leave Type Updated'],
	['leave.added', 'Leave Added'],
	['leave.approved', 'Leave Approved'],
	['leave.cancelled', 'Leave Cancelled'],
	['leave.deleted', 'Leave Deleted'],
	['leave.denied', 'Leave Denied'],
	['leave.expired', 'Leave Expired'],
	['leave.requested', 'Leave Requested'],
	['leave.updated', 'Leave Updated'],
	['location.created', 'Location Created'],
	['location.deleted', 'Location Deleted'],
	['location.updated', 'Location Updated'],
	['notification.created', 'Notification Created'],
	['notification.deleted', 'Notification Deleted'],
	['notification.updated', 'Notification Updated'],
	['operation.completed', 'Operation Completed'],
	['operation.failed', 'Operation Failed'],
	['scheduled-report.created', 'Scheduled Report Created'],
	['scheduled-report.deleted', 'Scheduled Report Deleted'],
	['scheduled-report.updated', 'Scheduled Report Updated'],
	['toil.added', 'TOIL Added'],
	['toil.approved', 'TOIL Approved'],
	['toil.cancelled', 'TOIL Cancelled'],
	['toil.deleted', 'TOIL Deleted'],
	['toil.denied', 'TOIL Denied'],
	['toil.expired', 'TOIL Expired'],
	['toil.requested', 'TOIL Requested'],
	['toil.updated', 'TOIL Updated'],
	['user.quota-updated', 'User Quota Updated'],
	['user.status-changed', 'User Status Changed'],
	['user.updated', 'User Updated'],
].map(([value, name]) => ({ name, value }));

interface WebhookStaticData {
	webhookId?: string;
	secret?: string;
}

function isNotFound(error: unknown): boolean {
	return error instanceof NodeApiError && error.httpCode === '404';
}

export function verifySignature(params: {
	header: string | undefined;
	rawBody: Buffer;
	secret: string;
	nowSeconds: number;
}): boolean {
	const { header, rawBody, secret, nowSeconds } = params;
	if (!header) return false;

	const parts = header.split(',').map((part) => part.trim().split('='));
	const timestamp = parts.find(([key]) => key === 't')?.[1];
	const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value);
	if (!timestamp || signatures.length === 0) return false;
	if (Math.abs(nowSeconds - Number(timestamp)) > SIGNATURE_TOLERANCE_SECONDS) return false;

	const expected = createHmac('sha256', secret)
		.update(`${timestamp}.`)
		.update(rawBody)
		.digest();

	return signatures.some((signature) => {
		const received = Buffer.from(signature ?? '', 'hex');
		return received.length === expected.length && timingSafeEqual(received, expected);
	});
}

export class VacationTrackerTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Vacation Tracker Trigger',
		name: 'vacationTrackerTrigger',
		icon: {
			light: 'file:../../icons/vacationTracker.svg',
			dark: 'file:../../icons/vacationTracker.dark.svg',
		},
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when something changes in Vacation Tracker',
		defaults: { name: 'Vacation Tracker Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'vacationTrackerApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				options: eventOptions,
				default: [],
				description:
					'The events to listen to. The API key needs the read scope for each event, for example leaves:read for leave events.',
			},
			{
				displayName:
					'Vacation Tracker only sends webhooks to public HTTPS URLs, so n8n must be reachable from the internet',
				name: 'notice',
				type: 'notice',
				default: '',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node') as WebhookStaticData;
				if (!staticData.webhookId) return false;

				try {
					const webhook = (await vtApiRequest.call(this, {
						method: 'GET',
						path: `/v2/webhooks/${encodeURIComponent(staticData.webhookId)}`,
					})) as IDataObject;
					const events = [...((webhook.events as string[]) ?? [])].sort();
					const wanted = [...(this.getNodeParameter('events') as string[])].sort();
					const matches =
						webhook.url === this.getNodeWebhookUrl('default') &&
						webhook.status === 'active' &&
						events.join(',') === wanted.join(',');
					if (matches) return true;
				} catch (error) {
					if (!isNotFound(error)) throw new NodeApiError(this.getNode(), error as JsonObject);
				}

				delete staticData.webhookId;
				delete staticData.secret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node') as WebhookStaticData;
				const previousId = staticData.webhookId;
				if (previousId) {
					try {
						await vtApiRequest.call(this, {
							method: 'DELETE',
							path: `/v2/webhooks/${encodeURIComponent(previousId)}`,
						});
					} catch (error) {
						if (!isNotFound(error)) throw new NodeApiError(this.getNode(), error as JsonObject);
					}
				}

				const webhook = (await vtApiRequest.call(this, {
					method: 'POST',
					path: '/v2/webhooks',
					body: {
						url: this.getNodeWebhookUrl('default'),
						events: this.getNodeParameter('events') as string[],
						description: `n8n: ${this.getWorkflow().name ?? this.getWorkflow().id ?? 'workflow'}`.slice(
							0,
							200,
						),
					},
				})) as IDataObject;

				staticData.webhookId = webhook.webhookId as string;
				staticData.secret = webhook.secret as string;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node') as WebhookStaticData;
				if (staticData.webhookId) {
					try {
						await vtApiRequest.call(this, {
							method: 'DELETE',
							path: `/v2/webhooks/${encodeURIComponent(staticData.webhookId)}`,
						});
					} catch (error) {
						if (!isNotFound(error)) return false;
					}
				}
				delete staticData.webhookId;
				delete staticData.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const request = this.getRequestObject();
		const response = this.getResponseObject();
		const staticData = this.getWorkflowStaticData('node') as WebhookStaticData;

		const valid =
			!!staticData.secret &&
			verifySignature({
				header: this.getHeaderData()['vt-signature'] as string | undefined,
				rawBody: request.rawBody,
				secret: staticData.secret,
				nowSeconds: Math.floor(Date.now() / 1000),
			});

		if (!valid) {
			response.status(401).send('Invalid signature');
			return { noWebhookResponse: true };
		}

		const event = this.getBodyData() as IDataObject;
		if (event.type === 'webhook.test') {
			return { webhookResponse: 'OK' };
		}

		return { workflowData: [this.helpers.returnJsonArray(event)] };
	}
}
