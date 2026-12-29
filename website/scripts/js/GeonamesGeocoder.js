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
	 * @param latLng google.maps.LatLng (only lat() and lng() are used)
	 * @param {number} [radius]
	 * @return {Promise<Array>}
	 */
	reverseGeocode(latLng, radius = this.radius) {
		const query = '?lat=' + latLng.lat() + '&lng=' + latLng.lng() + '&radius=' + radius + '&username=' + this.user;

		return fetch(this.url + query, {
			mode: 'cors',
			credentials: 'omit',
			method: 'GET'
		})
			.then(response => {
				if (response.ok) {
					return response.json();
				}
				throw new Error(response.status + ' ' + response.statusText);
			})
			.then(json => {
				if (json.geonames.length === 0 && radius < this.radiusMax) {
					return this.reverseGeocode(latLng, radius * 3);
				}
				return json.geonames;
			})
			.catch(error => {
				alert('Reverse geocoding failed: ' + error);
			});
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
