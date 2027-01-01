import typeahead from '../../dbprivate/layout/Typeahead.js';
import { EntryList } from './EntryList.js';
import { logError } from './logError.js';

/**
 * Keywords of the image: input field with suggestions and the list of added keywords.
 */
export class KeywordList {

	/**
	 * @param {string} apiUrl url of the dbfunctions.php controller
	 */
	constructor(apiUrl) {
		this.apiUrl = apiUrl;
		this.list = new EntryList('keyword-list');
		this.pendingLookup = new AbortController();	// cancels the lookup of typed names
	}

	/**
	 * Set up the autocomplete of the input field (typeahead-standalone.js).
	 */
	init() {
		const input = document.getElementById('keyword-name');

		typeahead({
			input: input,
			minLength: 2,
			source: {
				remote: {
					url: query => this.apiUrl + '/keywords?q=' + encodeURIComponent(query),
					debounce: 300
				},
				keys: ['NameDe']
			},
			display: k => k.NameDe,
			templates: {
				suggestion: k => `<div class="info">${k.NameDe}</div>`
			},
			preventSubmit: true,
			autoSelect: false,
			onSubmit: (evt, selected) => {
				const name = input.value.trim();

				input.value = '';
				if (selected) {
					this.add(selected);
				}
				else if (name) {
					this.addTyped(name);
				}
			}
		});
	}

	/**
	 * Add a keyword unless it is already in the list.
	 * @param {{Id: string|number, NameDe: string}} keyword the id is empty if it is not in the database yet
	 */
	add({ Id, NameDe }) {
		if (NameDe && !this.list.hasName(NameDe)) {
			this.list.add({ id: Id || '', name: NameDe }, NameDe);
		}
	}

	/**
	 * Add the keyword typed without selecting a suggestion.
	 * Uses the first match, or adds it as a new keyword if there is none.
	 * @param {string} name
	 */
	addTyped(name) {
		fetch(this.apiUrl + '/keywords?q=' + encodeURIComponent(name), { signal: this.pendingLookup.signal })
			.then(response => response.json())
			.then(items => this.add(items && items.length ? items[0] : { Id: '', NameDe: name }))
			.catch(logError);
	}

	/**
	 * Cancel the lookup of typed names, so that the keyword is not added to the next image.
	 */
	cancelLookup() {
		this.pendingLookup.abort();
		this.pendingLookup = new AbortController();
	}

	/**
	 * Remove all keywords.
	 */
	clear() {
		this.list.clear();
	}

	/**
	 * Return the keywords as saved in the document.
	 * @return {Array<{Id: string, NameDe: string}>}
	 */
	getItems() {
		return this.list.getEntries().map(entry => ({ Id: entry.dataset.id, NameDe: entry.dataset.name }));
	}
}
