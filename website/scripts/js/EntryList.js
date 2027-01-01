/**
 * List of entries in the form, each with a link to remove it.
 * Used by the species, keywords and locations, which store their values in the data attributes of the entry.
 */
export class EntryList {

	/**
	 * @param {string} id id of the element containing the entries
	 */
	constructor(id) {
		this.el = document.getElementById(id);
	}

	/**
	 * Append an entry to the list.
	 * @param {Object<string, string|number>} data values stored in the data attributes
	 * @param {...(string|Node)} content what is displayed
	 * @return {HTMLDivElement}
	 */
	add(data, ...content) {
		const entry = document.createElement('div');

		Object.assign(entry.dataset, data);
		entry.append(...content, this.createRemoveLink(entry));
		this.el.append(entry);
		return entry;
	}

	/**
	 * Create the link that removes an entry from the list.
	 * @param {HTMLElement} entry
	 * @return {HTMLAnchorElement}
	 */
	createRemoveLink(entry) {
		const link = document.createElement('a');

		link.href = '#';
		link.className = 'remove';
		link.textContent = '×';
		link.addEventListener('click', evt => {
			evt.preventDefault();
			evt.stopPropagation();	// do not trigger a click on the entry itself
			entry.remove();
		}, false);
		return link;
	}

	/**
	 * Remove all entries.
	 */
	clear() {
		this.el.replaceChildren();
	}

	/**
	 * Return the elements of all entries.
	 * @return {Array<HTMLElement>}
	 */
	getEntries() {
		return Array.from(this.el.children);
	}

	/**
	 * Return true if there is already an entry with this name.
	 * @param {string} name
	 * @return {boolean}
	 */
	hasName(name) {
		return this.getEntries().some(entry => entry.dataset.name === name);
	}
}
