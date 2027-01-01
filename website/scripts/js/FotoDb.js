import { Explorer } from './Explorer.js';
import { Splitter } from './Splitter.js';
import { DbForm } from './DbForm.js';
import { GoogleMap } from './GoogleMap.js';
import { TabNav } from './TabNav.js';
import typeahead from '../../dbprivate/layout/Typeahead.js';

/**
 * Main application class for FotoDB.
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
    this.fotoDb = null;		// DbForm instance
    this.mapTool = null;
    this.curImgId = null;	// id of the image currently open (null if not yet saved)
    this.current = { media: null, id: null, dirty: false };	// currently selected image in the explorer
    this.arrFld = [];		// [field id, section] of form fields saved to Image
    this.pendingRequests = new AbortController();	// cancels the requests of the selected image
    this.pendingLookup = new AbortController();	// cancels the reverse geocoding
    this.loadedCountryId = '';	// country the location select is filtered by
  }

  /**
   * Initialize the application: build the explorer, form and map.
   */
  init() {
    // form field list: [id, section]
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

    this.fotoDb = new DbForm(this.arrFld, this, this.apiUrl);
    this.fotoDb.init('FrmDbFoto');

    this.tabContainer = new TabNav();
    this.tabContainer.onChange = id => this.tabChanged(id);
    this.tabContainer.init('PanelTabs');

    this.initSplitters();
    this.initExplorers();
    this.initFormEvents();
    this.initMapEvents();
    this.initKeyEvents();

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
    if (id === 'Tab2') {
      this.showImageOnMap(10);
    }
  }

  /**
   * Show the image at its coordinates on the map, or remove the previous one if it has none.
   * @param {number} [zoomLevel] keep the current zoom level if omitted
   */
  showImageOnMap(zoomLevel) {
    const position = this.getImgPosition();
    this.mapTool.clearMarkers();
    if (position) {
      this.mapTool.addMarker({ position: position, img: document.getElementById('ImgPreview').src }, 'image');
      this.mapTool.centerMap(position, zoomLevel);
    }
  }

  /**
   * Returns the coordinates in the form.
   * @returns {{lat: number, lng: number}|null} null if they are missing or not numeric
   */
  getImgPosition() {
    const values = ['ImgLat', 'ImgLng'].map(id => document.getElementById(id).value.trim());
    const [lat, lng] = values.map(Number);
    const isValid = values.every(value => value !== '') && Number.isFinite(lat) && Number.isFinite(lng);
    return isValid ? { lat: lat, lng: lng } : null;
  }

  /**
   * Returns true if there are no coordinates in the form at all.
   * @returns {boolean}
   */
  hasEmptyCoordinates() {
    return ['ImgLat', 'ImgLng'].every(id => document.getElementById(id).value.trim() === '');
  }

  initSplitters() {
    const main = new Splitter();
    main.init(document.getElementById('MainSplitter'), document.getElementById('Left1'), document.getElementById('Right1'));
    const left = new Splitter();
    left.init(document.getElementById('LeftSplitter'), document.getElementById('PanelExplorer'), document.getElementById('PanelExif'), true);
    const right = new Splitter();
    right.init(document.getElementById('RightSplitter'), document.getElementById('PanelData'), document.getElementById('PanelTabs'));
  }

  initExplorers() {
    const cont = document.getElementById('ImgExpl');
    this.explorer = new Explorer(cont, this.explorerUrl, 'File');
    this.explorer.setDoneFnc(this, this.bindExplorerClicks);

    document.getElementById('FEType').addEventListener('change', e => {
      const type = e.target.value;
      if (type === 'Details') {
        return;
      }
      this.explorer = new Explorer(cont, this.explorerUrl, type);
      this.explorer.setDoneFnc(this, this.bindExplorerClicks);
      this.explorer.loadFiles(this.explorer.dir || '');
    }, false);
    document.getElementById('FEFilterNotDone').addEventListener('change', () => this.updateFilter(), false);
    document.getElementById('FEFilterDone').addEventListener('change', () => this.updateFilter(), false);
  }

  updateFilter() {
    const notDone = document.getElementById('FEFilterNotDone').checked;
    const done = document.getElementById('FEFilterDone').checked;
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
    clearTimeout(this.exifTimer);
    clearTimeout(this.lookupTimer);
    this.pendingRequests.abort();
    this.pendingLookup.abort();
    this.pendingRequests = new AbortController();
  }

  /**
   * Log an error unless it was caused by canceling a request.
   * @param {Error} error
   */
  logError(error) {
    if (error.name !== 'AbortError') { console.log(error); }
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
    this.fotoDb.setCurImgId(this.curImgId);
    if (imgId && window.history.replaceState) {
      window.history.replaceState(null, '', '#' + imgId);
    }
    document.getElementById('ImgPreview').src = img.src;

    if (imgId) {
      this.loadImageById(imgId);
    } else {
      // unsaved image: show a blank form, load exif and let the user fill in details
      this.resetForm();
      this.showImageOnMap();
      this.loadExif(img.src);
      document.getElementById('ImgFolder').value = this.folderFromSrc(img.src);
      document.getElementById('ImgName').value = this.nameFromSrc(img.src);
      this.updateImgPath();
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
        this.fotoDb.setCurImgId(doc.Image.Id);
        const src = doc.Image.ImgPath || this.imgSrcFromDoc(doc);
        document.getElementById('ImgPreview').src = src;
        this.fotoDb.fill(doc);
        this.loadExif(src);
        this.lookupLocations();
      })
      .catch(error => this.logError(error));
  }

  imgSrcFromDoc(doc) {
    return '/dbprivate/images/' + doc.Image.ImgFolder + '/' + doc.Image.ImgName;
  }

  /**
   * Fetch exif data for an image and display it in the exif pane.
   * @param {string} imgSrc
   */
  loadExif(imgSrc) {
    // debounce: quick navigation through images only loads exif for the image that stays >500ms
    clearTimeout(this.exifTimer);
    const signal = this.pendingRequests.signal;
    const path = new URL(imgSrc, window.location.href).pathname.replace('/dbprivate/images', '');
    const panel = document.getElementById('PanelExif');
    this.exifTimer = setTimeout(() => {
      fetch(this.exifUrl + '?img=' + encodeURIComponent(path), { signal: signal })
        .then(response => response.ok ? response.json() : null)
        .then(data => {
          this.renderExif(data, panel);
          this.setDateOriginalFromExif(data);
          this.setCoordinatesFromExif(data);
        })
        .catch(error => this.logError(error));
    }, 500);
  }

  /**
   * Show the exif DateTimeOriginal in the date original field if it is still empty
   * (for images not yet in the database).
   * @param {object|null} data
   */
  setDateOriginalFromExif(data) {
    const fld = document.getElementById('ImgDateOriginal');
    if (fld.value !== '' || !data || !data.EXIF) { return; }
    const raw = data.EXIF.DateTimeOriginal || data.EXIF.CreateDate || '';
    // exif format: "2026:02:13 16:19:28" -> display format "13.02.2026 16:19"
    const m = raw.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}:\d{2}:\d{2})/);
    if (m) {
      fld.value = m[3] + '.' + m[2] + '.' + m[1] + ' ' + m[4];
    }
  }

  /**
   * Use the exif position for an image without coordinates and look up its locations.
   * Existing coordinates are never overwritten, they might have been corrected manually on the map.
   * @param {object|null} data
   */
  setCoordinatesFromExif(data) {
    const position = this.readExifPosition(data);
    if (position && this.hasEmptyCoordinates()) {
      this.mapTool.clearMarkers();
      this.mapTool.setImgCoordinates(position);
      this.lookupLocations(0);	// loading exif data is already debounced
    }
  }

  /**
   * Read the position from the exif data.
   * @param {object|null} data
   * @returns {{lat: number, lng: number}|null}
   */
  readExifPosition(data) {
    const comp = data?.Composite || {};
    const xmp = data?.XMP || {};
    const exif = data?.EXIF || {};
    let lat, lng;

    if (comp.GPSLatitude != null && comp.GPSLongitude != null) {          // 1
      lat = this.parseCoord(comp.GPSLatitude);
      lng = this.parseCoord(comp.GPSLongitude);
    } else if (xmp.GPSLatitude != null && xmp.GPSLongitude != null) {     // 2
      lat = this.parseCoord(xmp.GPSLatitude);
      lng = this.parseCoord(xmp.GPSLongitude);
    } else if (exif.GPSLatitude != null && exif.GPSLongitude != null) {   // 3
      lat = this.parseCoord(exif.GPSLatitude);
      lng = this.parseCoord(exif.GPSLongitude);
      if (/^S/i.test(exif.GPSLatitudeRef || '')) lat = -Math.abs(lat);
      if (/^W/i.test(exif.GPSLongitudeRef || '')) lng = -Math.abs(lng);
    }

    return Number.isFinite(lat) && Number.isFinite(lng) ? { lat: lat, lng: lng } : null;
  }

  /**
   * Look up the places near the image if it has coordinates but no locations yet.
   * Debounced: quick navigation through images only queries the one that stays selected.
   * Cancels a previous lookup in any case, since its result belongs to the previous content of the form.
   * @param {number} [delay] milliseconds to wait
   */
  lookupLocations(delay = 500) {
    const position = this.getImgPosition();
    clearTimeout(this.lookupTimer);
    this.pendingLookup.abort();
    if (position && document.getElementById('Locations').childElementCount === 0) {
      this.lookupTimer = setTimeout(() => {
        this.geocodeLocations(position).catch(error => this.logError(error));
      }, delay);
    }
  }

  /**
   * Add the places near a position to the locations. Cancels a previous lookup.
   * @param {{lat: number, lng: number}} position
   * @returns {Promise<void>} rejects if the lookup fails or is canceled
   */
  async geocodeLocations(position) {
    clearTimeout(this.lookupTimer);
    this.pendingLookup.abort();
    this.pendingLookup = new AbortController();
    const geonames = await this.mapTool.reverseGeocode(position, this.pendingLookup.signal);
    if (geonames.length) {
      this.fotoDb.updateLocation(geonames);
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
    document.querySelectorAll('#Locations > [data-geocoded]').forEach(el => el.remove());
    this.geocodeLocations(position).catch(error => {
      if (error.name !== 'AbortError') { alert('Reverse geocoding failed: ' + error); }
    });
  }

  /**
   * Parse a coordinate such as 9.553278, "+9.553278" or "83.809240 W" into signed degrees.
   * @param {string|number} v
   * @returns {number} NaN if it can not be parsed
   */
  parseCoord(v) {
    if (typeof v === 'number') return v;
    const m = String(v ?? '').trim().match(/^([+-]?\d+(?:\.\d+)?)\s*([NSEW])?$/i);
    if (!m) return NaN;
    let n = Number(m[1]);
    if (/^[SW]$/i.test(m[2] || '')) n = -Math.abs(n);
    return n;
  }

  /**
   * Render exif data groups as two columns of sections, each with a heading.
   * @param {object|null} data
   * @param {HTMLElement} panel
   */
  renderExif(data, panel) {
    panel.innerHTML = '';
    if (data) {
      const cont = document.createElement('div');
      cont.className = 'ExifCont';
      Object.keys(data).forEach(group => {
        const sec = document.createElement('div');
        sec.className = 'ExifSection';
        const h = document.createElement('h3');
        h.textContent = group;
        sec.appendChild(h);
        const tbl = document.createElement('table');
        const val = data[group];
        if (Array.isArray(val)) {
          val.forEach(v => {
            const row = document.createElement('tr');
            row.appendChild(document.createElement('td')).textContent = String(v);
            tbl.appendChild(row);
          });
        } else if (val && typeof val === 'object') {
          Object.keys(val).forEach(k => {
            const row = document.createElement('tr');
            row.appendChild(document.createElement('td')).textContent = k;
            row.appendChild(document.createElement('td')).textContent = String(val[k]);
            tbl.appendChild(row);
          });
        }
        sec.appendChild(tbl);
        cont.appendChild(sec);
      });
      panel.appendChild(cont);
    }
    const update = document.createElement('div');
    update.id = 'updateExif';
    update.textContent = 'update exif';
    update.addEventListener('click', () => this.updateExif(), false);
    panel.appendChild(update);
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
   * Reset the form fields to blank values and the select fields to their default.
   * The explorer is part of the form, but its settings are kept.
   */
  resetForm() {
    const form = this.fotoDb.getFormEl();
    if (!form) {
      return;
    }
    Array.from(form.elements).filter(el => !el.closest('#PanelExplorer')).forEach(el => {
      if (el.type === 'checkbox') {
        el.checked = false;
      } else if (el.nodeName === 'SELECT') {
        Array.from(el.options).forEach(option => { option.selected = option.defaultSelected; });
      } else if (el.type !== 'button') {
        el.value = '';
      }
    });
    this.removeLocationElements();
    this.clearKeyword();
    this.removeSpeciesElements();
    this.updateImgPath();
    this.reloadLocation();
  }

  /**
   * Show the image folder/name as text in the info block above the form.
   */
  updateImgPath() {
    const el = document.getElementById('ImgPath');
    if (!el) { return; }
    const folder = document.getElementById('ImgFolder');
    const name = document.getElementById('ImgName');
    el.textContent = [folder ? folder.value : '', name ? name.value : ''].filter(v => v !== '').join('/');
  }

  initFormEvents() {
    document.getElementById('FncSaveImg').addEventListener('click', () => this.fotoDb.saveAll(), false);
    document.getElementById('ImgPreview').addEventListener('click', () => this.zoomImage(), false);

    const deselect = document.getElementById('DeselectTheme');
    if (deselect) {
      deselect.addEventListener('click', () => {
        const theme = document.getElementById('Theme');
        if (theme) {
          for (let i = 0; i < theme.options.length; i++) { theme.options[i].selected = false; }
        }
      }, false);
    }

    const republish = document.getElementById('FncRepublish');
    if (republish) {
      republish.addEventListener('click', () => {
        const folder = document.getElementById('ImgFolder').value;
        republish.href = this.apiUrl + '/publish?folder=' + encodeURIComponent(folder);
      }, false);
    }

    // keyword lookup: autocomplete (typeahead-standalone.js)
    const kwName = document.getElementById('KeywordName');
    if (kwName) {
      if (typeof typeahead === 'function') {
        typeahead({
          input: kwName,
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
            if (selected) {
              this.setKeyword(selected.Id, selected.NameDe);
              kwName.value = '';
              return;
            }
            // enter with no suggestion highlighted: pick the first match of the typed value, or add it without an id
            const val = kwName.value.trim();
            kwName.value = '';
            if (!val) { return; }
            fetch(this.apiUrl + '/keywords?q=' + encodeURIComponent(val))
              .then(response => response.json())
              .then(items => {
                if (items && items.length) {
                  this.setKeyword(items[0].Id, items[0].NameDe);
                } else {
                  this.setKeyword('', val);
                }
              })
              .catch(error => console.log(error));
          }
        });
      }
    }

    // locations: enter adds the typed name, double click adds the selected option
    const locName = document.getElementById('LocationName');
    if (locName) {
      locName.addEventListener('keydown', e => {
        if (e.key === 'Enter' && locName.value) {
          this.createLocationElements(null, locName.value);
          locName.value = '';
        }
      }, true);
    }
    const loc = document.getElementById('Location');
    if (loc) {
      const addSelected = () => {
        if (loc.selectedIndex > -1) {
          this.createLocationElements(loc.options[loc.selectedIndex].value, loc.options[loc.selectedIndex].text);
        }
      };
      loc.addEventListener('dblclick', addSelected, true);
      loc.addEventListener('keydown', e => { if (e.key === 'Enter') { addSelected(); } }, true);
    }
    const country = document.getElementById('CountryId');
    if (country) {
      country.addEventListener('change', () => {
        this.removeLocationElements();
        this.reloadLocation();
      }, true);
    }
    // species filtering: autocomplete in the three name fields (typeahead-standalone.js)
    const speciesCols = { SpeciesNameDe: 'NameDe', SpeciesNameEn: 'NameEn', SpeciesNameLa: 'NameLa' };
    ['SpeciesNameDe', 'SpeciesNameEn', 'SpeciesNameLa'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) { return; }
      const col = speciesCols[id];
      if (typeof typeahead !== 'function') { return; }
      typeahead({
        input: el,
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
            this.setSpeciesNames(selected);
          } else {
            this.addTypedSpecies(el.value.trim(), col);
          }
        }
      });
    });
    // pressing enter or changing the sex field jumps to the German name field
    // note: has to be keydown, because the keyup of the enter key adding a species already ends up here
    const sex = document.getElementById('SpeciesSexId');
    if (sex) {
      sex.addEventListener('keydown', evt => {
        if (evt.key === 'Enter' && !evt.repeat) {
          evt.preventDefault();
          document.getElementById('SpeciesNameDe').focus();
        }
      }, false);
      sex.addEventListener('change', () => document.getElementById('SpeciesNameDe').focus(), false);
    }
  }

  /**
   * Add the species typed into a name field without selecting a suggestion.
   * Only adds it if it is unambiguous, e.g. the name matches exactly or there is only one hit.
   * @param {string} name
   * @param {string} col name of the column to search: NameDe, NameEn or NameLa
   */
  addTypedSpecies(name, col) {
    if (name === '') { return; }
    // high limit, because the exact name might be sorted behind many partial matches
    fetch(this.apiUrl + '/species?limit=500&q=' + encodeURIComponent(name) + '&col=' + col, { signal: this.pendingRequests.signal })
      .then(response => response.json())
      .then(items => {
        const exact = items.filter(s => (s[col] || '').toLowerCase() === name.toLowerCase());
        const matches = exact.length ? exact : items;
        if (matches.length === 1) { this.setSpeciesNames(matches[0]); }
      })
      .catch(error => this.logError(error));
  }

  /**
   * Select a species suggestion: add it to the species list, set the title if empty and focus the sex field.
   * @param {Object} s species object from the lookup (Id, NameDe, NameEn, NameLa)
   */
  setSpeciesNames(s) {
    const sex = document.getElementById('SpeciesSexId');
    const sexId = sex ? sex.value : s.SexId;
    const sexText = sex && sex.selectedIndex > -1 ? sex.options[sex.selectedIndex].text : s.SexText;
    this.createSpeciesElements(s.Id, s.NameDe, s.NameEn, s.NameLa, sexId, sexText);
    const title = document.getElementById('ImgTitle');
    if (title && title.value === '') { title.value = s.NameDe; }
    // set theme from the species if no theme is set yet (an image can have more than one theme)
    const theme = document.getElementById('Theme');
    if (theme && theme.value === '' && s.ThemeId) { theme.value = s.ThemeId; }
    // set image to public
    const pub = document.getElementById('Public');
    if (pub) { pub.checked = true; }
    if (sex) { sex.focus(); }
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
    const addr = document.getElementById('MapAddress');
    addr.addEventListener('keydown', evt => {
      if (evt.key === 'Enter' && addr.value) {
        this.mapTool.findAddress(addr.value, 16);
      }
    }, false);
    document.getElementById('MapFindAddress').addEventListener('click', () => {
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
    overlay.className = 'ImgFullScreen';
    const img = document.createElement('img');
    img.src = document.getElementById('ImgPreview').src;
    const cell = document.createElement('div');
    cell.append(img);
    const table = document.createElement('div');
    table.append(cell);
    overlay.append(table);
    overlay.addEventListener('click', () => overlay.remove(), false);
    document.body.append(overlay);
  }

  initKeyEvents() {
    window.addEventListener('keydown', evt => this.handleKeys(evt), false);
  }

  /**
   * Handles all main window keys.
   * Note: Use ctrl instead of an alt key, since there is less interference with existing keys such as arrow keys in select fields
   */
  handleKeys(evt) {
    if (!evt.ctrlKey) { return; }
    const tag = (evt.target.tagName || '').toLowerCase();
    const inField = tag === 'input' || tag === 'textarea' || tag === 'select';
    // ctrl+c / ctrl+v are handled by the browser even in fields; all other keys work everywhere
    if (inField && (evt.key === 'c' || evt.key === 'v' || evt.key === 'x' || evt.key === 'a')) { return; }
    switch (evt.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        evt.stopPropagation();
        evt.preventDefault();
        this.nextImage();
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        evt.stopPropagation();
        evt.preventDefault();
        this.previousImage();
        break;
      case 's':
        evt.stopPropagation();
        evt.preventDefault();
        this.fotoDb.saveAll();
        break;
      case 'Delete':
        evt.stopPropagation();
        evt.preventDefault();
        this.deleteImage(evt.shiftKey);
        break;
      case 'c':
        if (this.isTextSelected(evt.target)) { break; }
        evt.stopPropagation();
        evt.preventDefault();
        this.copiedDoc = this.fotoDb.saveJson();
        break;
      case 'v':
        if (this.isTextSelected(evt.target)) { break; }
        evt.stopPropagation();
        evt.preventDefault();
        this.pasteDoc();
        break;
    }
  }

  /**
   * Fill the form with the copied data.
   * Keeps what belongs to the image itself: path, dates and, if it has any, coordinates.
   */
  pasteDoc() {
    if (!this.copiedDoc) {
      alert('Please copy first.');
      return;
    }
    const image = { ...this.copiedDoc.Image };
    const keptFields = ['ImgFolder', 'ImgName', 'DateAdded', 'LastChange'];
    if (document.getElementById('ImgDateOriginal').value !== '') { keptFields.push('ImgDateOriginal'); }
    if (!this.hasEmptyCoordinates()) { keptFields.push('ImgLat', 'ImgLng'); }
    keptFields.forEach(id => { delete image[id]; });
    this.fotoDb.fill({ ...this.copiedDoc, Image: image });
    this.lookupLocations();
  }

  /**
   * True if text is selected or the event target is a text field (so copy/paste/delete keys work normally).
   * @param {HTMLElement} node
   * @returns {boolean}
   */
  isTextSelected(node) {
    // window.getSelection() only works on non text input nodes
    return window.getSelection().toString() !== '' || (node && node.selectionStart !== undefined);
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
    this.fotoDb.disableFields();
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
        this.fotoDb.setCurImgId(null);
        this.current = { media: null, id: null, dirty: false };
        document.getElementById('ImgPreview').removeAttribute('src');
        this.resetForm();
        this.fotoDb.enableFields();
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
        this.fotoDb.enableFields();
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
      if (deleteFile || img.parentElement.classList.contains('MarkMissing')) {
        row.remove();
      } else {
        img.parentElement.className = 'MarkOpen';
        delete img.dataset.id;
      }
    }
    return nextImg;
  }

  nextImage() {
    this.moveToImage(1);
  }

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
    let row = curImg ? curImg.closest('tr') : document.querySelector('#ImgExpl tr.selected');
    const rows = Array.from(document.querySelectorAll('#ImgExpl tr:not(.dir)'));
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
   * Set the keyword element in the form.
   * @param {string|number} id
   * @param {string} name
   */
  setKeyword(id, name) {
    const cont = document.getElementById('Keywords');
    if (!cont || !name) { return; }
    // avoid duplicates
    const existing = cont.getElementsByTagName('div');
    for (let i = 0; i < existing.length; i++) {
      if (existing[i].dataset.name === name) {
        return;
      }
    }
    const div = document.createElement('div');
    div.dataset.id = id || '';
    div.dataset.name = name;
    div.textContent = name;
    this.appendRemoveLink(div);
    cont.appendChild(div);
  }

  /**
   * Append a link that removes the entry from its list.
   * @param {HTMLElement} entry
   */
  appendRemoveLink(entry) {
    const link = document.createElement('a');
    link.href = '#';
    link.className = 'remove';
    link.textContent = '×';
    link.addEventListener('click', evt => {
      evt.preventDefault();
      evt.stopPropagation();	// do not trigger a click on the entry itself
      entry.remove();
    }, false);
    entry.append(link);
  }

  /**
   * Remove all keyword elements from the form.
   */
  clearKeyword() {
    const cont = document.getElementById('Keywords');
    if (cont) { cont.innerHTML = ''; }
  }

  /**
   * Create an element in the locations list unless there is already one with the same name.
   * @param {string|number} id
   * @param {string} name
   * @param {boolean} [isGeocoded] found by reverse geocoding, gets replaced if the image is moved on the map
   */
  createLocationElements(id, name, isGeocoded = false) {
    const cont = document.getElementById('Locations');
    if (Array.from(cont.children).some(el => el.dataset.name === name)) { return; }
    const div = document.createElement('div');
    div.dataset.id = id || '';
    div.dataset.name = name;
    if (isGeocoded) { div.dataset.geocoded = ''; }
    div.textContent = name;
    div.addEventListener('click', () => this.mapTool.findAddress(name, 10), false);
    this.appendRemoveLink(div);
    cont.appendChild(div);
  }

  removeLocationElements() {
    const cont = document.getElementById('Locations');
    if (cont) { cont.innerHTML = ''; }
  }

  /**
   * Create an element in the species list.
   */
  createSpeciesElements(id, nameDe, nameEn, nameLa, sexId, sexText) {
    const cont = document.getElementById('Species');
    const div = document.createElement('div');
    div.dataset.id = id || '';
    const c1 = document.createElement('div');
    c1.textContent = nameDe || '';
    const c2 = document.createElement('div');
    c2.textContent = nameEn || '';
    const c3 = document.createElement('div');
    c3.textContent = nameLa || '';
    const c4 = document.createElement('div');
    c4.textContent = sexText || '';
    c4.dataset.sexId = sexId || '';
    div.append(c1, c2, c3, c4);
    this.appendRemoveLink(div);
    cont.appendChild(div);
  }

  removeSpeciesElements() {
    const cont = document.getElementById('Species');
    if (cont) { cont.innerHTML = ''; }
  }

  /**
   * Load the locations of the selected country into the location select, or all locations if no country is selected.
   * @param {boolean} [isForced] also reload if the country has not changed
   */
  reloadLocation(isForced = false) {
    const countryId = document.getElementById('CountryId').value;
    if (countryId === this.loadedCountryId && !isForced) { return; }
    this.loadedCountryId = countryId;
    fetch(this.apiUrl + '/locations?country=' + encodeURIComponent(countryId))
      .then(response => {
        if (!response.ok) {
          throw new Error(response.status + ' ' + response.statusText);
        }
        return response.json();
      })
      .then(locations => {
        // the country might have changed again in the meantime
        if (countryId === this.loadedCountryId) {
          const options = locations.map(location => new Option(location.Name, location.Id));
          document.getElementById('Location').replaceChildren(...options);
        }
      })
      .catch(error => this.logError(error));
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
        if (td) { td.className = 'MarkDone'; }
      }
    });
  }

  folderFromSrc(src) {
    const path = new URL(src, window.location.href).pathname;
    const parts = path.replace('/dbprivate/images/', '').split('/');
    return parts.length > 1 ? parts[0] : '';
  }

  nameFromSrc(src) {
    return new URL(src, window.location.href).pathname.split('/').pop();
  }

}
