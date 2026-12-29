<?php
// Executes the ExifTool by Phil Harvey
// and returns the data as an alphabetically sorted array
// http://owl.phy.queensu.ca/~phil/exiftool/
//ini_set('xdebug.var_display_max_depth', -1);
//ini_set('xdebug.var_display_max_children', -1);
//ini_set('xdebug.var_display_max_data', -1);
use PhotoDatabase\ExifService;
use WebsiteTemplate\Controller;
use WebsiteTemplate\Error;
use WebsiteTemplate\Header;

require_once __DIR__.'/../inc_script.php';
$config = json_decode(file_get_contents('../config.json'));

$header = new Header();
$header->setContentType('json');
$err = new Error();
$ctrl = new Controller($header, $err);

$lang = isset($_GET['lang']) ? filter_input(INPUT_GET, 'lang', FILTER_SANITIZE_MAGIC_QUOTES) : 'en';
$exif = new ExifService($config->paths->exifTool, $lang);

// query string should only contain path information below image root, e.g. below /dbprivate/images/
// which will be mapped into /media/sf_Bilder/
$img = $config->paths->imagesOriginal.($_GET['img'] ?? '');
$data = $exif->getData($img);
$response = $exif->toArray($data);

if ($response === null) {
    $ctrl->notFound = true;
}

$ctrl->printHeader();
$ctrl->printBody($response === null ? null : json_encode($response));
