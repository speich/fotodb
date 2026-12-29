/**
 * This module contains a class to create a tabbed user interface.
 * @module TabNav
 * @see TabNav
 */
let d = document;

/**
 * A tabbed navigation is made up of an ordered list as the
 * navigation and a number of div elements as tabs. The hash of each
 * anchor element in the navigation should be the element id of the corresponding
 * div (tab) to display.
 * @class TabNav
 */
export class TabNav {

	constructor() {
		/** @property {String|HTMLElement} */
		this.domNode = null;
	}

	/**
	 * Initializes the tabbed navigation.
	 * Accepts either an element reference or its id as an argument.
	 * @param {Object|String} el
	 */
	init(el) {
		let self = this;

		this.domNode = typeof el === 'string' ? d.getElementById(el) : el;
		this.domNode.querySelectorAll('a')
			.forEach(a => {
			if (a.hash) {
				a.addEventListener('click', function(evt) {
					evt.preventDefault(); // stop scrolling to anchor
					const id = this.hash.substring(1);
					if (!d.getElementById(id)) { return; }
					self.hideTab();
					self.showTab(id);
					if (self.onChange) { self.onChange(id); }				});
			}
		});
		const first = this.domNode.querySelector('a[href^="#"]');
		if (first) {
			this.hideTab();
			this.showTab(first.hash.substring(1));
		}
	}

	/**
	 * Hide all tabs.
	 * If no argument is provided all tabs are hidden. You can
	 * provide any number of element references (tabs) to hide.
	 * @param {Array} [arrTab]
	 */
	hideTab(arrTab) {
		let arr, el, i, len, nodes, j;

		arr = arrTab !== undefined ? arrTab : this.domNode.getElementsByTagName('a');
		len = arr.length;
		for (i = 0; i < len; i++) {
			if (arrTab > 0) {
				el = arr[i];
			}
			else {
				if (!arr[i].hash) { continue; }
				el = d.getElementById(arr[i].hash.substring(1));
			}
			if (!el) { continue; }
			el.classList.add('hidden');
			//  hide also all children of Target, not only target itself
			nodes = el.childNodes;
			j = nodes.length - 1;
			for (j; j > -1; j--) {
				if (nodes[j].nodeType === 1) {
					nodes[j].style.visibility = 'hidden';
				}
			}
		}
	}

	/**
	 * Show a tab.
	 * @param {String|HTMLElement} tab
	 */
	showTab(tab) {
		let col, i, len, nodes, j;

		if (typeof tab === 'string') {
			tab = d.getElementById(tab);
		}
		tab.classList.remove('hidden');
		// set css class of the ol list anchor item to current
		col = this.domNode.getElementsByTagName('a');
		len = col.length;
		for (i = 0; i < len; i++) {
			if (!col[i].hash) { continue; }
			if (col[i].hash === '#' + tab.id) {
				col[i].className += (col[i].className ? ' ': '') + 'current';
			}
			else {
				col[i].className = col[i].className.replace(/\bcurrent\b/, '');
			}
		}
		//  show also all children of Target, not only target itself
		nodes = tab.childNodes;
		j = nodes.length - 1;
		for (j; j > -1; j--) {
			if (nodes[j].nodeType === 1) {
				nodes[j].style.visibility = 'visible';
			}
		}
	}
}
