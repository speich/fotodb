/**
 * This module contains a class to create a tabbed user interface.
 * @module TabNav
 * @see TabNav
 */

/**
 * A tabbed navigation is made up of a tab bar (.tab-bar) with links and a number
 * of div elements as tabs. The hash of each link should be the element id of the
 * corresponding div (tab) to display.
 * Visibility is controlled by css classes only: 'hidden' on the tabs and 'current' on the links.
 * @class TabNav
 */
export class TabNav {

	constructor() {
		/** @property {HTMLElement|null} */
		this.domNode = null;
		/** @property {Function|null} called with the id of the tab after the user has changed it */
		this.onChange = null;
	}

	/**
	 * Initializes the tabbed navigation and shows the first tab.
	 * Accepts either an element reference or its id as an argument.
	 * @param {HTMLElement|String} el element containing the tab bar and the tabs
	 */
	init(el) {
		this.domNode = typeof el === 'string' ? document.getElementById(el) : el;
		const links = this.getLinks();
		links.forEach(link => {
			link.addEventListener('click', evt => {
				const id = link.hash.substring(1);
				evt.preventDefault(); // stop scrolling to anchor
				this.showTab(id);
				this.onChange?.(id);
			});
		});
		if (links.length) {
			this.showTab(links[0].hash.substring(1));
		}
	}

	/**
	 * Returns the links of the tab bar that have a corresponding tab.
	 * @return {HTMLAnchorElement[]}
	 */
	getLinks() {
		return Array.from(this.domNode.querySelectorAll('.tab-bar a'))
			.filter(link => document.getElementById(link.hash.substring(1)));
	}

	/**
	 * Show a tab and hide all others.
	 * @param {String} id element id of the tab
	 */
	showTab(id) {
		this.getLinks().forEach(link => {
			const tabId = link.hash.substring(1);
			link.classList.toggle('current', tabId === id);
			document.getElementById(tabId).classList.toggle('hidden', tabId !== id);
		});
	}
}
