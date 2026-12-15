const { VacationTracker } = require('../dist/nodes/VacationTracker/VacationTracker.node.js');

function getPath(object, path) {
	return path.split('.').reduce((acc, key) => (acc === undefined ? undefined : acc[key]), object);
}

// Runs the built node with a fake n8n context. `respond` receives each request and returns
// `{ statusCode, body }`, or throws to simulate an HTTP failure.
async function runNode(params, respond) {
	const requests = [];
	const context = {
		getNode: () => ({ name: 'Vacation Tracker', type: 'vacationTracker', typeVersion: 1, parameters: {} }),
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _index, fallback, options) => {
			const value = getPath(params, name);
			if (value === undefined) return fallback;
			if (options?.extractValue && value && typeof value === 'object') return value.value;
			return value;
		},
		continueOnFail: () => params.continueOnFail === true,
		helpers: {
			httpRequestWithAuthentication: async (credential, options) => {
				requests.push({ credential, ...options });
				return await respond(options);
			},
			returnJsonArray: (data) => (Array.isArray(data) ? data : [data]).map((json) => ({ json })),
			constructExecutionMetaData: (items, { itemData }) =>
				items.map((item) => ({ ...item, pairedItem: itemData })),
		},
	};
	const [items] = await new VacationTracker().execute.call(context);
	return { output: items.map((item) => item.json), requests };
}

module.exports = { runNode };
