/**
 * Keyboard shortcuts of the main window, including copying the form data from one image to another.
 * Note: Use ctrl instead of an alt key, since there is less interference with existing keys such as arrow keys in select fields
 */
export class KeyboardShortcuts {

	/**
	 * @param {FotoDb} fotoDb
	 * @param {DbForm} form
	 * @param {LocationList} locations
	 */
	constructor(fotoDb, form, locations) {
		this.fotoDb = fotoDb;
		this.form = form;
		this.locations = locations;
		this.copiedDoc = null;
	}

	/**
	 * Bind the key events.
	 */
	init() {
		window.addEventListener('keydown', evt => this.handleKeys(evt), false);
	}

	/**
	 * Handles all main window keys.
	 * @param {KeyboardEvent} evt
	 */
	handleKeys(evt) {
		if (!evt.ctrlKey) { return; }
		const tag = (evt.target.tagName || '').toLowerCase();
		const inField = tag === 'input' || tag === 'textarea' || tag === 'select';
		// ctrl+c / ctrl+v are handled by the browser even in fields; all other keys work everywhere
		if (inField && (evt.key === 'c' || evt.key === 'v' || evt.key === 'x' || evt.key === 'a')) { return; }
		switch (evt.key) {
			case 'ArrowRight':
			case 'ArrowDown':
				evt.stopPropagation();
				evt.preventDefault();
				this.fotoDb.nextImage();
				break;
			case 'ArrowLeft':
			case 'ArrowUp':
				evt.stopPropagation();
				evt.preventDefault();
				this.fotoDb.previousImage();
				break;
			case 's':
				evt.stopPropagation();
				evt.preventDefault();
				this.form.saveAll();
				break;
			case 'Delete':
				evt.stopPropagation();
				evt.preventDefault();
				this.fotoDb.deleteImage(evt.shiftKey);
				break;
			case 'c':
				if (this.isTextSelected(evt.target)) { break; }
				evt.stopPropagation();
				evt.preventDefault();
				this.copiedDoc = this.form.saveJson();
				break;
			case 'v':
				if (this.isTextSelected(evt.target)) { break; }
				evt.stopPropagation();
				evt.preventDefault();
				this.pasteDoc();
				break;
		}
	}

	/**
	 * Fill the form with the copied data.
	 * Keeps what belongs to the image itself: path, dates and, if it has any, coordinates.
	 */
	pasteDoc() {
		if (!this.copiedDoc) {
			alert('Please copy first.');
			return;
		}
		const image = { ...this.copiedDoc.Image };
		const keptFields = ['ImgFolder', 'ImgName', 'DateAdded', 'LastChange'];
		if (document.getElementById('ImgDateOriginal').value !== '') { keptFields.push('ImgDateOriginal'); }
		if (!this.form.hasEmptyCoordinates()) { keptFields.push('ImgLat', 'ImgLng'); }
		keptFields.forEach(id => { delete image[id]; });
		this.form.fill({ ...this.copiedDoc, Image: image });
		this.locations.lookUp(this.form.getPosition());
	}

	/**
	 * True if text is selected or the event target is a text field (so copy/paste/delete keys work normally).
	 * @param {HTMLElement} node
	 * @return {boolean}
	 */
	isTextSelected(node) {
		// window.getSelection() only works on non text input nodes
		return window.getSelection().toString() !== '' || (node && node.selectionStart !== undefined);
	}
}
