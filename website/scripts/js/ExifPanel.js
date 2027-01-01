import { logError } from './logError.js';

/**
 * Panel showing the exif data of the selected image.
 */
export class ExifPanel {

	/**
	 * @param {string} exifUrl url of the service-exif.php controller
	 */
	constructor(exifUrl) {
		this.exifUrl = exifUrl;
		this.el = document.getElementById('exif-panel');
		this.loadTimer = null;
		this.pendingRequest = new AbortController();
		this.onLoad = null;	// called with the date and the position found in the exif data
		this.onUpdate = null;	// called when the user wants the exif data to be read again
	}

	/**
	 * Fetch the exif data of an image and display it.
	 * Debounced: quick navigation through images only loads the one that stays selected.
	 * @param {string} imgSrc
	 */
	load(imgSrc) {
		const signal = this.pendingRequest.signal;
		const path = new URL(imgSrc, window.location.href).pathname.replace('/dbprivate/images', '');

		clearTimeout(this.loadTimer);
		this.loadTimer = setTimeout(() => {
			fetch(this.exifUrl + '?img=' + encodeURIComponent(path), { signal: signal })
				.then(response => response.ok ? response.json() : null)
				.then(data => {
					this.render(data);
					this.onLoad?.(this.readDate(data), this.readPosition(data));
				})
				.catch(logError);
		}, 500);
	}

	/**
	 * Cancel loading, so that a late result does not end up in the form of the next image.
	 */
	cancel() {
		clearTimeout(this.loadTimer);
		this.pendingRequest.abort();
		this.pendingRequest = new AbortController();
	}

	/**
	 * Render the exif groups as two columns of sections, each with a heading.
	 * @param {object|null} data
	 */
	render(data) {
		const update = document.createElement('div');

		this.el.replaceChildren();
		if (data) {
			const cont = document.createElement('div');
			cont.className = 'exif-sections';
			cont.append(...Object.keys(data).map(group => this.createSection(group, data[group])));
			this.el.append(cont);
		}
		update.className = 'update-exif';
		update.textContent = 'update exif';
		update.addEventListener('click', () => this.onUpdate?.(), false);
		this.el.append(update);
	}

	/**
	 * Create the section of an exif group.
	 * @param {string} name
	 * @param {Array|Object|null} values list of values or values by tag name
	 * @return {HTMLDivElement}
	 */
	createSection(name, values) {
		const section = document.createElement('div');
		const heading = document.createElement('h3');
		const table = document.createElement('table');
		let rows = [];

		if (Array.isArray(values)) {
			rows = values.map(value => [value]);
		}
		else if (values && typeof values === 'object') {
			rows = Object.entries(values);
		}
		section.className = 'exif-section';
		heading.textContent = name;
		table.append(...rows.map(cells => this.createRow(cells)));
		section.append(heading, table);
		return section;
	}

	/**
	 * Create a table row.
	 * @param {Array} cells
	 * @return {HTMLTableRowElement}
	 */
	createRow(cells) {
		const row = document.createElement('tr');

		cells.forEach(cell => {
			row.appendChild(document.createElement('td')).textContent = String(cell);
		});
		return row;
	}

	/**
	 * Read the date the image was taken from the exif data.
	 * Converts the exif format "2026:02:13 16:19:28" to the display format "13.02.2026 16:19:28".
	 * @param {object|null} data
	 * @return {string} empty if there is none
	 */
	readDate(data) {
		const raw = data?.EXIF?.DateTimeOriginal || data?.EXIF?.CreateDate || '';
		const m = String(raw).match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/);

		return m ? m[3] + '.' + m[2] + '.' + m[1] + ' ' + m[4] : '';
	}

	/**
	 * Read the position from the exif data.
	 * @param {object|null} data
	 * @return {{lat: number, lng: number}|null}
	 */
	readPosition(data) {
		const comp = data?.Composite || {};
		const xmp = data?.XMP || {};
		const exif = data?.EXIF || {};
		let lat, lng;

		if (comp.GPSLatitude != null && comp.GPSLongitude != null) {          // 1
			lat = this.parseCoord(comp.GPSLatitude);
			lng = this.parseCoord(comp.GPSLongitude);
		}
		else if (xmp.GPSLatitude != null && xmp.GPSLongitude != null) {     // 2
			lat = this.parseCoord(xmp.GPSLatitude);
			lng = this.parseCoord(xmp.GPSLongitude);
		}
		else if (exif.GPSLatitude != null && exif.GPSLongitude != null) {   // 3
			lat = this.parseCoord(exif.GPSLatitude);
			lng = this.parseCoord(exif.GPSLongitude);
			if (/^S/i.test(exif.GPSLatitudeRef || '')) lat = -Math.abs(lat);
			if (/^W/i.test(exif.GPSLongitudeRef || '')) lng = -Math.abs(lng);
		}

		return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat, lng: lng } : null;
	}

	/**
	 * Parse a coordinate such as 9.553278, "+9.553278" or "83.809240 W" into signed degrees.
	 * @param {string|number} v
	 * @return {number} NaN if it can not be parsed
	 */
	parseCoord(v) {
		if (typeof v === 'number') return v;
		const m = String(v ?? '').trim().match(/^([+-]?\d+(?:\.\d+)?)\s*([NSEW])?$/i);
		if (!m) return NaN;
		let n = Number(m[1]);
		if (/^[SW]$/i.test(m[2] || '')) n = -Math.abs(n);
		return n;
	}
}
