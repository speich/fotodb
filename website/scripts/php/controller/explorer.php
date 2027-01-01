<?php

use PhotoDatabase\FileExplorer;
use PhotoDatabase\Database\Preferences;
use WebsiteTemplate\Controller;
use WebsiteTemplate\Error;
use WebsiteTemplate\Header;

require_once __DIR__.'/../inc_script.php';

$header = new Header();
$header->setContentType('json');
$err = new Error();
$ctrl = new Controller($header, $err);

// note: all paths should end with a slash
$prefs = new Preferences();
$fs = new FileExplorer($db);
$fs->setTopDir($config->paths->imagesWebRoot);

$type = isset($_GET['Type']) ? $_GET['Type'] : null;
$dir = isset($_GET['Dir']) ? $_GET['Dir'] : null;
$filter = isset($_GET['Filter']) ? $_GET['Filter'] : null;
$response = null;

if ($type !== null) {
    if ($dir !== null) {
        $path = preg_replace("/[\"'<>;:]/", "", $dir);
    }
    else {
        $LastDir = $prefs->load('Explorer.LastDir', 1);
        if (is_null($LastDir)) {
            $path = $fs->getTopDir();
        }
        else {
            $path = $LastDir;
        }
    }
    $arrFile = $fs->readDirWeb($path);
    $response = $fs->toArray($arrFile, $type, $filter);
    if (count($arrFile)) {
        $prefs->save('Explorer.LastDir', $path, 1);
    }
    else {
        $ctrl->notFound = true; // do not remember a missing folder, it would be opened again on the next start
    }
}
else {
    $ctrl->notFound = true;
}

$ctrl->printHeader();
$ctrl->printBody($response === null ? null : json_encode($response));
