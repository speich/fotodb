<?php

use WebsiteTemplate\Html\SelectField;


require_once __DIR__.'/../scripts/php/inc_script.php';

$q = $db->sqlite->query('SELECT * FROM Countries ORDER BY NameEn ASC');
$country = new SelectField($q->fetchAll(PDO::FETCH_NUM), 'country');
$country->setName('CountryId');
$country->setDefaultText('Land wählen');

$q = $db->sqlite->query("SELECT Id, CASE WHEN Code NOT NULL THEN Name ||' ('||Code||')' ELSE Name END Name FROM FilmTypes ORDER BY Name ASC");
$filmType = new SelectField($q->fetchAll(PDO::FETCH_NUM), 'film-type');
$filmType->setName('FilmTypeId');
$filmType->setSelected('10');
$filmType->addCssClass('film-type');

$q = $db->sqlite->query('SELECT * FROM Rating ORDER BY Name ASC');
$rating = new SelectField($q->fetchAll(PDO::FETCH_NUM), 'rating');
$rating->setName('RatingId');
$rating->setDefaultText(false);
$rating->setSelected(2);
$rating->addCssClass('rating');

$q = $db->sqlite->query('SELECT * FROM Themes ORDER BY NameDe ASC');
$theme = new SelectField($q->fetchAll(PDO::FETCH_NUM), 'theme');
$theme->setName('Theme');
$theme->setMultiple();
$theme->setDefaultText(false);
$theme->addCssClass('theme');

$q = $db->sqlite->query('SELECT * FROM Locations ORDER BY Name ASC');
$location = new SelectField($q->fetchAll(PDO::FETCH_NUM), 'known-locations');
$location->setMultiple();
$location->setDefaultText(false);
$location->addCssClass('known-locations');

$q = $db->sqlite->query('SELECT Id, NameDe FROM Sexes ORDER BY NameDe ASC');
$speciesSex = new SelectField($q->fetchAll(PDO::FETCH_NUM), 'species-sex');
$speciesSex->setDefaultText(false);
$speciesSex->setSelected(4);
?>
<!DOCTYPE html>
<html lang="de">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Foto Database</title>
    <link type="text/css" rel="stylesheet" href="layout/modern-normalize.css">
    <link type="text/css" rel="stylesheet" href="layout/format.css">
    <link type="text/css" rel="stylesheet" href="layout/layout.css">
    <link type="text/css" rel="stylesheet" href="layout/application.css">
    <link type="text/css" rel="stylesheet" href="layout/explorer.css">
    <link type="text/css" rel="stylesheet" href="layout/form.css">
</head>

<body>
<form id="image-form" class="image-form">
    <div class="page-layout">
        <div id="explorer-column" class="explorer-column">
            <div class="panel-stack">
            		<div id="explorer-panel" class="explorer-panel panel">
                                <div class="explorer-toolbar">View<select id="explorer-view">
                                        <option value="File" selected="selected">file explorer</option>
                                        <option value="Image">image explorer</option>
                                        <option value="Details">details</option>
                                    </select>
                                    to do<input id="filter-open" type="checkbox" checked>
                                    done<input id="filter-done" type="checkbox" checked>
                                </div>
                                <div class="explorer-content">
                                    <div id="explorer-files" class="small-text"></div>
                                </div>
                            </div>
                <div id="explorer-panel-splitter" class="splitter horizontal" title="drag to resize, double click to collapse"></div>
                <div id="exif-panel" class="exif-panel small-text panel"></div>
            </div>
        </div><!-- End explorer-column -->
        <div id="explorer-column-splitter" class="splitter vertical" title="drag to resize, double click to collapse"></div>
        <div id="preview-column" class="preview-column">
            <div id="preview-tabs" class="preview-tabs">
                    <div class="tab-bar">
                        <a href="#details-tab">Details</a>
                        <a href="#location-tab">Location</a>
                    </div>
                    <div id="details-tab" class="tab-panel">
                        <div class="preview-frame"><img src="layout/images/spacer.gif" alt="Preview" id="image-preview" class="image-preview">
                        </div>
                    </div><!-- End details-tab -->
               					<div id="location-tab" class="tab-panel hidden">
                        <div id="map-container" class="map-container"></div>
                        <label for="map-address">find Address</label>
                        <input id="map-address" type="text">
                        <input id="find-address-button" type="button" value="find">
                        <div>
                            <label for="country">Country</label><br>
                            <?php echo $country->render(); ?>
                        </div>
                        <div>
                            <label for="latitude">latitude</label><br>
                            <input id="latitude" name="ImgLat" type="text">
                        </div>
                        <div>
                            <label for="longitude">longitude</label><br>
                            <input id="longitude" name="ImgLng" type="text">
                        </div>
                        <div>
                            <label for="location-name">Ort</label><br>
                            <input type="text" id="location-name"><br>
                            <?php echo $location->render(); ?>
                        </div>
                        <div id="location-list" class="entry-list location-list"></div>
                        Show location<input type="checkbox" name="ShowLoc">
                    </div><!-- End location-tab -->
                </div><!-- End preview-tabs -->
                </div><!-- End preview-column -->
                <div id="data-panel-splitter" class="splitter vertical" title="drag to resize, double click to collapse"></div>
                <div id="data-panel" class="data-panel panel">
                    <div class="image-info">
                        <div id="image-path" class="image-path"></div>
                        <div class="info-row"><span class="info-label">date original (from exif data)</span><input name="ImgDateOriginal" type="text" readonly></div>
                        <div class="info-row"><span class="info-label">date added</span><input name="DateAdded" type="text" readonly></div>
                        <div class="info-row"><span class="info-label">last changed</span><input name="LastChange" type="text" readonly></div>
                        <input name="ImgFolder" type="hidden">
                        <input name="ImgName" type="hidden">
                    </div>
                    <div class="species-section">
                        <div class="species-fields">
                            <div class="species-sex-field"><label for="species-sex">Species sex</label><br>
                                <?php echo $speciesSex->render(); ?>
                            </div>
                            <div class="species-name-field"><label for="species-name-de">Species name German</label><br>
                                <input type="text" id="species-name-de" class="species-name-input"></div>
                            <div class="species-name-field"><label for="species-name-en">Species name English</label><br>
                                <input type="text" id="species-name-en" class="species-name-input"></div>
                            <div class="species-name-field"><label for="species-name-la">Species name Latin</label><br>
                                <input type="text" id="species-name-la" class="species-name-input"></div>
                        </div>
                        <div id="species-list" class="entry-list species-list"></div>
                    </div>
                    <label for="image-title">image title</label><input id="image-title" name="ImgTitle" class="image-title" type="text">public<input
                            type="checkbox" name="Public" checked="checked"><br>
                    <label for="image-description">image description</label><textarea id="image-description" name="ImgDesc" class="image-description"></textarea><br>
                    <div>
                        <div>
                            <label for="theme">Theme</label><br>
                            <?php echo $theme->render(); ?>
                            <img src="layout/images/deselect.gif" id="deselect-themes-button" alt="deselect icon">
                        </div>
                        <label for="keyword-name">Keyword</label><br>
                        <input type="text" id="keyword-name" list="keyword-suggestions" autocomplete="off">
                        <datalist id="keyword-suggestions"></datalist>
                        <div id="keyword-list" class="entry-list keyword-list"></div>
                    </div>
                    <label for="film-type">FilmType</label><br>
                    <?php echo $filmType->render(); ?>
                    <div>
                        <label for="image-date">Date</label><br>
                        <input type="text" id="image-date" name="ImgDateManual">
                    </div>
                    <div>
                        <label for="rating">Rating</label><br>
                        <?php echo $rating->render(); ?>
                    </div>
                    <label for="technical-info">TechInfo</label>
                    <textarea id="technical-info" name="ImgTechInfo"></textarea>
                    <input type="button" id="save-button" value="save">
                    <a href="../scripts/php/controller/dbfunctions.php/publish" target="dbfunctions">publish</a>
                    <a id="republish-link" href="../scripts/php/controller/dbfunctions.php/publish" target="dbfunctions">republish current folder</a>
                </div><!-- End data-panel -->
    </div><!-- End page-layout -->
</form>
<script src="../scripts/js/GoogleMapKey.js"></script>
<script>
    window.gmapsApiKey = typeof key !== 'undefined' ? key : '';
</script>
<script>(g=>{var h,a,k,p="The Google Maps JavaScript API",c="google",l="importLibrary",q="__ib__",m=document,b=window;b=b[c]||(b[c]={});var d=b.maps||(b.maps={}),r=new Set,e=new URLSearchParams,u=()=>h||(h=new Promise(async(f,n)=>{await (a=m.createElement("script"));e.set("libraries",[...r]+"");for(k in g)e.set(k.replace(/[A-Z]/g,t=>"_"+t[0].toLowerCase()),g[k]);e.set("callback",c+".maps."+q);a.src=`https://maps.${c}apis.com/maps/api/js?`+e;d[q]=f;a.onerror=()=>h=n(Error(p+" could not be loaded."));a.nonce=m.querySelector("script[nonce]")?.nonce||"";m.head.append(a)}));d[l]?console.warn(p+" only loads once. Ignoring:",g):d[l]=(f,...n)=>r.add(f)&&u().then(()=>d[l](f,...n))})({key: window.gmapsApiKey, v: "weekly"});
</script>
<script type="module">
    import { FotoDb } from '../scripts/js/FotoDb.js';

    const app = new FotoDb();
    app.init();
</script>
</body>
</html>
