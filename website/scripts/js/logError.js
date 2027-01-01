/**
 * Log an error unless it was caused by canceling a request.
 * @param {Error} error
 */
export function logError(error) {
	if (error.name !== 'AbortError') {
		console.log(error);
	}
}
