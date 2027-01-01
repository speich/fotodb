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
		// readonly fields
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

		// species, not all of them have a German name
		byId('Species').querySelectorAll(':scope > [data-id]').forEach(row => {
			const [nameDe, nameEn, nameLa, sex] = row.children;
			doc.ScientificNames.push({
				Id: row.dataset.id,
				NameDe: nameDe.textContent,
				NameEn: nameEn.textContent,
				NameLa: nameLa.textContent,
				SexId: sex.dataset.sexId,
				SexText: sex.textContent
			});
		});

		// locations
		const country = byId('CountryId');
		doc.Locations.CountryId = (country && country.selectedIndex > -1 && country.options[country.selectedIndex].value > -1) ? country.options[country.selectedIndex].value : '';
		const locs = byId('Locations').getElementsByTagName('div');
		for (let i = 0; i < locs.length; i++) {
			const loc = locs[i];
			if (!loc.dataset.name) {
				continue;
			}
			doc.Locations.items.push({
				Id: loc.dataset.id || '',
				Name: loc.dataset.name
			});
		}

		// keywords
		const kws = byId('Keywords').getElementsByTagName('div');
		for (let i = 0; i < kws.length; i++) {
			doc.Keywords.push({
				Id: kws[i].dataset.id || '',
				NameDe: kws[i].dataset.name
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

		this.fotoDb.removeLocationElements();
		this.fotoDb.clearKeyword();
		this.fotoDb.removeSpeciesElements();

		// simple fields
		Object.keys(doc.Image).forEach(name => this.setField(name, doc.Image[name]));

		// themes
		this.setField('Theme', (doc.Themes || []).map(theme => theme.Id));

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

		this.fotoDb.showImageOnMap();
		this.fotoDb.reloadLocation();	// locations select reflects the new country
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
				this.selectOptions(fld, Array.isArray(value) ? value : [value]);
				break;
		}
	}

	/**
	 * Select the options with the given values and deselect all others.
	 * If there is none in a single select (e.g. an empty value), its default option is selected,
	 * so it never keeps the value of the previous image.
	 * @param {HTMLSelectElement} select
	 * @param {Array} values
	 */
	selectOptions(select, values) {
		const wanted = values.map(value => String(value ?? ''));
		const options = Array.from(select.options);
		const hasMatch = options.some(option => wanted.includes(option.value));

		options.forEach(option => {
			option.selected = hasMatch || select.multiple ? wanted.includes(option.value) : option.defaultSelected;
		});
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
				const isInserted = method === 'POST' && id !== null;
				if (isInserted) {
					// newly inserted image: remember its id and mark it in the explorer
					img.dataset.id = id;
					this.fotoDb.markAdded(img);
				}
				// the user might have selected another image in the meantime, whose data must not be replaced
				if (this.fotoDb.current.media === img) {
					if (isInserted) {
						this.setCurImgId(id);
						this.fotoDb.curImgId = id;
						this.fotoDb.current.id = id;
						window.history.pushState(null, null, '#' + id);
					}
					this.fotoDb.current.dirty = false;
					this.fill(result);
				}
				this.fotoDb.reloadLocation(true);	// saving might have added new locations
				this.enableFields();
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
		if (document.getElementById('Locations').childElementCount > 0) {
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
	 * Populate locations part of form from reverse geocoding result.
	 * @param {Array} geonames
	 */
	updateLocation(geonames) {
		const geocoder = this.fotoDb.mapTool.geocoder;
		const el = document.getElementById('CountryId');

		geonames.flatMap((geoname, i) => [geocoder.getName(geonames, i), geocoder.getAdminName1(geonames, i)])
			.filter(name => name)	// not every place belongs to an administrative division
			.forEach(name => this.fotoDb.createLocationElements('', name, true));

		const country = geocoder.getCountry(geonames, 0);
		const option = Array.from(el.options).find(option => option.text === country);
		if (option) {
			option.selected = true;
			this.fotoDb.reloadLocation();
		}
	}
}
