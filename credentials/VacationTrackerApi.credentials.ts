import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class VacationTrackerApi implements ICredentialType {
	name = 'vacationTrackerApi';

	displayName = 'Vacation Tracker API';

	icon: Icon = {
		light: 'file:../icons/vacationTracker.svg',
		dark: 'file:../icons/vacationTracker.dark.svg',
	};

	documentationUrl =
		'https://github.com/vacationtracker/n8n-nodes-vacationtracker?tab=readme-ov-file#credentials';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			placeholder: 'vt_live_...',
			description:
				'Create an API key in the Vacation Tracker dashboard under Add-ons > API. The key can only do what its owner can do, within the scopes you give it.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.vacationtracker.io',
			url: '/v2/leave-types',
			method: 'GET',
		},
	};
}
