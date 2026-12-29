/**
 * Class to create a draggable splitter.
 * A splitter consists of a handle and an element left and right to it.
 * When the handle is dragged the element left to it gets wider and the element
 * right to it smaller, or the other way round.
 *
 * Works on flex containers: the left element is resized, the right element fills the rest.
 */
export class Splitter {
	constructor() {
		this.lastX = 0;
		this.origX = null;		// default width of leftEl
		this.eventRef1 = null;		// Stores reference for event removal in endDrag method
		this.leftEl = null;		// element left of resize handle
		this.rightEl = null;	// element right of resize handle
		this.vertical = false;	// vertical splitter resizes height instead of width
		this.open = true;		// left pane open/closed
	}

	/**
	 * Initialize the splitter by setting the events.
	 * @param {HTMLElement|string} handleEl
	 * @param {HTMLElement|string} leftEl
	 * @param {HTMLElement|string} rightEl
	 * @param {boolean} [vertical] resize height instead of width
	 */
	init(handleEl, leftEl, rightEl, vertical) {
		this.vertical = !!vertical;
		this.eventRef1 = e => this.drag(e);
		this.handle = typeof handleEl === 'string' ? document.getElementById(handleEl) : handleEl;
		this.leftEl = typeof leftEl === 'string' ? document.getElementById(leftEl) : leftEl;
		this.rightEl = typeof rightEl === 'string' ? document.getElementById(rightEl) : rightEl;
		this.handle.addEventListener('mousedown', e => {
			e.preventDefault();
			this.lastX = this.vertical ? e.clientY : e.clientX;
			window.addEventListener('mousemove', this.eventRef1, false);
		}, false);
		window.addEventListener('mouseup', () => { this.endDrag(); }, false);
		this.handle.addEventListener('dblclick', () => { this.close(); }, false);
		this.origX = this.leftEl.style.width || this.leftEl.style.height || '';
		// true if the resized element follows the handle in DOM order (e.g. panel to the right)
		this.reversed = !!(this.handle.compareDocumentPosition(this.leftEl) & Node.DOCUMENT_POSITION_FOLLOWING);
	}

	/**
	 * Sets the width (or height) of the elements when dragging.
	 * @param {MouseEvent} e
	 */
	drag(e) {
		const pos = this.vertical ? e.clientY : e.clientX;
		const dif = pos - this.lastX;
		let newSize = (this.vertical ? this.leftEl.offsetHeight : this.leftEl.offsetWidth) + (this.reversed ? -dif : dif);
		if (newSize < 50) {
			newSize = 50;
		}
		if (this.vertical) {
			this.leftEl.style.height = newSize + 'px';
		}
		else {
			this.leftEl.style.width = newSize + 'px';
		}
		this.lastX = pos;
	}

	/**
	 * Terminates the dragging on mouseup and removes the listener.
	 */
	endDrag() {
		window.removeEventListener('mousemove', this.eventRef1, false);
	}

	/**
	 * Closes/opens the pane containing the handle.
	 */
	close() {
		const sizeProp = this.vertical ? 'height' : 'width';
		if (this.open) {
			this.leftEl.style[sizeProp] = '4px';
			this.open = false;
		}
		else {
			this.leftEl.style[sizeProp] = this.origX;
			this.open = true;
		}
	}
}
