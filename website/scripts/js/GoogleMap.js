import { GeonamesGeocoder } from './GeonamesGeocoder.js';

/**
 * Google Map helper for FotoDB.
 * Uses the legacy google.maps API loaded by the page.
 * The methods working on the map do nothing as long as the map is not available.
 * Positions are plain {lat, lng} objects.
 */
export class GoogleMap {

	constructor() {
		this.gmaps = null;	// google.maps, set when the map is ready
		this.map = null;
		this.mapLat = 45;	// initial map coordinates
		this.mapLng = 12;
		this.mapZoom = 5;	// initial map zoom
		this.markers = [];
		this.geocoder = new GeonamesGeocoder();
	}

	/**
	 * Load the Google Maps API and create the map.
	 * Rejects if the API can not be loaded.
	 * @param {string} mapId id of the map container element
	 * @return {Promise<void>}
	 */
	async init(mapId) {
		const { Map } = await google.maps.importLibrary("maps");
		this.gmaps = google.maps;
		this.map = new Map(document.getElementById(mapId), {
			center: { lat: this.mapLat, lng: this.mapLng },
			zoom: this.mapZoom,
			mapTypeId: this.gmaps.MapTypeId.HYBRID
		});
	}

	/**
	 * Use coordinates and radius to lookup geonames.
	 * @param {{lat: number, lng: number}} position
	 * @param {AbortSignal} [signal] signal to cancel the lookup
	 * @return {Promise<Array<Object>>}
	 */
	reverseGeocode(position, signal) {
		const marker = this.addMarker({ position: position }, 'throbber');

		return this.geocoder.reverseGeocode(position, signal)
			.finally(() => marker?.setMap(null));	// remove the loading icon
	}

	/**
	 * Display image on map and set its coordinates in the form.
	 * @param {{lat: number, lng: number}} position
	 */
	setImgCoordinates(position) {
		document.getElementById('latitude').value = position.lat;
		document.getElementById('longitude').value = position.lng;

		const img = document.getElementById('image-preview');
		if (img && img.src !== '') {
			this.addMarker({
				position: position,
				img: img.src
			}, 'image');
		}
	}

	/**
	 * Center the map.
	 * @param {{lat: number, lng: number}} position
	 * @param {number} [zoomLevel] keep the current zoom level if omitted
	 */
	centerMap(position, zoomLevel) {
		this.map?.setCenter(position);
		if (zoomLevel) {
			this.map?.setZoom(zoomLevel);
		}
	}

	clearMarkers() {
		for (let i = 0, len = this.markers.length; i < len; i++) {
			this.markers[i].setMap(null);
		}
		this.markers = [];
	}

	/**
	 * Jump directly to an address on the map.
	 * @param {String} address
	 * @param {Number} zoomLevel
	 */
	findAddress(address, zoomLevel) {
		if (!this.map) {
			return;
		}
		const geocoder = new this.gmaps.Geocoder();

		geocoder.geocode({ address: address }, (results, status) => {
			if (status === this.gmaps.GeocoderStatus.OK) {
				this.map.setCenter(results[0].geometry.location);
				this.addMarker({ position: results[0].geometry.location }, 'crosshair');
				if (zoomLevel) {
					this.map.setZoom(zoomLevel);
				}
			} else {
				console.log('Geocode was not successful for the following reason: ' + status);
			}
		});
	}

	/**
	 * Creates and returns a marker of given type.
	 * Marker types are 'image', 'throbber', and 'crosshair'
	 * @param {{position: Object, img: string}} data
	 * @param {String} type type of marker to create
	 * @return {google.maps.Marker}
	 */
	createMarker(data, type) {
		let image;

		switch (type) {
			case 'image':
				image = {
					anchor: new this.gmaps.Point(-1, 41),
					scaledSize: new this.gmaps.Size(60, 40),
					url: data.img
				};
				this.addMarker(data, 'crosshair');
				break;
			case 'throbber':
				image = {
					anchor: new this.gmaps.Point(8, 8),
					scaledSize: new this.gmaps.Size(16, 16),
					url: '../dbprivate/layout/images/ajax_loading.gif'
				};
				break;
			case 'crosshair':
				image = {
					anchor: new this.gmaps.Point(6, 6),
					scaledSize: new this.gmaps.Size(13, 13),
					url: '../dbprivate/layout/images/crosshair.gif'
				};
				break;
		}

		return new this.gmaps.Marker({
			icon: image || null,
			position: data.position,
			map: this.map
		});
	}

	/**
	 * Adds a marker to the map.
	 * @param {{position: Object, img: string}} data
	 * @param {String} type type of marker to create
	 * @return {google.maps.Marker|null} null if the map is not available
	 */
	addMarker(data, type) {
		const marker = this.map ? this.createMarker(data, type) : null;

		if (marker) {
			this.markers.push(marker);
		}
		return marker;
	}
}
