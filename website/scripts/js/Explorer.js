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
	 * @param {string} [dir] directory path
	 */
	loadFiles(dir) {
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
		fetch(this.phpUrl + '?' + new URLSearchParams(query).toString())
			.then(response => {
				if (!response.ok) {
					throw new Error(response.status + ' ' + response.statusText);
				}
				return response.json();
			})
			.then(data => {
				this.displayFiles(data);
				// after loading the folder, preselect the image from the url hash if any
				if (this.doneFnc) { this.doneFnc(); }
				const hash = window.location.hash.replace('#', '');
				const img = (hash && this.type === 'File') ? this.parEl.querySelector('img[id="' + hash + '"]') : null;
				if (img) {
					const row = img.closest('tr');
					if (row) { this.highlightRow(row); }
					img.scrollIntoView({ behavior: 'smooth', block: 'center' });
				}
			})
			.catch(error => {
				console.log(error);
			});
	}

	/**
	 * Render the listing returned by the backend.
	 *
	 * @param {object} data {Current, Items: [{Name, Type, Path, Size, img: {Id, ImgTitle}, state}]}
	 */
	displayFiles(data) {
		this.dir = data.Current;
		this.parEl.innerHTML = '';
		if (!data.Items || !data.Items.length) {
			return;
		}
		if (this.type === 'File') {
			const table = document.createElement('table');
			table.className = 'FileExplorer';
			data.Items.forEach(item => {
				const tr = document.createElement('tr');
				if (item.Type === 'Dir') {
					tr.className = 'dir';
					const a = document.createElement('a');
					a.href = item.Path + (item.Name === '..' ? '' : item.Name + '/');
					a.addEventListener('click', e => {
						e.preventDefault();
						this.loadFiles(a.getAttribute('href'));
						e.stopPropagation();
					});
					const folderImg = document.createElement('img');
					folderImg.src = 'layout/images/folder.gif';
					folderImg.style.width = 'inherit';
					a.appendChild(folderImg);
					a.appendChild(document.createTextNode(item.Name));
					const td = document.createElement('td');
					td.appendChild(a);
					tr.appendChild(td);
					tr.appendChild(document.createElement('td'));
				}
				else {
					const img = document.createElement('img');
					img.src = (item.state === 'missing' ? 'layout/images/missing.gif' : item.Path + item.Name);
					if (item.img.Id) {
						img.id = item.img.Id;
					}
					const td = document.createElement('td');
					td.className = item.state === 'done' ? 'MarkDone' : (item.state === 'missing' ? 'MarkMissing' : 'MarkOpen');
					td.appendChild(img);
					const td2 = document.createElement('td');
					if (item.img.ImgTitle) {
						td2.appendChild(document.createTextNode(item.img.ImgTitle));
						td2.appendChild(document.createElement('br'));
					}
					td2.appendChild(document.createTextNode(item.Name));
					if (item.Size) {
						td2.appendChild(document.createElement('br'));
						td2.appendChild(document.createTextNode(item.Size));
					}
					if (item.img.Id) {
						td2.appendChild(document.createElement('br'));
						td2.appendChild(document.createTextNode('ID ' + item.img.Id));
					}
					tr.appendChild(td);
					tr.appendChild(td2);
				}
				table.appendChild(tr);
			});
			this.parEl.appendChild(table);
		}
		else {
			const div = document.createElement('div');
			div.className = 'ImgExplorer';
			div.appendChild(document.createTextNode(data.Current));
			data.Items.forEach(item => {
				if (item.Type === 'Dir') {
					return;
				}
				const el = document.createElement('div');
				el.className = item.state === 'done' ? 'Done' : 'NotDone';
				const img = document.createElement('img');
				img.src = item.Path + item.Name;
				if (item.img.Id) {
					img.id = item.img.Id;
				}
				el.appendChild(img);
				el.appendChild(document.createElement('br'));
				el.appendChild(document.createTextNode(item.Name + ' ' + item.Size));
				div.appendChild(el);
			});
			this.parEl.appendChild(div);
		}
		if (this.doneFnc) { this.doneFnc(); }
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
	 * Highlight a row (and unhighlight the previously selected one).
	 * @param {HTMLElement} row
	 */
	highlightRow(row) {
		const arrNode = this.parEl.getElementsByTagName('tr');
		for (let j = arrNode.length - 1; j > -1; j--) {
			arrNode[j].classList.remove('selected');
		}
		row.classList.add('selected');
	}
}
