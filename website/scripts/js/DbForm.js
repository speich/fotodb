/**
 * Form handling for FotoDB: reads and writes the JSON document exchanged with the server.
 *
 * Document shape:
 * {
 *   Image: { Id, ImgTitle, ImgDesc, ImgDateOriginal, ImgLat, ImgLng, ShowLoc, CountryId, ... },
 *   Themes: [{Id}],
 *   Keywords: [{Id, NameDe}],
 *   ScientificNames: [{Id, NameDe, NameEn, NameLa, SexId, SexText}],
 *   Locations: {CountryId, items: [{Id, Name}]}
 * }
 */
export class DbForm {
	/**
	 * @param {Array} arrFld pairs of [form field id, section name] that are saved to the database
	 * @param {FotoDb} fotoDb
	 * @param {string} apiUrl url of the dbfunctions.php controller
	 */
	constructor(arrFld, fotoDb, apiUrl) {
		this.arrFld = arrFld;	// holds all form names, whose values should be saved to database
		this.fotoDb = fotoDb;
		this.apiUrl = apiUrl;
		this.curImgId = null;
		this.el = null;
	}

	getCurImgId() {
		return this.curImgId ? this.curImgId : false;
	}

	setCurImgId(id) { this.curImgId = id; }

	/**
	 * Return form element reference.
	 * @return {HTMLElement|boolean}
	 */
	getFormEl() {
		return this.el ? this.el : false;
	}

	/**
	 * Set form element reference.
	 * @param {string} formName
	 */
	setFormEl(formName) {
		this.el = document.getElementById(formName);
	}

	/**
	 * Set up form element properties.
	 * @param {string} formName
	 */
	init(formName) {
		this.setFormEl(formName);
		// fields that are part of the Image section (XmlInclude kept for compatibility with old naming)
		this.arrFld.forEach(fld => {
			const el = document.getElementById(fld[0]);
			if (el) {
				el.xmlInclude = true;
			}
		});
		// fields shown on the form but only read from the database
		['ImgFolder', 'ImgName', 'DateAdded', 'LastChange'].forEach(id => {
			const el = document.getElementById(id);
			if (el) {
				el.xmlInclude = true;
			}
		});
	}

	/**
	 * Return the current form values as a JSON document.
	 *
	 * @return {object} document
	 */
	saveJson() {
		const doc = { Image: {}, Themes: [], Keywords: [], ScientificNames: [], Locations: { CountryId: '', items: [] } };
		const byId = id => document.getElementById(id);

		// simple fields: every element with xmlInclude that is a form field
		this.arrFld.forEach(fld => {
			const id = fld[0];
			const el = byId(id);
			if (!el || el.id === 'Theme') {
				return;
			}
			doc.Image[id] = this.getFieldValue(el);
		});
		// fields shown on the form but only read from the database
		['ImgFolder', 'ImgName', 'DateAdded', 'LastChange'].forEach(id => {
			const el = byId(id);
			if (el) {
				doc.Image[id] = el.value;
			}
		});


		// themes (select multiple)
		const theme = byId('Theme');
		if (theme) {
			for (let i = 0; i < theme.options.length; i++) {
				if (theme.options[i].selected) {
					doc.Themes.push({ Id: theme.options[i].value });
				}
			}
		}

		// species
		const nodes = byId('Species').getElementsByTagName('div');
		for (let i = 0; i < nodes.length; i++) {
			const n = nodes[i];
			const divs = n.getElementsByTagName('div');
			const id = n.getAttribute('data-id') || '';
			const nameDe = divs[0] ? divs[0].textContent : '';
			// skip empty placeholder rows (e.g. the input template element) and rows without a species id
			if (id === '' || !n.hasAttribute('data-id') || nameDe === '') {
				continue;
			}
			doc.ScientificNames.push({
				Id: id,
				NameDe: nameDe,
				NameEn: divs[1] ? divs[1].textContent : '',
				NameLa: divs[2] ? divs[2].textContent : '',
				SexId: divs[3] ? divs[3].getAttribute('data-sex-id') : '',
				SexText: divs[3] ? divs[3].textContent : ''
			});
		}

		// locations
		const country = byId('CountryId');
		doc.Locations.CountryId = (country && country.selectedIndex > -1 && country.options[country.selectedIndex].value > -1) ? country.options[country.selectedIndex].value : '';
		const locs = byId('Locations').getElementsByTagName('div');
		for (let i = 0; i < locs.length; i++) {
			const loc = locs[i];
			if (!loc.hasAttribute('data-name')) {
				continue;
			}
			doc.Locations.items.push({
				Id: loc.getAttribute('data-id') || '',
				Name: loc.getAttribute('data-name')
			});
		}

		// keywords
		const kws = byId('Keywords').getElementsByTagName('div');
		for (let i = 0; i < kws.length; i++) {
			doc.Keywords.push({
				Id: kws[i].getAttribute('data-id') || '',
				NameDe: kws[i].getAttribute('data-name')
			});
		}

		doc.Image.Id = this.getCurImgId() || '';
		return doc;
	}

	/**
	 * Return the value of a form field (input, select, textarea).
	 * @param {HTMLElement} el
	 * @return {string|number}
	 */
	getFieldValue(el) {
		const tag = el.nodeName.toUpperCase();
		if (tag === 'INPUT') {
			if ((el.getAttribute('type') || '').toLowerCase() === 'checkbox') {
				return el.checked ? 1 : 0;
			}
			return el.value;
		}
		if (tag === 'SELECT') {
			if (el.multiple) {
				const vals = [];
				for (let i = 0; i < el.options.length; i++) {
					if (el.options[i].selected) {
						vals.push(el.options[i].value);
					}
				}
				return vals;
			}
			return el.value;
		}
		return el.value;
	}

	/**
	 * Fill in form data from a JSON document returned by the server.
	 *
	 * @param {object} doc
	 */
	fill(doc) {
		if (!doc || !doc.Image) {
			alert('Please copy first.');
			return false;
		}
		const byId = id => document.getElementById(id);
		const mapTool = this.fotoDb.mapTool;

		this.fotoDb.removeLocationElements();
		this.fotoDb.clearKeyword();
		this.fotoDb.removeSpeciesElements();

		// simple fields
		Object.keys(doc.Image).forEach(name => {
			if (name === 'ImgLat' || name === 'ImgLng') {
				// do not overwrite gps data from exif
				const el = byId(name);
				if (el && el.overwrite === false) {
					el.overwrite = true;
					return;
				}
			}
			this.setField(name, doc.Image[name]);
		});

		// species
		(doc.ScientificNames || []).forEach(s => {
			this.fotoDb.createSpeciesElements(s.Id, s.NameDe, s.NameEn, s.NameLa, s.SexId, s.SexText);
		});

		// locations
		(doc.Locations && doc.Locations.items || []).forEach(l => {
			this.fotoDb.createLocationElements(l.Id, l.Name);
		});

		// keywords
		(doc.Keywords || []).forEach(k => {
			this.fotoDb.setKeyword(k.Id, k.NameDe);
		});

		// map (might not be displayed)
		const lat = byId('ImgLat').value;
		const lng = byId('ImgLng').value;

		if (mapTool && mapTool.gmaps && lat !== '' && lng !== '' && mapTool.map) {
			mapTool.clearMarkers();
			mapTool.addMarker({ lat: lat, lng: lng, img: byId('ImgPreview').src }, 'image');
			mapTool.map.setCenter(new mapTool.gmaps.LatLng(lat, lng));
			if (byId('Locations').getElementsByTagName('div').length <= 1 && mapTool.geocoder) {
				mapTool.reverseGeocode(new mapTool.gmaps.LatLng(lat, lng)).then(result => {
					if (result && result.length) {
						this.updateLocation(result);
					}
				});
			}
		}

		// locations select reflects the new country
		const countryId = doc.Image.CountryId;
		if (countryId !== undefined && countryId !== null && countryId !== '') {
			this.fotoDb.reloadLocation(countryId);
		}

		this.updateSelectFields();
	}

	/**
	 * Set a single form field value.
	 * @param {string} name
	 * @param {*} value
	 */
	setField(name, value) {
		const fld = document.getElementById(name);
		if (!fld) {
			return;
		}
		const tag = fld.nodeName.toUpperCase();
		switch (tag) {
			case 'INPUT':
				if ((fld.getAttribute('type') || '').toUpperCase() === 'CHECKBOX') {
					fld.checked = this.isTrue(value);
				}
				else {
					fld.value = (value === null || value === undefined) ? '' : value;
					if (name === 'ImgFolder' || name === 'ImgName') {
						this.fotoDb.updateImgPath();
					}
				}
				break;
			case 'TEXTAREA':
				fld.value = (value === null || value === undefined) ? '' : value;
				break;
			case 'SELECT':
				if (fld.multiple) {
					const vals = Array.isArray(value) ? value : [value];
					for (let j = fld.options.length - 1; j > -1; j--) {
						fld.options[j].selected = vals.indexOf(fld.options[j].value) > -1;
					}
				}
				else {
					for (let j = 0; j < fld.options.length; j++) {
						if (fld.options[j].value == value) {
							fld.selectedIndex = j;
							break;
						}
					}
				}
				break;
		}
	}

	/**
	 * @param {*} value
	 * @return {boolean}
	 */
	isTrue(value) {
		return value === 1 || value === '1' || value === true || value === 'true';
	}

	/**
	 * Save the form: insert a new image or update an existing one.
	 */
	saveAll() {
		const img = this.fotoDb.current && this.fotoDb.current.media;
		if (!img) {
			alert('Select an image first.');
			return false;
		}
		if (!this.checkFlds()) {
			return false;
		}
		let doc = this.saveJson();
		let url, method;

		if (this.getCurImgId()) {
			url = this.apiUrl + '/images/' + this.getCurImgId();
			method = 'PUT';
		}
		else {
			url = this.apiUrl + '/images';
			method = 'POST';
			doc = { src: new URL(img.src).pathname, doc: doc };
		}

		this.disableFields();
		fetch(url, {
			method: method,
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(doc)
		})
			.then(response => {
				if (!response.ok) {
					throw new Error(response.status + ' ' + response.statusText);
				}
				return response.json();
			})
			.then(result => {
				const id = result.Image ? result.Image.Id : null;
				if (!this.getCurImgId() && id) {
					// newly inserted image: remember its id and mark it in the explorer
					img.dataset.id = id;
					this.setCurImgId(id);
					this.fotoDb.curImgId = id;
					this.fotoDb.current.id = id;
					this.fotoDb.markAdded(img);
					window.history.pushState(null, null, '#' + id);
				}
				this.fotoDb.current.dirty = false;
				this.fill(result);
				this.enableFields();
				this.updateSelectFields();
			})
			.catch(error => {
				console.log(error);
				alert('save failed: ' + error);
				this.enableFields();
			});
	}

	/**
	 * Check if all mandatory form fields are filled out.
	 */
	checkFlds() {
		// only check if country is selected if at least a location is set
		if (document.getElementById('Locations').getElementsByTagName('div').length > 1) {
			const el = document.getElementById('CountryId');
			if (el.value === '') {
				alert('Please select a country for your locations');
				el.focus();
				return false;
			}
		}
		return true;
	}

	/**
	 * Set all form fields to disabled.
	 */
	disableFields() {
		const el = this.getFormEl();
		if (!el) {
			return;
		}
		['input', 'select', 'textarea'].forEach(tag => {
			const fields = el.getElementsByTagName(tag);
			for (let i = fields.length - 1; i > -1; i--) {
				fields[i].disabled = true;
			}
		});
	}

	/**
	 * Set all form fields to enabled.
	 */
	enableFields() {
		const el = this.getFormEl();
		if (!el) {
			return;
		}
		['input', 'select', 'textarea'].forEach(tag => {
			const fields = el.getElementsByTagName(tag);
			for (let i = fields.length - 1; i > -1; i--) {
				fields[i].disabled = false;
			}
		});
	}

	/**
	 * Reload the location select for the currently selected country.
	 */
	updateSelectFields() {
		const el = document.getElementById('CountryId');
		let countryId = '';
		if (el && el.selectedIndex > -1 && el.options[el.selectedIndex].value > -1) {
			countryId = el.options[el.selectedIndex].value;
		}
		this.fotoDb.reloadLocation(countryId);	// after adding new location data update list of locations to reflect that
	}

	/**
	 * Populate locations part of form from reverse geocoding result.
	 * @param {Array} geonames
	 */
	updateLocation(geonames) {
		const geocoder = this.fotoDb.mapTool.geocoder;
		const el = document.getElementById('CountryId');

		for (let i = 0; i < geonames.length; i++) {
			this.fotoDb.createLocationElements('', geocoder.getName(geonames, i));
			this.fotoDb.createLocationElements('', geocoder.getAdminName1(geonames, i));
		}

		const country = geocoder.getCountry(geonames, 0);
		let opt = null;
		for (let i = 0; i < el.options.length; i++) {
			if (el.options[i].text === country) {
				el.options[i].selected = true;
				opt = el.options[i];
				break;
			}
		}
		if (opt) {
			this.fotoDb.reloadLocation(opt.value);
		}
	}
}
