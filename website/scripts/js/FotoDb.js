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
    this.exifExplorer = null;
    this.tabContainer = null;
    this.fotoDb = null;		// DbForm instance
    this.mapTool = null;
    this.curImgId = null;	// id of the image currently open (null if not yet saved)
    this.current = { media: null, id: null, dirty: false };	// currently selected image in the explorer
    this.arrFld = [];		// [field id, section] of form fields saved to Image
    this.arrIgnore = ['ImgFolder', 'ImgName', 'DateAdded', 'LastChange'];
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

    this.mapTool = new GoogleMap(window.gmapsApiKey || '');
    this.mapTool.init();
    this.initGmaps();

    const form = document.getElementById('FrmDbFoto');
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

    // load last image from url hash if any
    const hash = window.location.hash.replace('#', '');
    if (hash && /^\d+$/.test(hash)) {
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
    if (id !== 'Tab2') { return; }
    const mapTool = this.mapTool;
    if (!mapTool || !mapTool.map || !mapTool.gmaps) { return; }
    const lat = document.getElementById('ImgLat').value;
    const lng = document.getElementById('ImgLng').value;
    mapTool.clearMarkers();
    if (lat === '' || lng === '') { return; }
    const point = new mapTool.gmaps.LatLng(lat, lng);
    mapTool.addMarker({ position: point, img: document.getElementById('ImgPreview').src }, 'image');
    mapTool.map.setCenter(point);
    mapTool.map.setZoom(10);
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
        if (!(e.target.tagName === 'IMG' && e.target.dataset.id) && row) {
          this.selectImage(img);
        }
        if (row) { this.explorer.highlightRow(row); }
      }, false);
    }

    // the image in the url hash is selected (loads form + preview)
    const hash = window.location.hash.replace('#', '');
    const hashImg = hash ? this.explorer.parEl.querySelector('img[data-id="' + hash + '"]') : null;
    if (hashImg && this.current.media !== hashImg) {
      this.selectImage(hashImg);
    }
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
    fetch(this.apiUrl + '/images/' + id)
      .then(response => {
        if (!response.ok) {
          throw new Error(response.status + ' ' + response.statusText);
        }
        return response.json();
      })
      .then(doc => {
        this.curImgId = doc.Image.Id;
        this.fotoDb.setCurImgId(doc.Image.Id);
        this.fotoDb.fill(doc);
        const src = doc.Image.ImgPath || this.imgSrcFromDoc(doc);
        document.getElementById('ImgPreview').src = src;
        this.loadExif(src);
      })
      .catch(error => {
        console.log(error);
      });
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
    if (this.exifAbort) {
      this.exifAbort.abort();
      this.exifAbort = null;
    }
    const path = new URL(imgSrc, window.location.href).pathname.replace('/dbprivate/images', '');
    const panel = document.getElementById('PanelExif');
    this.exifTimer = setTimeout(() => {
      const ctrl = new AbortController();
      this.exifAbort = ctrl;
      fetch(this.exifUrl + '?img=' + encodeURIComponent(path), { signal: ctrl.signal })
        .then(response => response.ok ? response.json() : null)
        .then(data => {
          if (this.exifAbort === ctrl) { this.exifAbort = null; }
          this.renderExif(data, panel);
          this.setDateOriginalFromExif(data);
          this.setCoordinatesFromExif(data);
        })
        .catch(error => {
          if (error.name !== 'AbortError') { console.log(error); }
        });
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

  setCoordinatesFromExif(data) {
    const fldLat = document.getElementById('ImgLat');
    const fldLng = document.getElementById('ImgLng');
    if (fldLat.value !== '' || !data) return;

    const comp = data.Composite || {};
    const xmp = data.XMP || {};
    const exif = data.EXIF || {};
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
    } else {
      return;
    }

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    fldLat.value = lat;
    fldLng.value = lng;
  }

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
   * Reset the form fields to blank values.
   */
  resetForm() {
    const form = this.fotoDb.getFormEl();
    if (!form) {
      return;
    }
    ['input', 'textarea'].forEach(tag => {
      const els = form.getElementsByTagName(tag);
      for (let i = 0; i < els.length; i++) {
        if (els[i].type === 'checkbox') {
          els[i].checked = false;
        } else if (els[i].type !== 'button') {
          els[i].value = '';
        }
      }
    });
    this.removeLocationElements();
    this.clearKeyword();
    this.removeSpeciesElements();
    this.updateImgPath();
  }

  /**
   * Show the image folder/name as text in the info block above the form.
   */
  updateImgPath() {
    const el = document.getElementById('ImgPath');
    if (!el) { return; }
    const folder = document.getElementById('ImgFolder');
    const name = document.getElementById('ImgName');
    const path = [folder ? folder.value : '', name ? name.value : ''].filter(v => v !== '').join('/');
    el.textContent = path;
  }

  initFormEvents() {
    document.getElementById('FncSaveImg').addEventListener('click', () => this.fotoDb.saveAll(), false);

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
            arr.forEach(s => { s._display = s[col] || s.NameDe; });
            return arr;
          },
          keys: ['NameDe', 'NameEn', 'NameLa', '_display']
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
          if (!selected) { return; }
          this.setSpeciesNames(selected);
        }
      });
    });
    // pressing enter or changing the sex field jumps to the German name field
    const sex = document.getElementById('SpeciesSexId');
    if (sex) {
      sex.addEventListener('keyup', evt => {
        if (evt.key === 'Enter') { document.getElementById('SpeciesNameDe').focus(); }
      }, false);
      sex.addEventListener('change', () => document.getElementById('SpeciesNameDe').focus(), false);
    }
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
   * Handle enter/change on the species filter field.
   * @param {string} id
   * @param {string} value
   */
  filterSpecies(id, value) {
    const col = { SpeciesNameDe: 'NameDe', SpeciesNameEn: 'NameEn', SpeciesNameLa: 'NameLa' }[id];
    if (!value) {
      return;
    }
    fetch(this.apiUrl + '/species?q=' + encodeURIComponent(value) + '&col=' + col)
      .then(response => response.json())
      .then(items => {
        if (items && items.length) {
          this.setSpeciesNames(items[0]);
        }
      })
      .catch(error => console.log(error));
  }

  initGmaps() {
    // waits for the async google maps api (bootstrap script in default.php) and initializes the map
    const start = () => {
      this.mapTool.gmaps = google.maps;
      this.initMapOnce();
    };
    if (window.google && google.maps && google.maps.Map) {
      start();
    } else if (window.google && google.maps && google.maps.importLibrary) {
      google.maps.importLibrary('maps').then(start).catch(e => console.log(e));
    }
  }

  /**
   * Create the map and bind map events. Called once the Maps API is available.
   */
  initMapOnce() {
    if (this.mapTool.map) { return; }
    this.mapTool.initMap('map-container');
    if (!this.mapTool.map) { return; }
    const map = this.mapTool.map;

    map.addListener('contextmenu', evt => {
      const mapTool = this.mapTool;
      mapTool.clearMarkers();
      mapTool.setImgCoordinates(evt.latLng);
      mapTool.reverseGeocode(evt.latLng).then(result => {
        if (result && result.length) { this.fotoDb.updateLocation(result); }
      });
    });

    const addr = document.getElementById('MapAddress');
    if (addr) {
      addr.addEventListener('keydown', evt => {
        if (evt.key === 'Enter' && addr.value) {
          this.mapTool.findAddress(addr.value, 16);
        }
      }, false);
    }

    // center on current image coordinates if any
    const lat = document.getElementById('ImgLat').value;
    const lng = document.getElementById('ImgLng').value;
    if (lat !== '' && lng !== '') {
      const point = new this.mapTool.gmaps.LatLng(lat, lng);
      map.setCenter(point);
      map.setZoom(10);
    }
  }

  initMapEvents() {
    const find = document.getElementById('MapFindAddress');
    if (!find) { return; }
    find.addEventListener('click', () => {
      const addr = document.getElementById('MapAddress').value;
      if (addr && this.mapTool && this.mapTool.map) {
        this.mapTool.findAddress(addr, 12);
      }
    }, false);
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
      {
        // do not overwrite a date taken from exif with an old copied value
        const date = document.getElementById('ImgDateOriginal');
        this.copiedDate = date ? date.value : '';
        this.copiedDoc = this.fotoDb.saveJson();
      }
        break;
      case 'v':
        if (this.isTextSelected(evt.target)) { break; }
        evt.stopPropagation();
        evt.preventDefault();
        if (!this.copiedDoc) {
          alert('Please copy first.');
          break;
        }
      {
        // keep date taken from exif and coordinates from exif if the copied image had none
        const date = document.getElementById('ImgDateOriginal');
        const keepDate = date && date.value !== '' ? date.value : null;
        const lat = document.getElementById('ImgLat');
        const lng = document.getElementById('ImgLng');
        const keepLat = lat && lat.value !== '' ? lat.value : null;
        const keepLng = lng && lng.value !== '' ? lng.value : null;
        this.fotoDb.fill(this.copiedDoc);
        if (keepDate !== null) { date.value = keepDate; }
        if (keepLat !== null) { lat.value = keepLat; }
        if (keepLng !== null) { lng.value = keepLng; }
      }
        break;
    }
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
        const elImg = document.getElementById(imgId);
        let nextImg = null;
        if (elImg) {
          const tr = elImg.closest('tr');
          // select the previous image (or next if it is the first)
          const nextTr = tr.previousElementSibling && !tr.previousElementSibling.classList.contains('dir')
            ? tr.previousElementSibling
            : (tr.nextElementSibling && !tr.nextElementSibling.classList.contains('dir') ? tr.nextElementSibling : null);
          if (nextTr) {
            nextImg = nextTr.getElementsByTagName('img')[0] || null;
          }
          if (deleteFile) {
            tr.remove();
          } else {
            elImg.parentElement.className = 'MarkOpen';
            delete elImg.dataset.id;
          }
        }
        this.curImgId = null;
        this.fotoDb.setCurImgId(null);
        this.current = { media: null, id: null, dirty: false };
        document.getElementById('ImgPreview').removeAttribute('src');
        this.resetForm();
        this.fotoDb.enableFields();
        this.explorer.parEl.querySelectorAll('tr.selected').forEach(r => r.classList.remove('selected'));
        if (nextImg) {
          this.explorer.highlightRow(nextImg.closest('tr'));
          this.selectImage(nextImg);
          this.explorer.scrollImgToCenter(nextImg);
        } else {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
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
   * Advance to the next image and select it.
   * @param {number} [dir] 1 for next, -1 for previous
   */
  nextImage() {
    this.moveImage(1);
  }

  previousImage() {
    this.moveImage(-1);
  }

  moveImage(dir) {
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
      if (existing[i].getAttribute('data-name') === name) {
        return;
      }
    }
    const div = document.createElement('div');
    div.setAttribute('data-id', id || '');
    div.setAttribute('data-name', name);
    div.textContent = name;
    div.appendChild(Object.assign(document.createElement('a'), { textContent: '×', href: '#' }));
    div.lastChild.className = 'remove';
    div.getElementsByTagName('a')[0].addEventListener('click', e => {
      e.preventDefault();
      div.remove();
    }, false);
    cont.appendChild(div);
  }

  /**
   * Remove all keyword elements from the form.
   */
  clearKeyword() {
    const cont = document.getElementById('Keywords');
    if (cont) { cont.innerHTML = ''; }
  }

  /**
   * Create an element in the locations list.
   * @param {string|number} id
   * @param {string} name
   */
  createLocationElements(id, name) {
    const cont = document.getElementById('Locations');
    if (!cont || !name) { return; }
    const div = document.createElement('div');
    div.setAttribute('data-id', id || '');
    div.setAttribute('data-name', name);
    div.textContent = name;
    div.addEventListener('click', () => {
      if (this.mapTool && this.mapTool.map) {
        this.mapTool.findAddress(name, 10);
      }
    }, false);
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
    if (!cont) { return; }
    const div = document.createElement('div');
    div.setAttribute('data-id', id || '');
    const c1 = document.createElement('div');
    c1.textContent = nameDe || '';
    const c2 = document.createElement('div');
    c2.textContent = nameEn || '';
    const c3 = document.createElement('div');
    c3.textContent = nameLa || '';
    const c4 = document.createElement('div');
    c4.textContent = sexText || '';
    c4.setAttribute('data-sex-id', sexId || '');
    div.appendChild(c1);
    div.appendChild(c2);
    div.appendChild(c3);
    div.appendChild(c4);
    div.appendChild(Object.assign(document.createElement('a'), { textContent: '×', href: '#' }));
    div.lastChild.className = 'remove';
    div.getElementsByTagName('a')[0].addEventListener('click', e => {
      e.preventDefault();
      div.remove();
    }, false);
    cont.appendChild(div);
  }

  removeSpeciesElements() {
    const cont = document.getElementById('Species');
    if (cont) { cont.innerHTML = ''; }
  }

  /**
   * Reload the location select for the given country (not strictly needed if locations are a flat list).
   * @param {string|number} countryId
   */
  reloadLocation(countryId) {
    // locations are stored in the document, the select just shows them; nothing to reload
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
