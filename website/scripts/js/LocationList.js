import { EntryList } from './EntryList.js';
import { logError } from './logError.js';

/**
 * Locations of the image: country, select with the known places, input field for new ones,
 * reverse geocoding and the list of added locations.
 */
export class LocationList {

	/**
	 * @param {string} apiUrl url of the dbfunctions.php controller
	 * @param {GoogleMap} mapTool
	 */
	constructor(apiUrl, mapTool) {
		this.apiUrl = apiUrl;
		this.mapTool = mapTool;
		this.list = new EntryList('location-list');
		this.select = document.getElementById('known-locations');	// known places to choose from
		this.country = document.getElementById('country');
		this.loadedCountryId = '';	// country the known places are filtered by
		this.lookupTimer = null;
		this.pendingLookup = new AbortController();	// cancels the reverse geocoding
	}

	/**
	 * Bind the events: enter adds the typed name, enter or double click adds the selected place.
	 */
	init() {
		const input = document.getElementById('location-name');

		input.addEventListener('keydown', evt => {
			if (evt.key === 'Enter' && input.value) {
				this.add({ Id: '', Name: input.value });
				input.value = '';
			}
		}, true);
		this.select.addEventListener('dblclick', () => this.addSelected(), true);
		this.select.addEventListener('keydown', evt => {
			if (evt.key === 'Enter') {
				this.addSelected();
			}
		}, true);
		this.country.addEventListener('change', () => {
			this.clear();
			this.loadOptions();
		}, true);
	}

	/**
	 * Add a location unless there is already one with the same name.
	 * @param {{Id: string|number, Name: string}} location the id is empty if it is not in the database yet
	 * @param {boolean} [isGeocoded] found by reverse geocoding, gets replaced if the image is moved on the map
	 */
	add({ Id, Name }, isGeocoded = false) {
		if (!this.list.hasName(Name)) {
			const data = { id: Id || '', name: Name, ...(isGeocoded && { geocoded: '' }) };
			const entry = this.list.add(data, Name);

			entry.addEventListener('click', () => this.mapTool.findAddress(Name, 10), false);
		}
	}

	/**
	 * Add the place selected in the select field.
	 */
	addSelected() {
		const option = this.select.options[this.select.selectedIndex];

		if (option) {
			this.add({ Id: option.value, Name: option.text });
		}
	}

	/**
	 * Add the places found by reverse geocoding and select their country.
	 * @param {Array<Object>} geonames
	 */
	addGeonames(geonames) {
		const geocoder = this.mapTool.geocoder;

		geonames.flatMap((geoname, i) => [geocoder.getName(geonames, i), geocoder.getAdminName1(geonames, i)])
			.filter(name => name)	// not every place belongs to an administrative division
			.forEach(name => this.add({ Id: '', Name: name }, true));

		const country = geocoder.getCountry(geonames, 0);
		const option = Array.from(this.country.options).find(option => option.text === country);
		if (option) {
			option.selected = true;
			this.loadOptions();
		}
	}

	/**
	 * Remove all locations.
	 */
	clear() {
		this.list.clear();
	}

	/**
	 * Remove the places found by reverse geocoding, but keep the ones entered or saved by the user.
	 */
	clearGeocoded() {
		this.list.getEntries()
			.filter(entry => 'geocoded' in entry.dataset)
			.forEach(entry => entry.remove());
	}

	/**
	 * Return the locations as saved in the document.
	 * @return {Array<{Id: string, Name: string}>}
	 */
	getItems() {
		return this.list.getEntries()
			.filter(entry => entry.dataset.name)
			.map(entry => ({ Id: entry.dataset.id, Name: entry.dataset.name }));
	}

	/**
	 * Return true if the image has no locations.
	 * @return {boolean}
	 */
	isEmpty() {
		return this.list.getEntries().length === 0;
	}

	/**
	 * Look up the places near the image if it has coordinates but no locations yet.
	 * Debounced: quick navigation through images only queries the one that stays selected.
	 * Cancels a previous lookup in any case, since its result belongs to the previous content of the form.
	 * @param {{lat: number, lng: number}|null} position coordinates of the image
	 * @param {number} [delay] milliseconds to wait
	 */
	lookUp(position, delay = 500) {
		this.cancelLookup();
		if (position && this.isEmpty()) {
			this.lookupTimer = setTimeout(() => this.geocode(position).catch(logError), delay);
		}
	}

	/**
	 * Add the places near a position. Cancels a previous lookup.
	 * @param {{lat: number, lng: number}} position
	 * @return {Promise<void>} rejects if the lookup fails or is canceled
	 */
	async geocode(position) {
		this.cancelLookup();
		this.pendingLookup = new AbortController();
		const geonames = await this.mapTool.reverseGeocode(position, this.pendingLookup.signal);
		if (geonames.length) {
			this.addGeonames(geonames);
		}
	}

	/**
	 * Cancel the scheduled or running reverse geocoding.
	 */
	cancelLookup() {
		clearTimeout(this.lookupTimer);
		this.pendingLookup.abort();
	}

	/**
	 * Load the places of the selected country into the select field, or all places if no country is selected.
	 * @param {boolean} [isForced] also reload if the country has not changed
	 */
	loadOptions(isForced = false) {
		const countryId = this.country.value;

		if (countryId === this.loadedCountryId && !isForced) {
			return;
		}
		this.loadedCountryId = countryId;
		fetch(this.apiUrl + '/locations?country=' + encodeURIComponent(countryId))
			.then(response => {
				if (!response.ok) {
					throw new Error(response.status + ' ' + response.statusText);
				}
				return response.json();
			})
			.then(locations => {
				// the country might have changed again in the meantime
				if (countryId === this.loadedCountryId) {
					const options = locations.map(location => new Option(location.Name, location.Id));
					this.select.replaceChildren(...options);
				}
			})
			.catch(logError);
	}
}
