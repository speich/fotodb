import { Explorer } from './Explorer.js';
import { Splitter } from './Splitter.js';
import { DbForm } from './DbForm.js';
import { GoogleMap } from './GoogleMap.js';
import { TabNav } from './TabNav.js';
import { ExifPanel } from './ExifPanel.js';
import { SpeciesList } from './SpeciesList.js';
import { KeywordList } from './KeywordList.js';
import { LocationList } from './LocationList.js';
import { KeyboardShortcuts } from './KeyboardShortcuts.js';
import { logError } from './logError.js';

/**
 * Main application class for FotoDB.
 * Creates the parts of the page and connects them. Handles selecting, loading and deleting images.
 *
 * Talks to the REST backend (dbfunctions.php, routed by FastRoute):
 *   GET    /images/{id}        load image document
 *   POST   /images             insert {src, doc}
 *   PUT    /images/{id}        update document
 *   DELETE /images/{id}?file=1 delete image (optionally its file)
 *   PUT    /images/{id}/exif   re-read exif data
 *   GET    /keywords?q=        keyword lookup
 *   GET    /species?q=&col=    species lookup
 *   GET    /locations?country= location lookup
 */
export class FotoDb {

  constructor() {
    // path to the REST controller
    this.apiUrl = '/scripts/php/controller/dbfunctions.php';
    this.explorerUrl = '/scripts/php/controller/explorer.php';
    this.exifUrl = '/scripts/php/controller/service-exif.php';
    this.explorer = null;
    this.tabContainer = null;
    this.form = null;		// DbForm instance
    this.exifPanel = null;
    this.species = null;
    this.keywords = null;
    this.locations = null;
    this.mapTool = null;
    this.curImgId = null;	// id of the image currently open (null if not yet saved)
    this.current = { media: null, id: null, src: null, dirty: false };	// selected image, media is null if the explorer does not list it
    this.arrFld = [];		// [field name, section] of form fields saved to Image
    this.pendingRequests = new AbortController();	// cancels the requests of the selected image
  }

  /**
   * Initialize the application: build the explorer, form and map.
   */
  init() {
    // form field list: [name, section]
    this.arrFld = [
      ['ImgTitle', 'Image'], ['ImgDesc', 'Image'], ['ImgTechInfo', 'Image'],
      ['ImgDateManual', 'Image'], ['ImgDateOriginal', 'Image'],
      ['ImgLat', 'Image'], ['ImgLng', 'Image'], ['ShowLoc', 'Image'],
      ['CountryId', 'Image'], ['FilmTypeId', 'Image'], ['RatingId', 'Image'],
      ['ImgFolder', 'Image'], ['ImgName', 'Image'], ['DateAdded', 'Image'], ['LastChange', 'Image'],
      ['Public', 'Image']
    ];

    // the app also has to work if the map is slow or not available at all
    this.mapTool = new GoogleMap();
    this.initMap().catch(error => console.log('Google Maps is not available', error));

    this.initLists();
    this.initExifPanel();
    this.form = new DbForm(this.arrFld, this, this.apiUrl, { species: this.species, keywords: this.keywords, locations: this.locations });
    this.form.init('image-form');

    this.tabContainer = new TabNav();
    this.tabContainer.onChange = id => this.tabChanged(id);
    this.tabContainer.init('preview-tabs');

    this.initSplitters();
    this.initExplorers();
    this.initFormEvents();
    this.initMapEvents();
    new KeyboardShortcuts(this, this.form, this.locations).init();

    // open the image from the url and its folder, or the last folder if there is none
    window.addEventListener('hashchange', () => this.openHashImage(), false);
    if (!this.openHashImage()) {
      this.explorer.loadFiles();
    }
  }

  /**
   * Called when a tab is shown.
   * On the location tab the map shows the picture at the image coordinates.
   * @param {string} id
   */
  tabChanged(id) {
    if (id === 'location-tab') {
      this.showImageOnMap(10);
    }
  }

  /**
   * Show the image at its coordinates on the map, or remove the previous one if it has none.
   * @param {number} [zoomLevel] keep the current zoom level if omitted
   */
  showImageOnMap(zoomLevel) {
    const position = this.form.getPosition();
    this.mapTool.clearMarkers();
    if (position) {
      this.mapTool.addMarker({ position: position, img: document.getElementById('image-preview').src }, 'image');
      this.mapTool.centerMap(position, zoomLevel);
    }
  }

  /**
   * Create the lists of species, keywords and locations.
   */
  initLists() {
    this.species = new SpeciesList(this.apiUrl);
    this.species.onSelect = species => this.form.completeFromSpecies(species);
    this.species.init();
    this.keywords = new KeywordList(this.apiUrl);
    this.keywords.init();
    this.locations = new LocationList(this.apiUrl, this.mapTool);
    this.locations.init();
  }

  /**
   * Create the panel with the exif data.
   */
  initExifPanel() {
    this.exifPanel = new ExifPanel(this.exifUrl);
    this.exifPanel.onLoad = (date, position) => this.completeFromExif(date, position);
    this.exifPanel.onUpdate = () => this.updateExif();
  }

  /**
   * Create the splitters between the panels.
   */
  initSplitters() {
    const main = new Splitter();
    main.init(document.getElementById('explorer-column-splitter'), document.getElementById('explorer-column'), document.getElementById('preview-column'));
    const left = new Splitter();
    left.init(document.getElementById('explorer-panel-splitter'), document.getElementById('explorer-panel'), document.getElementById('exif-panel'), true);
    const right = new Splitter();
    right.init(document.getElementById('data-panel-splitter'), document.getElementById('data-panel'), document.getElementById('preview-tabs'));
  }

  /**
   * Create the explorer and bind the events of its settings.
   */
  initExplorers() {
    const cont = document.getElementById('explorer-files');
    this.explorer = new Explorer(cont, this.explorerUrl, 'File');
    this.explorer.setDoneFnc(this, this.linkCurrentImage);
    this.explorer.filter = this.readFilter();
    this.bindExplorerClicks(cont);

    document.getElementById('explorer-view').addEventListener('change', e => {
      const type = e.target.value;
      if (type === 'Details') {
        return;
      }
      this.explorer = new Explorer(cont, this.explorerUrl, type);
      this.explorer.setDoneFnc(this, this.linkCurrentImage);
      this.explorer.loadFiles(this.explorer.dir || '');
    }, false);
    document.getElementById('filter-open').addEventListener('change', () => this.updateFilter(), false);
    document.getElementById('filter-done').addEventListener('change', () => this.updateFilter(), false);
  }

  /**
   * Show the images in the explorer that match the filter settings.
   */
  updateFilter() {
    this.explorer.filter = this.readFilter();
    this.explorer.loadFiles();
  }

  /**
   * Read the filter settings of the explorer.
   * @returns {number} 1 = only images not in the database, 2 = only images in the database, 0 or 3 = all
   */
  readFilter() {
    const notDone = document.getElementById('filter-open').checked;
    const done = document.getElementById('filter-done').checked;
    let filter = 0;
    if (notDone && done) { filter = 3; } else if (done) { filter = 2; } else if (notDone) { filter = 1; }

    return filter;
  }

  /**
   * Select an image when it is clicked in the explorer.
   * The explorer is rendered anew on every load, so there is one handler on its container instead of one per image.
   * @param {HTMLElement} cont container of the explorer
   */
  bindExplorerClicks(cont) {
    cont.addEventListener('click', e => {
      const row = e.target.closest('tr');
      const img = e.target.tagName === 'IMG' ? e.target : (row ? row.getElementsByTagName('img')[0] : null);
      if (!img || img.closest('.dir') || img.parentElement.classList.contains('dir') || img.src.indexOf('folder.gif') > -1) {
        return;
      }
      if (row) {
        this.selectImage(img);
        this.explorer.highlightRow(row);
      }
    }, false);
  }

  /**
   * Link the current image to its entry in the explorer and show it there.
   * Called each time the explorer was rendered. Does not load the image again, which would discard unsaved input.
   */
  linkCurrentImage() {
    const img = this.current.src ? this.explorer.findImage(this.current.id, this.current.src) : null;
    const row = img ? img.closest('tr') : null;	// only the file explorer has rows
    if (img) {
      this.current.media = img;
    }
    if (row) {
      this.explorer.highlightRow(row);
      this.explorer.scrollImgToCenter(img);
    }
  }

  /**
   * Open the image from the url, e.g. default.php#2457. Ignores any other hash and the image already open.
   * @returns {boolean} true if an image is being opened
   */
  openHashImage() {
    const match = /^#(\d+)$/.exec(window.location.hash);
    const isOther = match !== null && match[1] !== String(this.curImgId);
    if (isOther) {
      this.openImage(match[1]);
    }

    return isOther;
  }

  /**
   * Show the id of the image in the url, or remove it from the url if the image has none.
   * @param {string|number|null} id
   */
  updateHash(id) {
    window.history.replaceState(null, '', id ? '#' + id : window.location.pathname + window.location.search);
  }

  /**
   * Open an image by its id together with its folder in the explorer.
   * The image selected before stays open if there is no image with this id.
   * @param {string|number} id
   * @returns {Promise<void>}
   */
  openImage(id) {
    this.cancelRequests();

    return this.fetchImage(id)
      .then(doc => {
        this.current = { media: null, id: String(doc.Image.Id), src: null, dirty: false };
        this.explorer.highlightRow(null);
        this.showImage(doc);
        return this.openFolder(doc.Image.ImgFolder);
      })
      .catch(error => {
        if (error.name !== 'AbortError') {
          this.updateHash(this.curImgId);
          if (!this.explorer.dir) { this.explorer.loadFiles(); }
          alert('Image ' + id + ' could not be opened: ' + error.message);
        }
      });
  }

  /**
   * Open the folder of the current image in the explorer.
   * If the folder does not exist (anymore) the explorer stays where it is, or shows the last folder after the start.
   * @param {string} folder path below the image folder, e.g. ch/2010-09-Fenalet
   * @returns {Promise<void>}
   */
  async openFolder(folder) {
    const dir = '/dbprivate/images/' + folder + '/';
    if (this.explorer.dir === dir) {
      this.linkCurrentImage();
    } else if (!await this.explorer.loadFiles(dir) && !this.explorer.dir) {
      await this.explorer.loadFiles();
    }
  }

  /**
   * Cancel all requests of the previously selected image, so that late results do not end up in the form of the next one.
   */
  cancelRequests() {
    this.pendingRequests.abort();
    this.pendingRequests = new AbortController();
    this.exifPanel.cancel();
    this.species.cancelLookup();
    this.keywords.cancelLookup();
    this.locations.cancelLookup();
  }

  /**
   * Select an image in the explorer: load its document if it has an id,
   * otherwise show an empty form ready to be filled and then saved.
   *
   * Never writes to the database.
   * @param {HTMLImageElement} img
   */
  selectImage(img) {
    const imgId = img.dataset.id ? img.dataset.id : null;
    this.cancelRequests();
    this.current = { media: img, id: imgId, src: img.src, dirty: false };
    this.curImgId = imgId;
    this.form.setCurImgId(this.curImgId);
    this.updateHash(imgId);
    document.getElementById('image-preview').src = img.src;

    if (imgId) {
      this.loadImageById(imgId);
    } else {
      // unsaved image: show a blank form, load exif and let the user fill in details
      this.form.reset();
      this.showImageOnMap();
      this.exifPanel.load(img.src);
      this.form.setField('ImgFolder', this.folderFromSrc(img.src));
      this.form.setField('ImgName', this.nameFromSrc(img.src));
    }
  }

  /**
   * Fetch an image document and fill the form.
   * @param {string|number} id
   */
  loadImageById(id) {
    this.fetchImage(id).then(doc => this.showImage(doc)).catch(logError);
  }

  /**
   * Fetch an image document.
   * @param {string|number} id
   * @returns {Promise<object>} rejects if there is no such image or if another image was selected in the meantime
   */
  async fetchImage(id) {
    const response = await fetch(this.apiUrl + '/images/' + id, { signal: this.pendingRequests.signal });
    if (!response.ok) {
      throw new Error(response.status + ' ' + response.statusText);
    }

    return response.json();
  }

  /**
   * Show an image document in the form and its file in the preview.
   * @param {object} doc
   */
  showImage(doc) {
    const src = doc.Image.ImgPath || this.imgSrcFromDoc(doc);
    this.curImgId = doc.Image.Id;
    this.current.src = src;
    this.form.setCurImgId(doc.Image.Id);
    document.getElementById('image-preview').src = src;
    this.form.fill(doc);
    this.exifPanel.load(src);
    this.locations.lookUp(this.form.getPosition());
  }

  /**
   * Returns the path of the image file.
   * @param {object} doc
   * @returns {string}
   */
  imgSrcFromDoc(doc) {
    return '/dbprivate/images/' + doc.Image.ImgFolder + '/' + doc.Image.ImgName;
  }

  /**
   * Complete the form with the exif data and look up the locations at the exif position.
   * Existing coordinates are never overwritten, they might have been corrected manually on the map.
   * @param {string} date empty if there is none
   * @param {{lat: number, lng: number}|null} position
   */
  completeFromExif(date, position) {
    const fld = this.form.getField('ImgDateOriginal');
    if (fld.value === '') { fld.value = date; }
    if (position && this.form.hasEmptyCoordinates()) {
      this.mapTool.clearMarkers();
      this.mapTool.setImgCoordinates(position);
      this.locations.lookUp(position, 0);	// loading exif data is already debounced
    }
  }

  /**
   * Move the image to the position clicked on the map.
   * Replaces the places found for the previous position, but keeps the ones entered or saved by the user.
   * @param {{lat: number, lng: number}} position
   */
  relocateImage(position) {
    this.mapTool.clearMarkers();
    this.mapTool.setImgCoordinates(position);
    this.locations.clearGeocoded();
    this.locations.geocode(position).catch(error => {
      if (error.name !== 'AbortError') { alert('Reverse geocoding failed: ' + error); }
    });
  }

  /**
   * Ask the server to re-read exif data of the current image.
   */
  updateExif() {
    if (!this.curImgId) {
      return;
    }
    fetch(this.apiUrl + '/images/' + this.curImgId + '/exif', { method: 'PUT' })
      .then(response => response.ok ? response.json() : null)
      .then(() => this.loadImageById(this.curImgId))
      .catch(error => console.log(error));
  }

  /**
   * Bind the events of the preview and the links in the form.
   */
  initFormEvents() {
    document.getElementById('save-button').addEventListener('click', () => this.form.saveAll(), false);
    document.getElementById('image-preview').addEventListener('click', () => this.zoomImage(), false);
    document.getElementById('deselect-themes-button').addEventListener('click', () => {
      this.form.selectOptions(this.form.getField('Theme'), []);
    }, false);

    const republish = document.getElementById('republish-link');
    republish.addEventListener('click', () => {
      const folder = this.form.getField('ImgFolder').value;
      republish.href = this.apiUrl + '/publish?folder=' + encodeURIComponent(folder);
    }, false);
  }

  /**
   * Create the map. It is available later than the rest of the app.
   * @returns {Promise<void>} rejects if Google Maps can not be loaded
   */
  async initMap() {
    await this.mapTool.init('map-container');
    this.mapTool.map.addListener('contextmenu', evt => this.relocateImage(evt.latLng.toJSON()));
    this.showImageOnMap(11);
  }

  /**
   * Bind the events of the address search.
   */
  initMapEvents() {
    const addr = document.getElementById('map-address');
    addr.addEventListener('keydown', evt => {
      if (evt.key === 'Enter' && addr.value) {
        this.mapTool.findAddress(addr.value, 16);
      }
    }, false);
    document.getElementById('find-address-button').addEventListener('click', () => {
      if (addr.value) {
        this.mapTool.findAddress(addr.value, 12);
      }
    }, false);
  }

  /**
   * Show the preview image in full screen until it is clicked.
   */
  zoomImage() {
    if (!this.current.media && !this.curImgId) { return; }
    const overlay = document.createElement('div');
    overlay.className = 'fullscreen-preview';
    const img = document.createElement('img');
    img.src = document.getElementById('image-preview').src;
    const cell = document.createElement('div');
    cell.append(img);
    const table = document.createElement('div');
    table.append(cell);
    overlay.append(table);
    overlay.addEventListener('click', () => overlay.remove(), false);
    document.body.append(overlay);
  }

  /**
   * Delete the current image data, or the data and the image file with shift.
   * @param {boolean} deleteFile also delete the image from the file system
   */
  deleteImage(deleteFile) {
    const imgId = this.curImgId;
    if (!imgId) {
      alert('Select an image first.');
      return false;
    }
    const msg = 'delete image data' + (deleteFile ? ' and the image file?' : '?');
    if (!confirm(msg)) { return false; }
    this.form.disableFields();
    fetch(this.apiUrl + '/images/' + imgId + (deleteFile ? '?file=true' : ''), { method: 'DELETE' })
      .then(response => {
        if (!response.ok) {
          throw new Error(response.status + ' ' + response.statusText);
        }
        return response.json();
      })
      .then(() => {
        this.cancelRequests();
        const nextImg = this.updateDeletedRow(imgId, deleteFile);
        this.curImgId = null;
        this.form.setCurImgId(null);
        this.current = { media: null, id: null, src: null, dirty: false };
        document.getElementById('image-preview').removeAttribute('src');
        this.form.reset();
        this.form.enableFields();
        this.explorer.parEl.querySelectorAll('tr.selected').forEach(r => r.classList.remove('selected'));
        // remove the deleted image from the url, the next one might not have an id
        this.updateHash(null);
        if (nextImg) {
          this.explorer.highlightRow(nextImg.closest('tr'));
          this.selectImage(nextImg);
          this.explorer.scrollImgToCenter(nextImg);
        }
      })
      .catch(error => {
        console.log(error);
        alert('delete failed: ' + error);
        this.form.enableFields();
      });
    return true;
  }

  /**
   * Update the explorer after an image was deleted: remove its row if there is no image file (anymore),
   * otherwise mark the image as not being in the database.
   * @param {string|number} imgId
   * @param {boolean} deleteFile the image file was deleted as well
   * @returns {HTMLImageElement|null} image to select next: the previous one, or the next one if it was the first
   */
  updateDeletedRow(imgId, deleteFile) {
    const img = this.explorer.parEl.querySelector('img[data-id="' + imgId + '"]');
    const row = img ? img.closest('tr') : null;	// only the file explorer has rows
    let nextImg = null;
    if (row) {
      const nextRow = [row.previousElementSibling, row.nextElementSibling]
        .find(el => el && !el.classList.contains('dir'));
      nextImg = nextRow ? nextRow.querySelector('img') : null;
      if (deleteFile || img.parentElement.classList.contains('state-missing')) {
        row.remove();
      } else {
        img.parentElement.className = 'state-open';
        delete img.dataset.id;
      }
    }
    return nextImg;
  }

  /**
   * Select the next image in the explorer.
   */
  nextImage() {
    this.moveToImage(1);
  }

  /**
   * Select the previous image in the explorer.
   */
  previousImage() {
    this.moveToImage(-1);
  }

  /**
   * Advance to the next image and select it.
   * @param {number} [dir] 1 for next, -1 for previous
   */
  moveToImage(dir) {
    // current row: by id if saved, else the selected row in the explorer (image not yet in db has no id)
    let curImg = this.curImgId ? this.explorer.parEl.querySelector('img[data-id="' + this.curImgId + '"]') : null;
    let row = curImg ? curImg.closest('tr') : document.querySelector('#explorer-files tr.selected');
    const rows = Array.from(document.querySelectorAll('#explorer-files tr:not(.dir)'));
    if (!rows.length) { return; }
    let idx = row ? rows.indexOf(row) : -1;
    if (idx > -1) {
      idx = Math.min(Math.max(idx + dir, 0), rows.length - 1);
    } else {
      idx = 0;
    }
    row = rows[idx];
    const img = row.getElementsByTagName('img')[0];
    if (!img) { return; }
    this.explorer.highlightRow(row);
    this.explorer.scrollImgToCenter(img);
    this.selectImage(img);
  }

  /**
   * Mark an explorer entry as done after it was saved.
   * @param {HTMLImageElement} img
   */
  markAdded(img) {
    if (!this.explorer) { return; }
    this.explorer.parEl.querySelectorAll('img').forEach(el => {
      if (el.src === img.src) {
        const td = el.parentElement;
        if (td) { td.className = 'state-done'; }
      }
    });
  }

  /**
   * Returns the folder of an image.
   * @param {string} src
   * @returns {string}
   */
  folderFromSrc(src) {
    const path = new URL(src, window.location.href).pathname;
    const parts = path.replace('/dbprivate/images/', '').split('/');
    return parts.length > 1 ? parts[0] : '';
  }

  /**
   * Returns the file name of an image.
   * @param {string} src
   * @returns {string}
   */
  nameFromSrc(src) {
    return new URL(src, window.location.href).pathname.split('/').pop();
  }

}
