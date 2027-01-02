/**
 * Class to create a file explorer.
 */

export class Explorer {
	/**
	 * @param {HTMLElement} parEl parent HTMLElement to append data to
	 * @param {string} phpUrl url of the explorer backend (returns JSON)
	 * @param {string} type type of explorers: File or Image
	 */
	constructor(parEl, phpUrl, type) {
		this.parEl = parEl;
		this.phpUrl = phpUrl;
		this.type = type;		// file or image explorer
		this.dir = '';			// current open directory path
		this.filter = 0;		// 0 || 1 = show only not done, 2 = show only done, 3 show both
		this.doneFnc = null;
		this.loadingFnc = null;
	}

	/**
	 * Load files in directory.
	 *
	 * The dir argument is the path starting from webroot.
	 *
	 * @param {string} [dir] directory path, the current or last one if omitted
	 * @returns {Promise<boolean>} false if the directory could not be loaded, the explorer then stays where it is
	 */
	loadFiles(dir) {
		const previousDir = this.dir;
		if (dir) {
			this.dir = dir;
		}
		const query = {};
		if (this.dir) {
			query.Dir = this.dir;
		}
		query.Filter = this.filter;
		query.Type = this.type;
		if (this.loadingFnc) { this.loadingFnc(); }

		return fetch(this.phpUrl + '?' + new URLSearchParams(query).toString())
			.then(response => {
				if (!response.ok) {
					throw new Error(response.status + ' ' + response.statusText);
				}
				return response.json();
			})
			.then(data => {
				this.displayFiles(data);
				if (this.doneFnc) { this.doneFnc(); }
				return true;
			})
			.catch(error => {
				console.log(error);
				this.dir = previousDir;
				return false;
			});
	}

	/**
	 * Render the listing returned by the backend.
	 *
	 * @param {object} data {current, items: [{name, type, path, size, img: {id, imgTitle}, state}]}
	 */
	displayFiles(data) {
		this.dir = data.current;
		this.parEl.replaceChildren();
		if (!data.items || !data.items.length) {
			return;
		}
		if (this.type === 'File') {
			const table = document.createElement('table');
			table.className = 'file-explorer';
			data.items.forEach(item => {
				const tr = document.createElement('tr');
				if (item.type === 'Dir') {
					tr.className = 'dir';
					const a = document.createElement('a');
					a.href = item.path + (item.name === '..' ? '' : item.name + '/');
					a.addEventListener('click', e => {
						e.preventDefault();
						this.loadFiles(a.getAttribute('href'));
						e.stopPropagation();
					});
					const folderImg = document.createElement('img');
					folderImg.src = 'layout/images/folder.gif';
					a.append(folderImg, item.name);
					const td = document.createElement('td');
					td.colSpan = 2;	// the name needs more space than the thumbnail column has
					td.append(a);
					tr.append(td);
				}
				else {
					const img = document.createElement('img');
					img.src = (item.state === 'missing' ? 'layout/images/missing.gif' : item.path + item.name);
					if (item.img.id) {
						img.dataset.id = item.img.id;
					}
					const td = document.createElement('td');
					td.className = 'state-' + item.state;	// state-done, state-open or state-missing
					td.append(img);
					const td2 = document.createElement('td');
					const caption = [];
					if (item.img.imgTitle) {
						caption.push(item.img.imgTitle, document.createElement('br'));
					}
					caption.push(item.name);
					if (item.size) {
						caption.push(document.createElement('br'), item.size);
					}
					if (item.img.id) {
						caption.push(document.createElement('br'), 'ID ' + item.img.id);
					}
					td2.append(...caption);
					tr.append(td, td2);
				}
				table.append(tr);
			});
			this.parEl.append(table);
		}
		else {
			const div = document.createElement('div');
			div.className = 'image-explorer';
			div.append(data.current);
			data.items.forEach(item => {
				if (item.type === 'Dir') {
					return;
				}
				const el = document.createElement('div');
				el.className = item.state === 'done' ? 'done' : 'not-done';
				const img = document.createElement('img');
				img.src = item.path + item.name;
				if (item.img.id) {
					img.dataset.id = item.img.id;
				}
				el.append(img, document.createElement('br'), item.name + ' ' + item.size);
				div.append(el);
			});
			this.parEl.append(div);
		}
	}

	/**
	 * @param {object} obj this for fnc
	 * @param {Function} fnc called when finished loading files
	 * @param {Array} [args]
	 */
	setDoneFnc(obj, fnc, args) {
		this.doneFnc = function() {
			if (!fnc) { return false; }
			if (!args) { fnc.call(obj); }
			else if (typeof args === 'object' && args.constructor === Array) {
				fnc.apply(obj, args);
			}
			else { fnc.call(obj, args); }
		};
	}

	/**
	 * @param {object} obj this for fnc
	 * @param {Function} fnc called before loading files
	 * @param {Array} [args]
	 */
	setLoadingFnc(obj, fnc, args) {
		this.loadingFnc = function() {
			if (!fnc) { return false; }
			if (!args) { fnc.call(obj); }
			else if (typeof args === 'object' && args.constructor === Array) {
				fnc.apply(obj, args);
			}
			else { fnc.call(obj, args); }
		};
	}

	/**
	 * Find an image by its id. Otherwise by its file, because the image might not be in the database,
	 * or the file might be listed with the id of another record.
	 * @param {string|number|null} id
	 * @param {string} src path of the image file
	 * @returns {HTMLImageElement|null}
	 */
	findImage(id, src) {
		const url = new URL(src, window.location.href).href;
		const imgs = Array.from(this.parEl.getElementsByTagName('img'));

		return imgs.find(img => id && img.dataset.id === String(id)) || imgs.find(img => img.src === url) || null;
	}

	/**
	 * Scroll the image into the vertical center of the explorer.
	 * Thumbnail heights are only known after the images have loaded, so wait
	 * for the image (and the rows before it) to finish loading before scrolling.
	 * @param {HTMLImageElement} img
	 */
	scrollImgToCenter(img) {
		if (!img) { return; }
		const scroll = () => img.scrollIntoView({ behavior: 'smooth', block: 'center' });
		const scrollLater = () => scroll();
		const imgs = this.parEl.getElementsByTagName('img');
		let pending = 0;
		for (let i = 0; i < imgs.length; i++) {
			if (!imgs[i].complete) {
				pending++;
				imgs[i].addEventListener('load', () => {
					if (--pending === 0) { scrollLater(); }
				}, { once: true });
			}
		}
		if (pending === 0) {
			scrollLater();
		}
	}

	/**
	 * Highlight a row (and unhighlight the previously selected one).
	 * @param {HTMLElement|null} row null to only unhighlight
	 */
	highlightRow(row) {
		const arrNode = this.parEl.getElementsByTagName('tr');
		for (let j = arrNode.length - 1; j > -1; j--) {
			arrNode[j].classList.remove('selected');
		}
		if (row) { row.classList.add('selected'); }
	}
}
