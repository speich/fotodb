import { GeonamesGeocoder } from './GeonamesGeocoder.js';

/**
 * Google Map helper for FotoDB.
 * Uses the legacy google.maps API loaded by the page.
 */
export class GoogleMap {

	/**
	 * @param {string} apiKey google maps api key
	 */
	constructor(apiKey) {
		this.apiKey = apiKey;
		this.gmaps = window.google && google.maps ? google.maps : null;
		this.map = null;
		this.mapLat = 45;	// initial map coordinates
		this.mapLng = 12;
		this.mapZoom = 5;	// initial map zoom
		this.markers = [];
		this.geocoder = null;
	}

	/**
	 * Initialize the geocoder helper.
	 */
	init() {
		this.geocoder = new GeonamesGeocoder();
	}

	/**
	 * @param {string} mapId id of the map container element
	 */
	initMap(mapId) {
		if (!this.gmaps) {
			return;
		}
		this.map = new this.gmaps.Map(document.getElementById(mapId), {
			center: new this.gmaps.LatLng(this.mapLat, this.mapLng),
			zoom: this.mapZoom,
			mapTypeId: this.gmaps.MapTypeId.HYBRID
		});
	}

	/**
	 * Use coordinates and radius to lookup geonames.
	 * @param {google.maps.LatLng} latLng
	 * @return {Promise}
	 */
	reverseGeocode(latLng) {
		const marker = this.addMarker({ position: latLng }, 'throbber');

		return this.geocoder.reverseGeocode(latLng)
			.then(geonames => {
				marker.setMap(null);	// remove the loading icon
				return geonames;
			});
	}

	/**
	 * Display image on map and set its coordinates in the form.
	 * @param {google.maps.LatLng} latLng
	 */
	setImgCoordinates(latLng) {
		document.getElementById('ImgLat').value = latLng.lat();
		document.getElementById('ImgLng').value = latLng.lng();

		if (document.getElementById('ImgPreview').src !== '') {
			this.addMarker({
				position: latLng,
				img: document.getElementById('ImgPreview').src
			}, 'image');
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
	 * @param {Object} data json
	 * @param {String} type type of marker to create
	 * @return {google.maps.Marker}
	 */
	createMarker(data, type) {
		const latLng = data.position || new this.gmaps.LatLng(data.lat, data.lng);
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
			position: latLng,
			map: data.map || this.map
		});
	}

	/**
	 * Adds a marker to the map.
	 * @param {Object} data json
	 * @param {String} type type of marker to create
	 * @return {google.maps.Marker}
	 */
	addMarker(data, type) {
		const marker = this.createMarker(data, type);

		this.markers.push(marker);
		return marker;
	}
}
