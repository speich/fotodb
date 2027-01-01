import typeahead from '../../dbprivate/layout/Typeahead.js';
import { EntryList } from './EntryList.js';
import { logError } from './logError.js';

/**
 * Species of the image: name fields with suggestions, sex field and the list of added species.
 */
export class SpeciesList {

	/**
	 * @param {string} apiUrl url of the dbfunctions.php controller
	 */
	constructor(apiUrl) {
		this.apiUrl = apiUrl;
		this.list = new EntryList('species-list');
		this.sexField = document.getElementById('species-sex');
		this.pendingLookup = new AbortController();	// cancels the lookup of typed names
		this.onSelect = null;	// called with the species the user has added
	}

	/**
	 * Set up the autocomplete of the three name fields and the sex field.
	 */
	init() {
		this.initNameField('species-name-de', 'NameDe');
		this.initNameField('species-name-en', 'NameEn');
		this.initNameField('species-name-la', 'NameLa');

		// pressing enter or changing the sex field jumps to the German name field
		// note: has to be keydown, because the keyup of the enter key adding a species already ends up here
		this.sexField.addEventListener('keydown', evt => {
			if (evt.key === 'Enter' && !evt.repeat) {
				evt.preventDefault();
				document.getElementById('species-name-de').focus();
			}
		}, false);
		this.sexField.addEventListener('change', () => document.getElementById('species-name-de').focus(), false);
	}

	/**
	 * Set up the autocomplete of a name field (typeahead-standalone.js).
	 * @param {string} id id of the input field
	 * @param {string} col name of the column to search: NameDe, NameEn or NameLa
	 */
	initNameField(id, col) {
		const input = document.getElementById(id);

		typeahead({
			input: input,
			minLength: 2,
			source: {
				remote: {
					url: query => this.apiUrl + '/species?q=' + encodeURIComponent(query) + '&col=' + col,
					debounce: 300
				},
				transform: data => {
					const arr = Array.isArray(data) ? data : (data && Array.isArray(data.hits) ? data.hits : []);
					// not every species has a name in all languages
					return arr.map(s => ({
						...s,
						NameDe: s.NameDe || '',
						NameEn: s.NameEn || '',
						NameLa: s.NameLa || '',
						_display: s[col] || s.NameDe || s.NameLa
					}));
				},
				keys: ['_display', 'NameDe', 'NameEn', 'NameLa'],	// the first key must not be empty
				identity: s => s.Id	// different species can have the same name
			},
			display: s => s._display,
			templates: {
				suggestion: s => `<div class="info">${s.NameDe}
						<span class="nameEn">${s.NameEn}</span>
						<span class="nameLa"><i>${s.NameLa}</i></span></div>`
			},
			preventSubmit: true,
			autoSelect: false,
			onSubmit: (evt, selected) => {
				if (selected) {
					this.select(selected);
				}
				else {
					this.addTyped(input.value.trim(), col);
				}
			}
		});
	}

	/**
	 * Add a species to the list.
	 * @param {{Id: string|number, NameDe: string, NameEn: string, NameLa: string, SexId: string|number, SexText: string}} species
	 */
	add(species) {
		const cells = [species.NameDe, species.NameEn, species.NameLa, species.SexText].map(text => {
			const cell = document.createElement('div');
			cell.textContent = text || '';
			return cell;
		});

		cells[3].dataset.sexId = species.SexId || '';
		this.list.add({ id: species.Id || '' }, ...cells);
	}

	/**
	 * Add the species typed into a name field without selecting a suggestion.
	 * Only adds it if it is unambiguous, e.g. the name matches exactly or there is only one hit.
	 * @param {string} name
	 * @param {string} col name of the column to search: NameDe, NameEn or NameLa
	 */
	addTyped(name, col) {
		if (name === '') {
			return;
		}
		// high limit, because the exact name might be sorted behind many partial matches
		fetch(this.apiUrl + '/species?limit=500&q=' + encodeURIComponent(name) + '&col=' + col, { signal: this.pendingLookup.signal })
			.then(response => response.json())
			.then(items => {
				const exact = items.filter(s => (s[col] || '').toLowerCase() === name.toLowerCase());
				const matches = exact.length ? exact : items;

				if (matches.length === 1) {
					this.select(matches[0]);
				}
			})
			.catch(logError);
	}

	/**
	 * Add a species found by the lookup with the selected sex, then focus the sex field.
	 * @param {Object} species species from the lookup (Id, NameDe, NameEn, NameLa, ThemeId)
	 */
	select(species) {
		const sex = this.sexField;

		this.add({ ...species, SexId: sex.value, SexText: sex.selectedOptions[0]?.text });
		this.onSelect?.(species);
		sex.focus();
	}

	/**
	 * Cancel the lookup of typed names, so that the species is not added to the next image.
	 */
	cancelLookup() {
		this.pendingLookup.abort();
		this.pendingLookup = new AbortController();
	}

	/**
	 * Remove all species.
	 */
	clear() {
		this.list.clear();
	}

	/**
	 * Return the species as saved in the document.
	 * @return {Array<{Id: string, NameDe: string, NameEn: string, NameLa: string, SexId: string, SexText: string}>}
	 */
	getItems() {
		return this.list.getEntries().map(entry => {
			const [nameDe, nameEn, nameLa, sex] = entry.children;

			return {
				Id: entry.dataset.id,
				NameDe: nameDe.textContent,
				NameEn: nameEn.textContent,
				NameLa: nameLa.textContent,
				SexId: sex.dataset.sexId,
				SexText: sex.textContent
			};
		});
	}
}
