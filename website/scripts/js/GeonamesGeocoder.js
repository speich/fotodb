/**
 * Geonames reverse geocoder.
 * Plain JavaScript class, returns promises.
 */
export class GeonamesGeocoder {

	constructor() {
		/** initial radius for reverse geocoding */
		this.radius = 1;
		this.radiusMax = 33;
		/** user name for geonames service */
		this.user = 'speichnet';
		this.url = 'https://secure.geonames.org/findNearbyPlaceNameJSON';
	}

	/**
	 * Lookup place names near the given coordinates.
	 * The radius is increased until at least one place is found or the maximum radius is reached.
	 * Rejects if the lookup fails or is aborted.
	 * @param {{lat: number, lng: number}} position
	 * @param {AbortSignal} [signal] signal to cancel the lookup
	 * @param {number} [radius]
	 * @return {Promise<Array<Object>>}
	 */
	async reverseGeocode(position, signal, radius = this.radius) {
		const query = '?lat=' + position.lat + '&lng=' + position.lng + '&radius=' + radius + '&username=' + this.user;
		const response = await fetch(this.url + query, {
			mode: 'cors',
			credentials: 'omit',
			method: 'GET',
			signal
		});
		if (!response.ok) {
			throw new Error(response.status + ' ' + response.statusText);
		}
		const json = await response.json();
		if (!json.geonames) {
			// geonames reports errors such as an exceeded limit with status 200
			throw new Error(json.status?.message || 'unexpected response from geonames');
		}
		const isEmpty = json.geonames.length === 0 && radius < this.radiusMax;

		return isEmpty ? this.reverseGeocode(position, signal, radius * 3) : json.geonames;
	}

	/**
	 * @param {Array<Object>} geonames
	 * @param {number} [idx]
	 * @return {string}
	 */
	getCountry(geonames, idx = 0) {
		return geonames[idx].countryName;
	}

	/**
	 * @param {Array<Object>} geonames
	 * @param {number} [idx]
	 * @return {string}
	 */
	getName(geonames, idx = 0) {
		return geonames[idx].name;
	}

	/**
	 * @param {Array<Object>} geonames
	 * @param {number} [idx]
	 * @return {string}
	 */
	getAdminName1(geonames, idx = 0) {
		return geonames[idx].adminName1 || geonames[idx].adminName;
	}
}
