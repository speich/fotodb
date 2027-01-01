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
    this.current = { media: null, id: null, dirty: false };	// currently selected image in the explorer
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

    // load last image from url hash if any, the explorer links it to its row once the folder is loaded
    const hash = window.location.hash.replace('#', '');
    if (/^\d+$/.test(hash)) {
      this.current.id = hash;
      this.loadImageById(hash);
    }
    // open first folder (explorer scrolls to the image from the hash once loaded)
    this.updateFilter();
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
    this.explorer.setDoneFnc(this, this.bindExplorerClicks);

    document.getElementById('explorer-view').addEventListener('change', e => {
      const type = e.target.value;
      if (type === 'Details') {
        return;
      }
      this.explorer = new Explorer(cont, this.explorerUrl, type);
      this.explorer.setDoneFnc(this, this.bindExplorerClicks);
      this.explorer.loadFiles(this.explorer.dir || '');
    }, false);
    document.getElementById('filter-open').addEventListener('change', () => this.updateFilter(), false);
    document.getElementById('filter-done').addEventListener('change', () => this.updateFilter(), false);
  }

  /**
   * Show the images in the explorer that match the filter settings.
   */
  updateFilter() {
    const notDone = document.getElementById('filter-open').checked;
    const done = document.getElementById('filter-done').checked;
    let filter = 0;
    if (notDone && done) { filter = 3; } else if (done) { filter = 2; } else if (notDone) { filter = 1; }
    this.explorer.filter = filter;
    this.explorer.loadFiles();
  }

  /**
   * Attach click handlers to images in the explorer.
   */
  bindExplorerClicks() {
    // event delegation: one handler on the explorer, bound once; the explorer is
    // re-rendered on every load, so handler binding does not happen per row/image
    if (!this.explorerClicksBound) {
      this.explorerClicksBound = true;
      this.explorer.parEl.addEventListener('click', e => {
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

    // the image in the url hash is selected (loads form + preview)
    const hash = window.location.hash.replace('#', '');
    const hashImg = hash ? this.explorer.parEl.querySelector('img[data-id="' + hash + '"]') : null;
    if (hashImg && String(this.current.id) === hash) {
      this.current.media = hashImg;	// already loaded, only the explorer was rendered anew
    } else if (hashImg) {
      this.selectImage(hashImg);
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
    this.current = { media: img, id: imgId, dirty: false };
    this.curImgId = imgId;
    this.form.setCurImgId(this.curImgId);
    if (imgId && window.history.replaceState) {
      window.history.replaceState(null, '', '#' + imgId);
    }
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
    fetch(this.apiUrl + '/images/' + id, { signal: this.pendingRequests.signal })
      .then(response => {
        if (!response.ok) {
          throw new Error(response.status + ' ' + response.statusText);
        }
        return response.json();
      })
      .then(doc => {
        this.curImgId = doc.Image.Id;
        this.form.setCurImgId(doc.Image.Id);
        const src = doc.Image.ImgPath || this.imgSrcFromDoc(doc);
        document.getElementById('image-preview').src = src;
        this.form.fill(doc);
        this.exifPanel.load(src);
        this.locations.lookUp(this.form.getPosition());
      })
      .catch(logError);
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
        this.current = { media: null, id: null, dirty: false };
        document.getElementById('image-preview').removeAttribute('src');
        this.form.reset();
        this.form.enableFields();
        this.explorer.parEl.querySelectorAll('tr.selected').forEach(r => r.classList.remove('selected'));
        // remove the deleted image from the url, the next one might not have an id
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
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
